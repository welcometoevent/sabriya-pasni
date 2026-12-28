import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {completedPlatformTestCheckout,matchesPlatformSubscription,safePlatformTestPortalConfiguration,createPlatformBillingTestTransport,platformBillingEvent} from '../supabase/functions/_shared/platform-billing-test.mjs';
import {createPlatformBillingTestHandler} from '../supabase/functions/platform-billing-test/handler.mjs';
const origin='https://welcometoevent-staging.netlify.app',owner='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const b={owner_id:owner,request_id:request,offer_id:'organizer',offer_version:1,price_id:'price_Fake',price_cents:1234,currency:'usd',interval:'month',customer_id:'cus_Fake',session_id:'cs_test_Fake',subscription_id:null};
const meta={wte_billing_request:request,wte_offer:'organizer',wte_offer_version:'1'};
const session={object:'checkout.session',id:b.session_id,livemode:false,mode:'subscription',status:'complete',payment_status:'paid',customer:b.customer_id,client_reference_id:request,metadata:meta,currency:'usd',amount_total:1234,amount_subtotal:1234,subscription:'sub_Fake'};
const price={id:'price_Fake',livemode:false,currency:'usd',unit_amount:1234,recurring:{interval:'month',interval_count:1}};
const sub={object:'subscription',id:'sub_Fake',livemode:false,customer:b.customer_id,metadata:meta,status:'active',cancel_at_period_end:true,items:{has_more:false,data:[{quantity:1,price}]},latest_invoice:'in_Fake'};
const portalConfig={object:'billing_portal.configuration',id:'bpc_Fake',livemode:false,active:true,application:null,login_page:{enabled:false},features:{invoice_history:{enabled:true},customer_update:{enabled:false},payment_method_update:{enabled:false},subscription_update:{enabled:false},subscription_cancel:{enabled:true,mode:'at_period_end',proration_behavior:'none'}}};
const customer={object:'customer',id:b.customer_id,livemode:false,metadata:{wte_platform_billing_owner:owner,wte_platform_billing_environment:'test'}};
const portal={object:'billing_portal.session',id:'bps_Fake',livemode:false,customer:b.customer_id,configuration:portalConfig.id,on_behalf_of:null,return_url:origin+'/app/?billing_portal_return=1',url:'https://billing.stripe.com/p/session?secret=test_synthetic'};
test('completed session validates exact stored quote, customer, payment and subscription',()=>{
 assert.equal(completedPlatformTestCheckout(b,session),'sub_Fake');
 for(const change of [{id:'cs_test_Other'},{livemode:true},{status:'open'},{payment_status:'unpaid'},{customer:'cus_Wrong'},{currency:'eur'},{amount_subtotal:1},{amount_total:1},{metadata:{}},{client_reference_id:'bad'},{subscription:null}])assert.equal(completedPlatformTestCheckout(b,{...session,...change}),null);
 assert.equal(completedPlatformTestCheckout({...b,subscription_id:'sub_Wrong'},session),null);
 assert.equal(matchesPlatformSubscription(b,sub,'sub_Fake'),true);
 for(const change of [{customer:'cus_Wrong'},{metadata:{}},{id:'sub_Wrong'},{livemode:true},{items:{...sub.items,has_more:true}}])assert.equal(matchesPlatformSubscription(b,{...sub,...change},'sub_Fake'),false);
});
test('only cancellation-at-period-end and invoice-history configuration permitted',()=>{
 assert.equal(safePlatformTestPortalConfiguration(portalConfig,portalConfig.id),true);
 for(const [field,value] of [['subscription_cancel',{enabled:true,mode:'immediately',proration_behavior:'none'}],['subscription_update',{enabled:true}],['customer_update',{enabled:true}],['payment_method_update',{enabled:true}]])assert.equal(safePlatformTestPortalConfiguration({...portalConfig,features:{...portalConfig.features,[field]:value}},portalConfig.id),false);
 for(const x of [{livemode:true},{active:false},{application:'ca_Wrong'},{login_page:{enabled:true}}])assert.equal(safePlatformTestPortalConfiguration({...portalConfig,...x},portalConfig.id),false);
});
test('portal checks dedicated customer, exact config and return URL; does not use connected account',async()=>{
 const calls=[];
 const make=(c=customer,p=portalConfig,r=portal)=>createPlatformBillingTestTransport({enabled:true,secretKey:'sk_test_Fake',origin,fetcher:async(url,opts)=>{calls.push([url,opts]);return Response.json(url.includes('/customers/')?c:url.includes('/configurations/')?p:r)}});
 await assert.rejects(make().createPortal(b,portalConfig.id));assert.equal(calls.length,0);
 const complete={...b,subscription_id:'sub_Fake'};
 assert.deepEqual(await make().createPortal(complete,portalConfig.id),{url:portal.url,mode:'test'});
 const post=calls.at(-1);assert.equal(post[1].headers['Stripe-Account'],undefined);assert.equal(post[1].body.get('customer'),b.customer_id);assert.equal(post[1].body.get('configuration'),portalConfig.id);
 for(const c of [{...customer,metadata:{}},{...customer,livemode:true},{...customer,id:'cus_Wrong'}])await assert.rejects(make(c).createPortal(complete,portalConfig.id));
 await assert.rejects(make(customer,{...portalConfig,active:false}).createPortal(complete,portalConfig.id));
 for(const change of [{url:'https://evil.invalid'},{customer:'cus_Wrong'},{configuration:'bpc_Wrong'},{livemode:true},{return_url:'https://evil.invalid'}])await assert.rejects(make(customer,portalConfig,{...portal,...change}).createPortal(complete,portalConfig.id));
});
function fixture({binding=b,returnedSession=session,returnedSub=sub,bind=true,config=portalConfig.id}={}){
 let calls=[];
 const db={status:async()=>({mode:'stripe_test',paid_entitlement:false}),binding:async()=>binding,bindSubscription:async(...args)=>{calls.push(['bind',...args]);return bind},reconcileClaim:async()=>{calls.push(['claim']);return 'lease'},reconcileFinish:async(...args)=>{calls.push(['finish',...args]);return true}};
 const transport={retrieveCheckout:async id=>{calls.push(['session',id]);return returnedSession},retrieveSubscription:async id=>{calls.push(['subscription',id]);return returnedSub},retrieveInvoice:async id=>{calls.push(['invoice',id]);return null},createPortal:async(...args)=>{calls.push(['portal',...args]);return {url:portal.url}}};
 const auth={authenticate:async s=>s==='good'?{id:owner}:null,admit:async()=>true};
 const handler=createPlatformBillingTestHandler(auth,{origin,db,transport,portalConfiguration:config});
 return {calls,send:(action,extra={},token='good')=>handler(new Request(origin+'/api',{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({action,...extra})}))};
}
test('authenticated refresh uses stored identifiers, binds subscription and never grants paid access',async()=>{
 const f=fixture();const r=await f.send('refresh');assert.equal(r.status,200);assert.deepEqual(await r.json(),{mode:'stripe_test',state:'active',cancel_at_period_end:true,settlement_evidence:'review',paid_entitlement:false,active_plan:'free_rsvp'});
 assert.deepEqual(f.calls[0],['session',b.session_id]);assert.deepEqual(f.calls[2],['bind',owner,request,b.session_id,b.customer_id,'sub_Fake']);
 assert.equal((await f.send('refresh',{session_id:'cs_test_Other'})).status,400);assert.equal((await f.send('refresh',{},'wrong')).status,401);
 for(const q of [{returnedSession:{...session,payment_status:'unpaid'}},{returnedSub:{...sub,customer:'cus_Wrong'}},{bind:false}]){const g=fixture(q);assert.equal((await g.send('portal')).status,202);assert.ok(!g.calls.some(x=>x[0]==='portal'))}
});
test('portal requires separate config and successful verified binding',async()=>{
 const f=fixture();const r=await f.send('portal');assert.equal(r.status,201);assert.deepEqual(await r.json(),{mode:'stripe_test',portal_url:portal.url});assert.deepEqual(f.calls.map(x=>x[0]),['session','subscription','bind','portal']);
 assert.equal((await fixture({config:null}).send('portal')).status,503);
 assert.equal((await fixture({binding:{...b,owner_id:request}}).send('portal')).status,409);
});
test('signed checkout completion records subscription receipt only, not fulfillment',async()=>{
 const secret='whsec_Fake',now=Math.floor(Date.now()/1000);
 const event={id:'evt_Checkout',livemode:false,api_version:'2026-12-16.endive',type:'checkout.session.completed',data:{object:session}};
 const sign=e=>{const raw=JSON.stringify(e);return [raw,'t='+now+',v1='+createHmac('sha256',secret).update(now+'.'+raw).digest('hex'),secret,now]};
 assert.deepEqual(await platformBillingEvent(...sign(event)),{event_id:'evt_Checkout',subscription_id:'sub_Fake'});
 assert.equal(await platformBillingEvent(...sign({...event,data:{object:{...session,payment_status:'unpaid'}}})),null);
});
