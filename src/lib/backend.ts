import { DemoWorkflow, type RunAction, type ActionData } from './workflowDemo';
import type { Run, WorkflowTemplate, DirectoryMember, TemplatePoint, ChecklistDraft, ChecklistStage, EngineCounter, EngineMotor, MotorLogEntry, MotorLogKind } from './workflowTypes';
import { demoMode, supabase } from './supabase';
import type { BenchState, BenchStatus, ChecklistKind, Department, Issue, IssueActivity, IssueStatus, Profile, Role, Snapshot, StatusEvent } from './types';
import { isDepartment } from './types';
import { makeProgressEvents, makeHandoffEvents } from './issueProgress';
import type { ArchiveExport, HistoryArchive } from './historyArchive';
import type { DatabaseUsage } from './databaseUsage';

const now = () => new Date().toISOString();
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600000).toISOString();
const id = () => globalThis.crypto?.randomUUID?.() ?? `demo-${Date.now()}-${Math.random()}`;
const profiles: Profile[] = [
  { id: 'demo-admin', username: 'dominik', email: 'dominik@demo.local', role: 'admin', department: null, is_active: true, created_at: hoursAgo(600) },
  { id: 'demo-operator', username: 'operator', email: 'operator@demo.local', role: 'operator', department: 'testbench', is_active: true, created_at: hoursAgo(500) },
  { id: 'demo-viewer', username: 'megfigyelo', email: 'viewer@demo.local', role: 'viewer', department: 'electronics', is_active: true, created_at: hoursAgo(200) },
];
let demoUser: Profile | null = null;
let demoPasswords: Record<string, string> = { dominik: 'Demo12345!', operator: 'Demo12345!', megfigyelo: 'Demo12345!' };
const workflow = new DemoWorkflow();
let demo: Snapshot = {
  state: { id: 1, status: 'idle', note: 'A fékpad készen áll a következő mérés előkészítésére.', last_run_at: hoursAgo(3.47), updated_at: hoursAgo(3.47), updated_by: 'demo-operator' },
  issues: [
    { id: 'issue-1', responsible_department: 'electronics', title: 'Turbófordulatszám-jel ingadozása', description: 'A szenzorjel ellenőrzése a következő mérés előtt szükséges.', priority: 'high', status: 'in_progress', estimated_fix_at: new Date(Date.now() + 86400000).toISOString(), created_by: 'demo-operator', created_name: 'operator', created_at: hoursAgo(22), updated_at: hoursAgo(8) },
    { id: 'issue-2', responsible_department: null, title: 'Hűtőfolyadék-hőmérséklet csatorna', description: 'A jeladó csatlakozásának ellenőrzése.', priority: 'medium', status: 'active', estimated_fix_at: null, created_by: 'demo-admin', created_name: 'dominik', created_at: hoursAgo(7), updated_at: hoursAgo(7) },
    { id: 'issue-3', responsible_department: 'testbench', title: 'Fékpadi fordulatszám-jel ellenőrzése', description: 'Kábel rögzítve, jel ellenőrizve.', priority: 'low', status: 'done', estimated_fix_at: null, created_by: 'demo-operator', created_name: 'operator', created_at: hoursAgo(96), updated_at: hoursAgo(55) },
  ],
  issueActivity: [],
  events: [
    { id: 'event-1', from_status: 'running', to_status: 'idle', note: 'Mérés befejezve.', changed_at: hoursAgo(3.47), changed_by: 'demo-operator' },
    { id: 'event-2', from_status: 'idle', to_status: 'running', note: 'Fordulatszám-lépcsős mérés.', changed_at: hoursAgo(4.1), changed_by: 'demo-operator' },
  ],
  members: profiles, workflowRuns: workflow.runs, workflowTemplates: workflow.templates, engineCounters: workflow.engineCounters, motorLog: workflow.motorLog, directory: [],
};
let activitySequence = 0;
const nextActivityId = () => ++activitySequence;
function demoCreated(issue: Issue): IssueActivity {
  return { id: nextActivityId(), issue_id: issue.id, kind: 'created', to_department: issue.responsible_department, from_status: null, to_status: 'active', body: '', actor_id: issue.created_by, actor_name: issue.created_name ?? null, created_at: issue.created_at };
}
for (const issue of demo.issues) {
  demo.issueActivity.push(demoCreated(issue));
  if (issue.status !== 'active') demo.issueActivity.push({ id: nextActivityId(), issue_id: issue.id, kind: 'baseline', from_status: null, to_status: issue.status, body: '', actor_id: null, actor_name: null, created_at: issue.updated_at });
}
const changeListeners = new Set<() => void>();
const emit = () => changeListeners.forEach(fn => fn());
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const err = (error: unknown): never => { throw error instanceof Error ? error : new Error(String(error)); };

function demoStatus(status:BenchStatus,note:string,profile:Profile) {
      const old = demo.state.status;
      if (old !== status) {
        demo.events.unshift({ id: id(), from_status: old, to_status: status, note, changed_at: now(), changed_by: profile.id });
      }
      demo.state = { ...demo.state, status, note, updated_at: now(), updated_by: profile.id,
        last_run_at: old === 'running' && status !== 'running' ? now() : demo.state.last_run_at };
}
export const backend = {
  demoMode,
  async currentUser(): Promise<Profile | null> {
    if (demoMode) return demoUser ? copy(demoUser) : null;
    const { data: { user }, error } = await supabase!.auth.getUser();
    if (error || !user) return null;
    const { data: profile, error: profileError } = await supabase!.from('profiles').select('*').eq('id', user.id).single();
    if (profileError || !profile?.is_active) return null;
    return profile as Profile;
  },
  async login(username: string, password: string): Promise<Profile> {
    if (demoMode) {
      const p = profiles.find(x => x.username === username.trim().toLowerCase() && x.is_active);
      if (!p || demoPasswords[p.username] !== password) return err('Hibás felhasználónév vagy jelszó.');
      demoUser = p;
      return copy(p);
    }
    const { data, error } = await supabase!.functions.invoke('username-login', { body: { username: username.toLowerCase().trim(), password } });
    if (error || !data?.access_token || !data?.refresh_token) {
      return err(data?.error ?? (error?.message || 'Sikertelen bejelentkezés. Ellenőrizd az Edge Function telepítését.'));
    }
    const { error: sessionError } = await supabase!.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
    if (sessionError) return err(sessionError);
    const p = await this.currentUser();
    if (!p) return err('Nem sikerült betölteni a felhasználó adatait.');
    return p;
  },
  async logout() {
    if (demoMode) { demoUser = null; return; }
    const { error } = await supabase!.auth.signOut();
    if (error) err(error);
  },
  async load(profile: Profile): Promise<Snapshot> {
    if (demoMode) return copy({ ...demo, currentDepartment: demoUser?.department ?? null, workflowRuns: workflow.runs, workflowTemplates: workflow.templates, engineCounters: workflow.engineCounters, motorLog: workflow.motorLog, directory: profiles.filter(x=>x.is_active).map(x=>({id:x.id,username:x.username})), members: profile.role === 'admin' ? profiles : [] });
    const q = [
      supabase!.from('bench_state').select('*').eq('id', 1).single(),
      supabase!.from('status_events').select('*').order('changed_at', { ascending: false }).limit(10),
      profile.role === 'admin' ? supabase!.from('profiles').select('*').order('created_at') : Promise.resolve({ data: [], error: null }),
    ] as const;
    const [state, events, members] = await Promise.all(q);
    const [wt, dir, own, counters] = await Promise.all([supabase!.from('workflow_templates').select('*'),supabase!.rpc('workflow_member_directory'),supabase!.from('profiles').select('department').eq('id',profile.id).single(),supabase!.from('engine_counters').select('*').order('name')]);
    if(counters.error)err(counters.error.message);
    if(own.error) err(own.error.message);
    const issues:Issue[]=[];
    for(let offset=0;;offset+=100){ const page=await supabase!.from('issues').select('*').order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+99); if(page.error) err(page.error.message); const rows=page.data as Issue[]; issues.push(...rows); if(rows.length<100)break; }
    const issueActivity:IssueActivity[]=[];
    for(let offset=0;;offset+=100){ const page=await supabase!.from('issue_activity').select('*').order('id',{ascending:true}).range(offset,offset+99); if(page.error) err(page.error.message); const rows=page.data as IssueActivity[]; issueActivity.push(...rows); if(rows.length<100)break; }
    if(wt.error) err(wt.error.message); if(dir.error) err(dir.error.message);
    const motorLog:MotorLogEntry[]=[];
    for(let offset=0;;offset+=100){const page=await supabase!.from('motor_log').select('*').order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+99);if(page.error)err(page.error.message);const rows=page.data as MotorLogEntry[];motorLog.push(...rows);if(rows.length<100)break;}
    const workflowRuns:Run[]=[];
    for(let offset=0;;offset+=100){ const page=await supabase!.from('workflow_runs').select('*').order('number',{ascending:false}).range(offset,offset+99); if(page.error) err(page.error.message); const rows=page.data as Run[]; workflowRuns.push(...rows); if(rows.length<100)break; }
    for (const result of [state, events, members]) if (result.error) err(result.error.message);
    return {
      state: state.data as BenchState, issues, issueActivity, currentDepartment: own.data?.department as Department | null,
      events: events.data as StatusEvent[], members: members.data as Profile[],
      workflowRuns, motorLog, engineCounters: counters.data as EngineCounter[], workflowTemplates: wt.data as WorkflowTemplate[], directory: dir.data as DirectoryMember[],
    };
  },
  subscribe(listener: () => void): () => void {
    if (demoMode) { changeListeners.add(listener); return () => { changeListeners.delete(listener); }; }
    const channel = supabase!.channel(`testbench-live-${Date.now()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bench_state' }, listener)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workflow_runs' }, listener)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'engine_counters' }, listener)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'motor_log' }, listener)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workflow_templates' }, listener)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'issues' }, listener)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'issue_activity' }, listener)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'status_events' }, listener)
      .subscribe();
    return () => { void supabase!.removeChannel(channel); };
  },
  async setStatus(status: BenchStatus, note: string, profile: Profile) {
    if (demoMode) {
      if (!demoUser || !demoUser.is_active || demoUser.role === 'viewer' || workflow.active() || status === 'running') return err('Járatás közben a Checklist oldalon módosítsd az állapotot.');
      demoStatus(status,note,profile);
      emit(); return;
    }
    const { error } = await supabase!.rpc('set_bench_status', { new_status: status, new_note: note });
    if (error) err(error.message);
  },
  async addIssue(input: Pick<Issue, 'title' | 'description' | 'priority' | 'estimated_fix_at' | 'workflow_run_id' | 'workflow_pause_id'> & { responsible_department: Department }, profile: Profile) {
    if (!isDepartment(input.responsible_department)) return err('Válassz felelős részleget.');
    if (demoMode) {
      if (!demoUser || !demoUser.is_active || demoUser.role === 'viewer' || demoUser.id !== profile.id) return err('Nincs operátori jogosultság.');
      if (input.workflow_pause_id ? !workflow.runs.some(r=>r.id===input.workflow_run_id && (r.pauses??[]).some(p=>p.id===input.workflow_pause_id)) : input.workflow_run_id && !workflow.runs.some(r=>r.id===input.workflow_run_id && r.stop_fault)) return err('A kapcsolódó szünet vagy hiba miatti leállítás nem található.');
      const issue: Issue = { id: id(), ...input, status: 'active', created_by: demoUser.id, created_name: demoUser.username, created_at: now(), updated_at: now() };
      demo.issues.unshift(issue); demo.issueActivity.push(demoCreated(issue));
      emit(); return;
    }
    const { error } = await supabase!.from('issues').insert(input);
    if (error) err(error.message);
  },
  async updateIssue(issueId: string, patch: Partial<Pick<Issue, 'estimated_fix_at'>>) {
    if (demoMode) {
      if (!demoUser?.is_active || demoUser.role === 'viewer') return err('Nincs operátori jogosultság.');
      if (!demo.issues.some(x => x.id === issueId && !x.deleted_at)) return err('A hibajegy nem található vagy törölt.');
      demo.issues = demo.issues.map(x => x.id === issueId ? { ...x, ...patch, updated_at: now() } : x);
      emit(); return;
    }
    const { error } = await supabase!.from('issues').update(patch).eq('id', issueId);
    if (error) err(error.message);
  },
  async handoffIssue(issueId:string,expectedDepartment:Department|null,expectedStatus:IssueStatus,target:Department,comment:string) {
    if(!isDepartment(target))return err('Érvénytelen részleg.');
    if(demoMode){
      if(!demoUser)return err('Nincs belépés.');
      const issue=demo.issues.find(i=>i.id===issueId);
      if(!issue)return err('A hibajegy nem található.');
      const stamp=now();
      const events=makeHandoffEvents(issue,demoUser,expectedDepartment,expectedStatus,target,comment,stamp,nextActivityId);
      issue.responsible_department=target;issue.status='in_progress';issue.updated_at=stamp;
      demo.issueActivity.push(...events);emit();return;
    }
    const {error}=await supabase!.rpc('handoff_issue',{p_issue_id:issueId,p_expected_department:expectedDepartment,p_expected_status:expectedStatus,p_target_department:target,p_comment:comment});
    if(error)err(error.message);
  },
  async updateIssueProgress(issueId: string, expected: IssueStatus, next: IssueStatus, comment: string) {
    if (demoMode) {
      if (!demoUser) return err('Nincs belépés.');
      const issue = demo.issues.find(i => i.id === issueId);
      if (!issue) return err('A hibajegy nem található.');
      const stamp = now();
      const activity = makeProgressEvents(issue, demoUser, expected, next, comment, stamp, nextActivityId);
      issue.status = next; issue.updated_at = stamp;
      demo.issueActivity.push(...activity);
      emit(); return;
    }
    const { error } = await supabase!.rpc('update_issue_progress', { p_issue_id: issueId, p_expected_status: expected, p_status: next, p_comment: comment });
    if (error) err(error.message);
  },
  async deleteIssue(issueId: string) {
    if (demoMode) {
      if (!demoUser?.is_active || demoUser.role !== 'admin') return err('Csak adminisztrátornak engedélyezett.');
      const issue = demo.issues.find(x => x.id === issueId);
      if (!issue || issue.deleted_at) return err('A hibajegy nem található vagy már törölt.');
      issue.deleted_at = now(); issue.deleted_by = demoUser.id; issue.updated_at = issue.deleted_at;
      emit(); return;
    }
    const { error } = await supabase!.rpc('soft_delete_issue', { p_issue_id: issueId });
    if (error) err(error.message);
  },
  async submitChecklist(runId:string, stage:ChecklistStage, draft:ChecklistDraft, finalHours:number|null=null) {
    if (demoMode) { if(!demoUser) return err('Nincs belépés.'); workflow.submitChecklist(demoUser,profiles,demo.state.status,runId,stage,draft,finalHours); emit(); return; }
    const {error}=await supabase!.rpc('workflow_submit_checklist',{p_run_id:runId,p_stage:stage,p_expected_items:draft.expectedItems,p_expected_setup:draft.expectedSetup,p_resolutions:draft.resolutions,p_final_hours:finalHours});
    if(error) err(error.message);
  },
  async databaseUsage():Promise<DatabaseUsage|null> {
    if(demoMode){
      if(!demoUser?.is_active||demoUser.role!=='admin')return err('Nincs admin jogosultság.');
      return null;
    }
    const {data,error}=await supabase!.rpc('get_testbench_database_usage');
    if(error)err(error.message);
    return data as DatabaseUsage;
  },
  async exportHistory():Promise<ArchiveExport> {
    if(demoMode){
      if(!demoUser?.is_active||demoUser.role!=='admin')return err('Nincs admin jogosultság.');
      const data:HistoryArchive=copy({format_version:1,issues:demo.issues,issue_activity:demo.issueActivity,workflow_runs:workflow.runs,engine_hour_events:[],motor_log:workflow.motorLog,bench_runs:[],checklist_runs:[],checklist_run_items:[],status_events:demo.events,engine_counters:workflow.engineCounters,checklist_items:[],workflow_templates:workflow.templates});
      return {data,fingerprint:JSON.stringify(data),exported_at:now()};
    }
    const {data,error}=await supabase!.rpc('export_testbench_history');
    if(error)err(error.message);
    return data as ArchiveExport;
  },
  async purgeHistory(fingerprint:string):Promise<void> {
    if(demoMode){
      if(!demoUser?.is_active||demoUser.role!=='admin')return err('Nincs admin jogosultság.');
      if(workflow.active()||demo.state.status==='running')return err('Aktív járatás alatt nem törölhető.');
      const current=await backend.exportHistory();
      if(current.fingerprint!==fingerprint)return err('A mentés óta módosultak az adatok. Töltsd le újra.');
      demo.issues.splice(0);demo.issueActivity.splice(0);workflow.runs.splice(0);demo.events.splice(0);emit();return;
    }
    const {error}=await supabase!.rpc('purge_testbench_history',{p_fingerprint:fingerprint});
    if(error)err(error.message);
  },
  async manageEngine(action:'create'|'archive'|'restore'|'delete',engineId:string|null,name='') {
    if(demoMode){if(!demoUser)return err('Nincs belépés.');workflow.manageEngine(demoUser,action,engineId,name);emit();return;}
    const {error}=await supabase!.rpc('manage_engine',{p_action:action,p_engine_id:engineId,p_name:name});
    if(error)err(error.message);
  },
  async addMotorLog(motor:string,hours:number,kind:MotorLogKind,description:string){
    if(demoMode){if(!demoUser)return err('Nincs belépés.');workflow.addMotorLog(demoUser,motor,hours,kind,description);emit();return;}
    const {error}=await supabase!.rpc('add_motor_log',{p_motor:motor,p_hours:hours,p_kind:kind,p_description:description});if(error)err(error.message);
  },
  async correctEngineHours(motor:EngineMotor,expected:number|null,hours:number,reason:string) {
    if(demoMode){if(!demoUser)return err('Nincs belépés.');workflow.correctEngineHours(demoUser,motor,expected,hours,reason);emit();return;}
    const {error}=await supabase!.rpc('correct_engine_hours',{p_motor:motor,p_expected:expected,p_hours:hours,p_reason:reason});
    if(error)err(error.message);
  },
  async runAction(action:RunAction, runId:string|null, data:ActionData={}) {
    if(demoMode) { if(!demoUser) return err('Nincs belépés.'); workflow.action(demoUser,profiles,demo.state.status,(s,n)=>demoStatus(s,n,demoUser!),action,runId,data); emit(); return; }
    const {error}=await supabase!.rpc('workflow_action',{p_action:action,p_run_id:runId,p_data:data}); if(error) err(error.message);
  },
  async saveWorkflowTemplate(kind:ChecklistKind,revision:number,items:TemplatePoint[]) {
    if(demoMode) { if(!demoUser) return err('Nincs belépés.'); workflow.saveTemplate(demoUser,kind,revision,items);emit();return; }
    const {error}=await supabase!.rpc('workflow_save_template',{p_kind:kind,p_revision:revision,p_items:items});if(error)err(error.message);
  },
  async createMember(input: { username: string; email: string; password: string; role: Role; department: Department }) {
    if (!isDepartment(input.department)) return err('Válassz részleget.');
    if (demoMode) {
      if (!demoUser?.is_active || demoUser.role !== 'admin') return err('Csak adminisztrátornak engedélyezett.');
      if (profiles.some(x => x.username === input.username)) return err('Ez a felhasználónév már létezik.');
      const p: Profile = { id: id(), username: input.username, email: input.email, role: input.role, department: input.department, is_active: true, created_at: now() };
      profiles.push(p); demoPasswords = { ...demoPasswords, [input.username]: input.password }; emit(); return;
    }
    const { data, error } = await supabase!.functions.invoke('admin-create-user', { body: input });
    if (error || data?.error) err(data?.error ?? error!.message);
  },
  async editMember(userId: string, patch: Partial<Pick<Profile, 'role' | 'is_active' | 'department'>>) {
    if ('department' in patch && patch.department !== null && !isDepartment(patch.department)) return err('Érvénytelen részleg.');
    if (demoMode) {
      if (!demoUser?.is_active || demoUser.role !== 'admin') return err('Csak adminisztrátornak engedélyezett.');
      if (userId === demoUser.id && (('role' in patch && patch.role !== demoUser.role) || patch.is_active === false)) return err('Saját admin jogosultság vagy fiók nem módosítható.');
      const p = profiles.find(x => x.id === userId);
      if (p) Object.assign(p, patch);
      emit(); return;
    }
    const { error } = await supabase!.from('profiles').update(patch).eq('id', userId);
    if (error) err(error.message);
  },
};

export type Backend = typeof backend;
