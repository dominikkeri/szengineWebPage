-- Apply after 014. Private per-device subscriptions and transactional outbox.
begin;
create table public.push_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles(id) on delete cascade,
 endpoint text not null unique,
 p256dh text not null,
 auth_key text not null,
 updated_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions(user_id);
create table public.push_deliveries (
 id bigint generated always as identity primary key,
 activity_id bigint not null references public.issue_activity(id) on delete cascade,
 subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
 recipient_id uuid not null,
 department text not null check(department in ('application','testbench','electronics')),
 kind text not null check(kind in ('created','department_changed','comment','done')),
 created_at timestamptz not null default now(),
 next_attempt_at timestamptz not null default now(),
 attempts integer not null default 0,
 lease_token uuid,
 lease_until timestamptz,
 unique(activity_id,subscription_id)
);
create index push_deliveries_due_idx on public.push_deliveries(next_attempt_at);
create index push_deliveries_subscription_idx on public.push_deliveries(subscription_id);
alter table public.push_subscriptions enable row level security;
alter table public.push_deliveries enable row level security;
revoke all on public.push_subscriptions,public.push_deliveries from public,anon,authenticated;
-- Known HTTPS browser push providers only. No arbitrary outbound endpoints.
create function public.valid_push_endpoint(p text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(length(p) between 20 and 2048 and p ~ '^https://(fcm[.]googleapis[.]com|([a-z0-9-]+[.])*push[.]apple[.]com|([a-z0-9-]+[.])*push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com)/[^[:space:]#]+$',false);
$$;
revoke all on function public.valid_push_endpoint(text) from public,anon,authenticated;
create function public.save_my_push_subscription(p_endpoint text,p_p256dh text,p_auth text)
returns void language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_dept text;
begin
 if not public.is_member() then raise exception 'Nincs aktiv tagsag' using errcode='42501';end if;
 select department into v_dept from public.profiles where id=v_user for update;
 if v_dept is null then raise exception 'Nincs hozzarendelt reszleg';end if;
 if not public.valid_push_endpoint(p_endpoint) or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then
   raise exception 'Ervenytelen vagy nem tamogatott push feliratkozas';
 end if;
 if (select count(*) from public.push_subscriptions where user_id=v_user and endpoint<>p_endpoint)>=12 then raise exception 'Tul sok feliratkozott eszkoz';end if;
 insert into public.push_subscriptions(user_id,endpoint,p256dh,auth_key)
 values(v_user,p_endpoint,p_p256dh,p_auth)
 on conflict(endpoint) do update set user_id=excluded.user_id,p256dh=excluded.p256dh,auth_key=excluded.auth_key,updated_at=clock_timestamp()
 where push_subscriptions.user_id=v_user or (push_subscriptions.p256dh=excluded.p256dh and push_subscriptions.auth_key=excluded.auth_key);
 if not found then raise exception 'A feliratkozas masik fiokhoz tartozik';end if;
end;
$$;
create function public.my_push_subscription_active(p_endpoint text)
returns boolean language sql stable security definer set search_path='' as $$
 select public.is_member() and exists(select 1 from public.push_subscriptions where endpoint=p_endpoint and user_id=auth.uid());
$$;
create function public.remove_my_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'Nincs bejelentkezes' using errcode='42501';end if;
 delete from public.push_subscriptions where endpoint=p_endpoint and user_id=auth.uid();
end;
$$;
revoke all on function public.save_my_push_subscription(text,text,text),public.my_push_subscription_active(text),public.remove_my_push_subscription(text) from public,anon,authenticated;
grant execute on function public.save_my_push_subscription(text,text,text),public.my_push_subscription_active(text),public.remove_my_push_subscription(text) to authenticated;

-- Log-derived events are committed atomically with the issue; no network call in the mutation.
-- Skip the actor's devices. Only the current/receiving department receives messages.
create function public.enqueue_department_push()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_dept text;v_kind text;
begin
 if new.kind in ('created','department_changed','comment') then v_kind:=new.kind;
 elsif new.kind='status_changed' and new.to_status='done' then v_kind:='done';
 else return new;end if;
 select responsible_department into v_dept from public.issues where id=new.issue_id and deleted_at is null;
 if v_dept is null then return new;end if;
 if new.kind='department_changed' then v_dept:=new.to_department;end if;
 insert into public.push_deliveries(activity_id,subscription_id,recipient_id,department,kind)
 select new.id,s.id,s.user_id,v_dept,v_kind from public.push_subscriptions s
 join public.profiles p on p.id=s.user_id
 where p.is_active and p.department=v_dept and s.user_id is distinct from new.actor_id
 on conflict(activity_id,subscription_id) do nothing;
 return new;
end;
$$;
revoke all on function public.enqueue_department_push() from public,anon,authenticated;
create trigger enqueue_department_push after insert on public.issue_activity for each row execute function public.enqueue_department_push();

-- Claim in small batches with a lease; recheck current membership and issue ownership.
create function public.claim_department_push()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_token uuid:=gen_random_uuid();v_result jsonb;
begin
 delete from public.push_deliveries d where
  d.created_at<now()-interval '24 hours' or (d.attempts>=5 and coalesce(d.lease_until,'-infinity')<=now())
  or not exists(select 1 from public.push_subscriptions s join public.profiles p on p.id=s.user_id
    join public.issue_activity a on a.id=d.activity_id join public.issues i on i.id=a.issue_id
    where s.id=d.subscription_id and s.user_id=d.recipient_id and p.is_active and p.department=d.department
      and i.deleted_at is null and i.responsible_department=d.department);
 with picked as (
  select d.id from public.push_deliveries d
  where d.next_attempt_at<=now() and coalesce(d.lease_until,'-infinity')<=now() and d.attempts<5
  and exists(select 1 from public.push_subscriptions s join public.profiles p on p.id=s.user_id
    join public.issue_activity a on a.id=d.activity_id join public.issues i on i.id=a.issue_id
    where s.id=d.subscription_id and s.user_id=d.recipient_id and p.is_active and p.department=d.department
      and i.deleted_at is null and i.responsible_department=d.department)
  order by d.id limit 20 for update skip locked
 ),claimed as (
  update public.push_deliveries d set attempts=d.attempts+1,lease_token=v_token,lease_until=now()+interval '3 minutes'
  where d.id in(select id from picked) returning d.*
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'lease',d.lease_token,'event_id',d.activity_id::text,'issue_id',a.issue_id,'kind',d.kind,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth_key)), '[]'::jsonb)
 into v_result from claimed d join public.push_subscriptions s on s.id=d.subscription_id
 join public.issue_activity a on a.id=d.activity_id;
 return v_result;
end;
$$;
create function public.finish_department_push(p_id bigint,p_lease uuid,p_result text)
returns void language plpgsql security definer set search_path='' as $$
declare d public.push_deliveries%rowtype;
begin
 select * into d from public.push_deliveries where id=p_id and lease_token=p_lease for update;
 if not found then return;end if;
 if p_result='expired' then
  delete from public.push_subscriptions where id=d.subscription_id and user_id=d.recipient_id and updated_at<=d.lease_until-interval '3 minutes';
  delete from public.push_deliveries where id=p_id;
 elsif p_result='sent' or d.attempts>=5 then
  delete from public.push_deliveries where id=p_id;
 elsif p_result='retry' then
  update public.push_deliveries set lease_token=null,lease_until=null,next_attempt_at=now()+make_interval(mins=>power(2,d.attempts-1)::integer) where id=p_id;
 else raise exception 'Invalid delivery result';end if;
end;
$$;
revoke all on function public.claim_department_push(),public.finish_department_push(bigint,uuid,text) from public,anon,authenticated;
grant execute on function public.claim_department_push(),public.finish_department_push(bigint,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
