-- Run after 016, preferably with no active run. Existing history is preserved.
begin;
alter table public.workflow_runs drop constraint workflow_runs_stage_check;
alter table public.workflow_runs add constraint workflow_runs_stage_check
 check(stage in ('preparing','ready','running','paused','shutdown','completed','cancelled'));
alter table public.workflow_runs add column pauses jsonb not null default '[]'::jsonb
 check(jsonb_typeof(pauses)='array');
alter table public.issues add column workflow_pause_id uuid;
alter table public.issues add constraint issue_pause_requires_run check(workflow_pause_id is null or workflow_run_id is not null);
grant insert (workflow_pause_id) on public.issues to authenticated;
alter policy issues_insert on public.issues with check (
 public.is_operator() and created_by=(select auth.uid()) and (
  (workflow_run_id is null and workflow_pause_id is null)
  or exists(select 1 from public.workflow_runs r where r.id=issues.workflow_run_id and (
    (issues.workflow_pause_id is null and r.stop_fault)
    or (issues.workflow_pause_id is not null and exists(
     select 1 from jsonb_array_elements(r.pauses) p(x) where x->>'id'=issues.workflow_pause_id::text
    ))
  ))
 )
);
-- Keep all existing actions (including current engine/checklist validation).
alter function public.workflow_action(text,uuid,jsonb) rename to workflow_action_before_pause;
revoke all on function public.workflow_action_before_pause(text,uuid,jsonb) from public,anon,authenticated;
create function public.workflow_action(p_action text,p_run_id uuid default null,p_data jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare r public.workflow_runs%rowtype; bench public.bench_status;
 actor uuid:=auth.uid(); actor_name text; stamp timestamptz; v_pause jsonb; v_pauses jsonb;
begin
 if not public.is_operator() then raise exception 'Nincs operatori jogosultsag';end if;
 select status into bench from public.bench_state where id=1 for update;
 select * into r from public.workflow_runs where stage not in ('completed','cancelled') for update;
 if p_action not in ('pause','resume') and not (p_action='stop' and coalesce(r.stage='paused',false)) then
   if r.stage='paused' then raise exception 'A jaratas szunetel';end if;
   if p_action='stop' and p_data->>'pause_id' is not null then raise exception 'A szunet mar veget ert';end if;
   perform public.workflow_action_before_pause(p_action,p_run_id,p_data);
   return;
 end if;
 if r.id is null or r.id is distinct from p_run_id then raise exception 'A jaratas nem aktiv';end if;
 select username into strict actor_name from public.profiles where id=actor;
 stamp:=clock_timestamp();
 if p_action='pause' then
   if r.stage<>'running' or bench<>'running' or exists(select 1 from jsonb_array_elements(r.pauses) p(x) where x->>'ended_at' is null) then
     raise exception 'Nincs szuneteltetheto jaratas';
   end if;
   perform public.workflow_internal_set_status('fault','Járatás #'||r.number||' – hiba miatti szünet');
   update public.workflow_runs set stage='paused',pauses=r.pauses||jsonb_build_array(jsonb_build_object(
     'id',gen_random_uuid(),'started_at',stamp,'started_by',actor,'started_name',actor_name,
     'ended_at',null,'ended_by',null,'ended_name',null,'outcome',null)) where id=r.id;
 else
   if r.stage<>'paused' or bench<>'fault' then raise exception 'A jaratas nem szunetel';end if;
   select x into strict v_pause from jsonb_array_elements(r.pauses) p(x) where x->>'ended_at' is null;
   if v_pause->>'id' is distinct from p_data->>'pause_id' then raise exception 'A szunet idokozben megvaltozott';end if;
   if p_action='resume' and (p_data->'restart_confirmed' is distinct from 'true'::jsonb or not public.workflow_all_resolved(r.pre_items)) then
     raise exception 'Az ujrainditas nincs megerositve';
   end if;
   select jsonb_agg(case when x->>'id'=v_pause->>'id' then x||jsonb_build_object(
      'ended_at',stamp,'ended_by',actor,'ended_name',actor_name,'outcome',case when p_action='resume' then 'resumed' else 'stopped' end)
      else x end order by ord) into v_pauses from jsonb_array_elements(r.pauses) with ordinality p(x,ord);
   if p_action='resume' then
     perform public.workflow_internal_set_status('running','Járatás #'||r.number||' – folytatva');
     update public.workflow_runs set stage='running',pauses=v_pauses where id=r.id;
   else
     perform public.workflow_internal_set_status('fault','Járatás #'||r.number||' leállítva – checklist szükséges');
     update public.workflow_runs set stage='shutdown',pauses=v_pauses,stopped_at=stamp,stopped_name=actor_name,stop_fault=true where id=r.id;
   end if;
 end if;
end;
$$;
revoke all on function public.workflow_action(text,uuid,jsonb) from public,anon;
grant execute on function public.workflow_action(text,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
