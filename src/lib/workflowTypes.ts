import type { ChecklistKind } from './types';
export const setupOptions = {
  motor: ['OEM', 'GEN1'], intake: ['NA', 'SK1', 'NGT'], exhaust: ['NA', 'SK1', 'NGT'],
  muffler: ['Raceshop', 'Gabi', 'RC-1 dob'], cam: ['OEM', 'Állítható', 'Roulett'],
} as const;
export const setupLabels = { motor: 'Motor', intake: 'Szívórendszer', exhaust: 'Leömlő', muffler: 'Kipufogó dob', cam: 'Veztengely' } as const;
export type Setup = Record<keyof typeof setupOptions, string> & { responsible_id: string; map: string; purpose: string; attendees: string; initial_hours: number | null };
export type SavedSetup = Setup & { responsible_name: string };
export type EngineMotor = typeof setupOptions.motor[number];
export type EngineCounter = { motor:EngineMotor; hours:number|null; updated_at:string|null; updated_name:string|null };
export const isEngineMotor = (v:string):v is EngineMotor => (setupOptions.motor as readonly string[]).includes(v);
export const validEngineHours = (v:unknown):v is number => typeof v==='number' && Number.isFinite(v) && v>=0 && v<=10000000;
export function validateFinalHours(initial:number|null, final:unknown): number {
  if(!validEngineHours(initial)||!validEngineHours(final)||final<initial) throw Error('A záró üzemóra nem lehet kisebb a kezdő üzemóránál.');
  return final;
}
export function estimatedEngineHours(run:Run, tick:number):number|null {
  const initial=run.setup.initial_hours;
  if(!validEngineHours(initial))return null;
  if(validEngineHours(run.final_hours))return run.final_hours;
  if(!run.started_at)return initial;
  const start=Date.parse(run.started_at);
  const end=run.stopped_at?Date.parse(run.stopped_at):tick;
  if(!Number.isFinite(start)||!Number.isFinite(end))return initial;
  return Math.max(initial,Math.round((initial+Math.max(0,end-start)/3600000)*1000)/1000);
}
export function validateCounterSetup(setup:Setup,counters:readonly EngineCounter[]):void {
  const saved=counters.find(c=>c.motor===setup.motor)?.hours;
  if(saved!=null&&setup.initial_hours!==saved)throw Error('A kezdő üzemóra eltér a motor számlálójától. Frissítsd a setupot.');
}
export type WorkflowStage = 'preparing' | 'ready' | 'running' | 'shutdown' | 'completed' | 'cancelled';
export const stageName: Record<WorkflowStage,string> = { preparing:'Indítás előtti ellenőrzés', ready:'Indításra előkészítve', running:'Járatás folyamatban', shutdown:'Leállítási ellenőrzés', completed:'Lezárva', cancelled:'Megszakított előkészítés' };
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
export type Run = { id: string; number: number; stage: WorkflowStage; setup: SavedSetup; created_at: string; created_by: string; created_name: string; pre_revision: number; post_revision: number; pre_items: PointResult[]; post_items: PointResult[]; pre_completed_at: string | null; pre_completed_name: string | null; started_at: string | null; started_name: string | null; stopped_at: string | null; stopped_name: string | null; closed_at: string | null; closed_name: string | null; stop_fault: boolean; final_hours?: number | null; };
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
  }
  return { setup, source };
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
