// Run with node tests/push-worker.cjs (no dependencies).
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
(async()=>{
 const handlers={};let notification,opened,focused=false,navigated;
 const scope='https://example.test/szengineWebPage/';
 const self={registration:{scope,showNotification:async(title,options)=>{notification={title,options}}},addEventListener:(name,fn)=>{handlers[name]=fn},clients:{matchAll:async()=>[],openWindow:async url=>{opened=url}},skipWaiting:async()=>{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/push-sw.js'),'utf8'),{self,URL});
 const fire=async(name,event)=>{let task;handlers[name]({...event,waitUntil:p=>{task=p}});await task;};
 const id='12345678-1234-1234-1234-123456789abc';
 await fire('push',{data:{json:()=>({kind:'department_changed',issueId:id,eventId:'42'})}});
 assert.equal(notification.title,'Hibajegy érkezett a részlegedhez');
 assert.equal(notification.options.tag,'issue-event-42');
 assert.equal(new URL(notification.options.data.url).searchParams.get('issue'),id);
 await fire('notificationclick',{notification:{close(){},data:notification.options.data}});
 assert.equal(opened,notification.options.data.url);
 await fire('notificationclick',{notification:{close(){},data:{url:'https://evil.test/'}}});
 assert.equal(opened,scope);
 self.clients.matchAll=async()=>[{url:scope,navigate:async url=>{navigated=url;return {focus:async()=>{focused=true}}}}];
 await fire('notificationclick',{notification:{close(){},data:notification.options.data}});
 assert.equal(navigated,notification.options.data.url);assert.equal(focused,true);
 await fire('push',{data:{json:()=>({kind:'comment',issueId:'not-an-id'})}});
 assert.equal(new URL(notification.options.data.url).searchParams.get('issue'),null);
 console.log('8 mocked Web Push service worker checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
