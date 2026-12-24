import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcilePlatformTestSubscription,paidInvoiceIntent,paidIntentCharge,verifyUnrefundedCharge} from '../supabase/functions/_shared/platform-billing-test-reconcile.mjs';
import {createPlatformBillingTestTransport} from '../supabase/functions/_shared/platform-billing-test.mjs';
const now=1800000000,start=now-100,end=start+30*86400;
const b={owner_id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',request_id:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',offer_id:'organizer',offer_version:1,price_id:'price_Fake',price_cents:1234,currency:'usd',interval:'month',customer_id:'cus_Fake',subscription_id:'sub_Fake'};
const meta={wte_billing_request:b.request_id,wte_offer:'organizer',wte_offer_version:'1'};
const price={id:b.price_id,livemode:false,type:'recurring',billing_scheme:'per_unit',currency:'usd',unit_amount:b.price_cents,recurring:{interval:'month',interval_count:1,usage_type:'licensed'},transform_quantity:null};
const sub={object:'subscription',livemode:false,id:b.subscription_id,customer:b.customer_id,status:'active',metadata:meta,pause_collection:null,latest_invoice:'in_Fake',items:{has_more:false,data:[{id:'si_Fake',quantity:1,price,current_period_start:start,current_period_end:end}]}};
const invoice={object:'invoice',livemode:false,id:'in_Fake',customer:b.customer_id,parent:{type:'subscription_details',subscription_details:{subscription:b.subscription_id}},status:'paid',currency:'usd',amount_paid:b.price_cents,amount_due:b.price_cents,amount_remaining:0,total:b.price_cents,lines:{has_more:false,data:[{invoice:'in_Fake',currency:'usd',amount:b.price_cents,quantity:1,period:{start,end},pricing:{type:'price_details',price_details:{price:b.price_id}},parent:{type:'subscription_item_details',subscription_item_details:{proration:false,subscription_item:'si_Fake'}}}]}};
const payment={object:'invoice_payment',id:'inpay_Fake',livemode:false,invoice:invoice.id,status:'paid',currency:'usd',amount_paid:1234,amount_requested:1234,payment:{type:'payment_intent',payment_intent:'pi_Fake'}};
const payments={object:'list',has_more:false,data:[payment]};
const intent={object:'payment_intent',id:'pi_Fake',livemode:false,customer:b.customer_id,status:'succeeded',currency:'usd',amount:1234,amount_received:1234,latest_charge:'ch_Fake'};
const charge={object:'charge',id:'ch_Fake',livemode:false,customer:b.customer_id,payment_intent:intent.id,status:'succeeded',paid:true,captured:true,currency:'usd',amount:1234,amount_captured:1234,amount_refunded:0,refunded:false,disputed:false,payment_method_details:{type:'card'},application:null,transfer_data:null};
const candidate={eligible:true,invoice_id:invoice.id};
test('invoice payment must be one complete paid test payment with exact invoice and amount',()=>{
 assert.equal(paidInvoiceIntent(b,candidate,payments),intent.id);
 for(const p of [{livemode:true},{invoice:'in_Wrong'},{amount_paid:1},{amount_requested:0},{status:'open'},{payment:{type:'payment_record',payment_record:'pr_Fake'}}])assert.equal(paidInvoiceIntent(b,candidate,{...payments,data:[{...payment,...p}]}),null);
 assert.equal(paidInvoiceIntent(b,candidate,{...payments,has_more:true}),null);
 assert.equal(paidInvoiceIntent(b,candidate,{...payments,data:[payment,payment]}),null);
});
test('payment intent and charge checks reject foreign, partial, refunded, disputed and non-card payments',()=>{
 assert.equal(paidIntentCharge(b,intent.id,intent),charge.id);
 for(const p of [{customer:'cus_Wrong'},{amount_received:1},{status:'processing'},{livemode:true}])assert.equal(paidIntentCharge(b,intent.id,{...intent,...p}),null);
 assert.equal(verifyUnrefundedCharge(b,intent.id,charge.id,charge),true);
 for(const p of [{amount_refunded:1},{refunded:true},{disputed:true},{captured:false},{amount_captured:1},{payment_intent:'pi_Wrong'},{customer:'cus_Wrong'},{livemode:true},{payment_method_details:{type:'bank_transfer'}},{transfer_data:{destination:'acct_Wrong'}}])assert.equal(verifyUnrefundedCharge(b,intent.id,charge.id,{...charge,...p}),false);
});
function fixture({claim='lease',finish=true,provider={}}={}){
 const calls=[];
 const db={reconcileClaim:async x=>{calls.push(['claim',x]);return claim},reconcileFinish:async(...args)=>{calls.push(['finish',...args]);return finish}};
 const t={retrieveSubscription:async()=>{calls.push(['sub']);return sub},retrieveInvoice:async()=>{calls.push(['invoice']);return invoice},invoicePayments:async()=>{calls.push(['payments']);return payments},retrievePaymentIntent:async()=>{calls.push(['intent']);return intent},retrieveCharge:async()=>{calls.push(['charge']);return charge},...provider};
 return {calls,run:()=>reconcilePlatformTestSubscription(db,t,b,()=>now)};
}
test('positive evidence is serialized and persisted before sanitized response, no paid access',async()=>{
 const f=fixture();const r=await f.run();assert.deepEqual(r,{state:'active',cancel_at_period_end:false,settlement_evidence:'settled_candidate',paid_entitlement:false,active_plan:'free_rsvp'});
 assert.deepEqual(f.calls.map(c=>c[0]),['claim','sub','invoice','payments','intent','charge','finish']);
 assert.deepEqual(f.calls.at(-1)[3],{state:'settled_candidate',invoice_id:invoice.id,payment_intent_id:intent.id,charge_id:charge.id,period_start:start,period_end:end});
});
test('busy or expired lease fails closed, refund/dispute or provider error is review and canceled is not current',async()=>{
 const busy=fixture({claim:null});assert.deepEqual(await busy.run(),{state:'pending',paid_entitlement:false});assert.equal(busy.calls.length,1);
 assert.deepEqual(await fixture({finish:false}).run(),{state:'pending',paid_entitlement:false});
 for(const provider of [{retrieveCharge:async()=>({...charge,disputed:true})},{retrieveCharge:async()=>({...charge,amount_refunded:1})},{retrieveInvoice:async()=>{throw Error('network')}}])assert.equal((await fixture({provider}).run()).settlement_evidence,'review');
 const f=fixture({provider:{retrieveSubscription:async()=>({...sub,status:'canceled'})}});assert.equal((await f.run()).settlement_evidence,'not_current');assert.ok(!f.calls.some(c=>c[0]==='invoice'));
});
test('transport uses fixed test account API, lists at most two invoice payments, rejects live and invalid route IDs',async()=>{
 const calls=[];const t=createPlatformBillingTestTransport({enabled:true,secretKey:'sk_test_Fake',origin:'https://welcometoevent-staging.netlify.app',fetcher:async(u,o)=>{calls.push([u,o]);return Response.json(u.includes('invoice_payments')?payments:u.includes('payment_intents')?intent:charge)}});
 assert.deepEqual(await t.invoicePayments(invoice.id),payments);assert.equal(new URL(calls[0][0]).searchParams.get('limit'),'2');assert.equal(new URL(calls[0][0]).searchParams.get('invoice'),invoice.id);
 assert.deepEqual(await t.retrievePaymentIntent(intent.id),intent);assert.deepEqual(await t.retrieveCharge(charge.id),charge);
 await assert.rejects(t.retrieveCharge('https://evil.invalid'));assert.equal(calls.length,3);
 const live=createPlatformBillingTestTransport({enabled:true,secretKey:'sk_test_Fake',origin:'https://welcometoevent-staging.netlify.app',fetcher:async()=>Response.json({...payments,data:[{...payment,livemode:true}]})});await assert.rejects(live.invoicePayments(invoice.id));
});
