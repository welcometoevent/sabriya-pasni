import test from 'node:test';
import assert from 'node:assert/strict';
import {createPlatformBillingTestWorker,configurePlatformBillingTestWorker} from '../supabase/functions/platform-billing-test-worker/handler.mjs';
import {createPlatformBillingTestDb} from '../supabase/functions/_shared/platform-billing-test-db.mjs';
const secret='a'.repeat(64),now=1800000000000;
const binding={owner_id:'owner',request_id:'req',customer_id:'cus_Fake',subscription_id:'sub_Fake',session_id:'cs_test_Fake',price_id:'price_Fake'};
const req=(token=secret,options={})=>new Request('https://example.invalid/worker',{method:'POST',headers:{authorization:'Bearer '+token},...options});
const config=(db={},transport={})=>({secret,db,transport});
test('worker disabled, requires independent secret, server-only empty POST',async()=>{
 const fail=()=>{throw Error('unexpected query')},h=createPlatformBillingTestWorker(config({nextReconcileBinding:fail}));
 assert.equal((await createPlatformBillingTestWorker(null)(req())).status,503);
 assert.equal((await h(req('b'.repeat(64)))).status,401);
 assert.equal((await h(req(secret,{method:'GET'}))).status,405);
 assert.equal((await h(req(secret,{headers:{origin:'https://example.invalid',authorization:'Bearer '+secret}}))).status,403);
 assert.equal((await h(req(secret,{body:'{}'}))).status,400);
 assert.equal((await h(new Request('https://example.invalid/worker?owner=abc',{method:'POST',headers:{authorization:'Bearer '+secret}}))).status,400);
});
test('worker refuses missing gate, wrong backend, reused secret, or invalid test mode',()=>{
 const e={SUPABASE_URL:'https://yiyjbqvhsrbvtmswrwcu.supabase.co',WTE_PLATFORM_BILLING_TEST_WORKER_ENABLED:'true',WTE_PLATFORM_BILLING_TEST_ENABLED:'true',WTE_PLATFORM_BILLING_TEST_WORKER_SECRET:secret,WTE_PLATFORM_BILLING_TEST_ORIGIN:'https://welcometoevent-staging.netlify.app',WTE_PLATFORM_BILLING_TEST_WEBHOOK_SECRET:'whsec_FakeSecret',WTE_PLATFORM_BILLING_TEST_SECRET_KEY:'sk_test_Fake'};
 const admin={rpc(){},from(){}},make=(overrides={})=>configurePlatformBillingTestWorker(k=>({...e,...overrides})[k],admin,()=>{throw Error('no calls')});
 assert.equal(make({WTE_PLATFORM_BILLING_TEST_WORKER_ENABLED:'false'}),null);
 for(const bad of [{SUPABASE_URL:'https://wrong.supabase.co'},{WTE_PLATFORM_BILLING_TEST_ENABLED:'false'},{WTE_OPS_SECRET:secret},{WTE_PLATFORM_BILLING_TEST_WORKER_SECRET:'weak'},{WTE_PLATFORM_BILLING_TEST_SECRET_KEY:'sk_live_Fake'}])assert.throws(()=>make(bad));
 assert.equal(make().secret,secret);
});
test('worker no-op or busy lease never reads Stripe or exposes identifiers',async()=>{
 for(const candidate of [null,binding]){
  let claims=0;const h=createPlatformBillingTestWorker(config({nextReconcileBinding:async t=>{assert.equal(t,now);return candidate},reconcileClaim:async x=>{assert.deepEqual(x,binding);claims++;return null}},{retrieveSubscription(){throw Error('unexpected provider read')}}),()=>now);
  const r=await h(req());assert.equal(r.status,200);assert.equal((await r.json()).processed,0);assert.equal(claims,candidate?1:0);
 }
});
test('worker uses a fenced claim for one candidate, records review on provider failure and never grants access',async()=>{
 let claims=0,reads=0,finishes=0;
 const h=createPlatformBillingTestWorker(config({nextReconcileBinding:async()=>binding,reconcileClaim:async()=>{claims++;return 'lease'},reconcileFinish:async(b,l,e)=>{finishes++;assert.deepEqual(b,binding);assert.equal(l,'lease');assert.deepEqual(e,{state:'review'});return true}},{retrieveSubscription:async()=>{reads++;throw Error('provider failed')}}),()=>now);
 const r=await h(req());assert.deepEqual(await r.json(),{mode:'stripe_test',processed:1,review:true,paid_entitlement:false});assert.deepEqual([claims,reads,finishes],[1,1,1]);
 const bad=createPlatformBillingTestWorker(config({nextReconcileBinding:async()=>{throw Error('private details')}}));
 const err=await bad(req());assert.equal(err.status,503);assert.deepEqual(await err.json(),{error:'Unable to reconcile sandbox subscription'});
});
test('candidate query filters enabled bound accounts, excludes active leases, retries after five minutes and is bounded',async()=>{
 const calls=[];let data={...binding,customer:{enabled:true},offer:{price_cents:100,currency:'usd',interval:'month'}};
 const q={};for(const name of ['select','eq','in','not','or','order','limit'])q[name]=(...args)=>{calls.push([name,...args]);return q};
 q.maybeSingle=async()=>({data,error:null});
 const db=createPlatformBillingTestDb({rpc(){},from(table){calls.push(['from',table]);return q}});
 assert.deepEqual(await db.nextReconcileBinding(now),{...binding,price_cents:100,currency:'usd',interval:'month'});
 assert.deepEqual(calls.find(x=>x[0]==='eq'),['eq','customer.enabled',true]);
 assert.deepEqual(calls.find(x=>x[0]==='limit'),['limit',1]);
 assert.match(calls.find(x=>x[0]==='or')[1],/reconcile_until\.lte\.2027-01-15T08:00:00\.000Z.*reconciled_at\.lte\.2027-01-15T07:55:00\.000Z/);
 data={...data,customer:{enabled:false}};assert.equal(await db.nextReconcileBinding(now),null);
});
