import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {createNoticeProviderWebhook} from './handler.mjs';
const url=Deno.env.get('SUPABASE_URL'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!service)throw Error('Missing server configuration');
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const db={async apply(d:any){const {data,error}=await admin.rpc('apply_notice_provider_event',{p_provider:d.provider,p_key:d.key,p_kind:d.kind,p_message:d.message,p_destination:d.destination});if(error)throw Error('Callback reconciliation failed');return data}};
function twilio(env:string,inbound:boolean){
 if(Deno.env.get('WTE_TWILIO_CALLBACKS_ENABLED')!=='true')return null;
 const authToken=Deno.env.get('WTE_TWILIO_AUTH_TOKEN'),accountSid=Deno.env.get('WTE_TWILIO_ACCOUNT_SID'),serviceSid=Deno.env.get('WTE_TWILIO_SERVICE_SID');
 try{const callback=new URL(Deno.env.get(env)||'');if(callback.protocol!=='https:'||callback.username||callback.password||callback.search||callback.hash||!callback.pathname.endsWith('/notice-provider-webhook/'+(inbound?'twilio-inbound':'twilio-status'))||!authToken||!/^AC[a-f0-9]{32}$/i.test(accountSid||'')||!/^MG[a-f0-9]{32}$/i.test(serviceSid||''))return null;
 return {url:callback.href,authToken,accountSid,serviceSid,inbound};}catch{return null}
}
const secret=Deno.env.get('WTE_RESEND_WEBHOOK_SECRET');
const resend=Deno.env.get('WTE_RESEND_CALLBACKS_ENABLED')==='true'&&secret?.startsWith('whsec_')?{secret}:null;
Deno.serve(createNoticeProviderWebhook(db,{resend,twilioStatus:twilio('WTE_TWILIO_STATUS_URL',false),twilioInbound:twilio('WTE_TWILIO_INBOUND_URL',true)}));
