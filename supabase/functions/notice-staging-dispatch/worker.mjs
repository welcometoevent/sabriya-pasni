import {authorizedWorker} from '../notification-worker/worker.mjs';
import {createResendAdapter,createTwilioAdapter} from '../_shared/notification-providers.mjs';
const encoder=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function contactToken(secret,invitation,provider,revision,purpose){
 if(typeof secret!=='string'||secret.length<32||!uuid.test(invitation)||!['resend','twilio'].includes(provider)||!Number.isSafeInteger(revision)||revision<1||!['verify','unsubscribe'].includes(purpose))throw Error('Invalid token context');
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(['wte-staging-contact-v1',invitation,provider,revision,purpose].join(':'))));
}
export function stagingOrigin(value){
 try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='staging.welcometoevent.com'&&u.origin===value?u.origin:null}catch{return null}
}
export function stagingMessage(c,origin,token){
 if(!stagingOrigin(origin)||!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid link');
 const verify=c.kind==='verify',link=origin+'/preferences/#'+(verify?'v-':'u-')+token;
 const labels={invitation:'You have an event invitation.',rsvp_confirmation:'Your RSVP was recorded.',rsvp_reminder:'Please check your RSVP.',event_reminder:'Your event is coming up.',event_update:'Your event details changed.',event_cancellation:'Your event was cancelled.'};
 const summary=verify?'Confirm your contact for Welcome To Event.':labels[c.kind];
 if(!summary)throw Error('Unknown kind');
 const title=verify?'Verify your contact':summary;
 const text=[title,verify?'If you did not request this, ignore this message.':'Open your original invitation for details.',(verify?'Verify: ':'Unsubscribe: ')+link,'Welcome To Event - staging test'].join('\n');
 // Fixed ASCII copy, no user-controlled title and no concatenation surprises.
 const sms='Welcome To Event test. '+summary+' '+link+' Reply STOP to opt out.';
 if(!/^[\x20-\x7e]+$/.test(sms)||sms.length>300)throw Error('SMS budget exceeded');
 return {subject:'Welcome To Event test: '+title,text,sms};
}
export function stagingProviders(config,fetcher=fetch){
 if(config?.enabled!==true||!stagingOrigin(config.origin)||typeof config.tokenSecret!=='string'||config.tokenSecret.length<32)return {};
 const providers={};
 if(config.email?.enabled===true)providers.resend=createResendAdapter({...config.email,liveEnabled:true},fetcher);
 if(config.sms?.enabled===true){
  const u=new URL(config.sms.statusCallback);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/notice-provider-webhook/twilio-status'))throw Error('Invalid status callback');
  providers.twilio=createTwilioAdapter({...config.sms,liveEnabled:true},fetcher);
 }
 return providers;
}
export function createStagingDispatch(db,config={},providers={}){
 const origin=stagingOrigin(config.origin);
 const active=config.enabled===true&&origin&&typeof config.tokenSecret==='string'&&config.tokenSecret.length>=32&&typeof config.workerSecret==='string'&&config.workerSecret.length>=32&&config.workerSecret!==config.tokenSecret;
 return async req=>{
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(!active)return reply({error:'Staging dispatch disabled'},503);
  if(!await authorizedWorker(req,config.workerSecret))return reply({error:'Unauthorized'},401);
  let reserved=0,accepted=0,review=0;
  try{
   await db.materialize();
   // One candidate per enabled channel per invocation; scheduler repeats, no automatic resend.
   for(const provider of ['resend','twilio']){
    if(!providers[provider])continue;
    const c=await db.candidate(provider);if(!c)continue;
    if(typeof c.destination!=='string'||(provider==='twilio'&&!/^\+1[2-9]\d{9}$/.test(c.destination))||(provider==='resend'&&(c.destination.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.destination))))continue;
    const token=await contactToken(config.tokenSecret,c.invitation_id,provider,c.revision,c.job_id?'unsubscribe':'verify');
    const message=stagingMessage(c,origin,token);
    const id=await db.reserve(provider,c,hex(await crypto.subtle.digest('SHA-256',encoder.encode(token))));
    if(!id)continue;reserved++;
    try{
     if(!await db.ready(id)){await db.finish(id,null);review++;continue}
     const result=await providers[provider].send({destination:c.destination,message,idempotencyKey:'wte-staging-'+id});
     const valid=provider==='twilio'?/^SM[a-f0-9]{32}$/i.test(result?.id||''):/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(result?.id||'');
     if(result?.status!=='accepted'||result.provider!==provider||!valid||!await db.finish(id,result.id))throw Error('Uncertain submission');
     accepted++;
    }catch{review++;try{await db.finish(id,null)}catch{}}
   }
   return reply({mode:'allowlisted-staging',reserved,accepted,review});
  }catch{return reply({error:'Dispatch unavailable',reserved,accepted,review},503)}
 };
}
