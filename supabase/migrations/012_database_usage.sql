-- Apply after 011. Read-only, admin-only database size report.
begin;
create function public.get_testbench_database_usage()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then
    raise exception 'Csak adminisztrator tekintheti meg az adatbazis meretet' using errcode='42501';
  end if;
  return jsonb_build_object(
    'database_bytes',pg_catalog.pg_database_size(pg_catalog.current_database()),
    'measured_at',clock_timestamp(),
    'tables',(select coalesce(jsonb_agg(jsonb_build_object('name',q.name,'bytes',q.bytes) order by q.bytes desc),'[]'::jsonb)
      from (select c.relname as name,pg_catalog.pg_total_relation_size(c.oid) as bytes
            from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
            where n.nspname='public' and c.relname in ('issues','issue_activity','workflow_runs','engine_hour_events','status_events','engine_counters') and c.relkind='r') q)
  );
end;
$$;
revoke all on function public.get_testbench_database_usage() from public,anon,authenticated;
grant execute on function public.get_testbench_database_usage() to authenticated;
commit;
