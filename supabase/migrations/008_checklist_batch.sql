-- Apply after 007. One atomic request saves and closes an entire checklist.
begin;
create function public.workflow_submit_checklist(
  p_run_id uuid, p_stage text, p_expected_items jsonb, p_expected_setup jsonb, p_resolutions jsonb
) returns void language plpgsql security definer set search_path='' as $$
declare
  r public.workflow_runs%rowtype;
  actor uuid := auth.uid();
  actor_name text;
  bench public.bench_status;
  stamp timestamptz;
  items jsonb;
  new_items jsonb;
  new_setup jsonb;
begin
  if not public.is_operator() then raise exception 'Nincs operatori jogosultsag' using errcode='42501'; end if;
  -- Same lock order as workflow_action and manual bench state operations.
  select status into bench from public.bench_state where id=1 for update;
  select * into r from public.workflow_runs where stage not in ('completed','cancelled') for update;
  if r.id is null or r.id is distinct from p_run_id or p_stage is null or p_stage not in ('preparing','shutdown') or r.stage is distinct from p_stage then
    raise exception 'A jaratas vagy checklist idokozben megvaltozott';
  end if;
  if p_stage='preparing' and bench<>'idle' then raise exception 'A fekpad nem all'; end if;
  items := case when p_stage='preparing' then r.pre_items else r.post_items end;
  if items is distinct from p_expected_items or r.setup is distinct from p_expected_setup then
    raise exception 'A checklist vagy setup idokozben megvaltozott. Toltsd ujra.';
  end if;
  if jsonb_typeof(p_resolutions) is distinct from 'array' then raise exception 'Ervenytelen checklist csomag'; end if;
  if jsonb_array_length(items)=0 or jsonb_array_length(p_resolutions)<>jsonb_array_length(items) then
    raise exception 'Minden pontrol nyilatkozni kell';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_resolutions) a(v)
    where jsonb_typeof(v) is distinct from 'object'
      or jsonb_typeof(v->'id') is distinct from 'string'
      or coalesce(v->>'outcome','') not in ('checked','skipped')
      or not exists(select 1 from jsonb_array_elements(items) b(x) where x->>'id'=v->>'id')
  ) or (select count(distinct v->>'id') from jsonb_array_elements(p_resolutions) a(v))<>jsonb_array_length(items) then
    raise exception 'Ervenytelen vagy ismetlodo ellenorzesi pont';
  end if;
  stamp := clock_timestamp();
  select username into strict actor_name from public.profiles where id=actor;
  -- Preserve existing evidence for unchanged points. New/changed points use
  -- the authenticated submitter and server-side submission timestamp.
  select jsonb_agg(
    case when ((x->>'checked_at' is not null) <> (x->>'skipped_at' is not null)) and
      ((v->>'outcome'='checked' and x->>'checked_at' is not null) or (v->>'outcome'='skipped' and x->>'skipped_at' is not null))
      then x
      else x || jsonb_build_object(
        'checked_at',case when v->>'outcome'='checked' then stamp else null end,
        'checked_by',case when v->>'outcome'='checked' then actor else null end,
        'checked_name',case when v->>'outcome'='checked' then actor_name else null end,
        'skipped_at',case when v->>'outcome'='skipped' then stamp else null end,
        'skipped_by',case when v->>'outcome'='skipped' then actor else null end,
        'skipped_name',case when v->>'outcome'='skipped' then actor_name else null end)
      end order by ord)
    into new_items
    from jsonb_array_elements(items) with ordinality a(x,ord)
    join jsonb_array_elements(p_resolutions) b(v) on x->>'id'=v->>'id';
  if not public.workflow_all_resolved(new_items) then raise exception 'Minden pontrol nyilatkozni kell'; end if;
  if p_stage='preparing' then
    new_setup := public.workflow_validate_setup(r.setup);
    update public.workflow_runs set pre_items=new_items,setup=new_setup,stage='ready',pre_completed_at=stamp,pre_completed_name=actor_name where id=r.id;
  else
    update public.workflow_runs set post_items=new_items,stage='completed',closed_at=stamp,closed_name=actor_name where id=r.id;
  end if;
end;
$$;
revoke all on function public.workflow_submit_checklist(uuid,text,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.workflow_submit_checklist(uuid,text,jsonb,jsonb,jsonb) to authenticated;
commit;
