import test from 'node:test';
import assert from 'node:assert/strict';
import {sandboxBillingOrigin,sandboxBillingStatus,testBillingUrl,testBillingReturn,testBillingObservation} from '../app/billing-sandbox.mjs';
const offer={offer_version:1,price_cents:100,currency:'usd',interval:'month'};
const status={mode:'stripe_test',active_plan:'free_rsvp',paid_entitlement:false,checkout_available:true,portal_configured:false,attempt_state:null,offer};
test('sandbox UI requires free plan, explicit test offer and correct immutable quote',()=>{
 assert.deepEqual(sandboxBillingStatus(status),{offer,checkout:true,refresh:false,portal:false,attempt:null});
 for(const overrides of [{mode:'live'},{paid_entitlement:true},{active_plan:'organizer'},{offer:{...offer,price_cents:-1}},{offer:{...offer,currency:'eur'}},{attempt_state:'open'},{offer:null}])assert.equal(sandboxBillingStatus({...status,...overrides}),null);
 assert.equal(sandboxBillingStatus({...status,checkout_available:false,offer:null}),null);
 assert.deepEqual(sandboxBillingStatus({...status,checkout_available:false,portal_configured:true,attempt_state:'open'}),{offer,checkout:false,refresh:true,portal:true,attempt:'open'});
});
test('redirects only to known sandbox checkout and portal URLs',()=>{
 assert.ok(testBillingUrl('https://checkout.stripe.com/c/pay/cs_test_Fake#fragment','checkout'));
 assert.ok(testBillingUrl('https://billing.stripe.com/p/session/test_Fake','portal'));
 for(const url of ['https://checkout.stripe.com/c/pay/cs_live_Fake','https://evil.invalid/c/pay/cs_test_Fake','https://user@checkout.stripe.com/c/pay/cs_test_Fake','javascript:alert(1)','https://checkout.stripe.com.evil.invalid/c/pay/cs_test_Fake'])assert.equal(testBillingUrl(url,'checkout'),null);
 assert.equal(testBillingUrl('https://billing.stripe.com/p/session/live_Fake','portal'),null);
});
test('return status is untrusted, exact staging origin only, no paid grant',()=>{
 assert.equal(testBillingReturn(sandboxBillingOrigin+'/app/?billing_return=1'),'billing_return');
 assert.equal(testBillingReturn(sandboxBillingOrigin+'/app/?billing_return=1&billing_cancel=1'),null);
 assert.equal(testBillingReturn('https://welcometoevent.com/app/?billing_return=1'),null);
 assert.match(testBillingObservation({mode:'stripe_test',paid_entitlement:false,settlement_evidence:'settled_candidate'}),/No paid features/);
 assert.match(testBillingObservation({mode:'stripe_test',paid_entitlement:true,settlement_evidence:'settled_candidate'}),/Unable/);
});
