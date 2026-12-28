import {betaBillingStatus} from '../_shared/billing-catalog.mjs';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tokenPattern = /^[a-f0-9]{64}$/;
const ownerActions = new Set(['admin.list','admin.create','admin.revoke','admin.share','admin.unshare','privacy.list','privacy.submit','privacy.cancel','billing.status']);
const guestActions = new Set(['guest.view','guest.rsvp','shared.view','shared.rsvp']);
export async function hashToken(token) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))), x=>x.toString(16).padStart(2,'0')).join('');
}
export function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
}
const cleanName = value => typeof value==='string' ? value.trim().replace(/\s+/g,' ') : '';
export function validRsvp(input) {
  const guest_name=cleanName(input.guest_name);
  const {attending,guest_count}=input;
  return guest_name.length>=1&&guest_name.length<=120&&typeof attending==='boolean'&&Number.isInteger(guest_count)&&guest_count>=0&&guest_count<=30&&(attending?guest_count>=1:guest_count===0)
    ? {guest_name,attending,guest_count}:null;
}
function invitationDetails(input) {
  const household_name=cleanName(input.household_name);
  const email=typeof input.email==='string'?input.email.trim():null;
  const phone=typeof input.phone==='string'?input.phone.trim():null;
  const max_guests=input.max_guests;
  if(!household_name||household_name.length>120||!Number.isInteger(max_guests)||max_guests<1||max_guests>30||
    (email&&(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))||
    (phone&&!/^\+[1-9]\d{7,14}$/.test(phone)))return null;
  return {household_name,email:email||null,phone:phone||null,max_guests};
}
export function createHandler(db,{origins=['http://localhost:8000']}={}) {
 return async req=>{
  const origin=req.headers.get('origin');
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Expose-Headers':'Retry-After'};
  if(origin&&origins.includes(origin))headers['Access-Control-Allow-Origin']=origin;
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:status===429?{...headers,'Retry-After':'60'}:headers});
  if(origin&&!origins.includes(origin))return reply({error:'Origin not allowed'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  try {
   if(!(/^application\/json(?:\s*;|\s*$)/i.test(req.headers.get('content-type')||'')))return reply({error:'JSON required'},415);
   const reader=req.body?.getReader(); if(!reader)return reply({error:'Invalid request'},400);
   const decoder=new TextDecoder();let raw='',size=0;
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return reply({error:'Request too large'},413)}raw+=decoder.decode(value,{stream:true})}
   raw+=decoder.decode();
   let input;try{input=JSON.parse(raw)}catch{return reply({error:'Invalid JSON'},400)}
   if(!input||typeof input!=='object'||Array.isArray(input))return reply({error:'Invalid request'},400);
   const {action,event_id}=input;
   if(ownerActions.has(action)){
    const auth=req.headers.get('authorization')||'';
    if(!auth.startsWith('Bearer ')||auth.length>8192)return reply({error:'Sign in required'},401);
    if(!await db.admit('auth:invitations',120))return reply({error:'Too many requests'},429);
    const user=await db.authenticate(auth.slice(7));
    if(!user||!uuid.test(user.id))return reply({error:'Sign in required'},401);
    if(!await db.admit('owner:'+user.id,60))return reply({error:'Too many requests'},429);
    // Platform plan status is authenticated and read-only; no provider call or mutation.
    if(action==='billing.status'){
     if(Object.keys(input).some(key=>key!=='action'))return reply({error:'Invalid billing status request'},400);
     return reply(betaBillingStatus());
    }
    // Account-scoped privacy intake: do not accept a caller-supplied owner.
    // These routes never export data, remove records, or invoke providers.
    if(action==='privacy.list')return reply({requests:await db.privacyList(user.id)});
    if(action==='privacy.submit'){
     const {kind,confirmation,expected_id}=input;
     if(!['export','deletion'].includes(kind)||confirmation!=='REQUEST '+kind.toUpperCase()||
        (expected_id!=null&&(typeof expected_id!=='string'||!uuid.test(expected_id))))return reply({error:'Confirm a valid privacy request'},400);
     const record=await db.privacySubmit(user.id,kind,expected_id??null);
     return record?reply({request:record}):reply({error:'Refresh your privacy requests and try again'},409);
    }
    if(action==='privacy.cancel'){
     if(typeof input.request_id!=='string'||!uuid.test(input.request_id))return reply({error:'Invalid request ID'},400);
     const record=await db.privacyCancel(user.id,input.request_id);
     return record?reply({request:record}):reply({error:'Privacy request not found'},404);
    }
    if(typeof event_id!=='string'||!uuid.test(event_id))return reply({error:'Invalid event'},400);
    const event=await db.ownedEvent(user.id,event_id);
    if(!event)return reply({error:'Event not found'},404);
    if(action==='admin.list'){
     const offset=input.offset??0;
     if(!Number.isInteger(offset)||offset<0||offset>100000)return reply({error:'Invalid page'},400);
     const rows=await db.list(event.id,offset,101);
     return reply({event:{id:event.id,title:event.title,status:event.status,access_mode:event.access_mode},invitations:rows.slice(0,100),next_offset:rows.length>100&&offset<100000?offset+100:null});
    }
    if(action==='admin.share'){
     if(event.status!=='published'||event.access_mode!=='shared_link')return reply({error:'Publish a shared-link event first'},409);
     const token=newToken(),expires_at=await db.rotateShare(event.id,user.id,await hashToken(token));
     return expires_at?reply({token,expires_at},201):reply({error:'Shared link unavailable'},409);
    }
    if(action==='admin.unshare'){await db.removeShare(event.id);return reply({ok:true})}
    if(action==='admin.revoke'){
     if(typeof input.invitation_id!=='string'||!uuid.test(input.invitation_id))return reply({error:'Invalid invitation'},400);
     return await db.revoke(event.id,input.invitation_id)?reply({ok:true}):reply({error:'Invitation not found'},404);
    }
    const details=invitationDetails(input);
    if(!details)return reply({error:'Invalid invitation details (use international phone format)'},400);
    if(event.status!=='published')return reply({error:'Publish the event first'},409);
    const token=newToken();
    const created=await db.create(event.id,{...details,token_hash:await hashToken(token)},user.id);
    return created?reply({id:created.id,token,expires_at:created.expires_at},201):reply({error:'Event no longer available'},409);
   }
   if(!guestActions.has(action))return reply({error:'Unknown action'},400);
   if(typeof input.token!=='string'||!tokenPattern.test(input.token))return reply({error:'Invalid invitation'},403);
   const hash=await hashToken(input.token);
   if(!await db.admit('guest:'+hash,20))return reply({error:'Too many requests'},429);
   if(action==='guest.view'||action==='shared.view'){
    const info=action==='shared.view'?await db.sharedView(hash):await db.guestView(hash);
    return info?reply(info):reply({error:'Invitation unavailable'},403);
   }
   const details=validRsvp(input);
   if(!details)return reply({error:'Please check your RSVP'},400);
   if(action==='shared.rsvp'){
    if(typeof input.response_token!=='string'||!tokenPattern.test(input.response_token)||input.response_token===input.token)return reply({error:'Invalid response link'},400);
    const responseHash=await hashToken(input.response_token);
    return await db.sharedRsvp(hash,responseHash,details)?reply({ok:true}):reply({error:'Invitation unavailable or guest limit exceeded'},403);
   }
   return await db.rsvp(hash,details)?reply({ok:true}):reply({error:'Invitation unavailable or guest limit exceeded'},403);
  }catch{
   // Never log tokens, contact details, request bodies or provider errors.
   return reply({error:'Unable to process request'},500);
  }
 };
}
