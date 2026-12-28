// Server-side service boundary. Explicit gate; no live mode.
// db adapter must use service-only RPCs and return a persisted reservation by ID.
import {verifyStripeTestEvent,classifyStripeTestEvent} from './stripe-test.mjs';
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function createStripeTestLifecycle({enabled=false,db,transport,webhookSecret}={}){
 if(enabled!==true||!db||!transport||typeof webhookSecret!=='string'||!webhookSecret.startsWith('whsec_'))throw Error('Sandbox lifecycle disabled');
 return Object.freeze({
  async checkout(reservationId,tokenHash){
   if(!idPattern.test(reservationId)||typeof tokenHash!=='string'||!/^[a-f0-9]{64}$/.test(tokenHash))return null;
   const quote=await db.claim(reservationId,tokenHash);
   if(!quote){
    const expected=await db.resume?.(reservationId,tokenHash);
    if(!expected||expected.reservation_id!==reservationId)return null;
    const session=await transport.retrieveCheckout(expected.account_id,expected.session_id);
    const kind=classifyStripeTestEvent({livemode:false,account:expected.account_id,type:'checkout.session.completed',data:{object:session}},expected);
    if(kind!=='pending'||session.status!=='open'||session.payment_status!=='unpaid'||typeof session.url!=='string')return null;
    const url=new URL(session.url);if(url.origin!=='https://checkout.stripe.com'||url.username||url.password)return null;
    return {session_id:expected.session_id,url:url.href,mode:'test'};
   }
   if(quote.reservation_id!==reservationId)return null;
   // Claim is durable before network I/O. Failure leaves capacity held for manual reconciliation.
   const session=await transport.createCheckout(quote);
   if(!await db.bind(reservationId,session.session_id))throw Error('Could not bind sandbox checkout');
   return session;
  },
  async webhook(raw,signature,now){
   const event=await verifyStripeTestEvent(raw,signature,webhookSecret,now);
   if(!event)return {status:400,result:'invalid_signature'};
   if(!['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired','checkout.session.async_payment_failed'].includes(event.type))return {status:200,result:'ignored'};
   const id=event.data?.object?.metadata?.reservation_id;
   if(typeof id!=='string'||!idPattern.test(id))return {status:200,result:'unrelated'};
   const expected=await db.reservation(id);
   // A webhook racing the durable bind is retryable, not silently discarded.
   if(!expected)return {status:200,result:'unrelated'};
   if(!expected.session_id)return {status:503,result:'awaiting_session_binding'};
   const kind=classifyStripeTestEvent(event,expected);
   if(kind==='reject')return {status:400,result:'mismatch'};
   if(kind==='ignore'||kind==='pending'||kind==='failed_candidate')return {status:200,result:'pending'};
   // Exact event replay is safe to acknowledge only after signature and identity validation.
   const prior=await db.eventResult?.(event.id,id);
   if(prior&&prior!=='processing')return {status:prior==='rejected'?400:200,result:prior};
   // Never trust the signed snapshot alone. Fetch the latest object in the persisted account.
   const current=await transport.retrieveCheckout(expected.account_id,expected.session_id);
   const verified={...event,data:{object:current}};
   const currentKind=classifyStripeTestEvent(verified,expected);
   const paid=kind==='paid_candidate'&&currentKind==='paid_candidate'&&current.status==='complete'&&current.payment_intent===event.data.object.payment_intent;
   const expired=kind==='expired_candidate'&&currentKind==='expired_candidate'&&current.status==='expired';
   if(!paid&&!expired)return {status:503,result:'awaiting_provider_reconciliation'};
   const result=await db.reconcile({reservation_id:id,event_id:event.id,account_id:expected.account_id,session_id:expected.session_id,total_cents:expected.total_cents,payment_intent:paid?current.payment_intent:null,outcome:paid?'paid':'expired'});
   return {status:result==='rejected'?400:200,result};
  }
 });
}
