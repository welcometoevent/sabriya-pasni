import {completedPlatformTestCheckout,matchesPlatformSubscription,evaluatePlatformTestSubscription} from '../_shared/platform-billing-test.mjs';
// Test-only organizer checkout. No browser supplied customer, owner, price ID,
// provider URL, subscription ID, payment method or entitlement. Portal manages sandbox cancellation only.
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
async function readJson(req){
 const reader=req.body?.getReader();if(!reader)return {error:400};
 const decoder=new TextDecoder();let raw='',size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return {error:413}}raw+=decoder.decode(value,{stream:true})}
 try{const data=JSON.parse(raw+decoder.decode());return data&&typeof data==='object'&&!Array.isArray(data)?{data}:{error:400}}catch{return {error:400}}
}
export function createPlatformBillingTestHandler(auth,config){
 return async req=>{
  const origin=req.headers.get('origin');
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Expose-Headers':'Retry-After'};
  if(config&&origin===config.origin)headers['Access-Control-Allow-Origin']=origin;
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:status===429?{...headers,'Retry-After':'60'}:headers});
  if(!config)return reply({error:'Platform billing sandbox disabled'},503);
  if(origin!==config.origin)return reply({error:'Origin not allowed'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(!/^application\/json(?:\s*;|\s*$)/i.test(req.headers.get('content-type')||''))return reply({error:'JSON required'},415);
  try{
   const parsed=await readJson(req);if(parsed.error)return reply({error:'Invalid request'},parsed.error);
   const d=parsed.data,allowed=['status','refresh','portal'].includes(d.action)?['action']:d.action==='checkout'?['action','request_id','offer_version','expected_price_cents','sandbox_consent']:null;
   if(!allowed||Object.keys(d).some(k=>!allowed.includes(k)))return reply({error:'Invalid action or fields'},400);
   if(d.action==='checkout'&&(!uuid(d.request_id)||!Number.isSafeInteger(d.offer_version)||d.offer_version<1||d.offer_version>2147483647||!Number.isSafeInteger(d.expected_price_cents)||d.expected_price_cents<50||d.expected_price_cents>1000000||d.sandbox_consent!==true))return reply({error:'Invalid sandbox checkout'},400);
   const jwt=req.headers.get('authorization')||'';
   if(!jwt.startsWith('Bearer ')||jwt.length>8192)return reply({error:'Sign in required'},401);
   // Reuse existing invitation-auth lane and global owner budget; no bypass.
   if(!await auth.admit('auth:invitations',120))return reply({error:'Too many requests'},429);
   const user=await auth.authenticate(jwt.slice(7));if(!uuid(user?.id))return reply({error:'Sign in required'},401);
   if(!await auth.admit('owner:'+user.id,60))return reply({error:'Too many requests'},429);
   const status=await config.db.status(user.id);
   if(d.action==='status')return reply({...status,portal_configured:!!config.portalConfiguration});
   if(d.action==='refresh'||d.action==='portal'){
    if(d.action==='portal'&&!config.portalConfiguration)return reply({error:'Sandbox portal disabled'},503);
    const b=await config.db.binding(user.id);
    if(!b||b.owner_id!==user.id)return reply({error:'No eligible sandbox checkout'},409);
    // Browser return cannot grant a subscription. Query the stored session ID
    // and current provider subscription, never a caller-supplied provider ID.
    const session=await config.transport.retrieveCheckout(b.session_id);
    const subscriptionId=completedPlatformTestCheckout(b,session);
    if(!subscriptionId)return reply({mode:'stripe_test',state:'pending',paid_entitlement:false},202);
    const subscription=await config.transport.retrieveSubscription(subscriptionId);
    if(!matchesPlatformSubscription(b,subscription,subscriptionId))return reply({mode:'stripe_test',state:'review',paid_entitlement:false},202);
    if(await config.db.bindSubscription(user.id,b.request_id,b.session_id,b.customer_id,subscriptionId)!==true)return reply({mode:'stripe_test',state:'review',paid_entitlement:false},202);
    if(d.action==='portal'){
     // Dedicated test configuration and customer ownership checked in transport.
     const portal=await config.transport.createPortal({...b,subscription_id:subscriptionId},config.portalConfiguration);
     return reply({mode:'stripe_test',portal_url:portal.url},201);
    }
    // Report only sanitized current provider state; no access is granted even
    // if invoice evidence matches. Refund/dispute settlement is still unverified.
    const invoiceId=typeof subscription.latest_invoice==='string'?subscription.latest_invoice:subscription.latest_invoice?.id;
    const invoice=invoiceId?await config.transport.retrieveInvoice(invoiceId):null;
    const candidate=evaluatePlatformTestSubscription({...b,subscription_id:subscriptionId},subscription,invoice,Math.floor(Date.now()/1000));
    const allowedStates=['active','past_due','canceled','unpaid','incomplete','incomplete_expired','trialing','paused'];
    return reply({mode:'stripe_test',state:allowedStates.includes(subscription.status)?subscription.status:'review',cancel_at_period_end:subscription.cancel_at_period_end===true,invoice_candidate:candidate.eligible,paid_entitlement:false,active_plan:'free_rsvp'});
   }
   // A previously claimed/reserved attempt cannot be replaced or reissued here.
   if(!status.checkout_available||status.offer?.offer_version!==d.offer_version||status.offer?.price_cents!==d.expected_price_cents)return reply({error:'Sandbox checkout unavailable or offer changed'},409);
   const request=await config.db.reserve(user.id,d.request_id,d.offer_version);
   if(request!==d.request_id)return reply({error:'Sandbox checkout unavailable'},409);
   const binding=await config.db.claim(user.id,request);
   if(!binding)return reply({mode:'stripe_test',state:'pending'},202);
   // Check returned server mapping again before calling Stripe.
   if(binding.owner_id!==user.id||binding.request_id!==request||binding.offer_version!==d.offer_version||binding.price_cents!==d.expected_price_cents)return reply({mode:'stripe_test',state:'pending'},202);
   try{
    const checkout=await config.transport.createCheckout(binding);
    if(await config.db.bindSession(user.id,request,checkout.session_id)!==true)return reply({mode:'stripe_test',state:'pending'},202);
    return reply({mode:'stripe_test',checkout_url:checkout.url},201);
   }catch{
    // Any uncertain attempt stays blocked. Never retry with a fresh request or
    // return a provider URL unless the correct session was persisted.
    return reply({mode:'stripe_test',state:'pending'},202);
   }
  }catch{return reply({error:'Unable to process request'},500)}
 };
}
