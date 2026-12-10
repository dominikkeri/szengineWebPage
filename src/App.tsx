import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import szengineMark from './assets/szengine-mark.svg';
import {
  Activity, AlertTriangle, ArrowRight, CalendarClock, Check, CheckCheck,
  ChevronDown, ChevronRight, CircleDot, ClipboardCheck, Clock3, Eye, EyeOff,
  FileWarning, History, LayoutDashboard, ListChecks, LockKeyhole, LogOut,
  Plus, Power, Radio, RefreshCw, Search, ShieldCheck, SlidersHorizontal, UserRound,
  UsersRound, Wrench, X, Trash2, MessageSquare, ArrowRightLeft, Download, Database, Bell,
} from 'lucide-react';
import { Workflow, RunHistory, ChecklistAdmin } from './Workflow';
import { isOpen, stageName, recordedEngineHours, validTenthHours, parseEngineHours, formatEngineHours, canCorrectEngine, motorLogKinds, motorLogLabels, type MotorLogKind, type MotorLogEntry, engineKey, type EngineMotor, type Run } from './lib/workflowTypes';
import { backend } from './lib/backend';
import { PushSettings } from './PushSettings';
import { disablePush } from './lib/pushNotifications';
import { archiveRecordCount, downloadHistoryArchive, type ArchiveExport } from './lib/historyArchive';
import { FREE_DATABASE_LIMIT_BYTES, formatMB, usagePercent, usageLevel, type DatabaseUsage } from './lib/databaseUsage';
import { visibleIssues, openIssues as listOpenIssues, relevantIssues, sortIssues } from './lib/issueVisibility';
import { toLocalDateTimeInput } from './lib/issueDateTime';
import { progressStages, progressIndex, MAX_ISSUE_COMMENT } from './lib/issueProgress';
import type { BenchStatus, Department, Issue, IssueActivity, IssueStatus, Priority, Profile, Role, Snapshot } from './lib/types';
import { departments, departmentLabel, departmentName, isDepartment, issueName, priorityName, roleName, statusName } from './lib/types';

type Tab = 'dashboard' | 'issues' | 'checklists' | 'runs' | 'members';
type Navigate = (tab: Tab, options?: { newIssue?: boolean; faultRun?: Run; faultPauseId?:string }) => void;
const statuses: BenchStatus[] = ['idle', 'maintenance', 'fault'];
const issueStatuses: IssueStatus[] = ['active', 'in_progress', 'done'];
const statusClass = (s: BenchStatus) => `status-${s}`;
const dateString = (iso: string | null) => iso ? new Date(iso).toLocaleString('hu-HU', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';
function relativeTime(iso: string | null, tick: number) {
  if (!iso) return 'Még nincs rögzített járatás';
  const seconds = Math.max(0, Math.floor((tick - new Date(iso).getTime()) / 1000));
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days} nap ${hours} óra ${minutes} perc` : hours ? `${hours} óra ${minutes} perc` : `${minutes} perc ${seconds % 60} mp`;
}
function errorMessage(e: unknown) { return e instanceof Error ? e.message : 'Ismeretlen hiba történt.'; }

function Brand({ compact = false }: { compact?: boolean }) {
  return <div className={`brand ${compact ? 'brand-compact' : ''}`}>
    <div className="brand-symbol"><img src={szengineMark} alt="SZEngine logo" /></div>
    <div><div className="brand-word">SZ<span>ENGINE</span></div><div className="brand-sub">TESTBENCH CONTROL</div></div>
  </div>;
}
function DepartmentOptions() {
  return <>{departments.map(d => <option key={d} value={d}>{departmentName[d]}</option>)}</>;
}
function Chip({ children, color = 'neutral' }: { children: ReactNode; color?: 'neutral' | 'green' | 'red' | 'amber' | 'blue' }) {
  return <span className={`chip chip-${color}`}>{children}</span>;
}
function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`panel ${className}`}>{children}</div>;
}
function SectionTitle({ icon, title, action }: { icon: ReactNode; title: string; action?: ReactNode }) {
  return <div className="section-title"><div className="section-title-left">{icon}<h2>{title}</h2></div>{action}</div>;
}

function Login({ onLogin }: { onLogin: (profile: Profile) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setLoading(true); setError('');
    try { onLogin(await backend.login(username.trim(), password)); }
    catch (ex) { setError(errorMessage(ex)); }
    finally { setLoading(false); }
  };
  return <main className="login-screen">
    <div className="login-strip" />
    <div className="login-top"><Brand /><span className="login-top-note"><span className="live-dot" /> SZENGINE / INTERNAL</span></div>
    <div className="login-layout">
      <section className="login-feature">
        <div className="hexagon hexagon-a" />
        <div className="hexagon hexagon-b" />
        <div className="hexagon hexagon-c" />
        <div className="hero-left-card">
          <div className="hero-left-badge">TESTBENCH</div>
          <p className="eyebrow">SZENGINE POWERTRAIN PLATFORM</p>
          <h1>A szó elszáll<br /> <span>Testbench Controll megmarad</span></h1>
          <p className="hero-desc">Élő állapotkövetés, hibadokumentáció, indítási és leállítási protokollok egy közös, belső felületen.</p>
          <div className="login-feature-grid">
            <div><Activity size={21} /><b>Állapotkövetés</b><span>Frissülő fékpadstátusz</span></div>
            <div><ListChecks size={21} /><b>Checklist</b><span>Dokumentált ellenőrzések</span></div>
            <div><ShieldCheck size={21} /><b>Hozzáférés</b><span>Felelős részlegek számára</span></div>
          </div>
          
        </div>
        <div className="hero-decor"><div className="hero-chart"><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/></div><div className="hero-decor-copy">TRACK. DOCUMENT. IMPROVE.<small>FORMULA STUDENT TESTBENCH MANAGEMENT</small></div></div>
      </section>
      <section className="login-box">
        <div className="login-icon"><LockKeyhole size={23} /></div>
        <p className="eyebrow">BIZTONSÁGOS BELÉPÉS</p>
        <h2>Üdvözlünk újra!</h2>
        <p className="muted">A fékpad kezelőfelülete csak jogosult csapattagok számára érhető el.</p>
        <form onSubmit={submit}>
          <label htmlFor="username">Felhasználónév</label>
          <div className="input-icon"><UserRound size={18}/><input id="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username} onChange={e => setUsername(e.target.value)} placeholder="felhasználónév" required /></div>
          <label htmlFor="password">Jelszó / hozzáférési kód</label>
          <div className="input-icon"><LockKeyhole size={18}/><input id="password" autoComplete="current-password" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="Hozzáférési kód" required /><button type="button" className="input-toggle" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Jelszó elrejtése" : "Jelszó mutatása"} aria-pressed={showPassword}>{showPassword ? <EyeOff size={17} /> : <Eye size={17}/>}</button></div>
          {error && <div className="form-error" role="alert"><AlertTriangle size={16} />{error}</div>}
          <button type="submit" className="button primary login-submit" disabled={loading}>{loading ? 'Bejelentkezés...' : 'Belépés a rendszerbe'} <ArrowRight size={17}/></button>
        </form>
        {backend.demoMode && <div className="demo-login"><strong><CircleDot size={14}/> DEMÓ ÜZEMMÓD</strong><p>A megjelenítéshez: <code>dominik</code> / <code>Demo12345!</code>.<br/>Operátor: <code>operator</code>; megfigyelő: <code>megfigyelo</code> (ugyanazzal a jelszóval).</p><small>A demó nem használ valódi hitelesítést vagy adatbázist.</small></div>}
        <p className="login-foot">Hozzáférésért fordulj a rendszer adminisztrátorához.</p><br /><p className="login-foot"><a href="mailto:dominik.keri@szengine.hu">dominik.keri@szengine.hu</a></p>
      </section>
    </div>
    <div className="login-bottom">© SZEngine · Testbench Management <span>INTERNAL OPERATIONS PLATFORM</span></div>
  </main>;
}

function Sidebar({ tab, setTab, user, logout, activeIssues }: { tab: Tab; setTab: (t: Tab) => void; user: Profile; logout: () => void; activeIssues: number }) {
  const nav: { tab: Tab; name: string; icon: ReactNode; count?: number }[] = [
    { tab: 'dashboard', name: 'Áttekintés', icon: <LayoutDashboard size={19}/> },
    { tab: 'issues', name: 'Hibajegyek', icon: <FileWarning size={19}/>, count: activeIssues },
    { tab: 'checklists', name: 'Checklistek', icon: <ClipboardCheck size={19}/> },
    { tab: 'runs', name: 'Járatások', icon: <History size={19}/> },
    ...(user.role === 'admin' ? [{ tab: 'members' as Tab, name: 'Admin', icon: <UsersRound size={19}/> }] : []),
  ];
  return <aside className="sidebar">
    <div className="sidebar-logo"><Brand /></div>
    <p className="nav-caption">MUNKATERÜLET</p>
    <nav aria-label="Oldalak" className="side-nav">
      {nav.map(x => <button key={x.tab} className={`nav-item ${tab === x.tab ? 'nav-active' : ''}`} onClick={() => setTab(x.tab)}>{x.icon}<span>{x.name}</span>{!!x.count && <span className="nav-count">{x.count}</span>}{tab === x.tab && <span className="nav-active-bar"/>}</button>)}
    </nav>
    <div className="sidebar-bottom">
      <div className="system-status"><span className="live-dot"/><div><strong>{backend.demoMode ? 'Demó megjelenítés' : 'Supabase kapcsolat'}</strong><small>{backend.demoMode ? 'Nincs távoli adatkapcsolat' : 'Supabase adatkapcsolat'}</small></div></div>
      <div className="sidebar-user"><div className="avatar">{user.username.slice(0, 2).toUpperCase()}</div><div className="user-lines"><strong>{user.username}</strong><small>{roleName[user.role]}</small></div><button title="Kijelentkezés" className="logout-icon" onClick={logout}><LogOut size={18}/></button></div>
    </div>
  </aside>;
}

function EngineHoursCard({snap,user,busy,mutate}:{snap:Snapshot;user:Profile;busy:boolean;mutate:(fn:()=>Promise<unknown>)=>Promise<boolean>}) {
  const active=snap.workflowRuns.find(isOpen);
  const latest=snap.workflowRuns.reduce<Run|undefined>((a,r)=>r.stage==='completed'&&(!a||r.number>a.number)?r:a,undefined);
  const [chosen,setChosen]=useState<EngineMotor|null>(null);
  const available=snap.engineCounters.filter(c=>c.is_active);
  const fallback=latest?engineKey(latest.setup):'';
  const motor=available.some(c=>c.motor===chosen)?chosen!:active?engineKey(active.setup):available.some(c=>c.motor===fallback)?fallback:available[0]?.motor??'';
  const counter=snap.engineCounters.find(c=>c.motor===motor);
  const stored=counter?.hours??null;
  const correctionAllowed=canCorrectEngine(motor,active);
  const [input,setInput]=useState('');
  const [reason,setReason]=useState('');
  const [editing,setEditing]=useState(false);
  useEffect(()=>{setInput(stored==null?'':stored.toFixed(1));setReason('');setEditing(false);},[motor,stored,active?.id]);
  const reading=active&&engineKey(active.setup)===motor?recordedEngineHours(active):null;
  const display=reading??stored;
  const awaiting=active?.stage==='shutdown'&&engineKey(active.setup)===motor;
  const candidate=parseEngineHours(input);
  const save=async(e:FormEvent)=>{e.preventDefault();if(!counter?.is_active||!validTenthHours(candidate)||!reason.trim()||!correctionAllowed)return;const ok=await mutate(()=>backend.correctEngineHours(motor,stored,candidate,reason.trim()));if(ok)setEditing(false);};
  return <Card className="stat-card engine-hours-card">
    <div className="stat-head"><span>MOTOR ÜZEMÓRA</span><div className="stat-icon stat-red"><Clock3 size={20}/></div></div>
    <div className="engine-hours-select"><label htmlFor="engine-motor-select">Kiválasztott motor</label><select id="engine-motor-select" value={motor} disabled={!available.length} onChange={e=>setChosen(e.target.value)}>{!motor&&<option value="">Nincs aktív motor</option>}{available.map(c=><option key={c.motor} value={c.motor}>{c.name}</option>)}</select></div>
    <div className="engine-hours-reading"><span className="engine-hours-caption">ÖSSZESÍTETT ÜZEMÓRA</span><strong className="stat-value">{formatEngineHours(display)}<span className="engine-hours-unit"> h</span></strong><small>{awaiting?'Záró üzemóra még nincs mentve':display===null?'Nincs megadott üzemóra':reading!==null?'Járatás kezdő üzemórája':'Utolsó mentett érték'}</small></div>
    {counter?.updated_at&&<small>Mentette: {counter.updated_name??'—'} · {dateString(counter.updated_at)}</small>}
    {user.role==='admin'&&(!editing?<button type="button" className="button secondary engine-hours-edit" disabled={busy||!correctionAllowed||!counter?.is_active} onClick={()=>setEditing(true)}><Clock3 size={16}/> Üzemóra módosítása</button>:<form className="engine-hours-form" onSubmit={save}><label htmlFor="engine-hours-value">Új üzemóra (h)</label><input id="engine-hours-value" type="text" inputMode="decimal" required value={input} onChange={e=>setInput(e.target.value)}/><label htmlFor="engine-hours-reason">Módosítás indoka</label><input id="engine-hours-reason" required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Pl. számláló korrekció"/><button className="button primary" disabled={busy||!correctionAllowed||!validTenthHours(candidate)||!reason.trim()} type="submit">Mentés</button><button type="button" className="button secondary" onClick={()=>setEditing(false)}>Mégse</button></form>)}
    {user.role==='admin'&&!correctionAllowed&&<small>Az aktuálisan járatott motor számlálója védett; a többi motor módosítható.</small>}{editing&&input.trim()!==''&&candidate===null&&<small role="alert">Adj meg egy tizedesjegyű értéket, pl. 12,5.</small>}
  </Card>;
}

function DatabaseUsagePanel({revision}:{revision:number}) {
  const [usage,setUsage]=useState<DatabaseUsage|null>(null);
  const [loading,setLoading]=useState(true);
  const [failure,setFailure]=useState('');
  const [manual,setManual]=useState(0);
  useEffect(()=>{
    let cancelled=false;
    setLoading(true);setFailure('');
    void backend.databaseUsage().then(data=>{if(!cancelled)setUsage(data);}).catch(e=>{if(!cancelled){setUsage(null);setFailure(e instanceof Error?e.message:String(e));}}).finally(()=>{if(!cancelled)setLoading(false);});
    return ()=>{cancelled=true;};
  },[revision,manual]);
  const percent=usage?usagePercent(usage.database_bytes):0;
  const level=usageLevel(percent);
  return <section className="db-usage-panel" aria-label="Adatbázis kihasználtsága">
    <div className="db-usage-heading"><h3>Adatbázis kihasználtsága</h3><button type="button" className="button secondary" disabled={loading} onClick={()=>setManual(n=>n+1)}><RefreshCw size={16}/> Frissítés</button></div>
    {usage&&<>
      <div className="db-usage-numbers"><div><strong>{formatMB(usage.database_bytes)}</strong><small>Aktuális adatbázisméret / {formatMB(FREE_DATABASE_LIMIT_BYTES)}</small></div><strong className={'db-usage-percent '+level}>{percent.toLocaleString('hu-HU',{maximumFractionDigits:2})}%</strong></div>
      <div className={'db-usage-track '+level} role="progressbar" aria-label="Free adatbáziskeret kihasználtsága" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,percent)} aria-valuetext={percent.toFixed(2)+'%'}><div style={{width:Math.min(100,percent)+'%'}}/></div>
      <div className="db-usage-caption"><span>{level==='critical'?'Kritikus kihasználtság':level==='warning'?'Magas kihasználtság':'Normál kihasználtság'}</span><span>Maradék a keretig: {formatMB(Math.max(0,FREE_DATABASE_LIMIT_BYTES-usage.database_bytes))}</span></div>
      <div className="db-usage-tables"><h4>Főbb adattáblák (indexekkel)</h4>{usage.tables.map(t=><div key={t.name}><span>{({issues:'Hibajegyek',issue_activity:'Kommentek és események',workflow_runs:'Járatások és checklistek',engine_hour_events:'Üzemóra-előzmények',status_events:'Fékpad állapotnapló',engine_counters:'Motorok'} as Record<string,string>)[t.name]??t.name}</span><strong>{formatMB(t.bytes)}</strong></div>)}</div>
      <small>Utolsó mérés: {dateString(usage.measured_at)}{loading?' · Frissítés folyamatban':''}</small>
    </>}
    {!usage&&<p className="muted" role="status">{loading?'Adatbázisméret lekérése…':failure?'A kihasználtság nem kérhető le: '+failure:'Demó módban nincs csatlakoztatott adatbázis.'}</p>}
    <p className="muted db-usage-note">Az 500 MB-os Free csomaghoz viszonyított aktuális PostgreSQL-adatbázisméret. Nem tartalmazza a WAL-t, a teljes lemezhasználatot vagy más adatbázisokat. Törlés után a fizikai méret nem feltétlenül csökken azonnal.</p>
  </section>;
}

function DatabaseAdmin({snap,busy,mutate}:{snap:Snapshot;busy:boolean;mutate:(fn:()=>Promise<unknown>)=>Promise<boolean>}) {
  const [backup,setBackup]=useState<ArchiveExport|null>(null);
  const [confirmed,setConfirmed]=useState(false);
  const [result,setResult]=useState('');
  const [usageRevision,setUsageRevision]=useState(0);
  const active=snap.workflowRuns.some(isOpen)||snap.state.status==='running';
  const exportHistory=async()=>{
    setBackup(null);setConfirmed(false);setResult('');
    await mutate(async()=>{const b=await backend.exportHistory();downloadHistoryArchive(b);setBackup(b);});
  };
  const purge=async()=>{
    if(busy||!backup||!confirmed||active||!archiveRecordCount(backup.data))return;
    if(!window.confirm('Biztosan végleg törlöd a mentésben szereplő összes hibajegyet és járatási előzményt? A művelet nem vonható vissza.'))return;
    const ok=await mutate(()=>backend.purgeHistory(backup.fingerprint));
    // A failed request may be stale or may have reached the server; require a fresh backup.
    setBackup(null);setConfirmed(false);
    if(ok){setResult('A mentéshez tartozó történeti adatok végleg törölve.');setUsageRevision(n=>n+1);}
  };
  return <Card className="database-admin-card">
    <SectionTitle icon={<Database size={20}/>} title="Adatbázis-karbantartás"/>
    <DatabaseUsagePanel revision={usageRevision}/>
    <p className="muted">Exportáld a teljes hibajegy- és járatási előzményt Excel (.xlsx) fájlba, majd külön megerősítéssel töröld a mentett adatokat a Supabase adatbázisból.</p>
    <div className="database-admin-counts"><div><small>Hibajegyek (töröltekkel)</small><strong>{snap.issues.length}</strong></div><div><small>Járatások</small><strong>{snap.workflowRuns.length}</strong></div><div><small>Hibaesemények és kommentek</small><strong>{snap.issueActivity.length}</strong></div></div>
    <p className="database-admin-note">A törlés a nyitott hibajegyeket is érinti. A felhasználók, sablonok, motorok, aktuális üzemóra-számlálók és a Motorlog megmaradnak.</p>
    <button className="button secondary" type="button" disabled={busy} onClick={()=>void exportHistory()}><Download size={18}/> 1. Excel-mentés letöltése</button>
    {backup&&<div className="database-admin-confirm">
      <strong>Mentés elkészítve · {archiveRecordCount(backup.data)} törölhető rekord</strong>
      <p className="muted">Ellenőrizd, hogy az Excel-fájl ténylegesen letöltődött és megnyitható. Ha azóta bármi módosult, a szerver elutasítja a törlést.</p>
      <label className="database-confirm-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Ellenőriztem és megőriztem a mentést.</label>
      <button type="button" className="button issue-delete-button" disabled={busy||active||!confirmed||!archiveRecordCount(backup.data)} onClick={()=>void purge()}><Trash2 size={18}/> 2. Előzmények végleges törlése</button>
    </div>}
    {active&&<p className="muted">Aktív járatás esetén csak mentés készíthető, törlés nem.</p>}
    {result&&<p role="status">{result}</p>}
  </Card>;
}

function EngineAdmin({snap,busy,mutate}:{snap:Snapshot;busy:boolean;mutate:(fn:()=>Promise<unknown>)=>Promise<boolean>}) {
  const [name,setName]=useState('');
  const active=snap.workflowRuns.some(isOpen);
  const submit=async(e:FormEvent)=>{e.preventDefault();if(!name.trim()||active)return;const ok=await mutate(()=>backend.manageEngine('create',null,name.trim()));if(ok)setName('');};
  return <Card className="engine-admin-card"><SectionTitle icon={<Wrench size={20}/>} title="Motorok kezelése"/>
    <p className="muted">Egyedi motorok hozzáadása és végleges törlése. Minden motor külön üzemóra-számlálót kap; a blokk típusa a járatás setupjában választható.</p>
    <form className="engine-admin-add" onSubmit={submit}><div className="form-field"><label htmlFor="new-engine-name">Motor neve</label><input id="new-engine-name" required maxLength={80} value={name} onChange={e=>setName(e.target.value)} placeholder="Pl. Autós motor, Padi motor"/></div><button className="button primary" type="submit" disabled={busy||active||!name.trim()}><Plus size={18}/> Motor hozzáadása</button></form>
    {active&&<p className="muted">Aktív járatás alatt a motornyilvántartás nem módosítható.</p>}
    <div className="engine-admin-list">{snap.engineCounters.map(c=><div className="engine-admin-row" key={c.motor}><div><strong>{c.name}</strong><small>{c.hours==null?'Nincs megadott üzemóra':formatEngineHours(c.hours)+' h'}{!c.is_active?' · Korábban archivált':''}</small></div><button type="button" className="button issue-delete-button" disabled={busy||active} onClick={()=>{if(window.confirm(`Végleg törlöd ezt a motort és a jelenlegi számlálóját: ${c.name}? A korábbi járatások és üzemóra-előzmények megmaradnak.`))void mutate(()=>backend.manageEngine('delete',c.motor));}}><Trash2 size={16}/> Törlés</button></div>)}{!snap.engineCounters.length&&<p className="muted">Nincs rögzített motor.</p>}</div>
  </Card>;
}

function MotorLogCard({snap,user,busy,mutate}:{snap:Snapshot;user:Profile;busy:boolean;mutate:(fn:()=>Promise<unknown>)=>Promise<boolean>}) {
  const [chosen,setChosen]=useState('');
  const [detail,setDetail]=useState<MotorLogEntry|null>(null);
  const detailDialog=useRef<HTMLDialogElement>(null);
  const showDetail=(entry:MotorLogEntry)=>{setDetail(entry);detailDialog.current?.showModal();};
  const available=snap.engineCounters.filter(c=>c.is_active);
  const known=new Map(snap.engineCounters.map(c=>[c.motor,c.name]));
  for(const entry of snap.motorLog)if(!known.has(entry.motor))known.set(entry.motor,entry.engine_name+' (törölt motor)');
  const motor=known.has(chosen)?chosen:available[0]?.motor??known.keys().next().value??'';
  const c=available.find(x=>x.motor===motor);
  const [hours,setHours]=useState('');
  const [kind,setKind]=useState<MotorLogKind>('modification');
  const [description,setDescription]=useState('');
  useEffect(()=>{setHours(c?.hours==null?'':c.hours.toFixed(1));setDescription('');},[motor]);
  const candidate=parseEngineHours(hours);
  const rows=snap.motorLog.filter(e=>e.motor===motor).sort((a,b)=>b.hours-a.hours||b.created_at.localeCompare(a.created_at));
  const submit=async(e:FormEvent)=>{e.preventDefault();if(!c||candidate===null||!description.trim()||busy)return;const ok=await mutate(()=>backend.addMotorLog(motor,candidate,kind,description.trim()));if(ok)setDescription('');};
  return <Card className="motor-log-card"><SectionTitle icon={<Wrench size={20}/>} title="Motorlog"/>
    <p className="muted">Blokkonkénti módosítások, karbantartások, üzemóra-korrekciók és járatási előzmények. A kézi naplóbejegyzés nem módosítja a számlálót.</p>
    <div className="form-field"><label htmlFor="motor-log-select">Motor / blokk</label><select id="motor-log-select" value={motor} onChange={e=>setChosen(e.target.value)}>{!motor&&<option value="">Nincs motor</option>}{Array.from(known,([id,name])=><option key={id} value={id}>{name}</option>)}</select></div>
    {c&&<p>Aktuális mentett üzemóra: <strong>{formatEngineHours(c.hours)} h</strong></p>}
    {c&&user.role!=='viewer'&&<form className="wf-form motor-log-form" onSubmit={submit}>
      <label>Üzemóra (h)<input required inputMode="decimal" value={hours} onChange={e=>setHours(e.target.value)} placeholder="12,5"/></label>
      <label>Esemény típusa<select value={kind} onChange={e=>setKind(e.target.value as MotorLogKind)}>{motorLogKinds.map(k=><option key={k} value={k}>{motorLogLabels[k]}</option>)}</select></label>
      <label className="wf-wide">Elvégzett munka<textarea required maxLength={4000} rows={3} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Mit módosítottatok a motoron?"/></label>
      {hours.trim()!==''&&candidate===null&&<p className="wf-wide wf-hours-error">Legfeljebb egy tizedesjegyet adj meg.</p>}
      <button className="button primary wf-wide" disabled={busy||candidate===null||!description.trim()}><Plus size={18}/> Motorlog-bejegyzés mentése</button>
    </form>}
    {rows.length>3&&<p className="motor-log-scroll-hint muted">{rows.length} bejegyzés · A továbbiakért görgess a listában.</p>}
    {rows.length?<div key={motor} className="motor-log-list" role="region" aria-label="Motorlog bejegyzései" tabIndex={rows.length>3?0:undefined}>{rows.map(e=><button type="button" key={e.id} className="motor-log-row motor-log-entry" onClick={()=>showDetail(e)} aria-label={formatEngineHours(e.hours)+' h – '+motorLogLabels[e.kind]+' – részletek'}><strong className="motor-log-hours">{formatEngineHours(e.hours)} h</strong><div className="motor-log-summary"><strong>{motorLogLabels[e.kind]}</strong><p>{e.description}</p>{e.old_hours!=null&&<small>Előző üzemóra: {formatEngineHours(e.old_hours)} h</small>}<small>{e.actor_name} · {dateString(e.created_at)}</small><span className="motor-log-detail-link">Részletek</span></div></button>)}</div>:<p className="muted">Még nincs bejegyzés ehhez a motorhoz.</p>}
    <dialog ref={detailDialog} className="motor-log-dialog" aria-label="Motorlog-bejegyzés részletei" onClose={()=>setDetail(null)}>
      {detail&&<><h3>{motorLogLabels[detail.kind]}</h3><p><strong>{formatEngineHours(detail.hours)} h</strong> · {detail.engine_name}</p><p className="motor-log-full-description">{detail.description}</p>{detail.old_hours!=null&&<p>Előző üzemóra: {formatEngineHours(detail.old_hours)} h</p>}<p className="muted">{detail.actor_name} · {dateString(detail.created_at)}</p></>}
      <button type="button" className="button secondary" onClick={()=>detailDialog.current?.close()}>Bezárás</button>
    </dialog>
  </Card>;
}

function Dashboard({ snap, user, tick, mutate, navigate, busy }: { snap: Snapshot; user: Profile; tick: number; mutate: (fn: () => Promise<unknown>) => Promise<boolean>; navigate: Navigate; busy: boolean }) {
  const [pendingStatus, setPendingStatus] = useState<BenchStatus>(snap.state.status);
  const [note, setNote] = useState(snap.state.note);
  useEffect(() => { setPendingStatus(snap.state.status); setNote(snap.state.note); }, [snap.state.status, snap.state.note]);
  const canEdit = user.role !== 'viewer';
  const openIssues = listOpenIssues(snap.issues);
  const department = snap.currentDepartment === undefined ? user.department : snap.currentDepartment;
  const relevant = relevantIssues(snap.issues, department, user.role === 'admin');
  const relevantTitle = department === 'leadership' ? 'Összes nyitott hibajegy – Vezetőség' : department ? `Saját részleg hibái – ${departmentLabel(department)}` : user.role === 'admin' ? 'Összes nyitott hibajegy' : 'Saját részleg hibái';
  const activeRun = snap.workflowRuns.find(isOpen);
  return <>
    <div className="page-heading"><div><p className="eyebrow">POWERTRAIN / TESTBENCH</p><h1>Fékpad áttekintés</h1><p className="page-sub">A mérőrendszer aktuális állapota és legfontosabb információi.</p></div><Chip color={backend.demoMode ? 'amber' : 'green'}><Radio size={13}/>{backend.demoMode ? 'DEMÓ ADATOK' : 'ÉLŐ ADATKAPCSOLAT'}</Chip></div>
    <Card className={`hero-status ${statusClass(snap.state.status)}`}>
      <div className="hero-upper"><div className="hero-label"><Activity size={17}/> FÉKPAD ÜZEMI ÁLLAPOT</div><span className="hero-timestamp"><Clock3 size={15}/> Utolsó frissítés: {dateString(snap.state.updated_at)}</span></div>
      <div className="hero-center"><div className="pulse-ring"><Power size={47}/></div><div><p className="state-overline">AKTUÁLIS ÁLLAPOT</p><h2>{activeRun?.stage==='paused'?'Hiba miatti szünet':statusName[snap.state.status]}</h2><p>{snap.state.note || 'Nincs hozzáadott megjegyzés az aktuális állapothoz.'}</p></div></div>
    </Card>
    <div className="stat-grid">
      <Card className="stat-card"><div className="stat-head"><span>LEGUTÓBBI JÁRATÁS ÓTA</span><div className="stat-icon stat-red"><Clock3 size={20}/></div></div><strong className="stat-value elapsed">{relativeTime(snap.state.last_run_at, tick)}</strong><small>{snap.state.last_run_at ? `Utolsó leállítás: ${dateString(snap.state.last_run_at)}` : 'Nincs még rögzített leállítás'}</small></Card>
      <Card className="stat-card"><div className="stat-head"><span>NYITOTT HIBAJEGYEK</span><div className="stat-icon stat-amber"><AlertTriangle size={20}/></div></div><strong className="stat-value">{openIssues.length.toString().padStart(2, '0')}</strong><small>{openIssues.filter(i => i.priority === 'high').length} magas prioritású · {department && department !== 'leadership' ? `${relevant.length} saját részleg` : 'összes részleg'}</small></Card>
      <EngineHoursCard snap={snap} user={user} busy={busy} mutate={mutate}/>
    </div>
    <MotorLogCard snap={snap} user={user} busy={busy} mutate={mutate}/>
    <Card className="status-edit-panel">
      {activeRun ? <div className="wf-dashboard-link"><div><strong>Járatás #{activeRun.number} – {stageName[activeRun.stage]}</strong><p className="muted">Az állapot módosítása a járatási folyamatban történik.</p></div><button className="button primary" onClick={()=>navigate('checklists')}>Aktív járatás <ArrowRight size={17}/></button></div> : canEdit ? <div className="status-editor"><div><span className="editor-label">ÁLLAPOT MÓDOSÍTÁSA</span><div className="status-options">{statuses.map(s => <button type="button" key={s} onClick={() => setPendingStatus(s)} aria-pressed={pendingStatus === s} className={`status-option ${pendingStatus === s ? 'chosen' : ''}`}>{statusName[s]}</button>)}</div></div><div className="status-note-wrap"><label htmlFor="state-note">Megjegyzés</label><div className="note-apply"><input id="state-note" maxLength={500} placeholder="Pl. mérésre előkészítve" value={note} onChange={e => setNote(e.target.value)}/><button className="button primary" disabled={busy || (pendingStatus === snap.state.status && note === snap.state.note)} onClick={() => mutate(() => backend.setStatus(pendingStatus, note, user))}>Mentés <Check size={16}/></button></div></div></div> : <div className="read-only-hint"><Eye size={16}/> Megtekintési jogosultság. Állapotmódosításhoz operátori hozzáférés szükséges.</div>}
    </Card>
    <div className="dashboard-lower">
      <Card className="details-panel"><SectionTitle icon={<FileWarning size={20}/>} title={relevantTitle} action={<button className="text-action" onClick={() => navigate('issues')}>Összes megtekintése <ChevronRight size={16}/></button>}/>
        <div className="issue-preview-list">{relevant.length ? relevant.map(i => <div key={i.id} className="issue-preview"><span className={`issue-dot priority-${i.priority}`}/><div className="issue-preview-main"><strong>{i.title}</strong><small>{departmentLabel(i.responsible_department)} · {priorityName[i.priority]} prioritás · {dateString(i.created_at)}</small></div><Chip color={i.status === 'done' ? 'green' : i.status === 'in_progress' ? 'blue' : 'red'}>{issueName[i.status]}</Chip></div>) : <div className="empty">{!department && user.role !== 'admin' ? 'Nincs hozzárendelt részleged. Kérd az adminisztrátort a beállításra.' : 'Nincs nyitott hibajegy.'}</div>}</div>
      </Card>
      <Card className="details-panel"><SectionTitle icon={<ClipboardCheck size={20}/>} title="Gyors elérés"/>
        <button className="quick-link" onClick={() => navigate('checklists')}><span className="quick-icon"><CheckCheck size={22}/></span><span><strong>Aktív / új járatás</strong><small>Indítási és leállítási ellenőrzések</small></span><ArrowRight size={18}/></button>
        <button className="quick-link" onClick={() => navigate('runs')}><span className="quick-icon"><Power size={22}/></span><span><strong>Járatási napló</strong><small>Korábbi párosított checklistek</small></span><ArrowRight size={18}/></button>
        {canEdit && <button className="quick-link" onClick={() => navigate('issues', { newIssue: true })}><span className="quick-icon"><FileWarning size={22}/></span><span><strong>Hiba felvétele</strong><small>Új rendellenesség dokumentálása</small></span><ArrowRight size={18}/></button>}
      </Card>
    </div>
    <Card className="history-panel"><SectionTitle icon={<History size={19}/>} title="Legutóbbi állapotváltozások"/>{snap.events.length ? <div className="history-row-wrap">{snap.events.slice(0, 4).map(e => <div className="history-row" key={e.id}><span className={`event-marker ${statusClass(e.to_status)}`}/><div><strong>{statusName[e.from_status]} <ArrowRight size={13}/> {statusName[e.to_status]}</strong>{e.note && <small>{e.note}</small>}</div><time>{dateString(e.changed_at)}</time></div>)}</div> : <p className="muted">Még nincs rögzített állapotváltozás.</p>}</Card>
  </>;
}

function Issues({ snap, user, mutate, busy, initialNew = false, faultRun, faultPauseId, onReturn, selectedIssue }: { selectedIssue?:string|null; snap: Snapshot; user: Profile; initialNew?: boolean; faultRun?: Run; faultPauseId?:string; onReturn: () => void; mutate: (fn: () => Promise<unknown>) => Promise<boolean>; busy: boolean }) {
  const [newOpen, setNewOpen] = useState(initialNew && user.role !== 'viewer');
  const [title, setTitle] = useState(faultRun ? `Járatás #${faultRun.number} – ${faultPauseId?'hiba miatti szünet':'hiba miatti leállítás'}` : '');
  const [description, setDescription] = useState(faultRun ? `Járatás #${faultRun.number}\nCél: ${faultRun.setup.purpose}\nHiba leírása: ` : '');
  const [priority, setPriority] = useState<Priority>(faultRun ? 'high' : 'medium');
  const [department, setDepartment] = useState<Department | ''>('');
  const [departmentFilter, setDepartmentFilter] = useState<Department | 'all' | 'unassigned'>('all');
  const [estimate, setEstimate] = useState('');
  const [filter, setFilter] = useState<'all' | IssueStatus>('all');
  const [search, setSearch] = useState('');
  const canEdit = user.role !== 'viewer';
  const [showDeleted, setShowDeleted] = useState(false);
  const activeTickets = visibleIssues(snap.issues);
  const filtered = sortIssues((showDeleted && user.role === 'admin' ? snap.issues.filter(i => !!i.deleted_at) : activeTickets).filter(i => (filter === 'all' || i.status === filter) && (departmentFilter === 'all' || (departmentFilter === 'unassigned' ? !i.responsible_department : i.responsible_department === departmentFilter)) && `${i.title} ${i.description} ${departmentLabel(i.responsible_department)}`.toLocaleLowerCase('hu').includes(search.toLocaleLowerCase('hu'))));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isDepartment(department)) return;
    const ok = await mutate(() => backend.addIssue({ title: title.trim(), description: description.trim(), priority, responsible_department: department, estimated_fix_at: estimate ? new Date(estimate).toISOString() : null, ...(faultRun ? {workflow_run_id:faultRun.id,...(faultPauseId?{workflow_pause_id:faultPauseId}:{})} : {}) }, user));
    if (ok) { if(faultRun){onReturn();return;} setNewOpen(false); setTitle(''); setDescription(''); setEstimate(''); setDepartment(''); }
  };
  return <>
    <div className="page-heading"><div><p className="eyebrow">DOKUMENTÁCIÓ / HIBAKÖVETÉS</p><h1>Hibajegyek</h1><p className="page-sub">Rögzítsd, kövesd és zárd le a fékpad hibáit.</p></div>{canEdit && <button className="button primary" onClick={() => setNewOpen(!newOpen)}><Plus size={18}/> Új hiba felvétele</button>}</div>
    {faultRun&&<div className="wf-notice"><AlertTriangle size={18}/><span>Járatás #{faultRun.number} – a hibajegy {faultPauseId?'ehhez a szünethez':'ehhez a járatáshoz'} lesz kapcsolva. Mentés után visszatérsz a járatáshoz.</span><button className="button secondary" onClick={onReturn}>Vissza a checklisthez</button></div>}
    {newOpen && <Card className="form-panel"><SectionTitle icon={<Plus size={19}/>} title="Új hibajegy létrehozása" action={<button className="icon-btn" onClick={() => setNewOpen(false)}><X size={19}/></button>}/><form onSubmit={submit} className="issue-form"><div className="form-field wide"><label>Hiba megnevezése</label><input required minLength={3} maxLength={150} value={title} onChange={e => setTitle(e.target.value)} placeholder="Pl. nyomásszenzor hibás jel"/></div><div className="form-field wide"><label>Leírás</label><textarea rows={3} maxLength={4000} value={description} onChange={e => setDescription(e.target.value)} placeholder="Mi történt, milyen körülmények között?"/></div><div className="form-field"><label>Prioritás</label><select value={priority} onChange={e => setPriority(e.target.value as Priority)}><option value="low">Alacsony</option><option value="medium">Közepes</option><option value="high">Magas</option></select></div><div className="form-field"><label htmlFor="issue-department">Felelős részleg *</label><select id="issue-department" required value={department} onChange={e => setDepartment(e.target.value as Department | '')}><option value="">Válassz részleget...</option><DepartmentOptions/></select></div><div className="form-field"><label>Tervezett megoldási idő (opcionális)</label><input type="datetime-local" value={estimate} onChange={e => setEstimate(e.target.value)}/></div><button className="button primary" disabled={busy || !isDepartment(department)} type="submit"><Check size={17}/> Hiba rögzítése</button></form></Card>}
    <Card className="list-panel"><div className="filter-bar"><div className="search-box"><Search size={18}/><input placeholder="Keresés a hibák között..." value={search} onChange={e => setSearch(e.target.value)}/></div><div className="filter-select"><SlidersHorizontal size={17}/><select value={filter} onChange={e => setFilter(e.target.value as typeof filter)}><option value="all">Minden állapot</option>{issueStatuses.map(s => <option key={s} value={s}>{issueName[s]}</option>)}</select><ChevronDown size={14}/></div><div className="filter-select"><select aria-label="Szűrés felelős részleg szerint" value={departmentFilter} onChange={e => setDepartmentFilter(e.target.value as typeof departmentFilter)}><option value="all">Minden részleg</option><DepartmentOptions/><option value="unassigned">Nincs hozzárendelve</option></select><ChevronDown size={14}/></div></div>{user.role === 'admin' && <div className="issue-deleted-filter"><label><input type="checkbox" checked={showDeleted} onChange={e => setShowDeleted(e.target.checked)}/> Törölt hibajegyek megjelenítése</label></div>}
      <div className="issues-list">{filtered.length ? filtered.map(issue => <IssueRow key={issue.id} initialExpanded={issue.id===selectedIssue} issue={issue} activity={snap.issueActivity.filter(e => e.issue_id === issue.id)} creatorName={issue.created_name ?? snap.members.find(p => p.id === issue.created_by)?.username ?? snap.directory.find(p => p.id === issue.created_by)?.username ?? (issue.created_by === user.id ? user.username : undefined)} deletedByName={snap.members.find(p => p.id === issue.deleted_by)?.username ?? snap.directory.find(p => p.id === issue.deleted_by)?.username} runNumber={snap.workflowRuns.find(r => r.id === issue.workflow_run_id)?.number} canEdit={canEdit && !issue.deleted_at} canDelete={user.role === 'admin' && !issue.deleted_at} busy={busy} mutate={mutate}/>) : <div className="empty padded">A szűrésnek megfelelő hibajegy nem található.</div>}</div>
      <div className="list-foot">{filtered.length} hibajegy megjelenítve · {listOpenIssues(snap.issues).length} nyitott</div>
    </Card>
  </>;
}
function IssueDetailField({ label, children }: { label: string; children: ReactNode }) {
  return <div className="issue-detail-field"><dt>{label}</dt><dd>{children}</dd></div>;
}

function IssueProgress({ issue, activity, canEdit, busy, mutate }: {
  issue: Issue; activity: IssueActivity[]; canEdit: boolean; busy: boolean;
  mutate: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [next, setNext] = useState<IssueStatus>(issue.status);
  const [comment, setComment] = useState('');
  useEffect(() => setNext(issue.status), [issue.status]);
  const step = progressIndex(issue.status);
  const changed = next !== issue.status;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || (!changed && !comment.trim())) return;
    const ok = await mutate(() => backend.updateIssueProgress(issue.id, issue.status, next, comment));
    if (ok) setComment('');
  };
  return <section className="issue-progress-panel">
    <h3><Activity size={18}/> Előrehaladás és kommentek</h3>
    <ol className="issue-progress-steps" aria-label="Hibajegy előrehaladása">
      {progressStages.map((s, i) => <li key={s} className={i < step ? 'step-complete' : i === step ? 'step-current' : 'step-future'} aria-current={i === step ? 'step' : undefined}><span className="issue-step-circle">{i < step || s === 'done' && i === step ? <Check size={18}/> : i + 1}</span><strong>{issueName[s]}</strong></li>)}
    </ol>
    {canEdit && <form className="issue-progress-form" onSubmit={submit}>
      <div className="form-field"><label htmlFor={`progress-${issue.id}`}>Állapot</label><select id={`progress-${issue.id}`} value={next} disabled={busy} onChange={e => setNext(e.target.value as IssueStatus)}>{progressStages.map(s => <option key={s} value={s}>{issueName[s]}</option>)}</select></div>
      <div className="form-field"><label htmlFor={`comment-${issue.id}`}>Komment {changed ? '(opcionális)' : ''}</label><textarea id={`comment-${issue.id}`} rows={3} maxLength={MAX_ISSUE_COMMENT} value={comment} disabled={busy} onChange={e => setComment(e.target.value)} placeholder="Mi történt, mit ellenőriztél, mi a következő lépés?"/><small className="issue-comment-count">{comment.length}/{MAX_ISSUE_COMMENT}</small></div>
      <button className="button primary" type="submit" disabled={busy || (!changed && !comment.trim())}><MessageSquare size={17}/>{changed ? 'Állapot mentése' : 'Komment küldése'}</button>
    </form>}
    <h4>Eseménynapló</h4>
    <ol className="issue-activity-list">
      {[...activity].sort((a,b) => a.created_at.localeCompare(b.created_at) || a.id-b.id).map(ev => <li key={ev.id}>
        <div className="issue-activity-marker">{ev.kind === 'comment' ? <MessageSquare size={17}/> : ev.kind === 'created' ? <Plus size={17}/> : ev.kind === 'department_changed' ? <ArrowRightLeft size={17}/> : <Activity size={17}/>}</div>
        <div className="issue-activity-content">
          <div className="issue-activity-meta"><strong>{ev.actor_name ?? 'Rendszer'}</strong><time dateTime={ev.created_at}>{dateString(ev.created_at)}</time></div>
          {ev.kind === 'created' && <p>Hibajegy létrehozva.{ev.to_department && <> Felelős részleg: <strong>{departmentLabel(ev.to_department)}</strong>.</>}</p>}
          {ev.kind === 'baseline' && <p>Állapot az előzménykövetés bevezetésekor: <strong>{ev.to_status && issueName[ev.to_status]}</strong>. Korábbi állapotváltások nem ismertek.</p>}
          {ev.kind === 'status_changed' && <p>Állapotváltozás: <strong>{ev.from_status && issueName[ev.from_status]} → {ev.to_status && issueName[ev.to_status]}</strong></p>}
          {ev.kind === 'department_changed' && <><p className="issue-handoff-event">Hibajegy átadva: <strong>{departmentLabel(ev.from_department)} → {departmentLabel(ev.to_department)}</strong></p>{ev.body&&<p className="issue-comment-body">{ev.body}</p>}</>}
          {ev.kind === 'comment' && <p className="issue-comment-body">{ev.body}</p>}
        </div>
      </li>)}
      {!activity.length && <li className="muted">Még nincs rögzített esemény.</li>}
    </ol>
  </section>;
}

function IssueHandoff({issue,busy,mutate}:{issue:Issue;busy:boolean;mutate:(fn:()=>Promise<unknown>)=>Promise<boolean>}) {
  const [target,setTarget]=useState<Department|''>('');
  const [comment,setComment]=useState('');
  useEffect(()=>{setTarget('');setComment('');},[issue.responsible_department,issue.status]);
  const valid=isDepartment(target)&&target!==issue.responsible_department;
  const submit=async(e:FormEvent)=>{
    e.preventDefault();
    if(busy||issue.status==='done'||!isDepartment(target)||!valid)return;
    const ok=await mutate(()=>backend.handoffIssue(issue.id,issue.responsible_department,issue.status,target,comment));
    if(ok){setTarget('');setComment('');}
  };
  return <section className="issue-handoff-panel">
    <h3><ArrowRightLeft size={18}/> Átadás másik részlegnek</h3>
    <div className="issue-handoff-current"><span>Jelenlegi felelős részleg</span><strong>{departmentLabel(issue.responsible_department)}</strong></div>
    {issue.status==='done'?<p className="muted">Megoldott hibajegy átadásához először nyisd újra a hibajegyet.</p>:<form className="issue-handoff-form" onSubmit={submit}>
      <div className="form-field"><label htmlFor={`handoff-dept-${issue.id}`}>Átvevő részleg</label><select required id={`handoff-dept-${issue.id}`} value={target} disabled={busy} onChange={e=>{const d=e.target.value;setTarget(isDepartment(d)?d:'');}}><option value="">Válassz részleget...</option>{departments.filter(d=>d!==issue.responsible_department).map(d=><option key={d} value={d}>{departmentLabel(d)}</option>)}</select></div>
      <div className="form-field"><label htmlFor={`handoff-comment-${issue.id}`}>Átadási megjegyzés (opcionális)</label><textarea id={`handoff-comment-${issue.id}`} rows={3} maxLength={MAX_ISSUE_COMMENT} value={comment} disabled={busy} onChange={e=>setComment(e.target.value)} placeholder="Mi készült el, mit kell a következő részlegnek elvégeznie?"/><small className="issue-comment-count">{comment.length}/{MAX_ISSUE_COMMENT}</small></div>
      <p className="muted">Az átadás után a hibajegy Folyamatban állapotú lesz, és az új részleg áttekintőoldalán jelenik meg. Az átadás és a megjegyzés az eseménynaplóban megmarad.</p>
      <button className="button primary" type="submit" disabled={busy||!valid||comment.length>MAX_ISSUE_COMMENT}><ArrowRightLeft size={17}/> Hibajegy átadása</button>
    </form>}
  </section>;
}

function IssueRow({ issue, activity, creatorName, deletedByName, runNumber, canEdit, canDelete, busy, mutate, initialExpanded=false }: {
  initialExpanded?:boolean;
  issue: Issue; activity: IssueActivity[]; creatorName?: string; deletedByName?: string; runNumber?: number;
  canEdit: boolean; canDelete: boolean; busy: boolean;
  mutate: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const [expanded, setExpanded] = useState(initialExpanded);
  const [date, setDate] = useState(() => toLocalDateTimeInput(issue.estimated_fix_at));
  useEffect(() => { setDate(toLocalDateTimeInput(issue.estimated_fix_at)); }, [issue.estimated_fix_at]);
  const shortId = issue.id.slice(0, 8).toUpperCase();
  const statusColor = issue.deleted_at ? 'neutral' : issue.status === 'done' ? 'green' : issue.status === 'in_progress' ? 'blue' : 'red';
  const priorityColor = issue.priority === 'high' ? 'red' : issue.priority === 'medium' ? 'amber' : 'neutral';
  const statusLabel = issue.deleted_at ? 'Törölve' : issueName[issue.status];
  const overdue = !issue.deleted_at && issue.status !== 'done' && !!issue.estimated_fix_at && Date.parse(issue.estimated_fix_at) < Date.now();
  const dateChanged = date !== toLocalDateTimeInput(issue.estimated_fix_at);
  const detailId = `issue-detail-${issue.id}`;
  useEffect(()=>{
    if(!initialExpanded)return;
    const frame=requestAnimationFrame(()=>document.getElementById(detailId)?.scrollIntoView({block:'start'}));
    return ()=>cancelAnimationFrame(frame);
  },[initialExpanded,detailId]);

  return <div className={`issue-card issue-detail-card ${expanded ? 'expanded' : ''}`}>
    <button type="button" className="issue-row-top" aria-expanded={expanded} aria-controls={detailId} onClick={() => setExpanded(!expanded)}>
      <span className={`issue-priority-rail priority-${issue.priority}`}/>
      <span className="issue-summary">
        <strong>{issue.title}</strong>
        <span>#{shortId} · {dateString(issue.created_at)}</span>
        <span className="issue-department">Felelős: {departmentLabel(issue.responsible_department)}</span>
      </span>
      <span className="issue-row-tags">
        <Chip color={priorityColor}>{priorityName[issue.priority]} prioritás</Chip>
        <Chip color={statusColor}>{statusLabel}</Chip>
      </span>
      <ChevronDown size={20} className={expanded ? 'rotated' : ''}/>
    </button>
    <div id={detailId} hidden={!expanded}>
      {expanded && <section className="issue-expanded issue-detail" aria-label="Hibajegy részletei">
        <div className="issue-detail-intro"><span className="issue-detail-kicker">HIBAJEGY RÉSZLETEI / #{shortId}</span><h2>{issue.title}</h2></div>
        {issue.deleted_at && <div className="issue-detail-notice"><Trash2 size={18}/><span>Archivált, törölt hibajegy. A dokumentáció csak olvasható.</span></div>}
        <div className="issue-detail-layout">
          <section className="issue-description-panel">
            <h3><FileWarning size={18}/> Hibaleírás</h3>
            <p className="issue-description-text">{issue.description.trim() || 'A hibához nem tartozik részletes leírás.'}</p>
          </section>
          <section className="issue-detail-info">
            <h3><CalendarClock size={18}/> Hibajegy adatai</h3>
            <dl className="issue-detail-grid">
              <IssueDetailField label="Felelős részleg">{departmentLabel(issue.responsible_department)}</IssueDetailField>
              <IssueDetailField label="Prioritás"><Chip color={priorityColor}>{priorityName[issue.priority]}</Chip></IssueDetailField>
              <IssueDetailField label="Állapot"><Chip color={statusColor}>{statusLabel}</Chip></IssueDetailField>
              <IssueDetailField label="Rögzítette">{creatorName ?? 'Név nem elérhető'}</IssueDetailField>
              <IssueDetailField label="Létrehozva">{dateString(issue.created_at)}</IssueDetailField>
              <IssueDetailField label="Utolsó frissítés">{dateString(issue.updated_at)}</IssueDetailField>
              <IssueDetailField label="Tervezett megoldás"><span className={overdue ? 'issue-overdue' : ''}>{issue.estimated_fix_at ? dateString(issue.estimated_fix_at) : 'Nincs megadva'}</span>{overdue && <small className="issue-overdue">Lejárt határidő</small>}</IssueDetailField>
              <IssueDetailField label="Kapcsolódó járatás">{issue.workflow_run_id ? (runNumber !== undefined ? `#${runNumber} · Járatási napló` : 'Kapcsolt járatás') : 'Nincs kapcsolt járatás'}</IssueDetailField>
              {issue.deleted_at && <><IssueDetailField label="Törlés időpontja">{dateString(issue.deleted_at)}</IssueDetailField><IssueDetailField label="Törölte">{deletedByName ?? 'Név nem elérhető'}</IssueDetailField></>}
            </dl>
          </section>
        </div>
        <IssueProgress issue={issue} activity={activity} canEdit={canEdit} busy={busy} mutate={mutate}/>
        {canEdit && <IssueHandoff issue={issue} busy={busy} mutate={mutate}/>}
        {canEdit && <section className="issue-detail-editor">
          <h3><SlidersHorizontal size={18}/> Hibajegy kezelése</h3>
          <div className="issue-controls">
            <div className="form-field issue-deadline-editor"><label htmlFor={`date-${issue.id}`}>Tervezett megoldás</label><div className="inline-date"><input id={`date-${issue.id}`} type="datetime-local" value={date} disabled={busy} onChange={e => setDate(e.target.value)}/><button type="button" className="button secondary" disabled={busy || !dateChanged} onClick={() => mutate(() => backend.updateIssue(issue.id, { estimated_fix_at: date ? new Date(date).toISOString() : null }))}>Mentés</button></div></div>
          </div>
        </section>}
        {canDelete && <div className="issue-delete-actions"><button type="button" className="button issue-delete-button" disabled={busy} onClick={() => { if (window.confirm(`Biztosan törlöd a következő hibajegyet?\n${issue.title}\nAz archív dokumentáció megmarad.`)) void mutate(() => backend.deleteIssue(issue.id)); }}><Trash2 size={17}/> Hibajegy törlése</button></div>}
      </section>}
    </div>
  </div>;
}

function Members({ snap, user, mutate, busy }: { snap: Snapshot; user: Profile; mutate: (fn: () => Promise<unknown>) => Promise<boolean>; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [department, setDepartment] = useState<Department | ''>('');
  const [search, setSearch] = useState('');
  const filtered = snap.members.filter(p => `${p.username} ${p.email} ${departmentLabel(p.department)}`.toLowerCase().includes(search.toLowerCase()));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isDepartment(department)) return;
    const ok = await mutate(() => backend.createMember({ username: username.trim().toLowerCase(), email: email.trim(), password, role, department }));
    if (ok) { setOpen(false); setUsername(''); setEmail(''); setPassword(''); setRole('viewer'); setDepartment(''); }
  };
  return <>
    <div className="page-heading"><div><p className="eyebrow">ADMINISZTRÁCIÓ / HOZZÁFÉRÉS</p><h1>Adminisztráció</h1><p className="page-sub">Felhasználók, motorok, checklist sablonok és adatbázis-karbantartás.</p></div><button className="button primary" onClick={() => setOpen(!open)}><Plus size={18}/> Új felhasználó</button></div>
    <div className="role-grid"><Card className="role-card"><div className="role-icon admin-icon"><ShieldCheck size={21}/></div><h3>Adminisztrátor</h3><p>Felhasználó- és jogosultságkezelés, valamint minden operátori művelet.</p></Card><Card className="role-card"><div className="role-icon operator-icon"><Wrench size={21}/></div><h3>Operátor</h3><p>Fékpadállapot módosítása, hibák kezelése és checklistek végrehajtása.</p></Card><Card className="role-card"><div className="role-icon viewer-icon"><Eye size={21}/></div><h3>Megfigyelő</h3><p>Állapotok, hibák és ellenőrzések megtekintése; módosítás nélkül.</p></Card></div>
    {open && <Card className="form-panel"><SectionTitle icon={<Plus size={19}/>} title="Új felhasználó hozzáadása" action={<button className="icon-btn" onClick={() => setOpen(false)}><X size={18}/></button>}/><form onSubmit={submit} className="member-form"><div className="form-field"><label>Felhasználónév (3–30, kisbetű)</label><input required pattern="[a-z0-9._-]{3,30}" value={username} onChange={e => setUsername(e.target.value)} placeholder="pl. elek.bela"/></div><div className="form-field"><label>Email-cím (belső Auth-azonosító)</label><input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="csapattag@example.com"/></div><div className="form-field"><label>Kezdeti jelszó (minimum 10 karakter)</label><input required type="password" minLength={10} value={password} onChange={e => setPassword(e.target.value)} placeholder="Legalább 10 karakter"/></div><div className="form-field"><label>Jogosultság</label><select value={role} onChange={e => setRole(e.target.value as Role)}><option value="viewer">Megfigyelő</option><option value="operator">Operátor</option><option value="admin">Adminisztrátor</option></select></div><div className="form-field"><label htmlFor="member-department">Részleg *</label><select id="member-department" required value={department} onChange={e => setDepartment(e.target.value as Department | '')}><option value="">Válassz részleget...</option><DepartmentOptions/></select></div><div className="form-hint"><ShieldCheck size={16}/> A fiók létrehozása csak az adminisztrátori szerverfunkción keresztül történhet.</div><button type="submit" className="button primary" disabled={busy || !isDepartment(department)}><Plus size={17}/> Felhasználó létrehozása</button></form></Card>}
    <Card className="list-panel"><SectionTitle icon={<UsersRound size={20}/>} title={`Csapattagok (${snap.members.length})`}/><div className="filter-bar"><div className="search-box"><Search size={18}/><input placeholder="Felhasználó keresése..." value={search} onChange={e => setSearch(e.target.value)}/></div></div><div className="member-table-wrap"><table className="member-table"><thead><tr><th>Felhasználó</th><th>Jogosultság</th><th>Részleg</th><th>Állapot</th><th>Regisztráció</th></tr></thead><tbody>{filtered.map(p => <tr key={p.id}><td className="member-person"><div className="member-id"><span className="avatar avatar-small">{p.username.slice(0,2).toUpperCase()}</span><div><strong>{p.username} {p.id === user.id && <span className="self-label">(te)</span>}</strong><small>{p.email}</small></div></div></td><td className="member-role"><span className="mobile-field-label">Jogosultság</span><select aria-label={`${p.username} jogosultsága`} className="table-select" disabled={busy || p.id === user.id} value={p.role} onChange={e => mutate(() => backend.editMember(p.id, { role: e.target.value as Role }))}><option value="viewer">Megfigyelő</option><option value="operator">Operátor</option><option value="admin">Adminisztrátor</option></select></td><td className="member-department"><span className="mobile-field-label">Részleg</span><select aria-label={`${p.username} részlege`} className="table-select" disabled={busy} value={p.department ?? ''} onChange={e => {const d = e.target.value; if (isDepartment(d)) void mutate(() => backend.editMember(p.id, { department: d }));}}><option value="" disabled>Nincs hozzárendelve</option><DepartmentOptions/></select></td><td className="member-state"><span className="mobile-field-label">Fiókállapot</span><button aria-label={`${p.username} fiókállapota`} aria-pressed={p.is_active} className={`account-toggle ${p.is_active ? 'enabled' : 'disabled'}`} disabled={busy || p.id === user.id} onClick={() => mutate(() => backend.editMember(p.id, { is_active: !p.is_active }))}><span className="toggle-track"/><span>{p.is_active ? 'Aktív' : 'Letiltva'}</span></button></td><td className="member-date"><span className="mobile-field-label">Regisztráció</span>{dateString(p.created_at)}</td></tr>)}</tbody></table>{!filtered.length && <div className="empty padded">Nem található megfelelő felhasználó.</div>}</div></Card>
  </>;
}

export default function App() {
  const [user, setUser] = useState<Profile | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [tab, setTab] = useState<Tab>(()=>new URLSearchParams(location.search).get('tab')==='issues'?'issues':'dashboard');
  const [selectedIssue,setSelectedIssue]=useState(()=>new URLSearchParams(location.search).get('issue'));
  const [pushOpen,setPushOpen]=useState(false);
  const [initialNew, setInitialNew] = useState(false);
  const [faultRun,setFaultRun]=useState<Run|undefined>(undefined);
  const [faultPauseId,setFaultPauseId]=useState<string|undefined>(undefined);
  const navigate: Navigate = (next, options) => {
    setSelectedIssue(null);setPushOpen(false);
    if(location.search)window.history.replaceState(null,'',location.pathname+location.hash);
    setInitialNew(!!options?.newIssue);
    setFaultRun(options?.faultRun);setFaultPauseId(options?.faultPauseId);
    setTab(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(Date.now());

  const refresh = useCallback(async () => {
    if (!user) return;
    try { const data = await backend.load(user); setSnap(data); }
    catch (e) { setError(errorMessage(e)); }
  }, [user]);

  useEffect(() => {
    let mounted = true;
    backend.currentUser().then(p => { if (mounted) setUser(p); }).catch(() => {}).finally(() => { if (mounted) setInitializing(false); });
    return () => { mounted = false; };
  }, []);
  useEffect(() => {
    if (!user) return;
    void refresh();
    const unsubscribe = backend.subscribe(() => void refresh());
    const timer = setInterval(() => setTick(Date.now()), 1000);
    return () => { unsubscribe(); clearInterval(timer); };
  }, [user, refresh]);
  const mutate = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); await refresh(); return true; }
    catch (e) { setError(errorMessage(e)); return false; }
    finally { setBusy(false); }
  }, [refresh]);
  const logout = async () => {
    try { await disablePush(); await backend.logout(); setUser(null); setSnap(null); setPushOpen(false); setTab('dashboard');setSelectedIssue(null); }
    catch (e) { setError(errorMessage(e)); }
  };
  const activeIssues = useMemo(() => snap ? listOpenIssues(snap.issues).length : 0, [snap]);
  if (initializing) return <div className="loading-screen"><Brand/><span><RefreshCw size={17} className="spin"/> Rendszer betöltése...</span></div>;
  if (!user) return <Login onLogin={p => { setUser(p); setError(''); }} />;
  return <div className="app-shell"><Sidebar tab={tab} setTab={navigate} user={user} logout={() => void logout()} activeIssues={activeIssues}/><main className="main-area"><div className="topbar"><div className="mobile-brand"><Brand compact/></div><div className="breadcrumb"><span>SZENGINE</span><ChevronRight size={15}/><span>TESTBENCH</span><ChevronRight size={15}/><strong>{tab === 'dashboard' ? 'Áttekintés' : tab === 'issues' ? 'Hibajegyek' : tab === 'checklists' ? 'Checklistek' : tab === 'runs' ? 'Járatások' : 'Admin'}</strong></div><div className="topbar-right"><span className="topbar-date">{new Date(tick).toLocaleDateString('hu-HU', { month: 'long', day: 'numeric', weekday: 'long' })}</span><button type="button" className="top-push" aria-label="Értesítési beállítások" aria-expanded={pushOpen} title="Értesítési beállítások" onClick={()=>setPushOpen(v=>!v)}><Bell size={20}/></button><button className="top-refresh" aria-label="Frissítés" title="Adatok frissítése" onClick={() => void refresh()}><RefreshCw size={17}/></button><div className="topbar-avatar" title={`${user.username} · ${roleName[user.role]}`}>{user.username.slice(0,2).toUpperCase()}</div><button className="mobile-logout" aria-label="Kijelentkezés" title="Kijelentkezés" onClick={() => void logout()}><LogOut size={21}/></button></div></div><nav className="mobile-nav" aria-label="Mobil navigáció">
    <button aria-current={tab === 'dashboard' ? 'page' : undefined} className={tab === 'dashboard' ? 'active' : ''} onClick={() => navigate('dashboard')}><LayoutDashboard size={21}/><span>Főoldal</span></button>
    <button aria-current={tab === 'issues' ? 'page' : undefined} className={tab === 'issues' ? 'active' : ''} onClick={() => navigate('issues')}><span className="mobile-nav-icon"><FileWarning size={21}/>{activeIssues > 0 && <span className="mobile-count">{activeIssues > 99 ? '99+' : activeIssues}</span>}</span><span>Hibák</span></button>
    <button aria-current={tab === 'checklists' ? 'page' : undefined} className={tab === 'checklists' ? 'active' : ''} onClick={() => navigate('checklists')}><ClipboardCheck size={21}/><span>Checklist</span></button>
    <button aria-current={tab === 'runs' ? 'page' : undefined} className={tab === 'runs' ? 'active' : ''} onClick={() => navigate('runs')}><History size={21}/><span>Járatások</span></button>
    {user.role === 'admin' && <button aria-current={tab === 'members' ? 'page' : undefined} className={tab === 'members' ? 'active' : ''} onClick={() => navigate('members')}><UsersRound size={21}/><span>Admin</span></button>}
    </nav><div className="content">
    {pushOpen&&<PushSettings key={user.id} department={snap?.currentDepartment===undefined?user.department:snap.currentDepartment}/>}
    {error && <div className="global-error" role="alert"><AlertTriangle size={17}/><span>{error}</span><button onClick={() => setError('')} aria-label="Hibaüzenet bezárása"><X size={17}/></button></div>}
    {!snap ? <div className="content-loading"><RefreshCw size={23} className="spin"/> Adatok betöltése...</div> : <>
      {tab === 'dashboard' && <Dashboard snap={snap} user={user} tick={tick} mutate={mutate} navigate={navigate} busy={busy}/>}
      {tab === 'issues' && <Issues key={faultPauseId??faultRun?.id??selectedIssue??"general"} selectedIssue={selectedIssue} initialNew={initialNew} faultRun={faultRun} faultPauseId={faultPauseId} onReturn={()=>navigate(snap.workflowRuns.some(r=>r.id===faultRun?.id&&isOpen(r))?'checklists':'runs')} snap={snap} user={user} mutate={mutate} busy={busy}/>}
      {tab === 'checklists' && <Workflow onFaultIssue={(r,pauseId)=>navigate('issues',{newIssue:true,faultRun:r,faultPauseId:pauseId})} snap={snap} user={user} mutate={mutate} busy={busy}/>}
      {tab === 'runs' && <RunHistory snap={snap} onActive={()=>navigate('checklists')} onFaultIssue={user.role!=='viewer'?(r,pauseId)=>navigate('issues',{newIssue:true,faultRun:r,faultPauseId:pauseId}):undefined}/>}
      {tab === 'members' && user.role === 'admin' && <><Members snap={snap} user={user} mutate={mutate} busy={busy}/><EngineAdmin snap={snap} mutate={mutate} busy={busy}/><DatabaseAdmin snap={snap} mutate={mutate} busy={busy}/><ChecklistAdmin snap={snap} user={user} mutate={mutate} busy={busy}/></>}
      <footer className="content-footer"><span>SZENGINE / TESTBENCH MANAGEMENT SYSTEM</span><span>V 0.5.0 · {backend.demoMode ? 'PREVIEW MODE' : 'SUPABASE CONNECTED'}</span></footer>
    </>}
  </div></main></div>;
}
