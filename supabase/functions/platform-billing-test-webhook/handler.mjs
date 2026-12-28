import {platformBillingEvent} from '../_shared/platform-billing-test.mjs';
// Signed platform event receipt only; 2xx means durable receipt, NOT fulfillment.
export function createPlatformBillingTestWebhook(config){
 return async req=>{
  const reply=(body,status)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  if(!config)return reply({error:'Sandbox webhook disabled'},503);
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(!/^application\/json(?:\s*;|\s*$)/i.test(req.headers.get('content-type')||''))return reply({error:'JSON required'},415);
  const sig=req.headers.get('stripe-signature');if(!sig)return reply({error:'Signature required'},400);
  try{
   const reader=req.body?.getReader();if(!reader)return reply({error:'Invalid payload'},400);
   let n=0;const decoder=new TextDecoder('utf-8',{fatal:true});let raw='';
   for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>262144){await reader.cancel();return reply({error:'Payload too large'},413)}raw+=decoder.decode(value,{stream:true})}
   const e=await platformBillingEvent(raw+decoder.decode(),sig,config.webhookSecret);
   if(!e)return reply({error:'Unsupported or invalid event'},400);
   if(await config.db.recordEvent(e.event_id,e.subscription_id)!==true)return reply({error:'Event conflict'},409);
   return reply({received:true},200);
  }catch{return reply({error:'Unable to record event'},503)}
 };
}
