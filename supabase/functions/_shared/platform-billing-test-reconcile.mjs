import {evaluatePlatformTestSubscription,matchesPlatformSubscription} from './platform-billing-test.mjs';
const id=(value,prefix)=>typeof value==='string'&&value.length<=160&&new RegExp('^'+prefix+'_[A-Za-z0-9_]+$').test(value);
const objectId=v=>typeof v==='string'?v:v?.id;
const one=list=>list?.has_more===false&&Array.isArray(list.data)&&list.data.length===1?list.data[0]:null;

// Independently retrieve a single full card payment for the current invoice.
// Not a payout/settlement guarantee; provider refunds and disputes are checked
// as of retrieval only. No access grant; asynchronous rechecks still required.
export function paidInvoiceIntent(binding,candidate,payments){
 const p=one(payments);
 if(!candidate?.eligible||p?.object!=='invoice_payment'||p.livemode!==false||!id(p.id,'inpay')||objectId(p.invoice)!==candidate.invoice_id||p.status!=='paid'||p.currency!=='usd'||p.amount_paid!==binding.price_cents||p.amount_requested!==binding.price_cents||p.payment?.type!=='payment_intent')return null;
 const intent=objectId(p.payment.payment_intent);return id(intent,'pi')?intent:null;
}
export function paidIntentCharge(binding,intentId,intent){
 if(!id(intentId,'pi')||intent?.object!=='payment_intent'||intent.livemode!==false||intent.id!==intentId||objectId(intent.customer)!==binding.customer_id||intent.status!=='succeeded'||intent.currency!=='usd'||intent.amount!==binding.price_cents||intent.amount_received!==binding.price_cents)return null;
 const charge=objectId(intent.latest_charge);return id(charge,'ch')?charge:null;
}
export function verifyUnrefundedCharge(binding,intentId,chargeId,c){
 return id(chargeId,'ch')&&c?.object==='charge'&&c.id===chargeId&&c.livemode===false&&objectId(c.customer)===binding.customer_id&&objectId(c.payment_intent)===intentId&&c.status==='succeeded'&&c.paid===true&&c.captured===true&&c.currency==='usd'&&c.amount===binding.price_cents&&c.amount_captured===binding.price_cents&&c.amount_refunded===0&&c.refunded===false&&c.disputed===false&&c.payment_method_details?.type==='card'&&c.application===null&&c.transfer_data===null;
}
export async function reconcilePlatformTestSubscription(db,transport,binding,now=()=>Math.floor(Date.now()/1000)){
 const lease=await db.reconcileClaim(binding);
 if(!lease)return {state:'pending',paid_entitlement:false};
 let evidence={state:'review'},providerState='review',cancelAtEnd=false;
 try{
  const sub=await transport.retrieveSubscription(binding.subscription_id);
  if(matchesPlatformSubscription(binding,sub,binding.subscription_id)){
   providerState=['active','past_due','canceled','unpaid','incomplete','incomplete_expired','trialing','paused'].includes(sub.status)?sub.status:'review';
   cancelAtEnd=sub.cancel_at_period_end===true;
   const invoiceId=objectId(sub.latest_invoice);
   // Only clearly non-current states are final negative observations. Unknown or
   // unsupported invoice/price/payment shapes remain in review, not "unpaid".
   if(['past_due','canceled','unpaid','incomplete','incomplete_expired','trialing','paused'].includes(providerState))evidence={state:'not_current'};
   else if(providerState==='active'&&id(invoiceId,'in')){
    const invoice=await transport.retrieveInvoice(invoiceId);
    const candidate=evaluatePlatformTestSubscription(binding,sub,invoice,now());
    if(candidate.eligible){
     const payments=await transport.invoicePayments(invoiceId);
     const intentId=paidInvoiceIntent(binding,candidate,payments);
     if(intentId){
      const intent=await transport.retrievePaymentIntent(intentId);
      const chargeId=paidIntentCharge(binding,intentId,intent);
      if(chargeId){
       const charge=await transport.retrieveCharge(chargeId);
       if(verifyUnrefundedCharge(binding,intentId,chargeId,charge)&&candidate.period_end>now())
        evidence={state:'settled_candidate',invoice_id:invoiceId,payment_intent_id:intentId,charge_id:chargeId,period_start:candidate.period_start,period_end:candidate.period_end};
      }
     }
    }
   }
  }
 }catch{/* Do not record a provider failure as unpaid or claim a positive result. */}
 if(await db.reconcileFinish(binding,lease,evidence)!==true)return {state:'pending',paid_entitlement:false};
 return {state:providerState,cancel_at_period_end:cancelAtEnd,settlement_evidence:evidence.state,paid_entitlement:false,active_plan:'free_rsvp'};
}
