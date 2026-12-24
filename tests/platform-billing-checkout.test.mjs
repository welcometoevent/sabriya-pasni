import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createPlatformBillingTestHandler} from '../supabase/functions/platform-billing-test/handler.mjs';
import {createPlatformBillingTestWebhook} from '../supabase/functions/platform-billing-test-webhook/handler.mjs';
import {configurePlatformBillingTest} from '../supabase/functions/_shared/platform-billing-test-config.mjs';
import {createPlatformBillingTestDb} from '../supabase/functions/_shared/platform-billing-test-db.mjs';
const origin='https://welcometoevent-staging.netlify.app',owner='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const offer={offer_version:1,price_cents:1234,currency:'usd',interval:'month'};
const payload={action:'checkout',request_id:request,offer_version:1,expected_price_cents:1234,sandbox_consent:true};
function fixture(overrides={},authOverrides={}){
 const calls=[],status={mode:'stripe_test',active_plan:'free_rsvp',paid_entitlement:false,checkout_available:true,offer,attempt_state:null};
 const db={status:async u=>{calls.push(['status',u]);return status},reserve:async(...x)=>{calls.push(['reserve',...x]);return request},claim:async(...x)=>{calls.push(['claim',...x]);return {owner_id:owner,request_id:request,...offer}},bindSession:async(...x)=>{calls.push(['bind',...x]);return true},...overrides.db};
 const transport={createCheckout:async b=>{calls.push(['create',b]);return {session_id:'cs_test_Fake',url:'https://checkout.stripe.com/c/pay/cs_test_Fake'}},...overrides.transport};
 const auth={authenticate:async t=>t==='good'?{id:owner}:null,admit:async(...x)=>{calls.push(['admit',...x]);return true},...authOverrides};
 const handler=createPlatformBillingTestHandler(auth,overrides.disabled?null:{origin,db,transport});
 return {calls,status,send:(d=payload,headers={},method='POST')=>handler(new Request('https://stage.invalid/api',{method,headers:{origin,authorization:'Bearer good','content-type':'application/json',...headers},...(method==='POST'?{body:typeof d==='string'?d:JSON.stringify(d)}:{})}))};
}
test('default disabled and exact origin, method, auth, JSON and limits are fail closed',async()=>{
 assert.equal((await fixture({disabled:true}).send()).status,503);
 const f=fixture();assert.equal((await f.send(payload,{origin:'https://welcometoevent.com'})).status,403);
 assert.equal((await f.send(payload,{origin:''})).status,403);
 assert.equal((await f.send(payload,{},'GET')).status,405);
 assert.equal((await f.send(payload,{'content-type':'text/plain'})).status,415);
 assert.equal((await f.send(' '.repeat(4097))).status,413);
 assert.equal((await f.send(payload,{authorization:'Bearer bad'})).status,401);
 assert.equal((await fixture({}, {admit:async()=>false}).send()).status,429);
 assert.equal((await f.send(payload,{},'OPTIONS')).status,204);
 assert.ok(!f.calls.some(c=>['reserve','create'].includes(c[0])));
});
test('no untrusted owner, provider IDs, payment details, live mode, URLs or amount override',async()=>{
 const f=fixture();
 for(const x of [{owner_id:owner},{customer_id:'cus_Bad'},{price_id:'price_Bad'},{subscription_id:'sub_Bad'},{card_number:'not-a-card'},{return_url:'https://evil.invalid'},{mode:'live'},{sandbox_consent:false},{request_id:'fake'},{offer_version:2147483648}])assert.equal((await f.send({...payload,...x})).status,400);
 assert.equal((await f.send({...payload,expected_price_cents:999})).status,409);
 assert.ok(!f.calls.some(c=>['reserve','create'].includes(c[0])));
});
test('authenticated status stays free, admission enforced and checkout URL returned only after durable bind',async()=>{
 const f=fixture();const s=await f.send({action:'status'});assert.equal(s.status,200);assert.equal((await s.json()).paid_entitlement,false);assert.equal(s.headers.get('cache-control'),'no-store');
 const r=await f.send();assert.equal(r.status,201);assert.deepEqual(await r.json(),{mode:'stripe_test',checkout_url:'https://checkout.stripe.com/c/pay/cs_test_Fake'});
 assert.deepEqual(f.calls.slice(-4).map(c=>c[0]),['reserve','claim','create','bind']);
 assert.deepEqual(f.calls.at(-1),['bind',owner,request,'cs_test_Fake']);
});
test('disabled/claimed/mismatched or ambiguous attempts cannot return a URL or create a replacement',async()=>{
 const blocked=fixture();blocked.status.checkout_available=false;assert.equal((await blocked.send()).status,409);
 const noClaim=fixture({db:{claim:async()=>null}});assert.equal((await noClaim.send()).status,202);assert.ok(!noClaim.calls.some(c=>c[0]==='create'));
 const foreign=fixture({db:{claim:async()=>({owner_id:request,request_id:request,...offer})}});assert.equal((await foreign.send()).status,202);assert.ok(!foreign.calls.some(c=>c[0]==='create'));
 for(const f of [fixture({transport:{createCheckout:async()=>{throw Error('network')}}}),fixture({db:{bindSession:async()=>false}}),fixture({db:{bindSession:async()=>{throw Error('DB')}}})]){
  const r=await f.send();assert.equal(r.status,202);assert.deepEqual(await r.json(),{mode:'stripe_test',state:'pending'});
 }
});
test('sandbox config binds actual isolated backend and separate test credentials and webhook',()=>{
 const env={WTE_PLATFORM_BILLING_TEST_ENABLED:'true',SUPABASE_URL:'https://yiyjbqvhsrbvtmswrwcu.supabase.co',WTE_PLATFORM_BILLING_TEST_ORIGIN:origin,WTE_PLATFORM_BILLING_TEST_SECRET_KEY:'sk_test_Fake',WTE_PLATFORM_BILLING_TEST_WEBHOOK_SECRET:'whsec_FakePlatform',WTE_STRIPE_TEST_WEBHOOK_SECRET:'whsec_FakeTicket'};
 const admin={rpc(){},from(){}},fetcher=async()=>{throw Error('no network')};
 const make=x=>configurePlatformBillingTest(k=>({...env,...x})[k],admin,fetcher);
 assert.equal(make({WTE_PLATFORM_BILLING_TEST_ENABLED:'false'}),null);assert.ok(make({}));
 for(const x of [{SUPABASE_URL:'https://vpspirigruwcgnqlwbla.supabase.co'},{WTE_PLATFORM_BILLING_TEST_ORIGIN:'https://welcometoevent.com'},{WTE_PLATFORM_BILLING_TEST_SECRET_KEY:'sk_live_Fake'},{WTE_PLATFORM_BILLING_TEST_WEBHOOK_SECRET:'whsec_FakeTicket'}])assert.throws(()=>make(x));
});
test('service adapter scopes lookups to owner and exposes neither provider IDs nor paid access',async()=>{
 const rows={platform_billing_test_customers:{enabled:true,customer_id:'cus_Private'},platform_billing_test_offers:{...offer,price_id:'price_Private'},platform_billing_test_attempts:null};
 const calls=[],admin={from(t){return {select(fields){calls.push([t,fields]);return this},eq(k,v){calls.push([k,v]);return this},async maybeSingle(){return {data:rows[t]}}}},async rpc(n,d){calls.push([n,d]);return {data:true}}};
 const db=createPlatformBillingTestDb(admin),s=await db.status(owner);assert.deepEqual(s,{mode:'stripe_test',active_plan:'free_rsvp',paid_entitlement:false,checkout_available:true,offer,attempt_state:null});
 assert.equal(calls.filter(x=>x[0]==='owner_id'&&x[1]===owner).length,2);
 await db.recordEvent('evt_Fake','sub_Fake');assert.deepEqual(calls.at(-1),['platform_billing_test_record_event',{p_event:'evt_Fake',p_subscription:'sub_Fake'}]);
 rows.platform_billing_test_customers={enabled:false};assert.equal((await db.status(owner)).offer,null);
});
test('webhook records only valid signed platform sandbox events, no entitlement or provider I/O',async()=>{
 const secret='whsec_FakePlatform',now=Math.floor(Date.now()/1000);
 const event={id:'evt_Fake',livemode:false,api_version:'2026-12-16.endive',type:'customer.subscription.updated',data:{object:{object:'subscription',id:'sub_Fake',livemode:false}}};
 const sign=raw=>'t='+now+',v1='+createHmac('sha256',secret).update(now+'.'+raw).digest('hex');
 const calls=[];const handler=createPlatformBillingTestWebhook({webhookSecret:secret,db:{recordEvent:async(...x)=>{calls.push(x);return true}}});
 const send=(h,raw,sig=sign(raw))=>h(new Request('https://stage.invalid/webhook',{method:'POST',headers:{'content-type':'application/json','stripe-signature':sig},body:raw}));
 const raw=JSON.stringify(event);assert.equal((await send(createPlatformBillingTestWebhook(null),raw)).status,503);
 assert.equal((await send(handler,raw,'t=0,v1=invalid')).status,400);
 assert.equal((await send(handler,JSON.stringify({...event,account:'acct_Fake'}))).status,400);
 assert.equal((await send(handler,'x'.repeat(262145))).status,413);
 assert.equal(calls.length,0);const r=await send(handler,raw);assert.equal(r.status,200);assert.deepEqual(await r.json(),{received:true});assert.deepEqual(calls,[['evt_Fake','sub_Fake']]);
 const fail=createPlatformBillingTestWebhook({webhookSecret:secret,db:{recordEvent:async()=>{throw Error('DB')}}});assert.equal((await send(fail,raw)).status,503);
});
