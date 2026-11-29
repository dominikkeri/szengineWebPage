-- Apply after 006. Immutable activity log and atomic progress/comment updates.
begin;
create table public.issue_activity (
  id bigint generated always as identity primary key,
  issue_id uuid not null references public.issues(id) on delete restrict,
  kind text not null check (kind in ('created','baseline','status_changed','comment')),
  from_status public.issue_status,
  to_status public.issue_status,
  body text not null default '' check (char_length(body) <= 2000),
  actor_id uuid references public.profiles(id),
  actor_name text,
  created_at timestamptz not null default clock_timestamp(),
  check (
    (kind = 'comment' and from_status is null and to_status is null and length(btrim(body)) > 0)
    or (kind in ('created','baseline') and from_status is null and to_status is not null and body = '')
    or (kind = 'status_changed' and from_status is not null and to_status is not null and from_status <> to_status and body = '')
  )
);
create index issue_activity_issue_idx on public.issue_activity(issue_id,id);
alter table public.issue_activity enable row level security;
revoke all on public.issue_activity from public, anon, authenticated;
grant select on public.issue_activity to authenticated;
create policy issue_activity_read on public.issue_activity for select to authenticated
using (public.is_member());

-- Initial status was active. Do not invent historical status changes or actors.
insert into public.issue_activity(issue_id,kind,to_status,actor_id,actor_name,created_at)
select id,'created','active',created_by,created_name,created_at from public.issues;
insert into public.issue_activity(issue_id,kind,to_status)
select id,'baseline',status from public.issues where status <> 'active';

-- Catch both old-client direct updates and new RPC updates in the same transaction.
create function public.log_issue_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_actor uuid; v_name text;
begin
  if tg_op = 'INSERT' then
    insert into public.issue_activity(issue_id,kind,to_status,actor_id,actor_name,created_at)
    values (new.id,'created',new.status,new.created_by,new.created_name,new.created_at);
  elsif new.status is distinct from old.status then
    v_actor := auth.uid();
    select p.username into v_name from public.profiles p where p.id = v_actor;
    insert into public.issue_activity(issue_id,kind,from_status,to_status,actor_id,actor_name)
    values (new.id,'status_changed',old.status,new.status,v_actor,v_name);
  end if;
  return new;
end;
$$;
revoke all on function public.log_issue_activity() from public, anon, authenticated;
create trigger log_issue_activity after insert or update on public.issues
for each row execute function public.log_issue_activity();

create function public.update_issue_progress(
  p_issue_id uuid, p_expected_status public.issue_status,
  p_status public.issue_status, p_comment text default ''
) returns void language plpgsql security definer set search_path = '' as $$
declare v_issue public.issues%rowtype; v_actor uuid; v_name text; v_comment text;
begin
  if not public.is_operator() then
    raise exception 'Nincs operatori jogosultsag' using errcode = '42501';
  end if;
  if p_status is null or p_expected_status is null then raise exception 'Ervenytelen allapot'; end if;
  v_comment := btrim(coalesce(p_comment,''));
  if char_length(v_comment) > 2000 then raise exception 'A komment tul hosszu'; end if;
  select * into v_issue from public.issues where id=p_issue_id for update;
  if not found or v_issue.deleted_at is not null then raise exception 'A hibajegy nem talalhato vagy torolt'; end if;
  if v_issue.status is distinct from p_expected_status then raise exception 'Az allapot idokozben valtozott. Frissitsd az adatokat.'; end if;
  if p_status = v_issue.status and v_comment = '' then raise exception 'Uj allapot vagy komment szukseges'; end if;
  v_actor := auth.uid();
  select p.username into strict v_name from public.profiles p where p.id = v_actor;
  -- Status and optional comment are saved together, or neither is saved.
  update public.issues set status=p_status where id=p_issue_id;
  if v_comment <> '' then
    insert into public.issue_activity(issue_id,kind,body,actor_id,actor_name)
    values (p_issue_id,'comment',v_comment,v_actor,v_name);
  end if;
end;
$$;
revoke all on function public.update_issue_progress(uuid,public.issue_status,public.issue_status,text) from public, anon, authenticated;
grant execute on function public.update_issue_progress(uuid,public.issue_status,public.issue_status,text) to authenticated;
alter publication supabase_realtime add table public.issue_activity;
commit;
