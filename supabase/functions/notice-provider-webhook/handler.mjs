// Restricted provider-specific callback subset. No live outbound sending.
// References: Svix manual verification, Resend webhook docs, Twilio request validation.
const encoder=new TextEncoder();
function bytes64(s){try{return Uint8Array.from(atob(s),x=>x.charCodeAt(0))}catch{return null}}
function equal(a,b){if(!a||!b||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0}
async function mac(algo,key,data){const k=await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:algo},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',k,encoder.encode(data)))}
const email=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)?x.toLowerCase():null;
const phone=x=>typeof x==='string'&&/^\+[1-9]\d{7,14}$/.test(x)?x:null;
const messageId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
export async function verifyResend(raw,headers,secret,now=Math.floor(Date.now()/1000)){
 const id=headers.get('svix-id'),ts=headers.get('svix-timestamp'),signature=headers.get('svix-signature');
 if(!id||!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!/^\d{1,12}$/.test(ts||'')||Math.abs(now-Number(ts))>300||!signature||signature.length>2048||!secret?.startsWith('whsec_'))return null;
 const key=bytes64(secret.slice(6));if(!key||key.length<16)return null;
 const expected=await mac('SHA-256',key,id+'.'+ts+'.'+raw);
 if(!signature.split(' ').some(x=>x.startsWith('v1,')&&equal(expected,bytes64(x.slice(3)))))return null;
 let body;try{body=JSON.parse(raw)}catch{return null}
 const kind={'email.sent':'accepted','email.delivered':'delivered','email.failed':'failed','email.bounced':'suppress','email.complained':'suppress','email.suppressed':'suppress'}[body?.type];
 if(!kind)return {ignored:true};
 const d=body.data,dest=Array.isArray(d?.to)&&d.to.length===1?email(d.to[0]):null;
 if(!dest||!messageId(d?.email_id))return null;
 return {provider:'resend',key:id,kind,message:d.email_id,destination:dest};
}
export async function verifyTwilio(raw,signature,config){
 if(!config?.authToken||!config.url||!signature||signature.length>100)return null;
 const params=new URLSearchParams(raw),map=new Map();
 for(const [k,v] of params){if(map.has(k)||!k||k.length>100||v.length>4096)return null;map.set(k,v)}
 const signed=config.url+[...map.keys()].sort().map(k=>k+map.get(k)).join('');
 if(!equal(await mac('SHA-1',encoder.encode(config.authToken),signed),bytes64(signature)))return null;
 if(map.get('AccountSid')!==config.accountSid||map.get('MessagingServiceSid')!==config.serviceSid)return null;
 const sid=map.get('MessageSid');if(!/^SM[a-f0-9]{32}$/i.test(sid||''))return null;
 if(config.inbound){
  if(map.get('OptOutType')!=='STOP')return {ignored:true}; // START never restores platform consent.
  const dest=phone(map.get('From'));return dest?{provider:'twilio',key:sid+':stop',kind:'stop',message:null,destination:dest}:null;
 }
 const state=map.get('MessageStatus'),kind={queued:'accepted',sent:'accepted',delivered:'delivered',failed:'failed',undelivered:'failed'}[state];
 if(!kind)return {ignored:true};
 const dest=phone(map.get('To'));return dest?{provider:'twilio',key:sid+':'+state,kind,message:sid,destination:dest}:null;
}
export function createNoticeProviderWebhook(db,{resend=null,twilioStatus=null,twilioInbound=null}={}){
 return async req=>{
  const reply=(result,status=200)=>new Response(JSON.stringify({result}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  if(req.method!=='POST')return reply('method_not_allowed',405);
  const url=new URL(req.url),route=url.pathname.split('/').at(-1),config=route==='resend'?resend:route==='twilio-status'?twilioStatus:route==='twilio-inbound'?twilioInbound:null;
  if(!config)return reply('disabled',503);
  if(url.search)return reply('query_not_supported',400);
  const type=(req.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
  if(type!==(route==='resend'?'application/json':'application/x-www-form-urlencoded'))return reply('unsupported_media_type',415);
  try{
   const reader=req.body?.getReader();if(!reader)return reply('invalid_body',400);
   const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});let raw='',size=0;
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();return reply('too_large',413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
   const event=route==='resend'?await verifyResend(raw,req.headers,config.secret):await verifyTwilio(raw,req.headers.get('x-twilio-signature'),config);
   if(!event)return reply('invalid_signature_or_event',400);
   if(event.ignored)return route==='twilio-inbound'?new Response('<Response/>',{headers:{'Content-Type':'text/xml'}}):reply('ignored');
   const result=await db.apply(event);
   if(result==='unbound')return reply('awaiting_correlation',503);
   if(result==='rejected')return reply('rejected',400);
   return route==='twilio-inbound'?new Response('<Response/>',{headers:{'Content-Type':'text/xml'}}):reply(result);
  }catch{return reply('retry_later',503)}
 };
}
