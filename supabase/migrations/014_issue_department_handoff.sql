-- Apply after 013 (requires 004, 006, 007).
-- Atomic handoff, department audit event and optional handoff note.
begin;
alter table public.issue_activity add column from_department text;
alter table public.issue_activity add column to_department text;
alter table public.issue_activity add constraint issue_activity_from_department_check
  check (from_department in ('application','testbench','electronics'));
alter table public.issue_activity add constraint issue_activity_to_department_check
  check (to_department in ('application','testbench','electronics'));
alter table public.issue_activity drop constraint issue_activity_kind_check;
alter table public.issue_activity drop constraint issue_activity_check;
alter table public.issue_activity add constraint issue_activity_kind_check
  check (kind in ('created','baseline','status_changed','comment','department_changed'));
alter table public.issue_activity add constraint issue_activity_shape_check check (
  (kind='comment' and from_status is null and to_status is null and length(btrim(body))>0 and from_department is null and to_department is null)
  or (kind='created' and from_status is null and to_status is not null and body='' and from_department is null)
  or (kind='baseline' and from_status is null and to_status is not null and body='' and from_department is null and to_department is null)
  or (kind='status_changed' and from_status is not null and to_status is not null and from_status<>to_status and body='' and from_department is null and to_department is null)
  or (kind='department_changed' and from_status is null and to_status is null and to_department is not null and from_department is distinct from to_department)
);

-- Preserve status audit and also log all department changes, including privileged SQL updates.
create or replace function public.log_issue_activity()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_actor uuid; v_name text;
begin
  if tg_op='INSERT' then
    insert into public.issue_activity(issue_id,kind,to_status,to_department,actor_id,actor_name,created_at)
    values(new.id,'created',new.status,new.responsible_department,new.created_by,new.created_name,new.created_at);
  elsif new.status is distinct from old.status or new.responsible_department is distinct from old.responsible_department then
    v_actor:=auth.uid();
    select p.username into v_name from public.profiles p where p.id=v_actor;
    if new.status is distinct from old.status then
      insert into public.issue_activity(issue_id,kind,from_status,to_status,actor_id,actor_name)
      values(new.id,'status_changed',old.status,new.status,v_actor,v_name);
    end if;
    if new.responsible_department is distinct from old.responsible_department then
      insert into public.issue_activity(issue_id,kind,from_department,to_department,actor_id,actor_name)
      values(new.id,'department_changed',old.responsible_department,new.responsible_department,v_actor,v_name);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.log_issue_activity() from public,anon,authenticated;

-- The authenticated client must use the handoff endpoint, not a direct department update.
revoke update (responsible_department) on public.issues from authenticated,anon;
create function public.handoff_issue(p_issue_id uuid,p_expected_department text,p_expected_status public.issue_status,p_target_department text,p_comment text default '')
returns void language plpgsql security definer set search_path='' as $$
declare v_issue public.issues%rowtype; v_comment text; v_event_id bigint;
begin
  if not public.is_operator() then raise exception 'Nincs operatori jogosultsag' using errcode='42501'; end if;
  if p_target_department is null or p_target_department not in ('application','testbench','electronics') or p_expected_status is null then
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
notify pgrst,'reload schema';
commit;
