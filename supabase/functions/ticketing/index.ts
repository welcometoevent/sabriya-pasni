import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {createTicketHandler} from './handler.mjs';
import {configureStripeSandbox} from '../_shared/stripe-test-config.mjs';
const url=Deno.env.get('SUPABASE_URL'),anon=Deno.env.get('SUPABASE_ANON_KEY'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!anon||!service)throw Error('Missing server configuration');
const options={auth:{persistSession:false,autoRefreshToken:false}};
const auth=createClient(url,anon,options),admin=createClient(url,service,options);
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await admin.rpc(name,args);if(error)throw Error('Database operation failed');return data}
const db={
 async authenticate(jwt:string){const {data,error}=await auth.auth.getUser(jwt);return error?null:data.user},
 async admit(bucket:string,limit:number){return rpc('platform_admit',{p_bucket:bucket,p_limit:limit})},
 async summary(event:string,owner:string){return rpc('ticket_summary',{p_event:event,p_owner:owner})},
 async createType(event:string,owner:string,d:any){return rpc('create_ticket_type',{p_event:event,p_owner:owner,p_name:d.name,p_price:d.price_cents,p_capacity:d.capacity})},
 async closeType(event:string,owner:string,type:string){return rpc('close_ticket_type',{p_event:event,p_owner:owner,p_type:type})},
 async storefront(event:string,owner:string,hash:string|null){return rpc('set_ticket_storefront',{p_event:event,p_owner:owner,p_hash:hash})},
 async voidOrder(event:string,owner:string,order:string){return rpc('ticket_void_order',{p_event:event,p_owner:owner,p_order:order})},
 async checkIn(event:string,owner:string,code:string){return rpc('ticket_check_in',{p_event:event,p_owner:owner,p_code:code})},
 async sandboxAvailable(hash:string){return rpc('stripe_test_available',{p_store_hash:hash})},
 async sandboxReceipt(hash:string){return rpc('stripe_test_receipt',{p_hash:hash})},
 async sandboxDashboard(event:string,owner:string){return rpc('stripe_test_dashboard',{p_event:event,p_owner:owner})},
 async catalog(hash:string){return rpc('ticket_catalog',{p_hash:hash})},
 async receipt(hash:string){return rpc('ticket_receipt',{p_hash:hash})},
 async order(store:string,order:string,type:string,quantity:number,price:number){return rpc('create_ticket_order',{p_store_hash:store,p_order_hash:order,p_type:type,p_quantity:quantity,p_expected_price:price})}
};
const origins=(Deno.env.get('WTE_ALLOWED_ORIGINS')||'http://localhost:8000').split(',').map(x=>x.trim()).filter(Boolean);
let sandbox=null;
try{sandbox=configureStripeSandbox((key:string)=>Deno.env.get(key),admin,origins,fetch)}catch{console.error('Stripe sandbox configuration invalid; disabled')}
Deno.serve(createTicketHandler(db,{origins,sandbox}));
