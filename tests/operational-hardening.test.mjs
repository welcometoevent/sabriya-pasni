import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../supabase/functions/invitations/handler.mjs';
import {createNotificationHandler} from '../supabase/functions/notifications/handler.mjs';
import {createTicketHandler} from '../supabase/functions/ticketing/handler.mjs';
import {createOpsStatusHandler} from '../supabase/functions/ops-status/handler.mjs';
const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',secret='o'.repeat(64),worker='w'.repeat(64);
const req=(body,headers={})=>new Request('http://localhost/api',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
for(const [name,factory,action] of [['invitations',createHandler,'admin.list'],['notifications',createNotificationHandler,'admin.history'],['ticketing',createTicketHandler,'admin.summary']]){
 test(name+' rejects throttled or oversized bearer before Auth request',async()=>{
  const calls=[];
  const handler=factory({admit:async(...args)=>{calls.push(args);return false},authenticate:async()=>{throw Error('Auth should not run')}});
  const body={action,event_id:id};
  assert.equal((await handler(req(body,{authorization:'Bearer '+'a'.repeat(8193)}))).status,401);assert.deepEqual(calls,[]);
  const r=await handler(req(body,{authorization:'Bearer fake'}));assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'60');assert.equal(r.headers.get('access-control-expose-headers'),'Retry-After');assert.deepEqual(calls,[['auth:'+name,120]]);
  assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.equal(r.headers.get('referrer-policy'),'no-referrer');
 });
 test(name+' requires exact JSON media type',async()=>{
  const handler=factory({});
  const rejected=await handler(req({action},{'Content-Type':'application/jsonp'}));assert.equal(rejected.status,415);assert.equal(rejected.headers.get('retry-after'),null);
  assert.equal((await handler(req({action:'unknown'},{'Content-Type':'Application/JSON; charset=utf-8'}))).status,400);
 });
}
const snapshot={observed_at:'2026-12-22T10:00:00Z',notifications:{provider_accepted:0,provider_delivered:0,provider_review:0,estimated_cost_micros_today:0,due_schedules:2,due_jobs:3,stale_leases:0,failed_jobs:1,guest_email:'private@example.invalid'},sandbox:{held:1,ambiguous_creates:2,overdue_sessions:1,review_required:3,account_id:'acct_Private'},admission:{window_start:'2026-12-22T10:00:00Z',guest_owner_requests:3,sandbox_requests:2,token_hash:'secret'}};
test('ops status requires independent secret, returns only aggregate allowlist',async()=>{
 let calls=0;const db={snapshot:async()=>{calls++;return snapshot}};
 for(const settings of [{},{secret:'short'},{secret,workerSecret:secret}])assert.equal((await createOpsStatusHandler(db,settings)(req({},{authorization:'Bearer '+secret}))).status,401);
 const handler=createOpsStatusHandler(db,{secret,workerSecret:worker});
 assert.equal((await handler(req({},{authorization:'Bearer '+worker}))).status,401);assert.equal(calls,0);
 const r=await handler(req({},{authorization:'Bearer '+secret}));assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
 const data=await r.json();assert.equal(data.notifications.mode,'mock');assert.equal(data.sandbox.review_required,3);assert.equal(calls,1);
 assert.ok(!JSON.stringify(data).includes('private'));assert.ok(!JSON.stringify(data).includes('token_hash'));assert.ok(!JSON.stringify(data).includes('account_id'));
});
test('ops status fails closed without leaking database errors or invalid counters',async()=>{
 for(const db of [{snapshot:async()=>{throw Error('private')}},{snapshot:async()=>({...snapshot,sandbox:{...snapshot.sandbox,held:-1}})}]){
  const r=await createOpsStatusHandler(db,{secret,workerSecret:worker})(req({},{authorization:'Bearer '+secret}));assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:'Unable to retrieve operational status'});
 }
});
