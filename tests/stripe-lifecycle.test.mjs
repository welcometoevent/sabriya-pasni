import test from 'node:test';
import assert from 'node:assert/strict';
import {createStripeTestLifecycle} from '../supabase/functions/_shared/stripe-test-lifecycle.mjs';
import {createStripeTestTransport} from '../supabase/functions/_shared/stripe-test.mjs';
const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',account='acct_Fake',session='cs_test_Fake',secret='whsec_fake',now=1800000000;
const expected={reservation_id:id,account_id:account,session_id:session,total_cents:5000};
const object={id:session,object:'checkout.session',livemode:false,mode:'payment',currency:'usd',amount_total:5000,client_reference_id:id,metadata:{reservation_id:id},payment_status:'paid',payment_intent:'pi_Test',status:'complete'};
const event={id:'evt_Test',livemode:false,account,type:'checkout.session.completed',data:{object}};
async function signed(e=event){const raw=JSON.stringify(e),enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(now+'.'+raw))),x=>x.toString(16).padStart(2,'0')).join('');return [raw,'t='+now+',v1='+sig,now]}
function setup(options={}){
 const calls=[];const db={claim:async()=>{calls.push('claim');return {...expected,name:'Test',unit_cents:2500,quantity:2,fee_cents:0,expires_at:now+3600}},bind:async()=>{calls.push('bind');return true},reservation:async()=>expected,reconcile:async args=>{calls.push(args);return args.outcome},...options.db};
 const transport={createCheckout:async()=>{calls.push('create');return {session_id:session,url:'https://checkout.stripe.com/test'}},retrieveCheckout:async()=>{calls.push('retrieve');return object},...options.transport};
 return {calls,lifecycle:createStripeTestLifecycle({enabled:true,db,transport,webhookSecret:secret})};
}
test('lifecycle requires opt-in; checkout claims before network and binds before return',async()=>{assert.throws(()=>createStripeTestLifecycle());const {calls,lifecycle}=setup();assert.equal((await lifecycle.checkout(id,'a'.repeat(64))).session_id,session);assert.deepEqual(calls,['claim','create','bind']);});
test('ambiguous create fails closed without releasing reservation',async()=>{const {calls,lifecycle}=setup({transport:{createCheckout:async()=>{throw Error('timeout')}}});await assert.rejects(lifecycle.checkout(id,'a'.repeat(64)));assert.deepEqual(calls,['claim']);});
test('signed event and independent paid lookup are required',async()=>{const {calls,lifecycle}=setup();assert.deepEqual(await lifecycle.webhook(...await signed()),{status:200,result:'paid'});assert.equal(calls[0],'retrieve');assert.equal(calls[1].payment_intent,'pi_Test');const bad=await signed();bad[0]+=' ';assert.equal((await lifecycle.webhook(...bad)).status,400);assert.equal(calls.length,2);});
test('unbound webhook retries; mismatches and unpaid lookup never settle',async()=>{const unbound=setup({db:{reservation:async()=>({...expected,session_id:null})}});assert.equal((await unbound.lifecycle.webhook(...await signed())).status,503);const wrong=setup({transport:{retrieveCheckout:async()=>({...object,amount_total:1})}});assert.equal((await wrong.lifecycle.webhook(...await signed())).status,503);assert.equal(wrong.calls.length,0);const unpaid=setup({transport:{retrieveCheckout:async()=>({...object,payment_status:'unpaid'})}});assert.equal((await unpaid.lifecycle.webhook(...await signed())).status,503);});
test('only confirmed expired session releases inventory, asynchronous failures do not',async()=>{const expired={...object,payment_status:'unpaid',status:'expired',payment_intent:null};const expiredEvent={...event,type:'checkout.session.expired',data:{object:expired}};const {calls,lifecycle}=setup({transport:{retrieveCheckout:async()=>expired}});assert.deepEqual(await lifecycle.webhook(...await signed(expiredEvent)),{status:200,result:'expired'});assert.equal(calls[0].outcome,'expired');assert.equal((await lifecycle.webhook(...await signed({...expiredEvent,type:'checkout.session.async_payment_failed'}))).result,'pending');});
test('sandbox transport independently retrieves connected-account session and rejects live data',async()=>{let request;const config={enabled:true,secretKey:'sk_test_Fake',successUrl:'https://example.invalid/success',cancelUrl:'https://example.invalid/cancel'};const transport=createStripeTestTransport({...config,fetcher:async(url,opts)=>{request={url,opts};return Response.json(object)}});assert.deepEqual(await transport.retrieveCheckout(account,session),object);assert.equal(request.opts.method,'GET');assert.equal(request.opts.headers['Stripe-Account'],account);assert.equal(request.opts.headers['Stripe-Version'],'2026-12-16.endive');const live=createStripeTestTransport({...config,fetcher:async()=>Response.json({...object,livemode:true})});await assert.rejects(live.retrieveCheckout(account,session));});

test('bound open session can be resumed only by scoped capability without new checkout',async()=>{
 const open={...object,status:'open',payment_status:'unpaid',payment_intent:null,url:'https://checkout.stripe.com/c/pay/cs_test_Fake'};
 const {calls,lifecycle}=setup({db:{claim:async()=>null,resume:async(i,h)=>i===id&&h==='a'.repeat(64)?expected:null},transport:{retrieveCheckout:async()=>open}});
 assert.equal((await lifecycle.checkout(id,'a'.repeat(64))).session_id,session);
 assert.equal(await lifecycle.checkout(id,'b'.repeat(64)),null);assert.deepEqual(calls,[]);
});

test('verified replay returns durable result without another Stripe lookup',async()=>{
 const {calls,lifecycle}=setup({db:{eventResult:async(e,i)=>e===event.id&&i===id?'paid':null},transport:{retrieveCheckout:async()=>{throw Error('do not contact provider again')}}});
 assert.deepEqual(await lifecycle.webhook(...await signed()),{status:200,result:'paid'});assert.deepEqual(calls,[]);
 const invalid=await signed({...event,account:'acct_Wrong'});assert.equal((await lifecycle.webhook(...invalid)).status,400);
});
