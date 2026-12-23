import test from 'node:test';
import assert from 'node:assert/strict';
import {createTicketHandler} from '../supabase/functions/ticketing/handler.mjs';
import {hashToken} from '../supabase/functions/invitations/handler.mjs';
import {configureStripeSandbox} from '../supabase/functions/_shared/stripe-test-config.mjs';
import {createStripeTestDb} from '../supabase/functions/_shared/stripe-test-db.mjs';
import {createStripeWebhookHandler} from '../supabase/functions/_shared/stripe-test-webhook.mjs';
const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',token='a'.repeat(64),order='b'.repeat(64);
const purchase={action:'guest.sandbox_checkout',token,order_token:order,type_id:id,quantity:2,expected_price_cents:2500,sandbox_consent:true};
function fixture({enabled=true,available=true,checkout=async()=>({url:'https://checkout.stripe.com/c/pay/cs_test_Fake'})}={}){
 const calls=[],db={admit:async()=>true,catalog:async()=>({title:'Test'}),sandboxAvailable:async()=>available,sandboxReceipt:async h=>h===await hashToken(order)?{mode:'stripe_test',state:'open',tickets:[]}:null,authenticate:async t=>t==='owner'?{id}:null,summary:async(e,uid)=>e===id&&uid===id?{mode:'mock'}:null,sandboxDashboard:async()=>({account_ready:available,paid_cents:0})};
 const sandbox=enabled?{db:{reserve:async(...args)=>{calls.push(args);return id}},lifecycle:{checkout}}:null;
 const handler=createTicketHandler(db,{sandbox});
 return {calls,send:(data,jwt)=>handler(new Request('http://localhost/ticketing',{method:'POST',headers:{'content-type':'application/json',...(jwt?{authorization:'Bearer '+jwt}:{})},body:JSON.stringify(data)}))};
}
test('sandbox unavailable without opt-in or connected test account',async()=>{
 const f=fixture({enabled:false});assert.equal((await f.send(purchase)).status,503);assert.equal((await (await f.send({action:'guest.catalog',token})).json()).sandbox_available,false);
 const g=fixture({available:false});assert.equal((await g.send(purchase)).status,409);assert.equal(g.calls.length,0);
});
test('sandbox purchase validates fields, no client account, card, fee or return URL',async()=>{
 const f=fixture();for(const extra of [{account_id:'acct_Other'},{fee_cents:1},{return_url:'https://evil.invalid'},{card_number:'not-a-card'},{sandbox_consent:false},{expected_price_cents:0},{order_token:token}])assert.equal((await f.send({...purchase,...extra})).status,400);
 const r=await f.send(purchase);assert.equal(r.status,201);assert.equal((await r.json()).mode,'stripe_test');assert.deepEqual(f.calls,[[await hashToken(token),await hashToken(order),id,2,2500]]);
});
test('ambiguous provider response returns pending, no ticket or checkout redirect',async()=>{
 const f=fixture({checkout:async()=>{throw Error('network')}});const r=await f.send(purchase);assert.equal(r.status,202);assert.deepEqual(await r.json(),{mode:'stripe_test',state:'pending'});
});
test('receipt scoped by private capability, no client payment confirmation action',async()=>{
 const f=fixture({enabled:false});assert.equal((await f.send({action:'guest.sandbox_receipt',token})).status,403);assert.equal((await f.send({action:'guest.sandbox_receipt',token:order})).status,200);assert.equal((await f.send({action:'guest.confirm_payment',token:order})).status,400);
});
test('owner only sandbox dashboard with availability distinct from account readiness',async()=>{
 const f=fixture({enabled:false});assert.equal((await f.send({action:'admin.summary',event_id:id})).status,401);const r=await f.send({action:'admin.summary',event_id:id},'owner');assert.deepEqual((await r.json()).sandbox,{account_ready:true,paid_cents:0,available:false});
});
test('environment config fails closed, requires test keys and exact trusted return origin',()=>{
 const admin={rpc:()=>{},from:()=>{}},fetcher=async()=>{throw Error('no network')},env={WTE_STRIPE_SANDBOX_ENABLED:'true',WTE_STRIPE_RETURN_ORIGIN:'https://stage.example.invalid',WTE_STRIPE_TEST_SECRET_KEY:'sk_test_Fake',WTE_STRIPE_TEST_WEBHOOK_SECRET:'whsec_Fake'};
 const make=x=>configureStripeSandbox(k=>({...env,...x})[k],admin,['https://stage.example.invalid'],fetcher);
 assert.equal(make({WTE_STRIPE_SANDBOX_ENABLED:'false'}),null);assert.ok(make({}));assert.ok(make({WTE_STRIPE_TEST_SECRET_KEY:'rk_test_Fake'}));for(const x of [{WTE_STRIPE_TEST_SECRET_KEY:'rk_live_fake'},{WTE_STRIPE_TEST_SECRET_KEY:'pk_test_fake'},{WTE_STRIPE_TEST_SECRET_KEY:'sk_live_fake'},{WTE_STRIPE_RETURN_ORIGIN:'https://other.invalid'},{WTE_STRIPE_RETURN_ORIGIN:'https://stage.example.invalid/foo'},{WTE_STRIPE_TEST_WEBHOOK_SECRET:''}])assert.throws(()=>make(x));
});
test('webhook disabled or raw signed body delegated; malformed and oversized body denied',async()=>{
 const send=(handler,body,headers={})=>handler(new Request('http://localhost/webhook',{method:'POST',headers:{'content-type':'application/json','stripe-signature':'signature',...headers},body}));
 assert.equal((await send(createStripeWebhookHandler(null),'{}')).status,503);
 let args;const handler=createStripeWebhookHandler({lifecycle:{webhook:async(...x)=>{args=x;return {status:200,result:'paid'}}}});
 const raw=' { "test": "é" } ';assert.equal((await send(handler,raw)).status,200);assert.deepEqual(args,[raw,'signature']);
 assert.equal((await send(handler,'x'.repeat(262145))).status,413);
 assert.equal((await send(handler,'{}',{'content-type':'text/plain'})).status,415);
});

test('USD card checkout rejects sub-minimum totals before reserving inventory',async()=>{
 const f=fixture();
 const low=await f.send({...purchase,quantity:2,expected_price_cents:24});
 assert.equal(low.status,400);assert.equal(f.calls.length,0);
 assert.match((await low.json()).error,/\$0\.50/);
 const exact=await f.send({...purchase,quantity:2,expected_price_cents:25});
 assert.equal(exact.status,201);assert.equal(f.calls.length,1);
});

test('service adapter does not reserve a sub-minimum USD card order',async()=>{
 const calls=[],db=createStripeTestDb({from:()=>{},rpc:async(...args)=>{calls.push(args);return {data:id}}});
 assert.equal(await db.reserve(token,order,id,2,24),null);
 assert.equal(calls.length,0);
 assert.equal(await db.reserve(token,order,id,2,25),id);
 assert.equal(calls.length,1);
});
