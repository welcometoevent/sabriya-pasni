import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeTicket,decodeTicket} from '../app/tickets/qr.mjs';
import {feePreview,buildStripeTestCheckout,createStripeTestTransport,verifyStripeTestEvent,classifyStripeTestEvent,sandboxFailureCategory} from '../supabase/functions/_shared/stripe-test.mjs';
const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',account='acct_FakeTest',session='cs_test_FakeSession',secret='whsec_fake_test_only',now=1800000000;
const quote={reservation_id:id,account_id:account,name:'VIP test',unit_cents:2500,quantity:2,fee_cents:125};
const urls={successUrl:'https://example.invalid/success',cancelUrl:'https://example.invalid/cancel'};
const event={id:'evt_Fake',livemode:false,account,type:'checkout.session.completed',data:{object:{id:session,object:'checkout.session',livemode:false,mode:'payment',currency:'usd',amount_total:5000,client_reference_id:id,metadata:{reservation_id:id},payment_status:'paid',payment_intent:'pi_Fake'}}};
const expected={reservation_id:id,account_id:account,session_id:session,total_cents:5000};
async function sign(raw,t=now){const enc=new TextEncoder(),key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);const sig=Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(t+'.'+raw))),x=>x.toString(16).padStart(2,'0')).join('');return 't='+t+',v1='+sig}
test('QR accepts only versioned ticket UUID payloads',()=>{assert.equal(decodeTicket(encodeTicket(id)),id);assert.equal(decodeTicket('https://example.invalid/#'+id),null);assert.equal(decodeTicket('WTE:TICKET:2:'+id),null);assert.throws(()=>encodeTicket('receipt token'));});
test('fee preview is exact integer cents, default zero, bounded',()=>{assert.equal(feePreview(5000),0);assert.equal(feePreview(5000,250),125);assert.equal(feePreview(199,250),5);assert.throws(()=>feePreview(2500,-1));assert.throws(()=>feePreview(1.5,250));});
test('Stripe test transport cannot enable itself or use live key',()=>{assert.throws(()=>createStripeTestTransport());assert.throws(()=>createStripeTestTransport({enabled:true,secretKey:'sk_live_Fake',fetcher:async()=>{}}));assert.throws(()=>createStripeTestTransport({enabled:true,secretKey:'sk_test_Fake'}));});
test('test Checkout uses server quote, account header and idempotency, no receipt capability',async()=>{let request;const transport=createStripeTestTransport({enabled:true,secretKey:'sk_test_Fake',...urls,fetcher:async(url,opts)=>{request={url,opts};return Response.json({id:session,livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_FakeSession'})}});const r=await transport.createCheckout(quote);assert.equal(r.session_id,session);assert.equal(request.opts.headers['Stripe-Account'],account);assert.equal(request.opts.headers['Idempotency-Key'],'wte-test-checkout-'+id);assert.equal(request.opts.body.get('line_items[0][price_data][unit_amount]'),'2500');assert.equal(request.opts.body.get('payment_intent_data[application_fee_amount]'),'125');assert.throws(()=>buildStripeTestCheckout({...quote,fee_cents:5001},urls));assert.throws(()=>buildStripeTestCheckout(quote,{...urls,successUrl:'https://example.invalid/#secret'}));});
test('transport rejects live or non-Stripe checkout response',async()=>{for(const response of [{id:'cs_live_x',livemode:true,url:'https://checkout.stripe.com/x'},{id:session,livemode:false,url:'https://example.invalid/x'}]){const t=createStripeTestTransport({enabled:true,secretKey:'sk_test_Fake',...urls,fetcher:async()=>Response.json(response)});await assert.rejects(t.createCheckout(quote));}});
test('signed test webhook requires exact raw body and fresh timestamp',async()=>{const raw=JSON.stringify(event),header=await sign(raw);assert.deepEqual(await verifyStripeTestEvent(raw,header,secret,now),event);assert.equal(await verifyStripeTestEvent(raw+' ',header,secret,now),null);assert.equal(await verifyStripeTestEvent(raw,header,secret,now+301),null);assert.equal(await verifyStripeTestEvent(raw,'t='+now+',v1='+'a'.repeat(64),secret,now),null);const live=JSON.stringify({...event,livemode:true});assert.equal(await verifyStripeTestEvent(live,await sign(live),secret,now),null);});
test('payment candidate requires exact account, session, amount and reservation; unpaid never fulfills',()=>{assert.equal(classifyStripeTestEvent(event,expected),'paid_candidate');assert.equal(classifyStripeTestEvent({...event,account:'acct_other'},expected),'reject');assert.equal(classifyStripeTestEvent(event,{...expected,total_cents:1}),'reject');assert.equal(classifyStripeTestEvent({...event,data:{object:{...event.data.object,payment_status:'unpaid'}}},expected),'pending');assert.equal(classifyStripeTestEvent({...event,data:{object:{...event.data.object,metadata:{reservation_id:'bad'}}}},expected),'reject');assert.equal(classifyStripeTestEvent({...event,livemode:true},expected),'reject');});

test('Stripe quote enforces minimum USD card order total, not per-ticket price',()=>{
 assert.throws(()=>buildStripeTestCheckout({...quote,unit_cents:24,quantity:2,fee_cents:0},urls));
 assert.equal(buildStripeTestCheckout({...quote,unit_cents:25,quantity:2,fee_cents:0},urls).get('line_items[0][price_data][unit_amount]'),'25');
});

test('restricted sandbox key can create and retrieve checkout; live and publishable keys stay rejected',async()=>{
 let calls=0;
 const fetcher=async(url,opts)=>{calls++;assert.equal(opts.headers.Authorization,'Bearer rk_test_Fake');return Response.json(opts.method==='POST'?{id:session,livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_FakeSession'}:{id:session,livemode:false,object:'checkout.session'})};
 const config={enabled:true,...urls,fetcher};
 const t=createStripeTestTransport({...config,secretKey:'rk_test_Fake'});
 await t.createCheckout(quote);await t.retrieveCheckout(account,session);
 assert.equal(calls,2);
 for(const key of ['rk_live_Fake','sk_live_Fake','pk_test_Fake','rk_test_'])assert.throws(()=>createStripeTestTransport({...config,secretKey:key}));
 assert.equal(calls,2);
});

test('checkout diagnostics distinguish sanitized HTTP, network, invalid response and unknown failures',async()=>{
 const config={enabled:true,secretKey:'rk_test_Fake',...urls};
 for(const [fetcher,category] of [
  [async()=>new Response('secret detail',{status:403}),'http_403'],
  [async()=>{throw Error('private URL or credential')},'network'],
  [async()=>Response.json({url:'https://evil.invalid',id:session,livemode:false}),'response']
 ]){
  const t=createStripeTestTransport({...config,fetcher});
  await assert.rejects(t.createCheckout(quote),e=>sandboxFailureCategory(e)===category&&!e.message.includes('secret detail')&&!e.message.includes('private URL'));
 }
 assert.equal(sandboxFailureCategory(Error('sensitive string')),'internal');
});

test('Endive Checkout uses the supported card-only parameter and pinned API version',async()=>{
 const transport=createStripeTestTransport({enabled:true,secretKey:'rk_test_Fake',...urls,fetcher:async(url,opts)=>{
  assert.equal(opts.headers['Stripe-Version'],'2026-12-16.endive');
  assert.equal(opts.body.get('allowed_payment_method_types[0]'),'card');
  assert.equal(opts.body.has('payment_method_types[0]'),false);
  assert.equal(opts.body.has('payment_method_types'),false);
  return Response.json({id:session,livemode:false,url:'https://checkout.stripe.com/c/pay/cs_test_FakeSession'});
 }});
 await transport.createCheckout(quote);
});
