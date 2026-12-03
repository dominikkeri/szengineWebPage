/* Push-only service worker: never cache application or authenticated responses. */
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
  let data={};
  try{data=event.data?.json()??{};}catch{/* generic notification */}
  const valid=typeof data.issueId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.issueId);
  const titles={created:'Új hibajegy',department_changed:'Hibajegy érkezett a részlegedhez',comment:'Új komment a hibajegyhez',done:'Hibajegy megoldva'};
  const title=Object.prototype.hasOwnProperty.call(titles,data.kind)?titles[data.kind]:'SZEngine értesítés';
  const base=self.registration.scope;
  const body='Nyisd meg a SZEngine alkalmazást a részletekért.';
  const target=new URL(base);target.searchParams.set('tab','issues');if(valid)target.searchParams.set('issue',data.issueId);
  event.waitUntil(self.registration.showNotification(title,{body,icon:new URL('icons/icon-192.png',base).href,badge:new URL('icons/icon-192.png',base).href,tag:typeof data.eventId==='string'?'issue-event-'+data.eventId:'szengine-update',data:{url:target.href}}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const base=new URL(self.registration.scope);
    let target=new URL(base);
    try{const u=new URL(event.notification.data?.url);if(u.origin===base.origin&&u.pathname===base.pathname)target=u;}catch{/* safe default */}
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const client=clients.find(c=>{const u=new URL(c.url);return u.origin===base.origin&&u.pathname.startsWith(base.pathname);});
    if(client){try{const navigated=await client.navigate(target.href);if(navigated){await navigated.focus();return;}}catch{/* open fresh window */}}
    await self.clients.openWindow(target.href);
  })());
});
