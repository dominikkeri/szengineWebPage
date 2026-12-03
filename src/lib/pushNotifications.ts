import { demoMode, supabase } from './supabase';

const key=import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY?.trim()??'';
const base=()=>new URL(import.meta.env.BASE_URL,window.location.origin).href;
export const pushConfigured=()=>!demoMode&&!!key;
export const pushSupported=()=>window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
export const needsHomeScreen=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)&&!window.matchMedia('(display-mode: standalone)').matches&&!(navigator as Navigator&{standalone?:boolean}).standalone;
function decode(value:string):ArrayBuffer {
  const b=atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'='));
  const out=new Uint8Array(b.length);for(let i=0;i<b.length;i++)out[i]=b.charCodeAt(i);return out.buffer;
}
const fail=(error:{message:string}|null)=>{if(error)throw Error(error.message);};
export async function registerPushWorker(){
  if(!pushSupported()||!pushConfigured()||needsHomeScreen())return null;
  await navigator.serviceWorker.register(new URL('push-sw.js',base()).href,{scope:base()});
  return navigator.serviceWorker.ready;
}
export async function pushStatus(reg:ServiceWorkerRegistration):Promise<boolean>{
  const s=await reg.pushManager.getSubscription();
  if(!s||!supabase||Notification.permission!=='granted')return false;
  const {data,error}=await supabase.rpc('my_push_subscription_active',{p_endpoint:s.endpoint});
  fail(error);return data===true;
}
// Call directly inside the enable button's click handler, before any asynchronous work.
export async function enablePush(reg:ServiceWorkerRegistration){
  if(!supabase||!key)throw Error('Az értesítések még nincsenek konfigurálva.');
  const permission=await Notification.requestPermission();
  if(permission!=='granted')throw Error('Az értesítési engedély nincs megadva.');
  const old=await reg.pushManager.getSubscription();
  const applicationServerKey=decode(key);
  let s=old;
  if(s){
    const oldKey=s.options.applicationServerKey;
    if(oldKey&&new Uint8Array(oldKey).join(',')!==new Uint8Array(applicationServerKey).join(',')){
      const {error}=await supabase.rpc('remove_my_push_subscription',{p_endpoint:s.endpoint});fail(error);
      if(!await s.unsubscribe())throw Error('A régi feliratkozás nem távolítható el.');
      s=null;
    }
  }
  s??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
  const data=s.toJSON();
  if(!data.keys?.p256dh||!data.keys.auth)throw Error('A böngésző nem adott érvényes push kulcsokat.');
  const {error}=await supabase.rpc('save_my_push_subscription',{p_endpoint:s.endpoint,p_p256dh:data.keys.p256dh,p_auth:data.keys.auth});
  fail(error);
}
export async function disablePush(reg?:ServiceWorkerRegistration|null){
  if(!supabase||!('serviceWorker' in navigator))return;
  const worker=reg??await navigator.serviceWorker.getRegistration(base());
  const s=await worker?.pushManager.getSubscription();
  if(!s)return;
  // Either server removal or browser unsubscription prevents future delivery.
  let removed=false,unsubscribed=false;
  try{const {error}=await supabase.rpc('remove_my_push_subscription',{p_endpoint:s.endpoint});removed=!error;}catch{/* browser fallback */}
  try{unsubscribed=await s.unsubscribe()||!await worker?.pushManager.getSubscription();}catch{/* server fallback */}
  if(!removed&&!unsubscribed)throw Error('Az eszköz értesítéseit nem sikerült kikapcsolni. Próbáld újra.');
}
