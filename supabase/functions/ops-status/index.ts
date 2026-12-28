import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {createOpsStatusHandler} from './handler.mjs';
const url=Deno.env.get('SUPABASE_URL'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!service)throw Error('Missing server configuration');
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const db={async snapshot(){const {data,error}=await admin.rpc('platform_ops_snapshot');if(error)throw Error('Snapshot unavailable');return data}};
Deno.serve(createOpsStatusHandler(db,{secret:Deno.env.get('WTE_OPS_SECRET'),workerSecret:Deno.env.get('WTE_NOTIFICATION_WORKER_SECRET')}));
