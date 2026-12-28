import {reconcilePlatformTestSubscription} from '../_shared/platform-billing-test-reconcile.mjs';
import {configurePlatformBillingTest} from '../_shared/platform-billing-test-config.mjs';

export function configurePlatformBillingTestWorker(env,admin,fetcher){
 if(env('WTE_PLATFORM_BILLING_TEST_WORKER_ENABLED')!=='true')return null;
 const billing=configurePlatformBillingTest(env,admin,fetcher);
 const secret=env('WTE_PLATFORM_BILLING_TEST_WORKER_SECRET');
 if(!billing||typeof secret!=='string'||!(/^[a-f0-9]{64}$/i.test(secret))||
  ['WTE_PLATFORM_BILLING_TEST_WEBHOOK_SECRET','WTE_PLATFORM_BILLING_TEST_SECRET_KEY','WTE_STRIPE_TEST_WEBHOOK_SECRET','WTE_NOTIFICATION_WORKER_SECRET','WTE_OPS_SECRET','WTE_STAGING_DISPATCH_SECRET','WTE_STAGING_CONTACT_SECRET','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ANON_KEY'].some(k=>env(k)===secret))throw Error('Invalid separate test worker configuration');
 return Object.freeze({...billing,secret});
}
async function authorized(req,secret){
 const provided=req.headers.get('authorization')||'';
 if(typeof secret!=='string'||!(/^[a-f0-9]{64}$/i.test(secret))||!provided.startsWith('Bearer ')||provided.length!==71)return false;
 const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
 const a=await digest(provided.slice(7)),b=await digest(secret);
 let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;
}
export function createPlatformBillingTestWorker(config,now=()=>Date.now()){
 return async req=>{
  const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  if(!config)return reply({error:'Platform billing worker disabled'},503);
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(req.headers.has('origin'))return reply({error:'Server-only endpoint'},403);
  if(!await authorized(req,config.secret))return reply({error:'Unauthorized'},401);
  // No caller parameters, even for an authenticated operator.
  if(req.body||new URL(req.url).search)return reply({error:'Empty request required'},400);
  try{
   const b=await config.db.nextReconcileBinding(now());
   if(!b)return reply({mode:'stripe_test',processed:0,paid_entitlement:false});
   const result=await reconcilePlatformTestSubscription(config.db,config.transport,b,()=>Math.floor(now()/1000));
   return reply({mode:'stripe_test',processed:result.settlement_evidence?1:0,review:result.settlement_evidence==='review',paid_entitlement:false});
  }catch{return reply({error:'Unable to reconcile sandbox subscription'},503)}
 };
}
