-- Apply after 017. Retain all previously recorded precision and history.
begin;
create table public.motor_log (
 id uuid primary key default gen_random_uuid(),
 motor text not null,
 engine_name text not null,
 hours numeric not null check(hours between 0 and 10000000),
 kind text not null check(kind in ('modification','maintenance','replacement','fault','overhaul','inspection','other','manual_hours','run_hours')),
 description text not null check(length(btrim(description)) between 1 and 4000),
 actor_id uuid not null,
 actor_name text not null,
 created_at timestamptz not null default now(),
 source_event_id bigint unique,
 old_hours numeric,
 run_id uuid
);
-- Independent lifetime record: intentionally no FK to deletable engine, run or hour event.
create index motor_log_motor_idx on public.motor_log(motor,hours desc,created_at desc);
alter table public.motor_log enable row level security;
revoke all on public.motor_log from public,anon,authenticated;
grant select on public.motor_log to authenticated;
create policy motor_log_read on public.motor_log for select to authenticated using(public.is_member());

create function public.add_motor_log(p_motor text,p_hours numeric,p_kind text,p_description text)
returns void language plpgsql security definer set search_path='' as $$
declare v_engine public.engine_counters%rowtype; v_actor uuid:=auth.uid(); v_name text;
begin
 if not public.is_operator() then raise exception 'Nincs operatori jogosultsag' using errcode='42501';end if;
 -- Shared lock order with corrections, engine registry and history purge.
 perform 1 from public.bench_state where id=1 for update;
 if p_hours is null or not(p_hours between 0 and 10000000) or p_hours<>round(p_hours,1)
  or p_kind is null or p_kind not in ('modification','maintenance','replacement','fault','overhaul','inspection','other')
  or p_description is null or length(btrim(p_description)) not between 1 and 4000 then
   raise exception 'Ervenytelen motorlog adat (0,1 ora pontossag szukseges)';
 end if;
 select * into v_engine from public.engine_counters where motor=p_motor and is_active for update;
 if not found then raise exception 'A motor nem talalhato vagy archivalt';end if;
 select username into strict v_name from public.profiles where id=v_actor;
 insert into public.motor_log(motor,engine_name,hours,kind,description,actor_id,actor_name)
 values(v_engine.motor,v_engine.name,p_hours,p_kind,btrim(p_description),v_actor,v_name);
end;
$$;
revoke all on function public.add_motor_log(text,numeric,text,text) from public,anon,authenticated;
grant execute on function public.add_motor_log(text,numeric,text,text) to authenticated;

-- Copy historical meter readings once; subsequent manual corrections and closures
-- automatically append lifetime records. No counter change from a manual log entry.
create function public.log_motor_hours_event()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.motor_log(motor,engine_name,hours,kind,description,actor_id,actor_name,created_at,source_event_id,old_hours,run_id)
 values(new.motor,coalesce(new.engine_name,new.motor),new.new_hours,case when new.kind='manual' then 'manual_hours' else 'run_hours' end,
 coalesce(nullif(btrim(new.reason),''),'Üzemóra rögzítése'),new.actor_id,new.actor_name,new.created_at,new.id,new.old_hours,new.run_id)
 on conflict(source_event_id) do nothing;
 return new;
end;
$$;
revoke all on function public.log_motor_hours_event() from public,anon,authenticated;
lock table public.engine_hour_events in share row exclusive mode;
insert into public.motor_log(motor,engine_name,hours,kind,description,actor_id,actor_name,created_at,source_event_id,old_hours,run_id)
 select motor,coalesce(engine_name,motor),new_hours,case when kind='manual' then 'manual_hours' else 'run_hours' end,
 coalesce(nullif(btrim(reason),''),'Üzemóra rögzítése'),actor_id,actor_name,created_at,id,old_hours,run_id from public.engine_hour_events
 on conflict(source_event_id) do nothing;
create trigger log_motor_hours_event after insert on public.engine_hour_events for each row execute function public.log_motor_hours_event();

create or replace function public.correct_engine_hours(p_motor text,p_expected numeric,p_hours numeric,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare v_old numeric; v_name text; v_actor uuid:=auth.uid(); v_stamp timestamptz; r public.workflow_runs%rowtype;
begin
  if not public.is_admin() then raise exception 'Csak adminisztrator modosithat uzemorat' using errcode='42501'; end if;
  perform 1 from public.bench_state where id=1 for update;
  select * into r from public.workflow_runs where stage not in ('completed','cancelled') for update;
  if r.id is not null and coalesce(r.setup->>'engine_id',r.setup->>'motor')=p_motor and r.stage<>'preparing' then raise exception 'A motor aktiv jaratasa miatt a szamlalo nem modosithato'; end if;
  if p_motor is null or p_hours is null or not(p_hours between 0 and 10000000) or p_hours<>round(p_hours,1) or p_reason is null or length(btrim(p_reason)) not between 1 and 500 then raise exception 'Ervenytelen uzemora vagy indoklas'; end if;
  select hours into strict v_old from public.engine_counters where motor=p_motor and is_active for update;
  if v_old is distinct from p_expected then raise exception 'A szamlalo idokozben megvaltozott'; end if;
  select username into strict v_name from public.profiles where id=v_actor;
  v_stamp:=clock_timestamp();
  update public.engine_counters set hours=p_hours,updated_at=v_stamp,updated_name=v_name where motor=p_motor;
  if r.id is not null and r.stage='preparing' and coalesce(r.setup->>'engine_id',r.setup->>'motor')=p_motor then
    update public.workflow_runs set setup=jsonb_set(r.setup,'{initial_hours}',to_jsonb(p_hours)) where id=r.id;
  end if;
  insert into public.engine_hour_events(motor,old_hours,new_hours,kind,reason,actor_id,actor_name,created_at)
  values(p_motor,v_old,p_hours,'manual',btrim(p_reason),v_actor,v_name,v_stamp);
end;
$$;
revoke all on function public.correct_engine_hours(text,numeric,numeric,text) from public,anon,authenticated;
grant execute on function public.correct_engine_hours(text,numeric,numeric,text) to authenticated;

-- New meter readings use tenths. A previously saved baseline with greater precision
-- remains valid verbatim; historical values are never rounded in the database.
create function public.guard_new_hours_precision()
returns trigger language plpgsql security definer set search_path='' as $$
declare v numeric; known numeric;
begin
 if tg_op='INSERT' then
   v:=(new.setup->>'initial_hours')::numeric;
 elsif new.setup->>'initial_hours' is distinct from old.setup->>'initial_hours' then
   v:=(new.setup->>'initial_hours')::numeric;
 end if;
 if v is not null and v<>round(v,1) then
   select hours into known from public.engine_counters where motor=coalesce(new.setup->>'engine_id',new.setup->>'motor');
   if v is distinct from known then raise exception 'A kezdeti uzemora 0,1 ora pontossagu legyen';end if;
 end if;
 if tg_op='INSERT' then
   if new.final_hours is not null and new.final_hours<>round(new.final_hours,1) then raise exception 'A zaro uzemora 0,1 ora pontossagu legyen';end if;
 elsif new.final_hours is distinct from old.final_hours and new.final_hours<>round(new.final_hours,1) then
   raise exception 'A zaro uzemora 0,1 ora pontossagu legyen';
 end if;
 return new;
end;
$$;
revoke all on function public.guard_new_hours_precision() from public,anon,authenticated;
create trigger guard_new_hours_precision before insert or update on public.workflow_runs for each row execute function public.guard_new_hours_precision();

create or replace function public.testbench_history_payload()
returns jsonb language sql stable security definer set search_path='' as $$
select jsonb_build_object(
 'format_version',1,
 'motor_log',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.motor_log t),'[]'::jsonb),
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

-- Motor log is included in backup and fingerprint, deliberately retained by history purge.
alter publication supabase_realtime add table public.motor_log;
notify pgrst,'reload schema';
commit;
