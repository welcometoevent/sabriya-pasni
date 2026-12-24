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
  reserve:(owner,request,version)=>rpc('platform_billing_test_reserve',{p_owner:owner,p_request:request,p_version:version}),
  claim:(owner,request)=>rpc('platform_billing_test_claim',{p_owner:owner,p_request:request}),
  bindSession:(owner,request,session)=>rpc('platform_billing_test_bind_session',{p_owner:owner,p_request:request,p_session:session}),
  recordEvent:(event,subscription)=>rpc('platform_billing_test_record_event',{p_event:event,p_subscription:subscription})
 });
}
