import {hashToken,newToken} from '../invitations/handler.mjs';
import {meetsSandboxMinimum,sandboxFailureCategory} from '../_shared/stripe-test.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i,token=/^[a-f0-9]{64}$/;
const owners=new Set(['admin.summary','admin.create_type','admin.close_type','admin.open','admin.close','admin.check_in','admin.void_order']);
const guests=new Set(['guest.catalog','guest.order','guest.receipt','guest.sandbox_checkout','guest.sandbox_receipt']);
export function validType(d){
 const name=typeof d.name==='string'?d.name.trim():'';
 return name.length>=1&&name.length<=80&&Number.isInteger(d.price_cents)&&d.price_cents>=0&&d.price_cents<=1000000&&Number.isInteger(d.capacity)&&d.capacity>=1&&d.capacity<=10000?{name,price_cents:d.price_cents,capacity:d.capacity}:null;
}
export function createTicketHandler(db,{origins=['http://localhost:8000'],sandbox=null}={}){
 return async req=>{
  const origin=req.headers.get('origin'),headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Expose-Headers':'Retry-After'};
  if(origin&&origins.includes(origin))headers['Access-Control-Allow-Origin']=origin;
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:status===429?{...headers,'Retry-After':'60'}:headers});
  if(origin&&!origins.includes(origin))return reply({error:'Origin not allowed'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(!(/^application\/json(?:\s*;|\s*$)/i.test(req.headers.get('content-type')||'')))return reply({error:'JSON required'},415);
  try{
   const reader=req.body?.getReader();if(!reader)return reply({error:'Invalid request'},400);
   const decoder=new TextDecoder();let size=0,raw='';
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096){await reader.cancel();return reply({error:'Request too large'},413)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode();
   let d;try{d=JSON.parse(raw)}catch{return reply({error:'Invalid JSON'},400)}
   if(!d||typeof d!=='object'||Array.isArray(d))return reply({error:'Invalid request'},400);
   if(owners.has(d.action)){
    const auth=req.headers.get('authorization')||'';
    if(!auth.startsWith('Bearer ')||auth.length>8192)return reply({error:'Sign in required'},401);
    if(!await db.admit('auth:ticketing',120))return reply({error:'Too many requests'},429);
    const user=await db.authenticate(auth.slice(7));if(!user||!uuid.test(user.id))return reply({error:'Sign in required'},401);
    if(!await db.admit('owner:'+user.id,60))return reply({error:'Too many requests'},429);
    if(typeof d.event_id!=='string'||!uuid.test(d.event_id))return reply({error:'Invalid event'},400);
    const summary=await db.summary(d.event_id,user.id);if(!summary)return reply({error:'Event not found'},404);
    if(d.action==='admin.summary'){const payments=db.sandboxDashboard?await db.sandboxDashboard(d.event_id,user.id):null;return reply({...summary,sandbox:payments?{...payments,available:!!sandbox&&payments.account_ready}:null})}
    if(d.action==='admin.create_type'){const details=validType(d);if(!details)return reply({error:'Invalid ticket category'},400);const id=await db.createType(d.event_id,user.id,details);return id?reply({id},201):reply({error:'Category unavailable, duplicate or limit reached'},409)}
    if(d.action==='admin.close_type'){if(typeof d.type_id!=='string'||!uuid.test(d.type_id))return reply({error:'Invalid ticket category'},400);return await db.closeType(d.event_id,user.id,d.type_id)?reply({ok:true}):reply({error:'Category unavailable'},404)}
    if(d.action==='admin.open'){const value=newToken();return await db.storefront(d.event_id,user.id,await hashToken(value))?reply({token:value,mode:'mock'},201):reply({error:'Publish the event first'},409)}
    if(d.action==='admin.close')return await db.storefront(d.event_id,user.id,null)?reply({ok:true}):reply({error:'Event unavailable'},404);
    if(d.action==='admin.void_order'){
     if(typeof d.order_id!=='string'||!uuid.test(d.order_id))return reply({error:'Invalid order'},400);
     const state=await db.voidOrder(d.event_id,user.id,d.order_id);
     if(state==='unavailable')return reply({error:'Order unavailable'},404);
     if(state==='checked_in')return reply({error:'An admitted ticket cannot be voided'},409);
     return reply({state,mode:'mock'});
    }
    if(typeof d.code!=='string'||!uuid.test(d.code))return reply({error:'Invalid ticket code'},400);
    const state=await db.checkIn(d.event_id,user.id,d.code);return state==='unavailable'?reply({error:'Ticket unavailable'},404):reply({state,mode:'mock'});
   }
   if(!guests.has(d.action))return reply({error:'Unknown action'},400);
   if(typeof d.token!=='string'||!token.test(d.token))return reply({error:'Invalid link'},403);
   const hash=await hashToken(d.token);
   if(!await db.admit('guest:'+hash,20))return reply({error:'Too many requests'},429);
   if(d.action==='guest.catalog'){const catalog=await db.catalog(hash);return catalog?reply({...catalog,sandbox_available:!!sandbox&&await db.sandboxAvailable(hash)}):reply({error:'Ticket link unavailable'},403)}
   if(d.action==='guest.receipt'){const receipt=await db.receipt(hash);return receipt?reply(receipt):reply({error:'Receipt unavailable'},403)}
   if(d.action==='guest.sandbox_receipt'){
    if(!db.sandboxReceipt)return reply({error:'Sandbox receipt unavailable'},403);
    const receipt=await db.sandboxReceipt(hash);return receipt?reply(receipt):reply({error:'Sandbox receipt unavailable'},403);
   }
   if(d.action==='guest.sandbox_checkout'){
    if(!sandbox)return reply({error:'Sandbox checkout is disabled'},503);
    const allowed=new Set(['action','token','order_token','type_id','quantity','expected_price_cents','sandbox_consent']);
    if(Object.keys(d).some(k=>!allowed.has(k))||typeof d.order_token!=='string'||!token.test(d.order_token)||d.order_token===d.token||typeof d.type_id!=='string'||!uuid.test(d.type_id)||!Number.isInteger(d.quantity)||d.quantity<1||d.quantity>10||!Number.isInteger(d.expected_price_cents)||d.expected_price_cents<1||d.expected_price_cents>1000000||d.sandbox_consent!==true)return reply({error:'Invalid sandbox order'},400);
    if(!meetsSandboxMinimum(d.expected_price_cents,d.quantity))return reply({error:'Sandbox card checkout requires a total of at least $0.50'},400);
    if(!await db.admit('stripe-test:global',60))return reply({error:'Too many sandbox requests'},429);
    const orderHash=await hashToken(d.order_token);
    if(!await db.sandboxAvailable(hash))return reply({error:'Sandbox checkout unavailable'},409);
    const id=await sandbox.db.reserve(hash,orderHash,d.type_id,d.quantity,d.expected_price_cents);
    if(!id)return reply({error:'Ticket unavailable, sold out or price changed'},409);
    try{
     const result=await sandbox.lifecycle.checkout(id,orderHash);
     if(result)return reply({mode:'stripe_test',checkout_url:result.url},201);
    }catch(error){/* Reservation persists; never claim failure means unpaid. */
     console.warn('Stripe sandbox checkout pending: '+sandboxFailureCategory(error));
    }
    return reply({mode:'stripe_test',state:'pending'},202);
   }
   if(typeof d.order_token!=='string'||!token.test(d.order_token)||d.order_token===d.token||typeof d.type_id!=='string'||!uuid.test(d.type_id)||!Number.isInteger(d.quantity)||d.quantity<1||d.quantity>10||!Number.isInteger(d.expected_price_cents)||d.expected_price_cents<0||d.expected_price_cents>1000000||d.mock_consent!==true)return reply({error:'Invalid test order'},400);
   if(['payment_method','card','card_number','stripe_token'].some(k=>Object.hasOwn(d,k)))return reply({error:'Never submit payment details in test mode'},400);
   const result=await db.order(hash,await hashToken(d.order_token),d.type_id,d.quantity,d.expected_price_cents);
   return result?reply(result,201):reply({error:'Ticket unavailable, sold out or price changed'},409);
  }catch{return reply({error:'Unable to process request'},500)}
 };
}
