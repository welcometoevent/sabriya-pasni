import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {buildPlatformTestSubscription,createPlatformBillingTestTransport,evaluatePlatformTestSubscription,platformBillingEvent,matchesPlatformTestPrice} from '../supabase/functions/_shared/platform-billing-test.mjs';
const now=1800000000,start=now-100,end=start+30*86400;
const origin='https://welcometoevent-staging.netlify.app';
const binding={owner_id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',request_id:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',offer_id:'organizer',offer_version:4,price_id:'price_Fake',price_cents:1234,currency:'usd',interval:'month',customer_id:'cus_Fake',subscription_id:'sub_Fake'};
const meta={wte_billing_request:binding.request_id,wte_offer:'organizer',wte_offer_version:'4'};
const price={object:'price',livemode:false,id:binding.price_id,active:true,type:'recurring',billing_scheme:'per_unit',currency:'usd',unit_amount:binding.price_cents,recurring:{interval:'month',interval_count:1,usage_type:'licensed'},transform_quantity:null};
const sub={object:'subscription',livemode:false,id:binding.subscription_id,customer:binding.customer_id,status:'active',metadata:meta,pause_collection:null,latest_invoice:'in_Fake',items:{has_more:false,data:[{id:'si_Fake',quantity:1,price,current_period_start:start,current_period_end:end}]}};
const invoice={object:'invoice',livemode:false,id:'in_Fake',customer:binding.customer_id,parent:{type:'subscription_details',subscription_details:{subscription:binding.subscription_id}},status:'paid',currency:'usd',amount_paid:binding.price_cents,amount_due:binding.price_cents,amount_remaining:0,total:binding.price_cents,lines:{has_more:false,data:[{invoice:'in_Fake',currency:'usd',amount:binding.price_cents,quantity:1,period:{start,end},pricing:{type:'price_details',price_details:{price:binding.price_id}},parent:{type:'subscription_item_details',subscription_item_details:{proration:false,subscription_item:'si_Fake'}}}]}};
test('checkout uses stored price/customer/request, subscription metadata and exact staging return',()=>{
 const p=buildPlatformTestSubscription(binding,origin);
 assert.equal(p.get('allowed_payment_method_types[0]'),'card');assert.equal(p.has('payment_method_types[0]'),false);assert.equal(p.has('payment_method_types'),false);
 assert.equal(p.get('mode'),'subscription');assert.equal(p.get('customer'),binding.customer_id);assert.equal(p.get('line_items[0][price]'),binding.price_id);
 assert.equal(p.get('subscription_data[metadata][wte_billing_request]'),binding.request_id);assert.equal(p.get('success_url'),origin+'/app/?billing_return=1');
 assert.equal(p.has('line_items[0][price_data][unit_amount]'),false);assert.equal(p.has('subscription_data[application_fee_percent]'),false);
 for(const q of [{offer_id:'event_pass'},{price_cents:0},{customer_id:'acct_bad'},{interval:'year'},{request_id:'untrusted'},{currency:'eur'}])assert.throws(()=>buildPlatformTestSubscription({...binding,...q},origin));
 for(const o of ['https://evil.invalid','https://welcometoevent.com',origin+'/x'])assert.throws(()=>buildPlatformTestSubscription(binding,o));
});
test('provider price verification rejects mismatches and live prices',()=>{
 assert.equal(matchesPlatformTestPrice(price,binding),true);
 for(const change of [{livemode:true},{unit_amount:1},{active:false},{type:'one_time'},{recurring:{interval:'year'}},{transform_quantity:{divide_by:2}}])assert.equal(matchesPlatformTestPrice({...price,...change},binding),false);
});
test('sandbox rejects live key and disabled config; platform requests omit connected account',async()=>{
 let calls=[];
 const checkout={object:'checkout.session',livemode:false,id:'cs_test_Fake',mode:'subscription',customer:binding.customer_id,client_reference_id:binding.request_id,metadata:meta,url:'https://checkout.stripe.com/c/pay/cs_test_Fake'};
 const config={enabled:true,secretKey:'sk_test_Fake',origin,fetcher:async(u,o)=>{calls.push([u,o]);return Response.json(u.includes('/prices/')?price:checkout)}};
 for(const c of [{enabled:false},{secretKey:'sk_live_Fake'},{secretKey:'pk_test_Fake'},{origin:'https://welcometoevent.com'}])assert.throws(()=>createPlatformBillingTestTransport({...config,...c}));
 const t=createPlatformBillingTestTransport(config);assert.deepEqual(await t.createCheckout(binding),{session_id:checkout.id,url:checkout.url,mode:'test'});
 assert.equal(calls.length,2);assert.equal(calls[1][1].headers['Stripe-Account'],undefined);assert.equal(calls[1][1].headers['Idempotency-Key'],'wte-platform-sub-'+binding.request_id);
 assert.equal(calls[1][1].redirect,'error');assert.equal(calls[1][1].headers['Stripe-Version'],'2026-12-16.endive');
});
test('provider mismatch fails closed with no checkout; rejects live or unrelated checkout responses',async()=>{
 const make=(p,c)=>createPlatformBillingTestTransport({enabled:true,secretKey:'rk_test_Fake',origin,fetcher:async u=>Response.json(u.includes('/prices/')?p:c)});
 let post=0;const t=createPlatformBillingTestTransport({enabled:true,secretKey:'sk_test_Fake',origin,fetcher:async(u,o)=>{if(o.method==='POST')post++;return Response.json({...price,unit_amount:1})}});
 await assert.rejects(t.createCheckout(binding));assert.equal(post,0);
 const c={object:'checkout.session',livemode:false,id:'cs_test_Fake',mode:'subscription',customer:binding.customer_id,client_reference_id:binding.request_id,metadata:meta,url:'https://checkout.stripe.com/c/pay/cs_test_Fake'};
 for(const x of [{livemode:true},{url:'https://evil.invalid'},{customer:'cus_Wrong'},{client_reference_id:'wrong'},{id:'cs_live_Fake'},{metadata:{}}])await assert.rejects(make(price,{...c,...x}).createCheckout(binding));
});
test('current paid invoice candidate is bound to exact stored subscription/customer/price and item billing period',()=>{
 assert.deepEqual(evaluatePlatformTestSubscription(binding,sub,invoice,now),{eligible:true,period_start:start,period_end:end,invoice_id:'in_Fake',subscription_id:'sub_Fake'});
 for(const change of [{status:'past_due'},{status:'canceled'},{status:'trialing'},{livemode:true},{id:'sub_Wrong'},{customer:'cus_Wrong'},{metadata:{}},{latest_invoice:'in_Wrong'},{pause_collection:{}},{items:{...sub.items,has_more:true}}])assert.equal(evaluatePlatformTestSubscription(binding,{...sub,...change},invoice,now).eligible,false);
 for(const change of [{status:'open'},{livemode:true},{amount_paid:0},{amount_remaining:1},{customer:'cus_Wrong'},{id:'in_Wrong'},{parent:{type:'subscription_details',subscription_details:{subscription:'sub_Wrong'}}},{lines:{...invoice.lines,has_more:true}}])assert.equal(evaluatePlatformTestSubscription(binding,sub,{...invoice,...change},now).eligible,false);
 for(const line of [{period:{start,end:end-1}},{quantity:2},{pricing:{type:'price_details',price_details:{price:'price_Wrong'}}},{parent:{type:'subscription_item_details',subscription_item_details:{proration:true,subscription_item:'si_Fake'}}}])assert.equal(evaluatePlatformTestSubscription(binding,sub,{...invoice,lines:{has_more:false,data:[{...invoice.lines.data[0],...line}]}},now).eligible,false);
 assert.equal(evaluatePlatformTestSubscription(binding,sub,invoice,end).eligible,false);
 assert.equal(evaluatePlatformTestSubscription({...binding,subscription_id:'sub_Wrong'},sub,invoice,now).eligible,false);
});
test('signed webhook accepts only platform test events on exact API version and emits no entitlement',async()=>{
 const secret='whsec_Fake',event={id:'evt_Fake',livemode:false,api_version:'2026-12-16.endive',type:'invoice.paid',data:{object:invoice}};
 const sign=(e,t=now)=>{const raw=JSON.stringify(e);return [raw,'t='+t+',v1='+createHmac('sha256',secret).update(t+'.'+raw).digest('hex'),secret,now]};
 assert.deepEqual(await platformBillingEvent(...sign(event)),{event_id:'evt_Fake',subscription_id:'sub_Fake'});
 assert.deepEqual(await platformBillingEvent(...sign({...event,type:'customer.subscription.deleted',data:{object:{...sub,status:'canceled'}}})),{event_id:'evt_Fake',subscription_id:'sub_Fake'});
 for(const change of [{account:'acct_Fake'},{context:'acct_Fake'},{livemode:true},{api_version:'2024-10-28.acacia'},{type:'checkout.session.completed'},{data:{object:{...invoice,livemode:true}}}])assert.equal(await platformBillingEvent(...sign({...event,...change})),null);
 assert.equal(await platformBillingEvent(...sign(event,now-301)),null);
 const args=sign(event);args[0]+=' ';assert.equal(await platformBillingEvent(...args),null);
});
