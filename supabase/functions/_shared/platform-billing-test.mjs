// Platform subscription sandbox only; NOT connected-account ticketing.
// No live provider calls or feature grants. The wrapper must enforce test-only configuration.
// Trusted arguments must originate from a persisted, organizer-owned mapping.
import {stagingOrigin} from './staging-origin.mjs';
import {verifyStripeTestEvent} from './stripe-test.mjs';

const id=(value,prefix)=>typeof value==='string'&&value.length<=160&&new RegExp('^'+prefix+'_[A-Za-z0-9_]+$').test(value);
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const version='2026-12-16.endive';
const validOffer=o=>o?.offer_id==='organizer'&&o.currency==='usd'&&o.interval==='month'&&Number.isSafeInteger(o.offer_version)&&o.offer_version>0&&Number.isSafeInteger(o.price_cents)&&o.price_cents>=50&&o.price_cents<=1000000&&id(o.price_id,'price');
const validBinding=b=>validOffer(b)&&uuid(b.owner_id)&&uuid(b.request_id)&&id(b.customer_id,'cus');
const one=list=>list?.has_more===false&&Array.isArray(list.data)&&list.data.length===1?list.data[0]:null;
const objectId=v=>typeof v==='string'?v:v?.id;
const metadataMatches=(m,b)=>m?.wte_billing_request===b.request_id&&m.wte_offer==='organizer'&&m.wte_offer_version===String(b.offer_version);

export function buildPlatformTestSubscription(binding,origin){
 if(!validBinding(binding)||!stagingOrigin(origin))throw Error('Unapproved subscription mapping or origin');
 return new URLSearchParams({
  mode:'subscription',customer:binding.customer_id,
  'line_items[0][price]':binding.price_id,'line_items[0][quantity]':'1',
  'allowed_payment_method_types[0]':'card',
  success_url:origin+'/app/?billing_return=1',cancel_url:origin+'/app/?billing_cancel=1',
  client_reference_id:binding.request_id,
  'metadata[wte_billing_request]':binding.request_id,
  'metadata[wte_offer]':'organizer','metadata[wte_offer_version]':String(binding.offer_version),
  'subscription_data[metadata][wte_billing_request]':binding.request_id,
  'subscription_data[metadata][wte_offer]':'organizer',
  'subscription_data[metadata][wte_offer_version]':String(binding.offer_version)
 });
}
// Checkout return is not evidence. Retrieve the persisted session independently,
// then match its immutable quote and customer before recording the subscription.
export function completedPlatformTestCheckout(binding,session){
 if(!validBinding(binding)||!id(binding.session_id,'cs_test')||session?.object!=='checkout.session'||session.livemode!==false||session.mode!=='subscription'||session.id!==binding.session_id||session.client_reference_id!==binding.request_id||objectId(session.customer)!==binding.customer_id||!metadataMatches(session.metadata,binding)||session.status!=='complete'||session.payment_status!=='paid'||session.currency!=='usd'||session.amount_total!==binding.price_cents||session.amount_subtotal!==binding.price_cents)return null;
 const sub=objectId(session.subscription);
 return id(sub,'sub')&&(binding.subscription_id==null||binding.subscription_id===sub)?sub:null;
}
export function matchesPlatformSubscription(binding,subscription,subscriptionId){
 const item=one(subscription?.items),price=item?.price;
 return validBinding(binding)&&id(subscriptionId,'sub')&&subscription?.object==='subscription'&&subscription.livemode===false&&subscription.id===subscriptionId&&objectId(subscription.customer)===binding.customer_id&&metadataMatches(subscription.metadata,binding)&&item?.quantity===1&&price?.id===binding.price_id&&price.livemode===false&&price.currency==='usd'&&price.unit_amount===binding.price_cents&&price.recurring?.interval==='month'&&price.recurring.interval_count===1;
}
// Portal configurations are explicitly selected and inspected, not Stripe defaults.
// Cancellation at period end and invoice history only; no plan/payment/profile changes.
export function safePlatformTestPortalConfiguration(c,configurationId){
 const f=c?.features;
 return id(configurationId,'bpc')&&c?.object==='billing_portal.configuration'&&c.id===configurationId&&c.livemode===false&&c.active===true&&c.application===null&&c.login_page?.enabled===false&&f?.invoice_history?.enabled===true&&f.customer_update?.enabled===false&&f.payment_method_update?.enabled===false&&f.subscription_update?.enabled===false&&f.subscription_cancel?.enabled===true&&f.subscription_cancel.mode==='at_period_end'&&f.subscription_cancel.proration_behavior==='none';
}
export function matchesPlatformTestPrice(price,binding){
 return validBinding(binding)&&price?.object==='price'&&price.livemode===false&&price.id===binding.price_id&&price.active===true&&price.type==='recurring'&&price.billing_scheme==='per_unit'&&price.currency==='usd'&&price.unit_amount===binding.price_cents&&price.recurring?.interval==='month'&&price.recurring.interval_count===1&&price.recurring.usage_type==='licensed'&&price.transform_quantity===null;
}
// Only current provider responses can be evaluated. The caller must fetch these
// using the platform account, serialize reconciliation by subscription, and
// persist results under a unique event/attempt ledger; never use webhook snapshots
// or checkout return as entitlement evidence. This function does not grant access.
export function evaluatePlatformTestSubscription(binding,subscription,invoice,now){
 const denied={eligible:false};
 if(!validBinding(binding)||!id(binding.subscription_id,'sub')||!Number.isSafeInteger(now)||now<=0)return denied;
 if(subscription?.object!=='subscription'||subscription.livemode!==false||subscription.id!==binding.subscription_id||objectId(subscription.customer)!==binding.customer_id||subscription.status!=='active'||!metadataMatches(subscription.metadata,binding)||subscription.pause_collection!==null)return denied;
 const item=one(subscription.items),price=item?.price;
 if(!item||!id(item.id,'si')||item.quantity!==1||price?.id!==binding.price_id||price.livemode!==false||price.type!=='recurring'||price.billing_scheme!=='per_unit'||price.currency!=='usd'||price.unit_amount!==binding.price_cents||price.recurring?.interval!=='month'||price.recurring.interval_count!==1||price.recurring.usage_type!=='licensed'||price.transform_quantity!==null)return denied;
 const start=item.current_period_start,end=item.current_period_end;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<=0||start>now||end<=now||end-start>32*86400)return denied;
 // Strict initial sandbox policy: one full, paid, undiscounted USD billing period.
 // Discounts, credits, taxes, prorations and partial payments fail the narrow candidate check.
 // Refund/dispute status is NOT established by invoice data. A separately verified
 // settlement/refund/dispute ledger is mandatory before any entitlement grant.
 if(invoice?.object!=='invoice'||invoice.livemode!==false||!id(invoice.id,'in')||objectId(subscription.latest_invoice)!==invoice.id||objectId(invoice.customer)!==binding.customer_id||invoice.parent?.type!=='subscription_details'||objectId(invoice.parent.subscription_details?.subscription)!==binding.subscription_id||invoice.status!=='paid'||invoice.currency!=='usd'||invoice.amount_paid!==binding.price_cents||invoice.amount_due!==binding.price_cents||invoice.amount_remaining!==0||invoice.total!==binding.price_cents)return denied;
 const line=one(invoice.lines),parent=line?.parent;
 if(!line||line.invoice!==invoice.id||line.currency!=='usd'||line.amount!==binding.price_cents||line.quantity!==1||line.period?.start!==start||line.period?.end!==end||line.pricing?.type!=='price_details'||objectId(line.pricing.price_details?.price)!==binding.price_id||parent?.type!=='subscription_item_details'||parent.subscription_item_details?.proration!==false||objectId(parent.subscription_item_details?.subscription_item)!==item.id)return denied;
 return {eligible:true,period_start:start,period_end:end,invoice_id:invoice.id,subscription_id:subscription.id};
}
// Direct sandbox platform calls only. Never set Stripe-Account: connected-account
// ticketing has a separate transport. The persisted request ID is the idempotency key.
export function createPlatformBillingTestTransport({enabled=false,secretKey,origin,fetcher}={}){
 if(enabled!==true||typeof secretKey!=='string'||!/^(?:sk|rk)_test_[A-Za-z0-9]+$/.test(secretKey)||!stagingOrigin(origin)||typeof fetcher!=='function')throw Error('Platform billing sandbox disabled');
 const headers={Authorization:'Bearer '+secretKey,'Stripe-Version':version};
 async function request(path,opts={},isList=false){
  let r;try{r=await fetcher('https://api.stripe.com/v1/'+path,{...opts,headers:{...headers,...opts.headers},signal:AbortSignal.timeout(10000),redirect:'error'});}catch{throw Error('Platform billing lookup or creation uncertain');}
  if(!r.ok)throw Error('Platform billing provider rejected request');
  let data;try{data=await r.json()}catch{throw Error('Invalid platform billing response')}
  if(isList){if(data?.object!=='list'||!Array.isArray(data.data)||typeof data.has_more!=='boolean'||data.data.some(x=>x?.livemode!==false))throw Error('Unexpected provider list');}
  else if(data?.livemode!==false)throw Error('Unexpected provider mode');
  return data;
 }
 return Object.freeze({
  async createCheckout(binding){
   const body=buildPlatformTestSubscription(binding,origin);
   const price=await request('prices/'+encodeURIComponent(binding.price_id));
   if(!matchesPlatformTestPrice(price,binding))throw Error('Price does not match stored mapping');
   const data=await request('checkout/sessions',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'wte-platform-sub-'+binding.request_id},body});
   let u;try{u=new URL(data.url)}catch{throw Error('Unexpected checkout URL')}
   if(data.object!=='checkout.session'||!id(data.id,'cs_test')||data.mode!=='subscription'||objectId(data.customer)!==binding.customer_id||data.client_reference_id!==binding.request_id||!metadataMatches(data.metadata,binding)||u.origin!=='https://checkout.stripe.com'||u.username||u.password)throw Error('Unexpected platform checkout response');
   return {session_id:data.id,url:u.href,mode:'test'};
  },
  async retrieveCheckout(sessionId){
   if(!id(sessionId,'cs_test'))throw Error('Invalid sandbox checkout ID');
   const data=await request('checkout/sessions/'+encodeURIComponent(sessionId));
   if(data.object!=='checkout.session'||data.id!==sessionId)throw Error('Unexpected checkout response');
   return data;
  },
  async createPortal(binding,configurationId){
   if(!validBinding(binding)||!id(binding.subscription_id,'sub')||!id(configurationId,'bpc'))throw Error('Unapproved portal mapping');
   const customer=await request('customers/'+encodeURIComponent(binding.customer_id));
   // Dedicated synthetic portal customer, not a shared or imported customer.
   if(customer.object!=='customer'||customer.id!==binding.customer_id||customer.deleted===true||customer.metadata?.wte_platform_billing_owner!==binding.owner_id||customer.metadata?.wte_platform_billing_environment!=='test')throw Error('Unapproved portal customer');
   const configuration=await request('billing_portal/configurations/'+encodeURIComponent(configurationId));
   if(!safePlatformTestPortalConfiguration(configuration,configurationId))throw Error('Unsafe sandbox portal configuration');
   const returnUrl=origin+'/app/?billing_portal_return=1';
   const data=await request('billing_portal/sessions',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({customer:binding.customer_id,configuration:configurationId,return_url:returnUrl})});
   let u;try{u=new URL(data.url)}catch{throw Error('Unexpected portal URL')}
   if(data.object!=='billing_portal.session'||!id(data.id,'bps')||objectId(data.customer)!==binding.customer_id||objectId(data.configuration)!==configurationId||data.on_behalf_of!==null||data.return_url!==returnUrl||u.origin!=='https://billing.stripe.com'||u.username||u.password)throw Error('Unexpected portal response');
   return {url:u.href,mode:'test'};
  },
  async retrieveSubscription(subscriptionId){
   if(!id(subscriptionId,'sub'))throw Error('Invalid subscription ID');
   const data=await request('subscriptions/'+encodeURIComponent(subscriptionId));
   if(data.object!=='subscription'||data.id!==subscriptionId)throw Error('Unexpected subscription response');
   return data;
  },
  async invoicePayments(invoiceId){
   if(!id(invoiceId,'in'))throw Error('Invalid invoice ID');
   return request('invoice_payments?'+new URLSearchParams({invoice:invoiceId,limit:'2'}),{},true);
  },
  async retrievePaymentIntent(paymentId){
   if(!id(paymentId,'pi'))throw Error('Invalid payment intent ID');
   const data=await request('payment_intents/'+encodeURIComponent(paymentId));
   if(data.object!=='payment_intent'||data.id!==paymentId)throw Error('Unexpected payment intent');
   return data;
  },
  async retrieveCharge(chargeId){
   if(!id(chargeId,'ch'))throw Error('Invalid charge ID');
   const data=await request('charges/'+encodeURIComponent(chargeId));
   if(data.object!=='charge'||data.id!==chargeId)throw Error('Unexpected charge');
   return data;
  },
  async retrieveInvoice(invoiceId){
   if(!id(invoiceId,'in'))throw Error('Invalid invoice ID');
   const data=await request('invoices/'+encodeURIComponent(invoiceId));
   if(data.object!=='invoice'||data.id!==invoiceId)throw Error('Unexpected invoice response');
   return data;
  }
 });
}
// Only a separately configured platform webhook may call this verifier. A
// Connect event or live event is rejected; valid events are reconciliation
// triggers, never grants. Durable replay handling is a later integration gate.
export async function platformBillingEvent(raw,signature,secret,now){
 const event=await verifyStripeTestEvent(raw,signature,secret,now);
 if(!event||event.account!==undefined||event.context!==undefined||event.api_version!==version)return null;
 const object=event.data?.object;
 if(object?.livemode!==false)return null;
 if(event.type==='checkout.session.completed'&&object.object==='checkout.session'&&id(object.id,'cs_test')&&object.mode==='subscription'&&object.status==='complete'&&object.payment_status==='paid'&&id(objectId(object.subscription),'sub'))return {event_id:event.id,subscription_id:objectId(object.subscription)};
 if(['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','customer.subscription.paused','customer.subscription.resumed'].includes(event.type)&&object.object==='subscription'&&id(object.id,'sub'))return {event_id:event.id,subscription_id:object.id};
 if(['invoice.paid','invoice.payment_failed','invoice.voided','invoice.marked_uncollectible'].includes(event.type)&&object.object==='invoice'&&id(object.id,'in')&&object.parent?.type==='subscription_details'&&id(objectId(object.parent.subscription_details?.subscription),'sub'))return {event_id:event.id,subscription_id:objectId(object.parent.subscription_details.subscription)};
 return null;
}
