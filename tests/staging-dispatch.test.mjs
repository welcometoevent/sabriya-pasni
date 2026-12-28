import test from 'node:test';
import assert from 'node:assert/strict';
import {contactToken,stagingMessage,stagingProviders,createStagingDispatch} from '../supabase/functions/notice-staging-dispatch/worker.mjs';
const config={enabled:true,origin:'https://staging.welcometoevent.com',tokenSecret:'t'.repeat(40),workerSecret:'w'.repeat(40)};
const candidate={invitation_id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',revision:1,destination:'guest@example.invalid',job_id:null,kind:'verify'};
const id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
function fixture({c=candidate,ready=true,reserve=id,sendError=false}={}){
 const calls=[];
 const db={materialize:async()=>calls.push('materialize'),candidate:async()=>c,reserve:async(...a)=>{calls.push(['reserve',...a]);return reserve},ready:async()=>{calls.push('ready');return ready},finish:async(...a)=>{calls.push(['finish',...a]);return true}};
 const providers={resend:{send:async a=>{calls.push(['send',a]);if(sendError)throw Error('timeout');return {status:'accepted',provider:'resend',id}}}};
 return {calls,db,providers};
}
const request=(secret=config.workerSecret)=>new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer '+secret}});
test('disabled gate and independent auth never touch database or transport',async()=>{
 const f=fixture();assert.equal((await createStagingDispatch(f.db,{...config,enabled:false},f.providers)(request())).status,503);
 assert.equal((await createStagingDispatch(f.db,{...config,origin:'https://welcometoevent.com'},f.providers)(request())).status,503);
 assert.equal((await createStagingDispatch(f.db,config,f.providers)(request('bad'))).status,401);assert.deepEqual(f.calls,[]);
});
test('revision and channel purpose bound tokens; staging links only',async()=>{
 const args=[config.tokenSecret,candidate.invitation_id,'resend',1,'verify'];
 const token=await contactToken(...args);assert.equal(token,await contactToken(...args));
 for(const next of [[...args.slice(0,2),'twilio',1,'verify'],[...args.slice(0,3),2,'verify'],[...args.slice(0,4),'unsubscribe']])assert.notEqual(token,await contactToken(...next));
 const msg=stagingMessage(candidate,config.origin,token);assert.ok(msg.text.includes('/preferences/#v-'+token));assert.ok(msg.sms.length<=300);assert.throws(()=>stagingMessage(candidate,'https://welcometoevent.com',token));
});
test('reserve exact candidate and hashed proof, recheck then send, persist accepted not delivered',async()=>{
 const f=fixture();const r=await createStagingDispatch(f.db,config,f.providers)(request());
 assert.deepEqual(await r.json(),{mode:'allowlisted-staging',reserved:1,accepted:1,review:0});
 const [,reserve,ready,send,finish]=f.calls;assert.equal(reserve[2],candidate);assert.match(reserve[3],/^[a-f0-9]{64}$/);assert.equal(ready,'ready');
 const raw=send[1].message.text.match(/#v-([a-f0-9]{64})/)[1];assert.notEqual(raw,reserve[3]);assert.equal(send[1].destination,candidate.destination);assert.equal(send[1].idempotencyKey,'wte-staging-'+id);assert.deepEqual(finish,['finish',id,id]);
});
test('reservation denial and revoked consent prevent transport; ambiguous result is never retried',async()=>{
 for(const opts of [{reserve:null},{ready:false},{sendError:true}]){
  const f=fixture(opts);const r=await createStagingDispatch(f.db,config,f.providers)(request());assert.equal(r.status,200);
  assert.equal(f.calls.filter(x=>Array.isArray(x)&&x[0]==='send').length,opts.sendError?1:0);
  if(opts.ready===false||opts.sendError)assert.deepEqual(f.calls.at(-1),['finish',id,null]);
 }
});
test('verified reminder uses reusable unsubscribe token and bounded message without private invitation link',async()=>{
 const c={...candidate,job_id:id,kind:'event_reminder',event_title:'sensitive'};
 const f=fixture({c});await createStagingDispatch(f.db,config,f.providers)(request());
 const send=f.calls.find(x=>x[0]==='send')[1];assert.match(send.message.text,/#u-[a-f0-9]{64}/);assert.ok(!send.message.text.includes('sensitive'));
});
test('provider adapters use fixed destinations, callbacks, no redirects and idempotency header',async()=>{
 const calls=[],fetcher=async(url,opts)=>{calls.push([url,opts]);return new Response(JSON.stringify(url.includes('twilio')?{sid:'SM'+'a'.repeat(32)}:{id}),{status:200})};
 const p=stagingProviders({...config,email:{enabled:true,apiKey:'fake',from:'test@example.invalid'},sms:{enabled:true,accountSid:'AC'+'a'.repeat(32),authToken:'fake',messagingServiceSid:'MG'+'a'.repeat(32),statusCallback:'https://example.invalid/notice-provider-webhook/twilio-status'}},fetcher);
 const msg={subject:'test',text:'test',sms:'test'};await p.resend.send({destination:candidate.destination,message:msg,idempotencyKey:id});await p.twilio.send({destination:'+12025550123',message:msg});
 assert.equal(calls[0][1].headers['Idempotency-Key'],id);assert.equal(calls[0][1].redirect,'error');assert.equal(calls[1][1].body.get('StatusCallback'),'https://example.invalid/notice-provider-webhook/twilio-status');assert.equal(calls[1][1].redirect,'error');
});
test('approved private Netlify staging supports bounded links without widening dispatch to arbitrary hosts or ports',async()=>{
 const origin='https://welcometoevent-staging.netlify.app',f=fixture();
 const token=await contactToken(config.tokenSecret,candidate.invitation_id,'resend',1,'verify');
 const msg=stagingMessage(candidate,origin,token);assert.ok(msg.sms.includes(origin+'/preferences/#v-'));assert.ok(msg.sms.length<=300);
 for(const bad of ['https://other.netlify.app',origin+'.evil.test',origin+':444',origin+'/',origin+'?x=1','http://welcometoevent-staging.netlify.app','https://user@welcometoevent-staging.netlify.app','https://staging.welcometoevent.com:444']){
  assert.throws(()=>stagingMessage(candidate,bad,token));assert.equal((await createStagingDispatch(f.db,{...config,origin:bad},f.providers)(request())).status,503);
 }
 assert.deepEqual(f.calls,[]);
 assert.equal((await createStagingDispatch(f.db,{...config,origin,enabled:false},f.providers)(request())).status,503);
 assert.equal((await createStagingDispatch(f.db,{...config,origin},f.providers)(request('bad'))).status,401);
 assert.deepEqual(f.calls,[]);
 assert.deepEqual(await (await createStagingDispatch(f.db,{...config,origin},f.providers)(request())).json(),{mode:'allowlisted-staging',reserved:1,accepted:1,review:0});
});
