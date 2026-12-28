import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { createHandler } from './handler.mjs';
const url=Deno.env.get('SUPABASE_URL')!;
const anon=Deno.env.get('SUPABASE_ANON_KEY')!;
const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
if(!url||!anon||!service)throw new Error('Missing server configuration');
const options={auth:{persistSession:false,autoRefreshToken:false}};
const auth=createClient(url,anon,options);
const admin=createClient(url,service,options);
function checked<T>(result:{data:T,error:unknown}):T {
 if(result.error)throw new Error('Database operation failed');
 return result.data;
}
const eventFields='id,title,starts_at,timezone,venue,description,status,access_mode,template_id,accent_color,font_key,cover_path,shared_max_guests';
async function guestEvent(event:any){
 // Never expose owner ID, object keys, raw credentials or share hashes.
 let cover_url:string|null=null;
 if(event.cover_path&&event.cover_path.startsWith(event.id+'/')){
  const signed=await admin.storage.from('event-covers').createSignedUrl(event.cover_path,300);
  if(!signed.error&&signed.data?.signedUrl){
   const u=new URL(signed.data.signedUrl);
   if(u.pathname.startsWith('/storage/v1/object/sign/event-covers/'))cover_url=u.pathname+u.search;
  }
 }
 return {title:event.title,starts_at:event.starts_at,timezone:event.timezone,venue:event.venue,description:event.description,template_id:event.template_id,accent_color:event.accent_color,font_key:event.font_key,cover_url};
}
const db={
 async authenticate(jwt:string){const {data,error}=await auth.auth.getUser(jwt);return error?null:data.user},
 async admit(bucket:string,limit:number){return checked(await admin.rpc('platform_admit',{p_bucket:bucket,p_limit:limit}))},
 async privacyList(owner:string){return checked(await admin.rpc('account_privacy_list',{p_owner:owner}))},
 async privacySubmit(owner:string,kind:string,expected:string|null){return checked(await admin.rpc('account_privacy_submit',{p_owner:owner,p_kind:kind,p_expected:expected}))},
 async privacyCancel(owner:string,id:string){return checked(await admin.rpc('account_privacy_cancel',{p_owner:owner,p_id:id}))},
 async ownedEvent(owner:string,id:string){return checked(await admin.from('events').select('id,title,status,starts_at,access_mode').eq('id',id).eq('owner_id',owner).maybeSingle())},
 async list(id:string,offset:number,limit:number){
  // Stable ordering and bounded page size; no unbounded guest query.
  return checked(await admin.from('invitations').select('id,household_name,email,phone,source,max_guests,expires_at,revoked_at,created_at,event_rsvps(guest_name,attending,guest_count,updated_at)').eq('event_id',id).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+limit-1))
 },
 async create(event_id:string,details:Record<string,unknown>,owner:string){
  return checked(await admin.rpc('create_platform_invitation',{p_event:event_id,p_owner:owner,p_name:details.household_name,p_email:details.email,p_phone:details.phone,p_max:details.max_guests,p_hash:details.token_hash}).maybeSingle())
 },
 async revoke(event_id:string,id:string){
  return !!checked(await admin.from('invitations').update({revoked_at:new Date().toISOString()}).eq('event_id',event_id).eq('id',id).select('id').maybeSingle())
 },
 async guestView(hash:string){
  const inv=checked(await admin.from('invitations').select('id,household_name,max_guests,events!inner('+eventFields+')').eq('token_hash',hash).is('revoked_at',null).gt('expires_at',new Date().toISOString()).eq('events.status','published').maybeSingle());
  if(!inv)return null;
  const event=Array.isArray(inv.events)?inv.events[0]:inv.events;
  if(!event||event.status!=='published')return null;
  const rsvp=checked(await admin.from('event_rsvps').select('guest_name,attending,guest_count').eq('invitation_id',inv.id).maybeSingle());
  return {household_name:inv.household_name,max_guests:inv.max_guests,event:await guestEvent(event),rsvp};
 },
 async rotateShare(event:string,owner:string,hash:string){return checked(await admin.rpc('rotate_event_share',{p_event:event,p_owner:owner,p_hash:hash}))},
 async removeShare(event:string){checked(await admin.from('event_share_links').delete().eq('event_id',event))},
 async sharedView(hash:string){
  const link=checked(await admin.from('event_share_links').select('events!inner('+eventFields+')').eq('token_hash',hash).gt('expires_at',new Date().toISOString()).eq('events.status','published').eq('events.access_mode','shared_link').maybeSingle());
  if(!link)return null;
  const event=Array.isArray(link.events)?link.events[0]:link.events;
  if(!event||event.status!=='published'||event.access_mode!=='shared_link')return null;
  return {event:await guestEvent(event),max_guests:event.shared_max_guests};
 },
 async sharedRsvp(hash:string,responseHash:string,details:{guest_name:string,attending:boolean,guest_count:number}){
  return checked(await admin.rpc('submit_shared_rsvp',{p_share_hash:hash,p_response_hash:responseHash,p_name:details.guest_name,p_attending:details.attending,p_count:details.guest_count}))
 },
 async rsvp(hash:string,details:{guest_name:string,attending:boolean,guest_count:number}){
  return checked(await admin.rpc('submit_platform_rsvp',{p_hash:hash,p_name:details.guest_name,p_attending:details.attending,p_count:details.guest_count}))
 }
};
const origins=(Deno.env.get('WTE_ALLOWED_ORIGINS')||'http://localhost:8000').split(',').map(x=>x.trim()).filter(Boolean);
Deno.serve(createHandler(db,{origins}));
