import { useEffect, useState, type FormEvent } from 'react';
import { Check, CheckCircle2, ClipboardCheck, ChevronDown, Plus, Power, History, X, ArrowUp, ArrowDown, AlertTriangle, PauseCircle, PlayCircle } from 'lucide-react';
import { backend } from './lib/backend';
import type { Snapshot, Profile, ChecklistKind } from './lib/types';
import { departmentLabel } from './lib/types';
import { createChecklistDraft, draftDirty, draftMatches, pointOutcome, isOpen, openPause, documentedRunSeconds, previousSetup, type ChecklistDraft, type ChecklistStage, type ChecklistOutcome, type ChecklistResolution, type EngineCounter, engineKey, engineLabel, engineHoursDelta, parseEngineHours, formatEngineHours, setupLabels, setupOptions, stageName, type Setup, type Run, type PointResult, type TemplatePoint, type WorkflowTemplate } from './lib/workflowTypes';
import type { RunAction, ActionData } from './lib/workflowDemo';
type Props = { snap:Snapshot; user:Profile; busy:boolean; mutate:(fn:()=>Promise<unknown>)=>Promise<boolean> };
const dt=(s:string|null)=>s?new Date(s).toLocaleString('hu-HU'):'—';
function SetupForm({initial, directory, busy, onSave, label, prefill, counters}:{initial:Setup;directory:Snapshot['directory'];busy:boolean;onSave:(s:Setup)=>Promise<boolean>;label:string;prefill?:{source:Run;blank:Setup};counters:EngineCounter[]}) {
  const [s,setS]=useState<Setup>(()=>{const c=counters.find(c=>c.motor===engineKey(initial)&&c.is_active);return {...initial,engine_id:c?.motor??'',initial_hours:c?.hours??initial.initial_hours};});
  const selected=counters.find(c=>c.motor===s.engine_id&&c.is_active);
  const knownHours=selected?.hours??null;
  const [usingPrevious,setUsingPrevious]=useState(!!prefill);
  const [hoursText,setHoursText]=useState(initial.initial_hours==null?'':String(initial.initial_hours));
  useEffect(()=>setHoursText(s.initial_hours==null?'':String(s.initial_hours)),[s.engine_id]);
  const initialCandidate=knownHours??parseEngineHours(hoursText);
  function patch<K extends keyof Setup>(key:K,value:Setup[K]) {setS(old=>({...old,[key]:value,...(key==='engine_id'?{initial_hours:counters.find(c=>c.motor===value&&c.is_active)?.hours??null}:{})}));}
  const submit=(e:FormEvent)=>{e.preventDefault();if(!selected||initialCandidate===null)return;void onSave({...s,initial_hours:initialCandidate});};
  return <form className="wf-form" onSubmit={submit}>
    {prefill && <div className="wf-prefill wf-wide"><div><strong>{usingPrevious ? `Kiinduló setup: #${prefill.source.number} járatás` : 'Új, üres konfiguráció'}</strong><p>{usingPrevious ? 'A motor és a rendszerek konfigurációja, valamint a map neve az előző lezárt járatásból származik. Ellenőrizd az aktuális beállításokat; a mentett üzemóra automatikusan betöltődik, a célt és jelenlévőket az új járatáshoz add meg.' : 'A konfigurációs mezők üresek. Az előző járatás beállításait ismét betöltheted.'}</p></div><button type="button" className="button secondary" disabled={busy} onClick={()=>{setS(old=>({...old,...Object.fromEntries((Object.keys(setupOptions) as (keyof typeof setupOptions)[]).map(k=>[k,(usingPrevious?prefill.blank:initial)[k]])),map:(usingPrevious?prefill.blank:initial).map,engine_id:usingPrevious?'':counters.find(c=>c.motor===engineKey(initial)&&c.is_active)?.motor??'',initial_hours:usingPrevious?null:counters.find(c=>c.motor===engineKey(initial)&&c.is_active)?.hours??null}));setUsingPrevious(!usingPrevious);}}>{usingPrevious?'Setup ürítése':'Előző setup betöltése'}</button></div>}
    {(Object.keys(setupOptions) as (keyof typeof setupOptions)[]).map(k=><label key={k}>{setupLabels[k]}<select required value={s[k]} onChange={e=>patch(k,e.target.value)}><option value="">Válassz...</option>{setupOptions[k].map(o=><option key={o}>{o}</option>)}</select></label>)}
    <label>Járatás felelőse<select required value={s.responsible_id} onChange={e=>patch('responsible_id',e.target.value)}><option value="">Válassz...</option>{directory.map(p=><option key={p.id} value={p.id}>{p.username}</option>)}</select></label>
    <label>Map neve<input required maxLength={1000} value={s.map} onChange={e=>patch('map',e.target.value)} /></label>
    <label className="wf-wide">Indítás célja<textarea required maxLength={1000} rows={2} value={s.purpose} onChange={e=>patch('purpose',e.target.value)} /></label>
    <label className="wf-wide">Jelenlévő emberek<input required maxLength={1000} value={s.attendees} onChange={e=>patch('attendees',e.target.value)} placeholder="Nevek vesszővel elválasztva" /></label>
    <div className="wf-engine-picker wf-wide"><h3>Motor és üzemóra</h3><div className="wf-engine-picker-grid"><label>Motor<select required value={selected?.motor??''} onChange={e=>patch('engine_id',e.target.value)}><option value="">Válassz motort...</option>{counters.filter(c=>c.is_active).map(c=><option key={c.motor} value={c.motor}>{c.name}</option>)}</select></label><label>Kezdeti üzemóra (h)<input required type="text" inputMode="decimal" disabled={!selected} readOnly={knownHours!==null} value={selected?(knownHours!==null?formatEngineHours(knownHours):hoursText):''} onChange={e=>setHoursText(e.target.value)}/></label></div><p className="muted">{!counters.some(c=>c.is_active)?'Nincs aktív motor. Kérd az adminisztrátort, hogy vegyen fel egyet.':'Az üzemóra a kiválasztott egyedi motorhoz tartozik, nem a blokk típusához.'}</p></div>
    <p className="muted wf-wide">A dátumot és az időpontokat a rendszer automatikusan rögzíti.</p>
    <button className="button primary wf-wide" type="submit" disabled={busy||!selected||initialCandidate===null}><Check size={18}/>{label}</button>
  </form>;
}
function SetupDetails({r}:{r:Run}) {return <dl className="wf-data">
  {(Object.keys(setupLabels) as (keyof typeof setupLabels)[]).map(k=><div key={k}><dt>{setupLabels[k]}</dt><dd>{r.setup[k]}</dd></div>)}
  <div><dt>Motor</dt><dd>{engineLabel(r.setup)}</dd></div><div><dt>Felelős</dt><dd>{r.setup.responsible_name}</dd></div><div><dt>Map</dt><dd>{r.setup.map}</dd></div><div><dt>Kezdeti üzemóra</dt><dd>{formatEngineHours(r.setup.initial_hours)} h</dd></div>{r.stage==='completed'&&<><div><dt>Záró üzemóra</dt><dd>{r.final_hours==null?'Nincs rögzítve':formatEngineHours(r.final_hours)+' h'}</dd></div><div><dt>Üzemóra-növekmény</dt><dd>{r.final_hours==null||r.setup.initial_hours==null?'—':(r.final_hours-r.setup.initial_hours).toLocaleString('hu-HU',{minimumFractionDigits:1,maximumFractionDigits:1})+' h'}</dd></div></>}<div><dt>Jelenlévők</dt><dd>{r.setup.attendees}</dd></div><div><dt>Indítás célja</dt><dd>{r.setup.purpose}</dd></div>
</dl>}
function Points({items,disabled,onTick,onSkip,history=false,resolutions}:{items:PointResult[];disabled:boolean;onTick?:(id:string,checked:boolean)=>void;onSkip?:(id:string,skipped:boolean)=>void;history?:boolean;resolutions?:ChecklistResolution[]}) {
  const outcomes=new Map(resolutions?.map(r=>[r.id,r.outcome]));
  const outcome=(p:PointResult)=>outcomes.get(p.id)??pointOutcome(p);
  const done=items.filter(i=>outcome(i)==='checked').length;
  const skipped=items.filter(i=>outcome(i)==='skipped').length;
  const groups:{name:string;items:PointResult[]}[]=[];
  for(const item of items){const last=groups[groups.length-1];if(last?.name===item.group)last.items.push(item);else groups.push({name:item.group,items:[item]});}
  return <div className="wf-points"><div className="wf-counts"><strong>{done} teljesítve</strong><span className="wf-skip-label">{skipped} kihagyva (N/A)</span><span>{items.length-done-skipped} függőben</span></div><div className="progress-meta"><strong>{resolutions?'Kijelölve (helyi)':'Dokumentálva'}</strong><span>{done+skipped}/{items.length} pont</span></div><div className="progress-track wf-progress"><div style={{width:`${items.length?100*done/items.length:0}%`}}/><div className="wf-skip-progress" style={{width:`${items.length?100*skipped/items.length:0}%`}}/></div>
    {!history&&<p className="muted wf-skip-help">N/A csak akkor jelölhető, ha a pont az adott konfigurációra nem alkalmazható. A szükséges, de nem ellenőrzött pont nem tekinthető teljesítettnek.</p>}
    {groups.map((g,index)=><details className="wf-group" key={`${g.name}-${index}`} open={history?undefined:true}><summary><span className="wf-group-title">{g.name}</span><span className="wf-group-meta">{g.items.filter(i=>outcome(i)!=='pending').length}/{g.items.length} <ChevronDown size={16} aria-hidden="true"/></span></summary>{g.items.map(i=>{
      const checked=outcome(i)==='checked', skipped=outcome(i)==='skipped', pending=outcome(i)!==pointOutcome(i);
      return <div className={`wf-point-row ${skipped?'wf-point-skipped':''}`} key={i.id}><label className={`check-item ${checked?'check-item-done':''}`}><input type="checkbox" checked={checked} disabled={disabled} onChange={e=>onTick?.(i.id,e.target.checked)}/><span className="custom-check"><Check size={17}/></span><span><strong>{i.title}</strong>{pending?<small className="wf-draft-point">{checked?'Teljesítve':skipped?'N/A':'Jelölés visszavonva'} · Mentésre vár</small>:<>{i.checked_at&&<small>Teljesítve · {i.checked_name} · {dt(i.checked_at)}</small>}{i.skipped_at&&<small className="wf-skip-label">Nincs bepipálva – N/A · {i.skipped_name} · {dt(i.skipped_at)}</small>}</>}{history&&!i.checked_at&&!i.skipped_at&&<small>Nem teljesítve / nincs jelölve</small>}</span></label>{!history&&onSkip&&<button type="button" className={`button secondary wf-na ${skipped?'wf-na-selected':''}`} aria-pressed={skipped} aria-label={`${i.title}: ${skipped?'N/A visszavonása':'Nem alkalmazható'}`} disabled={disabled} onClick={()=>{if(skipped||window.confirm('Ez a pont valóban nem alkalmazható a jelenlegi konfigurációra (pl. nincs beépítve)?'))onSkip(i.id,!skipped);}}>{skipped?'N/A ✓':'N/A'}</button>}</div>;
    })}</details>)}
  </div>;
}

function BatchChecklist({run,stage,user,busy,canEdit,editing=false,mutate}:{run:Run;stage:ChecklistStage;user:Profile;busy:boolean;canEdit:boolean;editing?:boolean;mutate:Props['mutate']}) {
  const storageKey=`szengine:checklist-draft:${user.id}:${run.id}:${stage}`;
  const items=stage==='preparing'?run.pre_items:run.post_items;
  const [draft,setDraft]=useState<ChecklistDraft>(()=>{
    if(canEdit)try{
      const cached=window.sessionStorage.getItem(storageKey);
      if(cached){
        const d=JSON.parse(cached) as ChecklistDraft;
        if(Array.isArray(d.expectedItems)&&d.expectedSetup&&Array.isArray(d.resolutions)&&d.expectedItems.length===d.resolutions.length&&d.resolutions.every((r,i)=>r.id===d.expectedItems[i]?.id&&['pending','checked','skipped'].includes(r.outcome)))return d;
      }
    }catch{/* session storage can be unavailable */}
    return createChecklistDraft(run,stage);
  });
  const dirty=draftDirty(draft);
  const stale=!draftMatches(draft,run,stage);
  const complete=draft.resolutions.length>0&&draft.resolutions.every(r=>r.outcome!=='pending');
  const finalText=draft.finalHours??'';
  const finalHours=parseEngineHours(finalText);
  const delta=engineHoursDelta(run.setup.initial_hours,finalHours);
  const hoursOk=stage!=='shutdown'||delta!==null;
  function persist(d:ChecklistDraft){
    setDraft(d);
    try{if(draftDirty(d))window.sessionStorage.setItem(storageKey,JSON.stringify(d));else window.sessionStorage.removeItem(storageKey);}catch{/* keep in memory */}
  }
  function reset(){persist(createChecklistDraft(run,stage));}
  function mark(id:string,outcome:ChecklistOutcome){if(!canEdit||busy||stale)return;persist({...draft,resolutions:draft.resolutions.map(r=>r.id===id?{...r,outcome}:r)});}
  useEffect(()=>{
    if(!dirty||!canEdit)return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty,canEdit]);
  const submit=async()=>{
    if(!canEdit||busy||stale||!complete||editing||!hoursOk)return;
    const ok=await mutate(()=>backend.submitChecklist(run.id,stage,draft,stage==='shutdown'?finalHours:null));
    if(ok){try{window.sessionStorage.removeItem(storageKey);}catch{/* ignore */}setDraft(createChecklistDraft(run,stage));}
  };
  if(!canEdit)return <Points items={items} disabled/>;
  return <>
    <div className="wf-batch-notice" role="status"><div><strong>{stale?'A checklist időközben megváltozott':dirty?'Nem mentett jelölések':'Helyi checklist kitöltés'}</strong><p>{stale?'Másik eszköz vagy a setup módosította a mentett adatokat. Töltsd újra a checklistet és ellenőrizd újra a pontokat.':'A pipák és az N/A jelölések az alsó lezárás gomb megnyomásakor kerülnek az adatbázisba. A piszkozat csak ezen a böngészőfülön érhető el.'}</p></div>{(stale||dirty)&&<button type="button" className="button secondary" disabled={busy} onClick={()=>{if(!dirty||window.confirm('Elveted a nem mentett jelöléseket?'))reset();}}>Jelölések újratöltése</button>}</div>
    <Points items={stale?items:draft.expectedItems} resolutions={stale?undefined:draft.resolutions} disabled={busy||stale||editing} onTick={(id,checked)=>mark(id,checked?'checked':'pending')} onSkip={(id,skipped)=>mark(id,skipped?'skipped':'pending')}/>
    {stage==='shutdown'&&<div className="wf-engine-final"><h3>Záró üzemóra – {engineLabel(run.setup)}</h3><div className="wf-engine-hours-meta"><span>Kezdeti: <strong>{formatEngineHours(run.setup.initial_hours)} h</strong></span><span>Üzemóra-növekmény: <strong>{delta===null?'—':delta.toLocaleString('hu-HU',{minimumFractionDigits:1,maximumFractionDigits:1})+' h'}</strong></span></div><label htmlFor={`final-hours-${run.id}`}>Tényleges üzemóra leállításkor (h)</label><input id={`final-hours-${run.id}`} type="text" inputMode="decimal" placeholder="Írd be a záró üzemórát" value={finalText} disabled={busy||stale} onChange={e=>persist({...draft,finalHours:e.target.value})}/><p className="muted">Írd be a motor tényleges záró üzemóráját. A növekmény a záró és a kezdeti érték különbsége; a záró érték lesz a következő járatás kezdő üzemórája.</p>{finalText.trim()!==''&&!hoursOk&&<p role="alert" className="wf-hours-error">Érvényes, a kezdő üzemóránál nem kisebb érték szükséges.</p>}</div>}
    <button className="button primary wf-full" disabled={busy||stale||editing||!complete||!hoursOk} onClick={()=>void submit()}><CheckCircle2 size={18}/>{stage==='preparing'?'Indítás előtti ellenőrzés mentése és lezárása':'Checklist mentése és járatás lezárása'}</button>
  </>;
}

function pauseDuration(start:string,end:string|null) {
  if(!end)return 'Folyamatban';
  const sec=Math.max(0,Math.round((Date.parse(end)-Date.parse(start))/1000));
  return Math.floor(sec/60)+' perc '+sec%60+' mp';
}
function RunTimeline({r,snap,onFaultIssue}:{r:Run;snap:Snapshot;onFaultIssue?:(r:Run,pauseId?:string)=>void}) {
  type Event={key:string;label:string;date:string|null;name:string|null;pauseId?:string;pause?:boolean;detail?:string};
  const events:Event[]=[
    {key:'created',label:'Előkészítés megnyitva',date:r.created_at,name:r.created_name},
    {key:'pre',label:'Indítás előtti checklist lezárva',date:r.pre_completed_at,name:r.pre_completed_name},
    {key:'start',label:'Indítás rögzítve',date:r.started_at,name:r.started_name},
  ];
  for(const p of r.pauses??[]){
    events.push({key:p.id+'-start',label:'Hiba miatti szünet',date:p.started_at,name:p.started_name,pauseId:p.id,pause:true});
    events.push({key:p.id+'-end',label:p.outcome==='stopped'?'Szünetből végleges leállítás':p.outcome==='resumed'?'Járatás folytatva':'Folytatás / végleges leállítás',date:p.ended_at,name:p.ended_name,detail:'Szünet időtartama: '+pauseDuration(p.started_at,p.ended_at)});
  }
  events.push({key:'stop',label:'Végleges leállítás rögzítve',date:r.stopped_at,name:r.stopped_name},{key:'close',label:r.stage==='cancelled'?'Előkészítés megszakítva':'Leállítási checklist lezárva',date:r.closed_at,name:r.closed_name});
  return <div className="wf-timeline">{events.map(ev=><div key={ev.key} className={ev.pause?'wf-event-pause':ev.date?'wf-event-done':''}><span>{ev.pause?<PauseCircle size={16}/>:ev.date?<Check size={15}/>:<span className="wf-empty-dot"/>}</span><div className="wf-event-body"><strong>{ev.label}</strong><small>{ev.date?`${dt(ev.date)} · ${ev.name}`:'Még nem történt meg'}</small>{ev.detail&&<small>{ev.detail}</small>}{ev.pauseId&&<div className="wf-pause-issues">{snap.issues.filter(i=>i.workflow_run_id===r.id&&i.workflow_pause_id===ev.pauseId).map(i=><small key={i.id}>{i.title} · {departmentLabel(i.responsible_department)} · {i.deleted_at?'Törölve (archivált)':i.status==='done'?'Megoldva':i.status==='in_progress'?'Folyamatban':'Aktív'}</small>)}{onFaultIssue&&<button type="button" className="button secondary" onClick={()=>onFaultIssue(r,ev.pauseId)}>Hibajegy felvétele</button>}</div>}</div></div>)}</div>;
}
export function Workflow({snap,user,busy,mutate,onFaultIssue}:Props & {onFaultIssue:(r:Run,pauseId?:string)=>void}) {
  const r=snap.workflowRuns.find(isOpen);
  const previous = previousSetup(snap.workflowRuns,user);
  const [editing,setEditing]=useState(false);
  const [creating,setCreating]=useState(false);
  const pause=r?openPause(r):undefined;
  const [restartConfirmed,setRestartConfirmed]=useState(false);
  useEffect(()=>setRestartConfirmed(false),[r?.id,pause?.id]);
  const canEdit=user.role!=='viewer';
  const action=(a:RunAction,data:ActionData={})=>mutate(()=>backend.runAction(a,r?.id??null,data));
  const faultStop=async()=>{if(r&&await action('stop',{fault:true}))onFaultIssue(r);};
  return <><div className="page-heading"><div><p className="eyebrow">JÁRATÁS / ELLENŐRZÉSI PROTOKOLL</p><h1>Checklistek</h1><p className="page-sub">Minden járatás egy indítási és egy leállítási ellenőrzéssel dokumentált.</p></div></div>
    <div className="wf-notice"><AlertTriangle size={18}/><span>A felület dokumentálja a fizikai indítást és leállítást. Nem vezérli a fékpadot, nem biztonsági retesz.</span></div>
    {!r?<section className="panel wf-panel"><h2>Nincs aktív járatás</h2><p className="muted">Új járatás csak szabad, leállított fékpadon nyitható.</p>{canEdit&&snap.state.status==='idle'&&(!creating?<button className="button primary" onClick={()=>setCreating(true)}><Plus size={18}/> Új járatás</button>:<><h3>Jelenlegi setup</h3><SetupForm initial={previous.setup} prefill={previous.source ? {source:previous.source,blank:previousSetup([],user).setup} : undefined} directory={snap.directory} counters={snap.engineCounters} busy={busy} label="Járatás létrehozása" onSave={async setup=>{const ok=await action('create',{setup});if(ok)setCreating(false);return ok;}}/><button className="button secondary" onClick={()=>setCreating(false)}>Mégse</button></>)}{snap.state.status!=='idle'&&<p className="muted">A főoldalon először rögzítsd a fékpad leállított állapotát.</p>}</section>:<>
      <section className="panel wf-panel"><div className="wf-heading"><div><p className="eyebrow">JÁRATÁS #{r.number}</p><h2>{stageName[r.stage]}</h2><p className="muted">{r.setup.purpose} · {dt(r.created_at)}</p></div><span className={`wf-stage wf-${r.stage}`}>{stageName[r.stage]}</span></div><RunTimeline r={r} snap={snap}/></section>
      <section className="panel wf-panel"><div className="wf-heading"><h2>Jelenlegi setup</h2>{canEdit&&r.stage==='preparing'&&<button className="button secondary" disabled={busy} onClick={()=>setEditing(!editing)}>{editing?'Mégse':'Szerkesztés'}</button>}</div>{editing&&r.stage==='preparing'?<SetupForm key={r.id} initial={r.setup} directory={snap.directory} counters={snap.engineCounters} busy={busy} label="Setup mentése" onSave={async setup=>{const ok=await action('setup',{setup});if(ok)setEditing(false);return ok;}}/>:<SetupDetails r={r}/>}</section>
      {r.stage==='preparing'&&<section className="panel wf-panel"><h2>Indítás előtti checklist</h2><BatchChecklist key={r.id+'-pre'} run={r} stage="preparing" user={user} busy={busy} canEdit={canEdit} editing={editing} mutate={mutate}/></section>}
      {r.stage==='ready'&&<section className="panel wf-panel"><h2>Indításra előkészítve</h2><p>Az indítás előtti checklist lezárva. A fizikai indítás megtörténtekor rögzítsd az indítást.</p>{canEdit&&<button className="button primary wf-full" disabled={busy} onClick={()=>void action('start')}><Power size={18}/> Indítás rögzítése</button>}</section>}
      {r.stage==='running'&&<section className="panel wf-panel"><h2>Járatás folyamatban</h2><p>Indítás időpontja: {dt(r.started_at)}</p>{canEdit&&<div className="wf-actions"><button className="button primary" disabled={busy} onClick={()=>void action('stop',{fault:false})}><Power size={18}/> Leállítás rögzítése</button><button className="button wf-pause-button" disabled={busy} onClick={()=>{if(window.confirm('A motort fizikailag leállítottátok? A járatás nyitva marad.'))void action('pause');}}><PauseCircle size={18}/> Hiba miatti szünet</button><button className="button secondary" disabled={busy} onClick={()=>void faultStop()}>Hiba miatti végleges leállítás</button></div>}</section>}
      {r.stage==='paused'&&<section className="panel wf-panel wf-paused-panel"><h2><PauseCircle size={22}/> Hiba miatti szünet</h2><p>A motor áll, a járatás és a setup nyitva marad. Szünet kezdete: {dt(pause?.started_at??null)}</p>{pause&&<div className="wf-pause-linked">{snap.issues.filter(i=>i.workflow_run_id===r.id&&i.workflow_pause_id===pause.id&&!i.deleted_at).map(i=><p key={i.id}><strong>{i.title}</strong> · {departmentLabel(i.responsible_department)}</p>)}{canEdit&&<button className="button secondary" disabled={busy} onClick={()=>onFaultIssue(r,pause.id)}><Plus size={18}/> Hibajegy felvétele</button>}</div>}{canEdit&&pause&&<><label className="wf-restart-check"><input type="checkbox" checked={restartConfirmed} disabled={busy} onChange={e=>setRestartConfirmed(e.target.checked)}/> Az újraindításhoz szükséges ellenőrzéseket elvégeztük, a fizikai indítás megtörtént.</label><div className="wf-actions"><button className="button primary" disabled={busy||!restartConfirmed} onClick={()=>void action('resume',{pause_id:pause.id,restart_confirmed:true})}><PlayCircle size={18}/> Járatás folytatásának rögzítése</button><button className="button secondary" disabled={busy} onClick={()=>void action('stop',{fault:true,pause_id:pause.id})}>Végleges leállítás</button></div></>}</section>}
      {r.stage==='shutdown'&&<section className="panel wf-panel"><h2>Leállítási checklist</h2>{r.stop_fault&&<div className="wf-notice"><AlertTriangle size={18}/><span>Hiba miatti leállítás. {snap.issues.some(i=>i.workflow_run_id===r.id&&!i.workflow_pause_id)?"Kapcsolt hibajegy rögzítve.":"Még nincs kapcsolt hibajegy."}</span>{canEdit&&<button className="button secondary" onClick={()=>onFaultIssue(r)}>Hibajegy felvétele</button>}</div>}<p className="muted">A következő járatás csak ennek lezárása után nyitható.</p><BatchChecklist key={r.id+'-post'} run={r} stage="shutdown" user={user} busy={busy} canEdit={canEdit} mutate={mutate}/></section>}
      {canEdit&&['preparing','ready'].includes(r.stage)&&<button className="button secondary wf-cancel" disabled={busy} onClick={()=>{if(window.confirm('Biztosan megszakítod az előkészítést? A naplóban megmarad.'))void action('cancel');}}><X size={18}/> Előkészítés megszakítása</button>}
    </>}
  </>;
}
export function RunHistory({snap,onActive,onFaultIssue}:{snap:Snapshot;onActive:()=>void;onFaultIssue?:(r:Run,pauseId?:string)=>void}) {
  const [search,setSearch]=useState('');const [filter,setFilter]=useState('all');
  const list=snap.workflowRuns.filter(r=>(filter==='all'||(filter==='open'?isOpen(r):r.stage===filter))&&`${r.number} ${engineLabel(r.setup)} ${r.setup.motor} ${r.setup.responsible_name} ${r.setup.purpose} ${r.setup.map} ${r.setup.attendees}`.toLocaleLowerCase('hu').includes(search.toLocaleLowerCase('hu')));
  return <><div className="page-heading"><div><p className="eyebrow">DOKUMENTÁCIÓ / JÁRATÁSI NAPLÓ</p><h1>Járatások</h1><p className="page-sub">A járatáshoz tartozó setup, indítási és leállítási ellenőrzések egy helyen.</p></div><button className="button primary" onClick={onActive}><ClipboardCheck size={18}/> Aktív / új járatás</button></div><section className="panel wf-panel"><div className="wf-form wf-filter"><label>Keresés<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Sorszám, felelős, cél, map..."/></label><label>Állapot<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Mind</option><option value="open">Aktív</option><option value="completed">Lezárt</option><option value="cancelled">Megszakított</option></select></label></div><p className="muted">{list.length} járatás</p>{!list.length&&<p className="empty">Nincs megjeleníthető járatás.</p>}{list.map(r=><details key={r.id} className="wf-history"><summary><History size={21}/><span><strong>#{r.number} · {r.setup.purpose}</strong><small>{dt(r.created_at)} · {r.setup.responsible_name}</small></span><span className={`wf-stage wf-${r.stage}`}>{stageName[r.stage]}</span><ChevronDown size={17}/></summary><div className="wf-history-body"><SetupDetails r={r}/><RunTimeline r={r} snap={snap} onFaultIssue={onFaultIssue}/>{r.stop_fault&&<div className="wf-fault-history"><strong>Hiba miatti leállítás</strong>{snap.issues.filter(i=>i.workflow_run_id===r.id&&!i.workflow_pause_id).length? snap.issues.filter(i=>i.workflow_run_id===r.id&&!i.workflow_pause_id).map(i=><p key={i.id}>{i.title} · {departmentLabel(i.responsible_department)} · {i.deleted_at?'Törölve (archivált)':i.status==='done'?'Megoldva':i.status==='in_progress'?'Folyamatban':'Aktív'}</p>):<p>Nincs kapcsolt hibajegy.</p>}{onFaultIssue&&<button className="button secondary" onClick={()=>onFaultIssue(r)}>Kapcsolt hibajegy felvétele</button>}</div>}{(r.pauses??[]).length>0&&<p>Hiba miatti szünetek: {(r.pauses??[]).length} db</p>}{documentedRunSeconds(r)!==null&&<p>Dokumentált járatási idő (szünetek nélkül): {documentedRunSeconds(r)} mp</p>}<h3>Indítás előtti checklist · v{r.pre_revision}</h3><Points items={r.pre_items} disabled history/><h3>Leállítási checklist · v{r.post_revision}</h3><Points items={r.post_items} disabled history/>{isOpen(r)&&<button className="button primary" onClick={onActive}>Aktív járatás megnyitása</button>}</div></details>)}</section><p className="muted">A V4 előtti, önálló checklistnaplók az adatbázisban megmaradnak, de nem párosíthatók automatikusan a járatásokhoz.</p></>;
}
function TemplateEditor({template,busy,mutate}:{template:WorkflowTemplate;busy:boolean;mutate:Props['mutate']}) {
  const [items,setItems]=useState<TemplatePoint[]>(template.items.map(i=>({...i})));
  const [revision,setRevision]=useState(template.revision);
  const changed=JSON.stringify(items)!==JSON.stringify(template.items);
  const stale=revision!==template.revision;
  const edit=(idx:number,k:'group'|'title',value:string)=>setItems(old=>old.map((i,n)=>n===idx?{...i,[k]:value}:i));
  const move=(idx:number,d:number)=>setItems(old=>{const next=[...old];const target=idx+d;if(target>=0&&target<next.length)[next[idx],next[target]]=[next[target],next[idx]];return next;});
  return <><div className="wf-heading"><p className="muted">{items.length} pont · szerkesztett verzió: {revision}</p><button className="button secondary" onClick={()=>{setItems(template.items.map(i=>({...i})));setRevision(template.revision);}}>Sablon újratöltése</button></div>{stale&&<p className="wf-notice">A sablon közben megváltozott. A mentéshez először töltsd újra.</p>}
    {items.map((i,idx)=><div className="wf-edit-row" key={i.id}><span className="wf-index">{idx+1}</span><label>Csoport<input maxLength={100} value={i.group} onChange={e=>edit(idx,'group',e.target.value)}/></label><label>Ellenőrzési pont<input maxLength={300} value={i.title} onChange={e=>edit(idx,'title',e.target.value)}/></label><div className="wf-edit-actions"><button className="button secondary" aria-label="Fel" disabled={idx===0||busy} onClick={()=>move(idx,-1)}><ArrowUp size={17}/></button><button className="button secondary" aria-label="Le" disabled={idx===items.length-1||busy} onClick={()=>move(idx,1)}><ArrowDown size={17}/></button><button className="button secondary" aria-label="Törlés" disabled={busy} onClick={()=>setItems(old=>old.filter(x=>x.id!==i.id))}><X size={17}/></button></div></div>)}
    <div className="wf-actions"><button className="button secondary" disabled={busy||items.length>=200} onClick={()=>setItems(old=>[...old,{id:globalThis.crypto?.randomUUID?.()??`point-${Date.now()}-${Math.random()}`,group:old[old.length-1]?.group??'Új csoport',title:''}])}><Plus size={18}/> Új pont</button><button className="button primary" disabled={busy||stale||!changed||!items.length||items.some(i=>!i.title.trim()||!i.group.trim())} onClick={async()=>{const ok=await mutate(()=>backend.saveWorkflowTemplate(template.kind,revision,items));if(ok)setRevision(revision+1);}}><Check size={18}/> Sablon mentése</button></div></>;
}
export function ChecklistAdmin({snap,user,busy,mutate}:Props) {
  const [kind,setKind]=useState<ChecklistKind>('pre_start');const [open,setOpen]=useState(false);
  if(user.role!=='admin')return null;const t=snap.workflowTemplates.find(x=>x.kind===kind);
  return <section className="panel wf-panel"><div className="wf-heading"><div><h2>Checklist sablonok</h2><p className="muted">A módosítások csak a következő új járatásokra érvényesek.</p></div><button className="button secondary" onClick={()=>setOpen(!open)}>{open?'Bezárás':'Szerkesztés'}</button></div>{open&&<><div className="checklist-picker"><button className={`checklist-tab ${kind==='pre_start'?'picked':''}`} onClick={()=>setKind('pre_start')}>Indítás előtti</button><button className={`checklist-tab ${kind==='shutdown'?'picked':''}`} onClick={()=>setKind('shutdown')}>Leállítási</button></div>{t&&<TemplateEditor key={kind} template={t} busy={busy} mutate={mutate}/>}</>}</section>;
}
