import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {configurePlatformBillingTest} from '../_shared/platform-billing-test-config.mjs';
import {createPlatformBillingTestHandler} from './handler.mjs';
const env=(key:string)=>Deno.env.get(key);
const url=env('SUPABASE_URL'),anon=env('SUPABASE_ANON_KEY'),service=env('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!anon||!service)throw Error('Missing server configuration');
const options={auth:{persistSession:false,autoRefreshToken:false}};
const auth=createClient(url,anon,options),admin=createClient(url,service,options);
const access={
 async authenticate(jwt:string){const {data,error}=await auth.auth.getUser(jwt);return error?null:data.user},
 async admit(bucket:string,limit:number){const {data,error}=await admin.rpc('platform_admit',{p_bucket:bucket,p_limit:limit});if(error)throw Error('Admission failed');return data===true}
};
let config=null;try{config=configurePlatformBillingTest(env,admin,fetch)}catch{console.error('Platform billing test configuration invalid; disabled')}
Deno.serve(createPlatformBillingTestHandler(access,config));
