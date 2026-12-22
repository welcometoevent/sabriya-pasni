// Independent signed webhook endpoint; the browser can never settle an order.
export function createStripeWebhookHandler(sandbox){
 return async req=>{
  const reply=(result,status)=>new Response(JSON.stringify({result}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  if(req.method!=='POST')return reply('method_not_allowed',405);
  if(!sandbox)return reply('sandbox_disabled',503);
  if(!req.headers.get('content-type')?.startsWith('application/json'))return reply('json_required',415);
  try{
   const reader=req.body?.getReader();if(!reader)return reply('invalid_body',400);
   let size=0,raw='';const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144){await reader.cancel();return reply('body_too_large',413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
   const r=await sandbox.lifecycle.webhook(raw,req.headers.get('stripe-signature'));
   return reply(r.result,r.status);
  }catch{return reply('retry_later',503)}
 };
}
