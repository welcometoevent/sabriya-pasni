// Server-only adapter; used only when explicitly configured.
import {meetsSandboxMinimum} from './stripe-test.mjs';
export function createStripeTestDb(admin){
 if(!admin||typeof admin.rpc!=='function'||typeof admin.from!=='function')throw Error('Service database required');
 async function rpc(name,args){const {data,error}=await admin.rpc(name,args);if(error)throw Error('Sandbox database operation failed');return data}
 return Object.freeze({
  reserve:(storeHash,tokenHash,type,quantity,price)=>!meetsSandboxMinimum(price,quantity)?Promise.resolve(null):rpc('stripe_test_reserve',{p_store_hash:storeHash,p_token_hash:tokenHash,p_type:type,p_quantity:quantity,p_expected_price:price}),
  claim:(id,hash)=>rpc('stripe_test_claim',{p_id:id,p_hash:hash}),
  bind:(id,session)=>rpc('stripe_test_bind',{p_id:id,p_session:session}),
  async resume(id,hash){
   const {data,error}=await admin.from('stripe_test_reservations').select('id,account_id,session_id,total_cents,state').eq('id',id).eq('token_hash',hash).eq('state','open').maybeSingle();
   if(error)throw Error('Sandbox resume lookup failed');
   return data?{reservation_id:data.id,account_id:data.account_id,session_id:data.session_id,total_cents:data.total_cents}:null;
  },
  async reservation(id){
   const {data,error}=await admin.from('stripe_test_reservations').select('id,account_id,session_id,total_cents').eq('id',id).maybeSingle();
   if(error)throw Error('Sandbox reservation lookup failed');
   return data?{reservation_id:data.id,account_id:data.account_id,session_id:data.session_id,total_cents:data.total_cents}:null;
  },
  async eventResult(event,id){
   const {data,error}=await admin.from('stripe_test_events').select('result').eq('event_id',event).eq('reservation_id',id).maybeSingle();
   if(error)throw Error('Sandbox event lookup failed');return data?.result??null;
  },
  reconcile:d=>rpc('stripe_test_reconcile',{p_id:d.reservation_id,p_event:d.event_id,p_account:d.account_id,p_session:d.session_id,p_total:d.total_cents,p_intent:d.payment_intent,p_outcome:d.outcome})
 });
}
