-- Apply after 008. Separate cumulative meter per motor, no invented legacy readings.
begin;
alter table public.workflow_runs add column final_hours numeric check(final_hours between 0 and 10000000);
create table public.engine_counters (
  motor text primary key check(motor in ('OEM','GEN1')),
  hours numeric check(hours between 0 and 10000000),
  updated_at timestamptz,
  updated_name text
);
insert into public.engine_counters(motor) values ('OEM'),('GEN1');
create table public.engine_hour_events (
  id bigint generated always as identity primary key,
  motor text not null references public.engine_counters(motor),
  old_hours numeric,
  new_hours numeric not null check(new_hours between 0 and 10000000),
  kind text not null check(kind in ('manual','shutdown')),
  reason text not null,
  run_id uuid references public.workflow_runs(id),
  actor_id uuid not null references public.profiles(id),
  actor_name text not null,
  created_at timestamptz not null default now()
);
create unique index engine_hour_events_run_idx on public.engine_hour_events(run_id) where run_id is not null;
alter table public.engine_counters enable row level security;
alter table public.engine_hour_events enable row level security;
revoke all on public.engine_counters,public.engine_hour_events from public,anon,authenticated;
grant select on public.engine_counters,public.engine_hour_events to authenticated;
create policy engine_counters_read on public.engine_counters for select to authenticated using(public.is_member());
create policy engine_hour_events_read on public.engine_hour_events for select to authenticated using(public.is_admin());

-- Existing workflow RPCs lock bench_state before touching workflow_runs.
-- Enforce the persisted baseline on all new/changed setups; forbid legacy close without final hours.
create function public.guard_workflow_engine_hours()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_hours numeric;
begin
  if tg_op='INSERT' then
    select hours into strict v_hours from public.engine_counters where motor=new.setup->>'motor';
    if v_hours is not null and (new.setup->>'initial_hours')::numeric is distinct from v_hours then
      raise exception 'A kezdeti uzemora elter a mentett szamlalotol';
    end if;
  else
    if new.setup is distinct from old.setup then
      select hours into strict v_hours from public.engine_counters where motor=new.setup->>'motor';
      if v_hours is not null and (new.setup->>'initial_hours')::numeric is distinct from v_hours then
        raise exception 'A kezdeti uzemora elter a mentett szamlalotol';
      end if;
    end if;
    if new.stage='completed' and old.stage is distinct from 'completed' then
      if new.final_hours is null or (new.setup->>'initial_hours') is null or new.final_hours<(new.setup->>'initial_hours')::numeric then
        raise exception 'A leallitasi checklisthez zaro uzemora szukseges';
      end if;
    elsif new.final_hours is distinct from old.final_hours then
      raise exception 'A zaro uzemora csak a leallitasi checklist lezárásakor rögzíthető';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_workflow_engine_hours() from public,anon,authenticated;
create trigger guard_workflow_engine_hours before insert or update on public.workflow_runs
for each row execute function public.guard_workflow_engine_hours();

-- Manual corrections require an administrator, reason, and no active run.
create function public.correct_engine_hours(p_motor text,p_expected numeric,p_hours numeric,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare v_old numeric; v_name text; v_actor uuid:=auth.uid(); v_stamp timestamptz;
begin
  if not public.is_admin() then raise exception 'Csak adminisztrator modosithat uzemorat' using errcode='42501'; end if;
  perform 1 from public.bench_state where id=1 for update;
  if exists(select 1 from public.workflow_runs where stage not in ('completed','cancelled')) then raise exception 'Aktiv jaratas kozben nem modosithato'; end if;
  if p_motor is null or p_motor not in ('OEM','GEN1') or p_hours is null or not(p_hours between 0 and 10000000) or p_reason is null or length(btrim(p_reason)) not between 1 and 500 then raise exception 'Ervenytelen uzemora vagy indoklas'; end if;
  select hours into strict v_old from public.engine_counters where motor=p_motor for update;
  if v_old is distinct from p_expected then raise exception 'A szamlalo idokozben megvaltozott'; end if;
  select username into strict v_name from public.profiles where id=v_actor;
  v_stamp:=clock_timestamp();
  update public.engine_counters set hours=p_hours,updated_at=v_stamp,updated_name=v_name where motor=p_motor;
  insert into public.engine_hour_events(motor,old_hours,new_hours,kind,reason,actor_id,actor_name,created_at)
  values(p_motor,v_old,p_hours,'manual',btrim(p_reason),v_actor,v_name,v_stamp);
end;
$$;
revoke all on function public.correct_engine_hours(text,numeric,numeric,text) from public,anon,authenticated;
grant execute on function public.correct_engine_hours(text,numeric,numeric,text) to authenticated;

-- Replace the previous 5-argument endpoint; the new endpoint requires hours at shutdown.
drop function public.workflow_submit_checklist(uuid,text,jsonb,jsonb,jsonb);
create function public.workflow_submit_checklist(
  p_run_id uuid, p_stage text, p_expected_items jsonb, p_expected_setup jsonb, p_resolutions jsonb, p_final_hours numeric default null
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
  v_initial numeric;
  v_motor text;
  v_previous numeric;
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
    v_initial := (r.setup->>'initial_hours')::numeric;
    v_motor := r.setup->>'motor';
    if v_initial is null or p_final_hours is null or not (p_final_hours between v_initial and 10000000) then
      raise exception 'Ervenyes, a kezdeti erteknel nem kisebb zaro uzemora szukseges';
    end if;
    select hours into strict v_previous from public.engine_counters where motor=v_motor for update;
    update public.workflow_runs set post_items=new_items,stage='completed',final_hours=p_final_hours,closed_at=stamp,closed_name=actor_name where id=r.id;
    update public.engine_counters set hours=p_final_hours,updated_at=stamp,updated_name=actor_name where motor=v_motor;
    insert into public.engine_hour_events(motor,old_hours,new_hours,kind,reason,run_id,actor_id,actor_name,created_at)
    values(v_motor,v_previous,p_final_hours,'shutdown','Leállítási checklist',r.id,actor,actor_name,stamp);
  end if;
end;
$$;
revoke all on function public.workflow_submit_checklist(uuid,text,jsonb,jsonb,jsonb,numeric) from public, anon, authenticated;
grant execute on function public.workflow_submit_checklist(uuid,text,jsonb,jsonb,jsonb,numeric) to authenticated;

alter publication supabase_realtime add table public.engine_counters;
commit;
