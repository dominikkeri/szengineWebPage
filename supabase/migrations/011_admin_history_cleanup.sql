-- Apply after 010. Admin-only history export, guarded hard deletion and engine deletion.
begin;
-- Retain historical meter evidence even when its live engine counter is deleted.
alter table public.engine_hour_events add column engine_name text;
update public.engine_hour_events e set engine_name=c.name from public.engine_counters c where c.motor=e.motor;
alter table public.engine_hour_events drop constraint engine_hour_events_motor_fkey;
create function public.snapshot_engine_event_name()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  select name into new.engine_name from public.engine_counters where motor=new.motor;
  return new;
end;
$$;
revoke all on function public.snapshot_engine_event_name() from public,anon,authenticated;
create trigger snapshot_engine_event_name before insert on public.engine_hour_events
for each row execute function public.snapshot_engine_event_name();
create or replace function public.manage_engine(p_action text,p_engine_id text default null,p_name text default '')
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Csak adminisztrator kezelhet motorokat' using errcode='42501'; end if;
  perform 1 from public.bench_state where id=1 for update;
  if exists(select 1 from public.workflow_runs where stage not in ('completed','cancelled')) then raise exception 'Aktiv jaratas kozben nem modosithato'; end if;
  case p_action
  when 'create' then
    if p_name is null or length(btrim(p_name)) not between 1 and 80 then raise exception 'Ervenytelen motornev'; end if;
    insert into public.engine_counters(motor,name) values(gen_random_uuid()::text,btrim(p_name));
  when 'delete' then
    delete from public.engine_counters where motor=p_engine_id;
    if not found then raise exception 'A motor nem talalhato'; end if;
  when 'archive' then
    update public.engine_counters set is_active=false where motor=p_engine_id and is_active;
    if not found then raise exception 'A motor nem talalhato vagy mar archivalt'; end if;
  when 'restore' then
    update public.engine_counters set is_active=true where motor=p_engine_id and not is_active;
    if not found then raise exception 'A motor nem talalhato vagy mar aktiv'; end if;
  else raise exception 'Ismeretlen muvelet';
  end case;
end;
$$;
revoke all on function public.manage_engine(text,text,text) from public,anon,authenticated;
grant execute on function public.manage_engine(text,text,text) to authenticated;

-- One statement snapshot; stable order for a reproducible fingerprint.
-- No emails, passwords, auth records or secrets are exported.
create function public.testbench_history_payload()
returns jsonb language sql stable security definer set search_path='' as $$
select jsonb_build_object(
 'format_version',1,
 'issues',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.issues t),'[]'::jsonb),
 'issue_activity',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.issue_activity t),'[]'::jsonb),
 'workflow_runs',coalesce((select jsonb_agg(to_jsonb(t) order by t.number) from public.workflow_runs t),'[]'::jsonb),
 'engine_hour_events',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.engine_hour_events t),'[]'::jsonb),
 'bench_runs',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.bench_runs t),'[]'::jsonb),
 'checklist_runs',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.checklist_runs t),'[]'::jsonb),
 'checklist_run_items',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.checklist_run_items t),'[]'::jsonb),
 'status_events',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.status_events t),'[]'::jsonb),
 'engine_counters',coalesce((select jsonb_agg(to_jsonb(t) order by t.motor) from public.engine_counters t),'[]'::jsonb),
 'checklist_items',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.checklist_items t),'[]'::jsonb),
 'workflow_templates',coalesce((select jsonb_agg(to_jsonb(t) order by t.kind) from public.workflow_templates t),'[]'::jsonb)
);
$$;
revoke all on function public.testbench_history_payload() from public,anon,authenticated;
create function public.export_testbench_history()
returns jsonb language plpgsql security definer set search_path='' as $$
declare payload jsonb;
begin
  if not public.is_admin() then raise exception 'Csak adminisztrator exportalhat' using errcode='42501'; end if;
  payload:=public.testbench_history_payload();
  return jsonb_build_object('fingerprint',md5(payload::text),'exported_at',clock_timestamp(),'data',payload);
end;
$$;
revoke all on function public.export_testbench_history() from public,anon,authenticated;
grant execute on function public.export_testbench_history() to authenticated;

create function public.purge_testbench_history(p_fingerprint text)
returns void language plpgsql security definer set search_path='' as $$
declare payload jsonb; bench public.bench_status;
begin
  if not public.is_admin() then raise exception 'Csak adminisztrator torolhet' using errcode='42501'; end if;
  -- Serialize against workflow, engine and issue updates; failure rolls back all deletes.
  perform set_config('lock_timeout','5s',true);
  select status into bench from public.bench_state where id=1 for update;
  lock table public.workflow_runs,public.issues,public.issue_activity,public.engine_counters,
    public.engine_hour_events,public.bench_runs,public.checklist_runs,public.checklist_run_items,
    public.status_events,public.checklist_items,public.workflow_templates in share row exclusive mode;
  if bench is null or bench='running'
    or exists(select 1 from public.workflow_runs where stage not in ('completed','cancelled'))
    or exists(select 1 from public.bench_runs where ended_at is null) then
    raise exception 'Aktiv jaratas alatt nem torolheto az elozmeny';
  end if;
  payload:=public.testbench_history_payload();
  if p_fingerprint is null or md5(payload::text) is distinct from p_fingerprint then
    raise exception 'A mentes ota megvaltoztak az adatok. Exportald ujra.';
  end if;
  delete from public.issue_activity;
  delete from public.issues;
  delete from public.engine_hour_events;
  delete from public.workflow_runs;
  delete from public.checklist_run_items;
  delete from public.checklist_runs;
  delete from public.bench_runs;
  delete from public.status_events;
  -- Keep current bench state, counters, users, checklist templates and identity sequences.
end;
$$;
revoke all on function public.purge_testbench_history(text) from public,anon,authenticated;
grant execute on function public.purge_testbench_history(text) to authenticated;
commit;
