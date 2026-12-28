import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {configurePlatformBillingTestWorker,createPlatformBillingTestWorker} from './handler.mjs';
const env=(key:string)=>Deno.env.get(key);
const url=env('SUPABASE_URL'),service=env('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!service)throw Error('Missing server configuration');
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
let config=null;
try{config=configurePlatformBillingTestWorker(env,admin,fetch)}catch{console.error('Platform billing test worker configuration invalid; disabled')}
Deno.serve(createPlatformBillingTestWorker(config));
