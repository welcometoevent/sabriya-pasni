import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {configureStripeSandbox} from '../_shared/stripe-test-config.mjs';
import {createStripeWebhookHandler} from '../_shared/stripe-test-webhook.mjs';
const url=Deno.env.get('SUPABASE_URL'),service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(!url||!service)throw Error('Missing server configuration');
const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=(Deno.env.get('WTE_ALLOWED_ORIGINS')||'http://localhost:8000').split(',').map(x=>x.trim()).filter(Boolean);
let sandbox=null;
try{sandbox=configureStripeSandbox((key:string)=>Deno.env.get(key),admin,origins,fetch)}catch{console.error('Stripe sandbox configuration invalid; disabled')}
Deno.serve(createStripeWebhookHandler(sandbox));
