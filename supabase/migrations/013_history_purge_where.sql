-- Apply after 011 (independent of 012). Keep safe DELETE protection enabled.
-- Delete only IDs contained in the verified, locked export snapshot.
begin;
create or replace function public.purge_testbench_history(p_fingerprint text)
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
  delete from public.issue_activity
    where id in (select (e.value->>'id')::bigint
                 from jsonb_array_elements(payload->'issue_activity') as e(value));
  delete from public.issues
    where id in (select (e.value->>'id')::uuid
                 from jsonb_array_elements(payload->'issues') as e(value));
  delete from public.engine_hour_events
    where id in (select (e.value->>'id')::bigint
                 from jsonb_array_elements(payload->'engine_hour_events') as e(value));
  delete from public.workflow_runs
    where id in (select (e.value->>'id')::uuid
                 from jsonb_array_elements(payload->'workflow_runs') as e(value));
  delete from public.checklist_run_items
    where id in (select (e.value->>'id')::uuid
                 from jsonb_array_elements(payload->'checklist_run_items') as e(value));
  delete from public.checklist_runs
    where id in (select (e.value->>'id')::uuid
                 from jsonb_array_elements(payload->'checklist_runs') as e(value));
  delete from public.bench_runs
    where id in (select (e.value->>'id')::uuid
                 from jsonb_array_elements(payload->'bench_runs') as e(value));
  delete from public.status_events
    where id in (select (e.value->>'id')::uuid
                 from jsonb_array_elements(payload->'status_events') as e(value));
  -- Keep current bench state, counters, users, checklist templates and identity sequences.
end;
$$;
revoke all on function public.purge_testbench_history(text) from public,anon,authenticated;
grant execute on function public.purge_testbench_history(text) to authenticated;
commit;
