-- Apply after 015. Leadership is a department, not a permission role.
begin;
alter table public.profiles drop constraint profiles_department_check;
alter table public.profiles add constraint profiles_department_check
 check (department in ('application','testbench','electronics','leadership'));
alter table public.issues drop constraint issues_responsible_department_check;
alter table public.issues add constraint issues_responsible_department_check
 check (responsible_department in ('application','testbench','electronics','leadership'));
alter table public.issue_activity drop constraint issue_activity_from_department_check;
alter table public.issue_activity add constraint issue_activity_from_department_check
 check (from_department in ('application','testbench','electronics','leadership'));
alter table public.issue_activity drop constraint issue_activity_to_department_check;
alter table public.issue_activity add constraint issue_activity_to_department_check
 check (to_department in ('application','testbench','electronics','leadership'));
alter table public.push_deliveries drop constraint push_deliveries_department_check;
alter table public.push_deliveries add constraint push_deliveries_department_check
 check (department in ('application','testbench','electronics','leadership'));
-- One recipient predicate, used when enqueueing and when claiming.
create function public.push_department_matches(p_recipient text,p_event text)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(p_recipient in ('application','testbench','electronics','leadership')
  and p_event in ('application','testbench','electronics','leadership')
  and (p_recipient='leadership' or p_recipient=p_event),false);
$$;
revoke all on function public.push_department_matches(text,text) from public,anon,authenticated;
create or replace function public.handoff_issue(p_issue_id uuid,p_expected_department text,p_expected_status public.issue_status,p_target_department text,p_comment text default '')
returns void language plpgsql security definer set search_path='' as $$
declare v_issue public.issues%rowtype; v_comment text; v_event_id bigint;
begin
  if not public.is_operator() then raise exception 'Nincs operatori jogosultsag' using errcode='42501'; end if;
  if p_target_department is null or p_target_department not in ('application','testbench','electronics','leadership') or p_expected_status is null then
    raise exception 'Ervenytelen reszleg vagy allapot';
  end if;
  v_comment:=btrim(coalesce(p_comment,''));
  if char_length(v_comment)>2000 then raise exception 'A komment tul hosszu'; end if;
  select * into v_issue from public.issues where id=p_issue_id for update;
  if not found or v_issue.deleted_at is not null then raise exception 'A hibajegy nem talalhato vagy torolt'; end if;
  if v_issue.responsible_department is distinct from p_expected_department or v_issue.status is distinct from p_expected_status then
    raise exception 'A hibajegy idokozben megvaltozott. Frissitsd az adatokat.';
  end if;
  if v_issue.status='done' then raise exception 'A megoldott hibajegyet eloszor nyisd ujra'; end if;
  if p_target_department is not distinct from v_issue.responsible_department then raise exception 'Valassz masik reszleget'; end if;
  -- The AFTER trigger writes both events before this statement returns.
  -- This row lock serializes handoffs on the same issue.
  update public.issues set responsible_department=p_target_department,status='in_progress' where id=p_issue_id;
  if v_comment<>'' then
    select id into strict v_event_id from public.issue_activity
      where issue_id=p_issue_id and kind='department_changed' order by id desc limit 1;
    update public.issue_activity set body=v_comment where id=v_event_id;
  end if;
end;
$$;
revoke all on function public.handoff_issue(uuid,text,public.issue_status,text,text) from public,anon,authenticated;
grant execute on function public.handoff_issue(uuid,text,public.issue_status,text,text) to authenticated;

-- Same transactional trigger; include leadership, exclude the actor, deduplicate per device.
create or replace function public.enqueue_department_push()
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
 where p.is_active and public.push_department_matches(p.department,v_dept) and s.user_id is distinct from new.actor_id
 on conflict(activity_id,subscription_id) do nothing;
 return new;
end;
$$;
revoke all on function public.enqueue_department_push() from public,anon,authenticated;

-- Leadership also retains earlier events if ownership changes before delivery.
-- Normal departments still receive only their own currently assigned issues.
create or replace function public.claim_department_push()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_token uuid:=gen_random_uuid();v_result jsonb;
begin
 delete from public.push_deliveries d where
  d.created_at<now()-interval '24 hours' or (d.attempts>=5 and coalesce(d.lease_until,'-infinity')<=now())
  or not exists(select 1 from public.push_subscriptions s join public.profiles p on p.id=s.user_id
    join public.issue_activity a on a.id=d.activity_id join public.issues i on i.id=a.issue_id
    where s.id=d.subscription_id and s.user_id=d.recipient_id and p.is_active and public.push_department_matches(p.department,d.department)
      and i.deleted_at is null and (p.department='leadership' or i.responsible_department=d.department));
 with picked as (
  select d.id from public.push_deliveries d
  where d.next_attempt_at<=now() and coalesce(d.lease_until,'-infinity')<=now() and d.attempts<5
  and exists(select 1 from public.push_subscriptions s join public.profiles p on p.id=s.user_id
    join public.issue_activity a on a.id=d.activity_id join public.issues i on i.id=a.issue_id
    where s.id=d.subscription_id and s.user_id=d.recipient_id and p.is_active and public.push_department_matches(p.department,d.department)
      and i.deleted_at is null and (p.department='leadership' or i.responsible_department=d.department))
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
revoke all on function public.claim_department_push() from public,anon,authenticated;
grant execute on function public.claim_department_push() to service_role;
notify pgrst,'reload schema';
commit;
