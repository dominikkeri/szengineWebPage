import type { ChecklistKind } from './types';
export const setupOptions = {
  motor: ['OEM', 'GEN1'], intake: ['NA', 'SK1', 'NGT'], exhaust: ['NA', 'SK1', 'NGT'],
  muffler: ['Raceshop', 'Gabi', 'RC-1 dob'], cam: ['OEM', 'Állítható', 'Roulett'],
} as const;
export const setupLabels = { motor: 'Blokk', intake: 'Szívórendszer', exhaust: 'Leömlő', muffler: 'Kipufogó dob', cam: 'Veztengely' } as const;
export type Setup = Record<keyof typeof setupOptions, string> & { engine_id?: string; responsible_id: string; map: string; purpose: string; attendees: string; initial_hours: number | null };
export type SavedSetup = Setup & { responsible_name: string; engine_name?: string };
// The existing database key "motor" now identifies an individual engine.
export type EngineMotor = string;
export type EngineCounter = { motor:EngineMotor; name:string; is_active:boolean; hours:number|null; updated_at:string|null; updated_name:string|null };
export const motorLogKinds = ['modification','maintenance','replacement','fault','overhaul','inspection','other'] as const;
export type MotorLogKind = typeof motorLogKinds[number];
export const motorLogLabels:Record<MotorLogKind|'manual_hours'|'run_hours',string> = {modification:'Módosítás',maintenance:'Karbantartás',replacement:'Alkatrészcsere',fault:'Meghibásodás',overhaul:'Felújítás',inspection:'Ellenőrzés',other:'Egyéb',manual_hours:'Üzemóra-korrekció',run_hours:'Járatás lezárása'};
export type MotorLogEntry={id:string;motor:string;engine_name:string;hours:number;kind:MotorLogKind|'manual_hours'|'run_hours';description:string;actor_id:string;actor_name:string;created_at:string;old_hours?:number|null;run_id?:string|null};
export const engineKey = (s:Setup):string => s.engine_id ?? s.motor;
export const engineLabel = (s:SavedSetup):string => s.engine_name ?? ('Korábbi '+s.motor+' motor');
export function resolveEngine(setup:Setup,counters:readonly EngineCounter[]):EngineCounter {
  const c=counters.find(c=>c.motor===engineKey(setup)&&c.is_active);
  if(!c)throw Error('Válassz aktív motort.');
  return c;
}
export const validEngineHours = (v:unknown):v is number => typeof v==='number' && Number.isFinite(v) && v>=0 && v<=10000000;
export const validTenthHours = (v:unknown):v is number => validEngineHours(v)&&Math.abs(v*10-Math.round(v*10))<1e-7;
export function parseEngineHours(text:string):number|null {const clean=text.trim();if(!/^\d+(?:[.,]\d)?$/.test(clean))return null;const n=Number(clean.replace(',','.'));return validTenthHours(n)?n:null;}
export function formatEngineHours(v:number|null|undefined):string {return v==null?'—':v.toLocaleString('hu-HU',{minimumFractionDigits:1,maximumFractionDigits:1});}
export function canCorrectEngine(motor:string,r:Run|undefined):boolean {return !r||r.stage==='preparing'||engineKey(r.setup)!==motor;}
export function validateFinalHours(initial:number|null, final:unknown): number {
  if(!validEngineHours(initial)||!validTenthHours(final)||final<initial) throw Error('A záró üzemóra nem lehet kisebb a kezdő üzemóránál.');
  return final;
}
// Operating hours come exclusively from confirmed meter readings, never timestamps.
export function recordedEngineHours(run:Run):number|null {
  if(validEngineHours(run.final_hours))return run.final_hours;
  return validEngineHours(run.setup.initial_hours)?run.setup.initial_hours:null;
}
export function engineHoursDelta(initial:number|null, final:number|null|undefined):number|null {
  return validEngineHours(initial)&&validEngineHours(final)&&final>=initial ? final-initial : null;
}
export function validateCounterSetup(setup:Setup,counters:readonly EngineCounter[]):void {
  const saved=resolveEngine(setup,counters).hours;
  if(saved==null&&!validTenthHours(setup.initial_hours))throw Error('A kezdő üzemóra 0,1 óra pontosságú legyen.');
  if(saved!=null&&setup.initial_hours!==saved)throw Error('A kezdő üzemóra eltér a motor számlálójától. Frissítsd a setupot.');
}
export type WorkflowStage = 'preparing' | 'ready' | 'running' | 'paused' | 'shutdown' | 'completed' | 'cancelled';
export const stageName: Record<WorkflowStage,string> = { preparing:'Indítás előtti ellenőrzés', ready:'Indításra előkészítve', running:'Járatás folyamatban', paused:'Hiba miatti szünet', shutdown:'Leállítási ellenőrzés', completed:'Lezárva', cancelled:'Megszakított előkészítés' };
export type TemplatePoint = { id: string; group: string; title: string };
export type WorkflowTemplate = { kind: ChecklistKind; revision: number; items: TemplatePoint[] };
export type PointResult = TemplatePoint & { checked_at: string | null; checked_by: string | null; checked_name: string | null; skipped_at?: string | null; skipped_by?: string | null; skipped_name?: string | null };
export type ChecklistOutcome = 'pending' | 'checked' | 'skipped';
export type ChecklistResolution = { id: string; outcome: ChecklistOutcome };
export type ChecklistDraft = { expectedItems: PointResult[]; expectedSetup: SavedSetup; resolutions: ChecklistResolution[]; finalHours?: string };
export type ChecklistStage = 'preparing' | 'shutdown';
export const pointOutcome = (p: PointResult): ChecklistOutcome => p.checked_at ? 'checked' : p.skipped_at ? 'skipped' : 'pending';
export function createChecklistDraft(run: Run, stage: ChecklistStage): ChecklistDraft {
  const items = stage === 'preparing' ? run.pre_items : run.post_items;
  return { expectedItems: items.map(p=>({...p})), expectedSetup:{...run.setup}, resolutions:items.map(p=>({id:p.id,outcome:pointOutcome(p)})) };
}
// JSON object key order is irrelevant (Postgres uses jsonb).
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string,unknown>;
    return '{'+Object.keys(obj).sort().filter(k=>obj[k]!==undefined).map(k=>JSON.stringify(k)+':'+canonical(obj[k])).join(',')+'}';
  }
  return JSON.stringify(value) ?? 'null';
}
export const draftMatches = (draft: ChecklistDraft, run: Run, stage: ChecklistStage): boolean =>
  run.stage===stage && canonical(draft.expectedItems)===canonical(stage==='preparing'?run.pre_items:run.post_items) && canonical(draft.expectedSetup)===canonical(run.setup);
export function draftDirty(draft: ChecklistDraft): boolean {
  return draft.finalHours!==undefined || draft.resolutions.some((r,i)=>r.id!==draft.expectedItems[i]?.id || r.outcome!==pointOutcome(draft.expectedItems[i]));
}
export function batchChecklist(items: PointResult[], resolutions: ChecklistResolution[], actor: DirectoryMember, stamp: string): PointResult[] {
  if (!Array.isArray(resolutions) || !items.length || resolutions.length!==items.length ||
      new Set(resolutions.map(r=>r.id)).size!==items.length ||
      resolutions.some(r=>!items.some(p=>p.id===r.id) || !['checked','skipped'].includes(r.outcome))) {
    throw Error('Minden pontról pontosan egyszer nyilatkozni kell.');
  }
  const outcomes = new Map(resolutions.map(r=>[r.id,r.outcome]));
  return items.map(p=>{
    const outcome=outcomes.get(p.id);
    // Keep previously stored actor/time for unchanged resolutions.
    if (outcome===pointOutcome(p) && (!!p.checked_at!==!!p.skipped_at)) return {...p};
    return {...p,checked_at:outcome==='checked'?stamp:null,checked_by:outcome==='checked'?actor.id:null,checked_name:outcome==='checked'?actor.username:null,skipped_at:outcome==='skipped'?stamp:null,skipped_by:outcome==='skipped'?actor.id:null,skipped_name:outcome==='skipped'?actor.username:null};
  });
}
export type DirectoryMember = { id: string; username: string };
export type FaultPause = { id:string; started_at:string; started_by:string; started_name:string; ended_at:string|null; ended_by:string|null; ended_name:string|null; outcome:'resumed'|'stopped'|null };
export type Run = { pauses?:FaultPause[]; id: string; number: number; stage: WorkflowStage; setup: SavedSetup; created_at: string; created_by: string; created_name: string; pre_revision: number; post_revision: number; pre_items: PointResult[]; post_items: PointResult[]; pre_completed_at: string | null; pre_completed_name: string | null; started_at: string | null; started_name: string | null; stopped_at: string | null; stopped_name: string | null; closed_at: string | null; closed_name: string | null; stop_fault: boolean; final_hours?: number | null; };
// Reuse configuration, never the previous run's attestations or live readings.
export function previousSetup(runs: readonly Run[], user: DirectoryMember): { setup: Setup; source: Run | undefined } {
  const setup: Setup = { motor:'',intake:'',exhaust:'',muffler:'',cam:'',map:'',purpose:'',attendees:user.username,initial_hours:null,responsible_id:user.id };
  const source = runs.reduce<Run | undefined>((latest,r) =>
    r.stage === 'completed' && (!latest || r.number > latest.number) ? r : latest, undefined);
  if (source) {
    for (const key of Object.keys(setupOptions) as (keyof typeof setupOptions)[]) {
      const value = source.setup[key];
      if ((setupOptions[key] as readonly string[]).includes(value)) setup[key] = value;
    }
    setup.map = source.setup.map;
    setup.engine_id = engineKey(source.setup);
  }
  return { setup, source };
}
export const openPause = (r:Run) => (r.pauses??[]).find(p=>p.ended_at===null);
// Documented elapsed time only; never used for the engine meter.
export function documentedRunSeconds(r:Run):number|null {
  if(!r.started_at||!r.stopped_at)return null;
  const start=Date.parse(r.started_at),end=Date.parse(r.stopped_at);
  if(!Number.isFinite(start)||!Number.isFinite(end))return null;
  const paused=(r.pauses??[]).reduce((sum,p)=>sum+Math.max(0,Math.min(end,Date.parse(p.ended_at??r.stopped_at!))-Math.max(start,Date.parse(p.started_at))),0);
  return Math.max(0,Math.round((end-start-paused)/1000));
}
export const isOpen = (r: Run) => r.stage !== 'completed' && r.stage !== 'cancelled';
export const allResolved = (items: PointResult[]) => items.length > 0 && items.every(i => !!i.checked_at !== !!i.skipped_at);
export function validateSetup(s: Setup, directory: DirectoryMember[]): SavedSetup {
  for (const key of Object.keys(setupOptions) as (keyof typeof setupOptions)[]) if (!(setupOptions[key] as readonly string[]).includes(s[key])) throw Error(`Válaszd ki: ${setupLabels[key]}`);
  const responsible = directory.find(x=>x.id === s.responsible_id);
  if (!responsible) throw Error('Válassz aktív járatásfelelőst.');
  for(const key of ['map','purpose','attendees'] as const) if(!s[key].trim() || s[key].length > 1000) throw Error('A Map neve, cél és jelenlévők mezők kitöltése kötelező (max. 1000 karakter).');
  if(s.initial_hours === null || !Number.isFinite(s.initial_hours) || s.initial_hours < 0 || s.initial_hours > 10000000) throw Error('Adj meg érvényes kezdeti üzemórát.');
  return {...s, responsible_name:responsible.username, map:s.map.trim(),purpose:s.purpose.trim(),attendees:s.attendees.trim()};
}
export function validateTemplate(items: TemplatePoint[]): TemplatePoint[] {
  if (!items.length || items.length > 200 || new Set(items.map(i=>i.id)).size !== items.length || items.some(i=> !i.id || i.id.length>100 || !i.group.trim() || i.group.length>100 || !i.title.trim() || i.title.length>300)) throw Error('A sablon 1–200 egyedi, kitöltött pontot tartalmazhat.');
  return items.map(i=>({id:i.id,group:i.group.trim(),title:i.title.trim()}));
}
