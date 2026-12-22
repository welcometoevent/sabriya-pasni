import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {createNotificationHandler} from './handler.mjs';
const url=Deno.env.get('SUPABASE_URL'),anon=Deno.env.get('SUPABASE_ANON_KEY'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!anon||!service)throw Error('Missing server configuration');
const options={auth:{persistSession:false,autoRefreshToken:false}};
const auth=createClient(url,anon,options),admin=createClient(url,service,options);
function checked<T>(result:{data:T,error:unknown}):T{if(result.error)throw Error('Database operation failed');return result.data}
const db={
 async authenticate(jwt:string){const {data,error}=await auth.auth.getUser(jwt);return error?null:data.user},
 async admit(bucket:string,limit:number){return checked(await admin.rpc('platform_admit',{p_bucket:bucket,p_limit:limit}))},
 async ownedEvent(owner:string,id:string){return checked(await admin.from('events').select('id,title,status,starts_at,timezone').eq('id',id).eq('owner_id',owner).maybeSingle())},
 async history(event:string,owner:string){return checked(await admin.rpc('notice_delivery_history',{p_event:event,p_owner:owner}))},
 async deliveryMode(){return checked(await admin.rpc('notice_delivery_mode'))},
 async schedule(event:string,owner:string,d:any){return checked(await admin.rpc('create_notice_schedule',{p_event:event,p_owner:owner,p_request:d.request_id,p_kind:d.kind,p_channel:d.channel,p_audience:d.audience,p_lead:d.lead_minutes,p_due:d.due_at}))},
 async cancel(event:string,owner:string,schedule:string){return checked(await admin.rpc('cancel_notice_schedule',{p_event:event,p_owner:owner,p_schedule:schedule}))},
 async consumeContact(hash:string,purpose:string){return checked(await admin.rpc('consume_notice_contact_capability',{p_hash:hash,p_purpose:purpose}))},
 async preferences(hash:string){return checked(await admin.rpc('notice_preferences',{p_hash:hash}))},
 async preference(hash:string,channel:string,destination:string|null,enabled:boolean){return checked(await admin.rpc('set_notice_preference',{p_hash:hash,p_channel:channel,p_destination:destination,p_enabled:enabled}))}
};
const origins=(Deno.env.get('WTE_ALLOWED_ORIGINS')||'http://localhost:8000').split(',').map(x=>x.trim()).filter(Boolean);
Deno.serve(createNotificationHandler(db,{origins}));
