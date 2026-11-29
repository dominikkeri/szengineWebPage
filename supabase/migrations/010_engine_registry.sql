-- Apply after 009. Existing OEM/GEN1 totals remain separate legacy engines.
begin;
lock table public.bench_state in access exclusive mode;
alter table public.engine_counters drop constraint engine_counters_motor_check;
alter table public.engine_counters add column name text;
alter table public.engine_counters add column is_active boolean not null default true;
update public.engine_counters set name='Korábbi '||motor||' motor';
alter table public.engine_counters alter column name set not null;
alter table public.engine_counters add constraint engine_name_length check(length(btrim(name)) between 1 and 80);
create unique index engine_active_name_unique on public.engine_counters(lower(name)) where is_active;

-- Stable engine IDs and historical display names are stored inside run setup.
-- Legacy setups resolve their original OEM/GEN1 counter without rewriting history.
create or replace function public.workflow_validate_setup(s jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare responsible text; k text; hours numeric; v_engine public.engine_counters%rowtype;
begin
  if jsonb_typeof(s) is distinct from 'object' then raise exception 'Hianyzo setup'; end if;
  if not coalesce(s->>'motor' in ('OEM','GEN1') and s->>'intake' in ('NA','SK1','NGT') and s->>'exhaust' in ('NA','SK1','NGT') and s->>'muffler' in ('Raceshop','Gabi','RC-1 dob') and s->>'cam' in ('OEM','Állítható','Roulett'),false) then raise exception 'Ervenytelen setup'; end if;
  select * into v_engine from public.engine_counters where motor=coalesce(s->>'engine_id',s->>'motor') and is_active;
  if not found then raise exception 'Valassz aktiv motort'; end if;
  select p.username into responsible from public.profiles p where p.id::text=s->>'responsible_id' and p.is_active;
  if responsible is null then raise exception 'Valassz aktiv jaratasfelelost'; end if;
  foreach k in array array['map','purpose','attendees'] loop
    if jsonb_typeof(s->k) is distinct from 'string' or length(btrim(s->>k)) not between 1 and 1000 then raise exception 'Hianyzo vagy ervenytelen szoveges mezo: %',k; end if;
  end loop;
  if jsonb_typeof(s->'initial_hours') is distinct from 'number' then raise exception 'Hianyzo uzemora'; end if;
  hours=(s->>'initial_hours')::numeric;
  if hours<0 or hours>10000000 then raise exception 'Ervenytelen uzemora'; end if;
  return jsonb_build_object('engine_id',v_engine.motor,'engine_name',v_engine.name,'motor',s->>'motor','intake',s->>'intake','exhaust',s->>'exhaust','muffler',s->>'muffler','cam',s->>'cam','responsible_id',s->>'responsible_id','responsible_name',responsible,'map',btrim(s->>'map'),'purpose',btrim(s->>'purpose'),'attendees',btrim(s->>'attendees'),'initial_hours',hours);
end; $$;
revoke all on function public.workflow_validate_setup(jsonb) from public,authenticated;

create or replace function public.guard_workflow_engine_hours()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_hours numeric;
begin
  if tg_op='INSERT' then
    select hours into strict v_hours from public.engine_counters where motor=coalesce(new.setup->>'engine_id',new.setup->>'motor') and is_active;
    if v_hours is not null and (new.setup->>'initial_hours')::numeric is distinct from v_hours then
      raise exception 'A kezdeti uzemora elter a mentett szamlalotol';
    end if;
  else
    if new.setup is distinct from old.setup then
      select hours into strict v_hours from public.engine_counters where motor=coalesce(new.setup->>'engine_id',new.setup->>'motor') and is_active;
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

create or replace function public.correct_engine_hours(p_motor text,p_expected numeric,p_hours numeric,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare v_old numeric; v_name text; v_actor uuid:=auth.uid(); v_stamp timestamptz;
begin
  if not public.is_admin() then raise exception 'Csak adminisztrator modosithat uzemorat' using errcode='42501'; end if;
  perform 1 from public.bench_state where id=1 for update;
  if exists(select 1 from public.workflow_runs where stage not in ('completed','cancelled')) then raise exception 'Aktiv jaratas kozben nem modosithato'; end if;
  if p_motor is null or p_hours is null or not(p_hours between 0 and 10000000) or p_reason is null or length(btrim(p_reason)) not between 1 and 500 then raise exception 'Ervenytelen uzemora vagy indoklas'; end if;
  select hours into strict v_old from public.engine_counters where motor=p_motor and is_active for update;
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


create or replace function public.workflow_submit_checklist(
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
    v_motor := coalesce(r.setup->>'engine_id',r.setup->>'motor');
    if v_initial is null or p_final_hours is null or not (p_final_hours between v_initial and 10000000) then
      raise exception 'Ervenyes, a kezdeti erteknel nem kisebb zaro uzemora szukseges';
    end if;
    select hours into strict v_previous from public.engine_counters where motor=v_motor and is_active for update;
    update public.workflow_runs set post_items=new_items,stage='completed',final_hours=p_final_hours,closed_at=stamp,closed_name=actor_name where id=r.id;
    update public.engine_counters set hours=p_final_hours,updated_at=stamp,updated_name=actor_name where motor=v_motor;
    insert into public.engine_hour_events(motor,old_hours,new_hours,kind,reason,run_id,actor_id,actor_name,created_at)
    values(v_motor,v_previous,p_final_hours,'shutdown','Leállítási checklist',r.id,actor,actor_name,stamp);
  end if;
end;
$$;
revoke all on function public.workflow_submit_checklist(uuid,text,jsonb,jsonb,jsonb,numeric) from public, anon, authenticated;
grant execute on function public.workflow_submit_checklist(uuid,text,jsonb,jsonb,jsonb,numeric) to authenticated;


create function public.manage_engine(p_action text,p_engine_id text default null,p_name text default '')
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Csak adminisztrator kezelhet motorokat' using errcode='42501'; end if;
  perform 1 from public.bench_state where id=1 for update;
  if exists(select 1 from public.workflow_runs where stage not in ('completed','cancelled')) then raise exception 'Aktiv jaratas kozben nem modosithato'; end if;
  case p_action
  when 'create' then
    if p_name is null or length(btrim(p_name)) not between 1 and 80 then raise exception 'Ervenytelen motornev'; end if;
    insert into public.engine_counters(motor,name) values(gen_random_uuid()::text,btrim(p_name));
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
commit;
