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
const db={
 async authenticate(jwt:string){const {data,error}=await auth.auth.getUser(jwt);return error?null:data.user},
 async admit(bucket:string,limit:number){return checked(await admin.rpc('platform_admit',{p_bucket:bucket,p_limit:limit}))},
 async ownedEvent(owner:string,id:string){return checked(await admin.from('events').select('id,title,status,starts_at').eq('id',id).eq('owner_id',owner).maybeSingle())},
 async list(id:string){
  // Explicit cap; pagination and bulk management are Sprint 2.
  return checked(await admin.from('invitations').select('id,household_name,email,phone,max_guests,expires_at,revoked_at,created_at,event_rsvps(guest_name,attending,guest_count,updated_at)').eq('event_id',id).order('created_at',{ascending:false}).limit(1000))
 },
 async create(event_id:string,details:Record<string,unknown>){
  return checked(await admin.from('invitations').insert({...details,event_id}).select('id').single()).id
 },
 async revoke(event_id:string,id:string){
  return !!checked(await admin.from('invitations').update({revoked_at:new Date().toISOString()}).eq('event_id',event_id).eq('id',id).select('id').maybeSingle())
 },
 async guestView(hash:string){
  const inv=checked(await admin.from('invitations').select('id,household_name,max_guests,events!inner(title,starts_at,timezone,venue,description,status)').eq('token_hash',hash).is('revoked_at',null).gt('expires_at',new Date().toISOString()).eq('events.status','published').maybeSingle());
  if(!inv)return null;
  const event=Array.isArray(inv.events)?inv.events[0]:inv.events;
  if(!event||event.status!=='published')return null;
  const rsvp=checked(await admin.from('event_rsvps').select('guest_name,attending,guest_count').eq('invitation_id',inv.id).maybeSingle());
  return {household_name:inv.household_name,max_guests:inv.max_guests,event:{title:event.title,starts_at:event.starts_at,timezone:event.timezone,venue:event.venue,description:event.description},rsvp};
 },
 async rsvp(hash:string,details:{guest_name:string,attending:boolean,guest_count:number}){
  return checked(await admin.rpc('submit_platform_rsvp',{p_hash:hash,p_name:details.guest_name,p_attending:details.attending,p_count:details.guest_count}))
 }
};
const origins=(Deno.env.get('WTE_ALLOWED_ORIGINS')||'http://localhost:8000').split(',').map(x=>x.trim()).filter(Boolean);
Deno.serve(createHandler(db,{origins}));
