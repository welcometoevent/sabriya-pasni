import {hashToken} from '../invitations/handler.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const tokenPattern=/^[a-f0-9]{64}$/;
const channels=['email','sms'];
const audiences=['all','pending','confirmed'];
const kinds=['invitation','rsvp_reminder','event_reminder','event_update'];
export function normalizeDestination(channel,value){
 if(typeof value!=='string')return null;
 const v=value.trim();
 if(channel==='email')return v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)?v.toLowerCase():null;
 if(channel==='sms')return /^\+[1-9]\d{7,14}$/.test(v)?v:null;
 return null;
}
export function scheduleInput(input){
 if(!uuid.test(input.request_id||'')||!channels.includes(input.channel)||!kinds.includes(input.kind)||!audiences.includes(input.audience))return null;
 let lead=null,due=null;
 if(input.lead_minutes!==undefined&&input.lead_minutes!==null){
  if(![120,1440,4320,10080].includes(input.lead_minutes)||!['rsvp_reminder','event_reminder'].includes(input.kind)||input.due_at!=null)return null;
  lead=input.lead_minutes;
 }else if(input.due_at!=null){
  if(typeof input.due_at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input.due_at)||!Number.isFinite(Date.parse(input.due_at)))return null;
  due=new Date(input.due_at).toISOString();
 }
 return {request_id:input.request_id,kind:input.kind,channel:input.channel,audience:input.audience,lead_minutes:lead,due_at:due};
}
const ownerActions=new Set(['admin.history','admin.schedule','admin.cancel']);
const guestActions=new Set(['guest.preferences','guest.consent','guest.optout','guest.verify_contact','guest.unsubscribe']);
export function createNotificationHandler(db,{origins=['http://localhost:8000']}={}){
 const mode=async()=>db.deliveryMode&&await db.deliveryMode()==='allowlisted-staging'?'allowlisted-staging':'mock';
 return async req=>{
  const origin=req.headers.get('origin'),headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Expose-Headers':'Retry-After'};
  if(origin&&origins.includes(origin))headers['Access-Control-Allow-Origin']=origin;
  const reply=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:s===429?{...headers,'Retry-After':'60'}:headers});
  if(origin&&!origins.includes(origin))return reply({error:'Origin not allowed'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(!(/^application\/json(?:\s*;|\s*$)/i.test(req.headers.get('content-type')||'')))return reply({error:'JSON required'},415);
  try{
   const reader=req.body?.getReader();if(!reader)return reply({error:'Invalid request'},400);
   const decoder=new TextDecoder();let size=0,raw='';
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return reply({error:'Request too large'},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
   let input;try{input=JSON.parse(raw)}catch{return reply({error:'Invalid JSON'},400)}
   if(!input||typeof input!=='object'||Array.isArray(input))return reply({error:'Invalid request'},400);
   if(ownerActions.has(input.action)){
    const bearer=req.headers.get('authorization')||'';
    if(!bearer.startsWith('Bearer ')||bearer.length>8192)return reply({error:'Sign in required'},401);
    if(!await db.admit('auth:notifications',120))return reply({error:'Too many requests'},429);
    const user=await db.authenticate(bearer.slice(7));
    if(!user||!uuid.test(user.id))return reply({error:'Sign in required'},401);
    if(!await db.admit('owner:'+user.id,60))return reply({error:'Too many requests'},429);
    if(typeof input.event_id!=='string'||!uuid.test(input.event_id))return reply({error:'Invalid event'},400);
    const event=await db.ownedEvent(user.id,input.event_id);
    if(!event)return reply({error:'Event not found'},404);
    if(input.action==='admin.history')return reply({event:{id:event.id,title:event.title,status:event.status,starts_at:event.starts_at,timezone:event.timezone},delivery_mode:await mode(),schedules:await db.history(event.id,user.id)});
    if(input.action==='admin.cancel'){
     if(typeof input.schedule_id!=='string'||!uuid.test(input.schedule_id))return reply({error:'Invalid schedule'},400);
     return await db.cancel(event.id,user.id,input.schedule_id)?reply({ok:true}):reply({error:'Schedule not found'},404);
    }
    const details=scheduleInput(input);if(!details)return reply({error:'Invalid notification settings'},400);
    if(event.status!=='published')return reply({error:'Publish the event first'},409);
    const schedule_id=await db.schedule(event.id,user.id,details);
    return schedule_id?reply({schedule_id,delivery_mode:await mode()},201):reply({error:'Schedule unavailable or event limit reached'},409);
   }
   if(!guestActions.has(input.action))return reply({error:'Unknown action'},400);
   if(typeof input.token!=='string'||!tokenPattern.test(input.token))return reply({error:'Invalid invitation'},403);
   const hash=await hashToken(input.token);
   if(!await db.admit('guest:'+hash,20))return reply({error:'Too many requests'},429);
   if(input.action==='guest.verify_contact'||input.action==='guest.unsubscribe'){
    if(Object.keys(input).some(k=>!['action','token'].includes(k)))return reply({error:'Invalid link request'},400);
    const purpose=input.action==='guest.verify_contact'?'verify':'unsubscribe';
    return await db.consumeContact(hash,purpose)?reply({ok:true,delivery_mode:await mode()}):reply({error:'Link unavailable or expired'},403);
   }
   if(input.action==='guest.preferences'){
    const prefs=await db.preferences(hash);return prefs!==null?reply({preferences:prefs,delivery_mode:await mode()}):reply({error:'Invitation unavailable'},403);
   }
   if(!channels.includes(input.channel))return reply({error:'Invalid channel'},400);
   if(input.action==='guest.optout')return await db.preference(hash,input.channel,null,false)?reply({ok:true}):reply({error:'Invitation unavailable'},403);
   if(input.consent!==true)return reply({error:'Explicit consent required'},400);
   const dest=normalizeDestination(input.channel,input.destination);if(!dest)return reply({error:'Invalid contact information'},400);
   return await db.preference(hash,input.channel,dest,true)?reply({ok:true,verification_pending:true,delivery_mode:await mode()}):reply({error:'Preference unavailable or contact suppressed'},403);
  }catch{return reply({error:'Unable to process request'},500)}
 };
}
