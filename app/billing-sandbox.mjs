// Browser presentation only. The isolated server is the authorization boundary.
export const sandboxBillingOrigin='https://welcometoevent-staging.netlify.app';
const validOffer=o=>o?.currency==='usd'&&o.interval==='month'&&Number.isSafeInteger(o.offer_version)&&o.offer_version>0&&Number.isSafeInteger(o.price_cents)&&o.price_cents>=50&&o.price_cents<=1000000;
export function sandboxBillingStatus(status){
 if(status?.mode!=='stripe_test'||status.active_plan!=='free_rsvp'||status.paid_entitlement!==false||typeof status.checkout_available!=='boolean'||typeof status.portal_configured!=='boolean'||![null,'reserved','creating','open','review'].includes(status.attempt_state))return null;
 const offer=validOffer(status.offer)?status.offer:null;
 if(status.checkout_available&&(!offer||status.attempt_state!==null))return null;
 if(!offer&&!status.attempt_state)return null;
 return {offer,checkout:status.checkout_available,refresh:['open','review'].includes(status.attempt_state),portal:status.portal_configured&&['open','review'].includes(status.attempt_state),attempt:status.attempt_state};
}
export function testBillingUrl(value,kind){
 try{
  const u=new URL(value);
  if(u.username||u.password)return null;
  if(kind==='checkout'&&u.origin==='https://checkout.stripe.com'&&/^\/c\/pay\/cs_test_[A-Za-z0-9_]+$/.test(u.pathname))return u.href;
  if(kind==='portal'&&u.origin==='https://billing.stripe.com'&&/^\/p\/session\/test_[A-Za-z0-9_]+$/.test(u.pathname))return u.href;
 }catch{}
 return null;
}
export function testBillingReturn(href){
 const u=new URL(href);
 if(u.origin!==sandboxBillingOrigin)return null;
 const matches=['billing_return','billing_cancel','billing_portal_return'].filter(k=>u.searchParams.get(k)==='1');
 return matches.length===1?matches[0]:null;
}
export function testBillingObservation(result){
 if(result?.mode!=='stripe_test'||result.paid_entitlement!==false)return 'Unable to verify sandbox status.';
 if(result.settlement_evidence==='settled_candidate')return 'Test payment evidence verified. No paid features are enabled.';
 if(result.settlement_evidence==='not_current')return 'No current verified test subscription.';
 if(result.settlement_evidence==='review'||result.state==='review')return 'Test payment requires review.';
 return 'Test checkout or verification is pending.';
}
