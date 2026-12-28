import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {createMockWorker} from './worker.mjs';
const url=Deno.env.get('SUPABASE_URL'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!service)throw Error('Missing server configuration');
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
function checked<T>(result:{data:T,error:unknown}):T{if(result.error)throw Error('Database operation failed');return result.data}
const db={async materialize(){return checked(await admin.rpc('materialize_notices'))},async claim(){return checked(await admin.rpc('claim_mock_notices'))},async finish(id:string,lease:string,ok:boolean){return checked(await admin.rpc('finish_mock_notice',{p_job:id,p_lease:lease,p_ok:ok}))}};
// No live provider flag exists. This deployed worker can only simulate.
Deno.serve(createMockWorker(db,{secret:Deno.env.get('WTE_NOTIFICATION_WORKER_SECRET')}));
