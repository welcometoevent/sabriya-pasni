import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {createStagingDispatch,stagingProviders} from './worker.mjs';
const env=(key:string)=>Deno.env.get(key);
const url=env('SUPABASE_URL'),service=env('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!service)throw Error('Missing server configuration');
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
async function rpc(name:string,args:Record<string,unknown>={}){const {data,error}=await admin.rpc(name,args);if(error)throw Error('Database operation failed');return data}
const db={
 materialize:()=>rpc('materialize_notices'),
 candidate:(provider:string)=>rpc('staging_notice_candidate',{p_provider:provider}),
 reserve:(provider:string,c:any,hash:string)=>rpc('reserve_staging_notice',{p_provider:provider,p_invitation:c.invitation_id,p_revision:c.revision,p_job:c.job_id,p_destination:c.destination,p_hash:hash}),
 ready:(id:string)=>rpc('staging_notice_ready',{p_id:id}),
 finish:(id:string,message:string|null)=>rpc('finish_staging_notice',{p_id:id,p_message:message})
};
const config={
 enabled:env('WTE_STAGING_DISPATCH_ENABLED')==='true',
 origin:env('WTE_STAGING_DISPATCH_ORIGIN'),
 workerSecret:env('WTE_STAGING_DISPATCH_SECRET'),
 tokenSecret:env('WTE_STAGING_CONTACT_SECRET'),
 email:{enabled:env('WTE_STAGING_RESEND_ENABLED')==='true',apiKey:env('WTE_RESEND_API_KEY'),from:env('WTE_RESEND_FROM')},
 sms:{enabled:env('WTE_STAGING_TWILIO_ENABLED')==='true',accountSid:env('WTE_TWILIO_ACCOUNT_SID'),authToken:env('WTE_TWILIO_AUTH_TOKEN'),messagingServiceSid:env('WTE_TWILIO_SERVICE_SID'),statusCallback:env('WTE_TWILIO_STATUS_URL')}
};
let providers={};try{providers=stagingProviders(config)}catch{config.enabled=false}
Deno.serve(createStagingDispatch(db,config,providers));
