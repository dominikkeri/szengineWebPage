import { useEffect,useState } from 'react';
import { Bell,RefreshCw } from 'lucide-react';
import { departmentLabel,type Department } from './lib/types';
import { disablePush,enablePush,needsHomeScreen,pushConfigured,pushStatus,pushSupported,registerPushWorker } from './lib/pushNotifications';

export function PushSettings({department}:{department:Department|null|undefined}){
  const [reg,setReg]=useState<ServiceWorkerRegistration|null>(null);
  const [enabled,setEnabled]=useState(false);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [revision,setRevision]=useState(0);
  const home=needsHomeScreen(),supported=pushSupported(),configured=pushConfigured();
  useEffect(()=>{
    let active=true;
    setLoading(true);setError('');setReg(null);setEnabled(false);
    if(home||!supported||!configured){setLoading(false);return;}
    const timer=window.setTimeout(()=>{if(active){setLoading(false);setError('A háttérszolgáltatás még nem érhető el. Frissítsd az alkalmazást.');}},12000);
    void registerPushWorker().then(async r=>{
      if(!active)return;
      setReg(r);
      if(r){const value=await pushStatus(r);if(active)setEnabled(value);}
    }).catch(e=>{if(active)setError(e instanceof Error?e.message:String(e));}).finally(()=>{if(active){window.clearTimeout(timer);setLoading(false);}});
    return()=>{active=false;window.clearTimeout(timer);};
  },[home,supported,configured,revision]);
  const toggle=async()=>{
    if(!reg||busy||(!department&&!enabled))return;
    setBusy(true);setError('');
    try{
      if(enabled){await disablePush(reg);setEnabled(false);}
      else{await enablePush(reg);setEnabled(true);}
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  };
  return <section className="push-settings" aria-label="Push értesítések">
    <div className="push-settings-head"><Bell size={20}/><h3>Részlegértesítések</h3></div>
    <p>Új hibajegyek, átvételek, kommentek és lezárások {department==='leadership'?'minden részlegnél.':'a saját részlegednél.'}</p>
    <div className="push-settings-dept"><span>Saját részleg</span><strong>{departmentLabel(department)}</strong></div>
    {home?<p>iPhone-on a főképernyőre telepített SZEngine alkalmazásból engedélyezd az értesítéseket.</p>:!supported?<p>Ez a böngésző vagy eszköz nem támogatja a Web Push értesítéseket.</p>:!configured?<p>Az értesítési szolgáltatás még nincs beállítva.</p>:<>
      <p role="status">{loading?'Értesítések ellenőrzése…':enabled?'Értesítések bekapcsolva ezen az eszközön.':!department?'Az adminisztrátornak először részleget kell hozzád rendelnie.':Notification.permission==='denied'?'Az értesítéseket a rendszerbeállításokban kell engedélyezned.':'Értesítések kikapcsolva ezen az eszközön.'}</p>
      <button type="button" className={'button '+(enabled?'secondary':'primary')} disabled={loading||busy||!reg||(!enabled&&(!department||Notification.permission==='denied'))} onClick={()=>void toggle()}><Bell size={17}/>{busy?'Feldolgozás…':enabled?'Értesítések kikapcsolása':'Értesítések engedélyezése'}</button>
      {error&&<button type="button" className="button secondary" disabled={busy||loading} onClick={()=>setRevision(n=>n+1)}><RefreshCw size={16}/> Újrapróbálás</button>}
    </>}
    {error&&<p role="alert" className="push-settings-error">{error}</p>}
    <small>A beállítás eszközönként érvényes. Kijelentkezéskor kikapcsoljuk az adott eszköz feliratkozását. A kézbesítés nem garantált, nem helyettesít biztonsági riasztást.</small>
  </section>;
}
