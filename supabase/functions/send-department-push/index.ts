import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

type Delivery={id:number;lease:string;event_id:string;issue_id:string;kind:string;endpoint:string;p256dh:string;auth:string};
const allowed=/^(fcm[.]googleapis[.]com|([a-z0-9-]+[.])*push[.]apple[.]com|([a-z0-9-]+[.])*push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com)$/;
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const secretMatches=async(a:string,b:string)=>{
 const encoder=new TextEncoder();
 const [x,y]=await Promise.all([a,b].map(s=>crypto.subtle.digest('SHA-256',encoder.encode(s))));
 let diff=0;const xx=new Uint8Array(x),yy=new Uint8Array(y);for(let i=0;i<xx.length;i++)diff|=xx[i]^yy[i];return diff===0;
};
Deno.serve(async req=>{
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 const secret=Deno.env.get('PUSH_WORKER_SECRET')??'';
 if(secret.length<32||!await secretMatches(req.headers.get('x-push-worker-secret')??'',secret))return json({error:'Unauthorized'},401);
 const publicKey=Deno.env.get('WEB_PUSH_PUBLIC_KEY')??'';
 const privateKey=Deno.env.get('WEB_PUSH_PRIVATE_KEY')??'';
 const subject=Deno.env.get('WEB_PUSH_SUBJECT')??'';
 if(!publicKey||!privateKey||!subject)return json({error:'Push keys not configured'},503);
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 const {data,error}=await db.rpc('claim_department_push');
 if(error)return json({error:'Unable to claim deliveries'},500);
 const rows=(data??[]) as Delivery[];
 const stats={sent:0,expired:0,retry:0,finalizeErrors:0};
 async function send(d:Delivery){
  let outcome:'sent'|'expired'|'retry'='retry';
  try{
   const u=new URL(d.endpoint);
   if(u.protocol!=='https:'||u.port||u.username||u.password||!allowed.test(u.hostname))throw Error('Unsupported push provider');
   const payload=JSON.stringify({kind:d.kind,issueId:d.issue_id,eventId:d.event_id});
   const details=webpush.generateRequestDetails({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth}},payload,{TTL:3600,urgency:'normal',contentEncoding:'aes128gcm',vapidDetails:{subject,publicKey,privateKey}});
   // Fetch with redirects disabled; do not allow user-provided arbitrary destinations.
   const headers=new Headers(details.headers as Record<string,string>);headers.delete('content-length');
   const response=await fetch(u,{method:'POST',headers,body:new Uint8Array(details.body),redirect:'error',signal:AbortSignal.timeout(8000)});
   outcome=response.ok?'sent':response.status===404||response.status===410?'expired':'retry';
   await response.body?.cancel();
  }catch{/* retry on temporary provider or configuration failure; no sensitive logs */}
  stats[outcome]++;
  const {error}=await db.rpc('finish_department_push',{p_id:d.id,p_lease:d.lease,p_result:outcome});
  if(error)stats.finalizeErrors++;
 }
 for(let i=0;i<rows.length;i+=5)await Promise.all(rows.slice(i,i+5).map(send));
 return json(stats);
});
