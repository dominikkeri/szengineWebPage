import type { BenchStatus, ChecklistKind, Profile } from './types';
import { workflowSeed } from './workflowSeed';
import { allResolved, isOpen, validateSetup, validateTemplate, batchChecklist, draftMatches, validateCounterSetup, validateFinalHours, validEngineHours, resolveEngine, type EngineCounter, type EngineMotor, type ChecklistDraft, type ChecklistStage, type Run, type Setup, type TemplatePoint, type WorkflowTemplate } from './workflowTypes';
const copy = <T>(x:T):T => JSON.parse(JSON.stringify(x));
const now = () => new Date().toISOString();
const id = () => globalThis.crypto?.randomUUID?.() ?? `demo-${Date.now()}-${Math.random()}`;
export type RunAction = 'create'|'setup'|'tick'|'skip'|'ready'|'start'|'stop'|'close'|'cancel';
export type ActionData = { setup?: Setup; point_id?: string; checked?: boolean; skipped?: boolean; fault?: boolean };
export class DemoWorkflow {
  templates: WorkflowTemplate[] = copy(workflowSeed);
  runs: Run[] = [];
  private runSequence=0;
  engineCounters: EngineCounter[] = ['OEM','GEN1'].map(motor=>({motor,name:'Korábbi '+motor+' motor',is_active:true,hours:null,updated_at:null,updated_name:null}));
  manageEngine(actor:Profile,action:'create'|'archive'|'restore'|'delete',engineId:string|null,name:string) {
    if(!actor.is_active||actor.role!=='admin')throw Error('Csak adminisztrátori jogosultsággal módosítható.');
    if(this.active())throw Error('Aktív járatás közben nem módosítható.');
    if(action==='create'){
      const clean=name.trim();
      if(!clean||clean.length>80||this.engineCounters.some(c=>c.is_active&&c.name.toLowerCase()===clean.toLowerCase()))throw Error('Érvénytelen vagy már létező motornév.');
      this.engineCounters.push({motor:id(),name:clean,is_active:true,hours:null,updated_at:null,updated_name:null});
    }else{
      const c=this.engineCounters.find(c=>c.motor===engineId);
      if(!c)throw Error('A motor nem található.');
      if(action==='delete'){this.engineCounters.splice(this.engineCounters.indexOf(c),1);return;}
      if(action==='restore'&&this.engineCounters.some(x=>x!==c&&x.is_active&&x.name.toLowerCase()===c.name.toLowerCase()))throw Error('A név már használatban van.');
      c.is_active=action==='restore';
    }
  }
  correctEngineHours(actor:Profile, motor:EngineMotor, expected:number|null, hours:number, reason:string) {
    if(!actor.is_active||actor.role!=='admin')throw Error('Csak adminisztrátori jogosultsággal módosítható.');
    if(this.active())throw Error('Aktív járatás közben nem módosítható.');
    const c=this.engineCounters.find(c=>c.motor===motor);
    if(!c||!c.is_active||!validEngineHours(hours)||!reason.trim()||reason.length>500)throw Error('Érvénytelen üzemóra vagy indoklás.');
    if(c.hours!==expected)throw Error('A számláló időközben változott.');
    Object.assign(c,{hours,updated_at:now(),updated_name:actor.username});
  }
  active() { return this.runs.find(isOpen); }
  submitChecklist(actor:Profile, members:Profile[], bench:BenchStatus, runId:string, stage:ChecklistStage, draft:ChecklistDraft, finalHours:number|null=null) {
    if (!actor.is_active || actor.role==='viewer') throw Error('Nincs operátori jogosultság.');
    const r=this.active();
    if (!r || r.id!==runId || !['preparing','shutdown'].includes(stage) || !draftMatches(draft,r,stage)) throw Error('A járatás vagy a checklist időközben változott. Töltsd újra.');
    if (stage==='preparing' && bench!=='idle') throw Error('A fékpad nem áll.');
    const stamp=now();
    const items=batchChecklist(stage==='preparing'?r.pre_items:r.post_items,draft.resolutions,actor,stamp);
    if (stage==='preparing') {
      const setup=validateSetup(r.setup,members.filter(p=>p.is_active));
      validateCounterSetup(setup,this.engineCounters);const engine=resolveEngine(setup,this.engineCounters);Object.assign(setup,{engine_id:engine.motor,engine_name:engine.name});
      Object.assign(r,{pre_items:items,setup,stage:'ready',pre_completed_at:stamp,pre_completed_name:actor.username});
    } else {
      const final=validateFinalHours(r.setup.initial_hours,finalHours);
      const c=resolveEngine(r.setup,this.engineCounters);
      Object.assign(r,{post_items:items,stage:'completed',final_hours:final,closed_at:stamp,closed_name:actor.username});
      Object.assign(c,{hours:final,updated_at:stamp,updated_name:actor.username});
    }
  }
  saveTemplate(actor:Profile, kind:ChecklistKind, revision:number, items:TemplatePoint[]) {
    if (!actor.is_active || actor.role !== 'admin') throw Error('Nincs admin jogosultság.');
    const t=this.templates.find(x=>x.kind===kind)!;
    if(t.revision!==revision) throw Error('A sablon időközben változott. Töltsd újra.');
    t.items=validateTemplate(items); t.revision++;
  }
  action(actor:Profile, members:Profile[], status:BenchStatus, setStatus:(s:BenchStatus,n:string)=>void, action:RunAction, runId:string|null, data:ActionData={}) {
    if (!actor.is_active || actor.role==='viewer') throw Error('Nincs operátori jogosultság.');
    const directory=members.filter(p=>p.is_active);
    const active=this.active(); const stamp=now();
    if(action==='create') {
      if(active || status!=='idle') throw Error('Új járatás csak leállított, szabad fékpadon nyitható.');
      const setup=validateSetup(data.setup!,directory);
      validateCounterSetup(setup,this.engineCounters);const engine=resolveEngine(setup,this.engineCounters);Object.assign(setup,{engine_id:engine.motor,engine_name:engine.name});
      const pre=this.templates.find(t=>t.kind==='pre_start')!, post=this.templates.find(t=>t.kind==='shutdown')!;
      const snapshot=(t:WorkflowTemplate)=>t.items.map(i=>({...i,checked_at:null,checked_by:null,checked_name:null,skipped_at:null,skipped_by:null,skipped_name:null}));
      const r:Run={id:id(),number:++this.runSequence,stage:'preparing',setup,created_at:stamp,created_by:actor.id,created_name:actor.username,pre_revision:pre.revision,post_revision:post.revision,pre_items:snapshot(pre),post_items:snapshot(post),pre_completed_at:null,pre_completed_name:null,started_at:null,started_name:null,stopped_at:null,stopped_name:null,closed_at:null,closed_name:null,stop_fault:false};
      this.runs.unshift(r); return;
    }
    if(!active || active.id!==runId) throw Error('A járatás már nem aktív.');
    const r=active;
    switch(action) {
      case 'setup': if(r.stage!=='preparing') throw Error('A setup már nem szerkeszthető.'); {const setup=validateSetup(data.setup!,directory);validateCounterSetup(setup,this.engineCounters);const engine=resolveEngine(setup,this.engineCounters);Object.assign(setup,{engine_id:engine.motor,engine_name:engine.name});r.setup=setup;} break;
      case 'tick': {
        const list=r.stage==='preparing'?r.pre_items:r.stage==='shutdown'?r.post_items:null;
        const point=list?.find(i=>i.id===data.point_id);
        if(!point || typeof data.checked!=='boolean') throw Error('Ez a pont nem szerkeszthető.');
        Object.assign(point,{checked_at:data.checked?stamp:null,checked_by:data.checked?actor.id:null,checked_name:data.checked?actor.username:null,skipped_at:null,skipped_by:null,skipped_name:null}); break;
      }
      case 'skip': {
        const list=r.stage==='preparing'?r.pre_items:r.stage==='shutdown'?r.post_items:null;
        const point=list?.find(i=>i.id===data.point_id);
        if(!point || typeof data.skipped!=='boolean') throw Error('Ez a pont nem szerkeszthető.');
        Object.assign(point,{checked_at:null,checked_by:null,checked_name:null,skipped_at:data.skipped?stamp:null,skipped_by:data.skipped?actor.id:null,skipped_name:data.skipped?actor.username:null}); break;
      }
      case 'ready': if(r.stage!=='preparing'||!allResolved(r.pre_items)||status!=='idle') throw Error('Minden indítás előtti pontról nyilatkozni kell.'); r.setup=validateSetup(r.setup,directory); r.stage='ready';r.pre_completed_at=stamp;r.pre_completed_name=actor.username;break;
      case 'start': if(r.stage!=='ready'||status!=='idle'||!allResolved(r.pre_items)) throw Error('Az indítás előtti ellenőrzés nincs lezárva.'); r.setup=validateSetup(r.setup,directory); setStatus('running',`Járatás #${r.number} – ${r.setup.purpose}`.slice(0,500));r.stage='running';r.started_at=stamp;r.started_name=actor.username;break;
      case 'stop': if(r.stage!=='running') throw Error('Nincs folyamatban járatás.'); setStatus(data.fault?'fault':'idle',`Járatás #${r.number} leállítva – checklist szükséges`); r.stage='shutdown';r.stopped_at=stamp;r.stopped_name=actor.username;r.stop_fault=!!data.fault;break;
      case 'close': throw Error('A leállítási checklistet a záró üzemórával együtt kell menteni.');
      case 'cancel': if(r.stage!=='preparing'&&r.stage!=='ready') throw Error('Csak az előkészítés szakítható meg.'); r.stage='cancelled';r.closed_at=stamp;r.closed_name=actor.username;break;
    }
  }
}
