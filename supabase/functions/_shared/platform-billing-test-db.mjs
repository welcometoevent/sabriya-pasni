// Service-only adapter for test platform billing. No entitlement or direct client access.
export function createPlatformBillingTestDb(admin){
 if(typeof admin?.rpc!=='function'||typeof admin?.from!=='function')throw Error('Service database required');
 async function rpc(name,args){const {data,error}=await admin.rpc(name,args);if(error)throw Error('Platform billing database failed');return data}
 async function result(query){const {data,error}=await query;if(error)throw Error('Platform billing lookup failed');return data}
 return Object.freeze({
  async status(owner){
   const customer=await result(admin.from('platform_billing_test_customers').select('enabled').eq('owner_id',owner).maybeSingle());
   const offer=await result(admin.from('platform_billing_test_offers').select('offer_version,price_cents,currency,interval').eq('offer_id','organizer').eq('enabled',true).maybeSingle());
   const attempt=await result(admin.from('platform_billing_test_attempts').select('state').eq('owner_id',owner).maybeSingle());
   return {mode:'stripe_test',active_plan:'free_rsvp',paid_entitlement:false,checkout_available:customer?.enabled===true&&!!offer&&!attempt,offer:customer?.enabled===true&&offer?{offer_version:offer.offer_version,price_cents:offer.price_cents,currency:offer.currency,interval:offer.interval}:null,attempt_state:attempt?.state??null};
  },
  async binding(owner){
   const customer=await result(admin.from('platform_billing_test_customers').select('customer_id,enabled').eq('owner_id',owner).maybeSingle());
   if(customer?.enabled!==true)return null;
   const a=await result(admin.from('platform_billing_test_attempts').select('request_id,owner_id,customer_id,offer_id,offer_version,state,session_id,subscription_id').eq('owner_id',owner).maybeSingle());
   if(!a||a.owner_id!==owner||a.customer_id!==customer.customer_id||!['open','review'].includes(a.state)||!a.session_id)return null;
   const offer=await result(admin.from('platform_billing_test_offers').select('price_id,price_cents,currency,interval').eq('offer_id',a.offer_id).eq('offer_version',a.offer_version).maybeSingle());
   return offer?{...a,...offer}:null;
  },
  // Select at most one bound subscription: oldest observation first, no active
  // lease, five-minute retry interval even if receipts remain pending. The
  // existing fenced claim independently revalidates the enabled customer.
  async nextReconcileBinding(now){
   const n=new Date(now).toISOString(),due=new Date(now-300000).toISOString();
   const a=await result(admin.from('platform_billing_test_attempts')
    .select('request_id,owner_id,customer_id,offer_id,offer_version,state,session_id,subscription_id,customer:platform_billing_test_customers!inner(enabled),offer:platform_billing_test_offers!inner(price_id,price_cents,currency,interval)')
    .eq('customer.enabled',true).in('state',['open','review']).not('subscription_id','is',null).not('session_id','is',null)
    .or('and(or(reconcile_until.is.null,reconcile_until.lte.'+n+'),or(reconciled_at.is.null,reconciled_at.lte.'+due+'))')
    .order('reconciled_at',{ascending:true,nullsFirst:true}).order('created_at',{ascending:true}).order('request_id',{ascending:true}).limit(1).maybeSingle());
   if(!a||a.customer?.enabled!==true||!a.offer||!a.subscription_id||!a.session_id)return null;
   const {customer,offer,...binding}=a;
   return {...binding,...offer};
  },
  bindSubscription:(owner,request,session,customer,subscription)=>rpc('platform_billing_test_bind_subscription',{p_owner:owner,p_request:request,p_session:session,p_customer:customer,p_subscription:subscription}),
  reconcileClaim:(b)=>rpc('platform_billing_test_reconcile_claim',{p_owner:b.owner_id,p_request:b.request_id,p_subscription:b.subscription_id}),
  reconcileFinish:(b,lease,evidence)=>rpc('platform_billing_test_reconcile_finish',{p_owner:b.owner_id,p_request:b.request_id,p_subscription:b.subscription_id,p_lease:lease,p_state:evidence.state,p_invoice:evidence.invoice_id??null,p_intent:evidence.payment_intent_id??null,p_charge:evidence.charge_id??null,p_start:evidence.period_start??null,p_end:evidence.period_end??null}),
  reserve:(owner,request,version)=>rpc('platform_billing_test_reserve',{p_owner:owner,p_request:request,p_version:version}),
  claim:(owner,request)=>rpc('platform_billing_test_claim',{p_owner:owner,p_request:request}),
  bindSession:(owner,request,session)=>rpc('platform_billing_test_bind_session',{p_owner:owner,p_request:request,p_session:session}),
  recordEvent:(event,subscription)=>rpc('platform_billing_test_record_event',{p_event:event,p_subscription:subscription})
 });
}
