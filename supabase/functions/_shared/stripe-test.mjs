// Isolated Stripe sandbox transport; never accepts live credentials.
// A server-owned persisted reservation must supply the quote and account.
// Never accept these fields directly from a buyer or trust a browser return for fulfillment.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const accountPattern=/^acct_[A-Za-z0-9]+$/;
const sessionPattern=/^cs_test_[A-Za-z0-9_]+$/;
const ascii=new TextEncoder();
// Match the configured sandbox webhook version; avoid account-default drift.
const stripeApiVersion='2026-12-16.endive';
export class StripeTestTransportError extends Error {
 constructor(category,status=null){super('Stripe sandbox transport failed');this.name='StripeTestTransportError';this.category=category;this.status=status;}
}
export function sandboxFailureCategory(error){
 const allowed=['network','http','response','quote'];
 if(!(error instanceof StripeTestTransportError)||!allowed.includes(error.category))return 'internal';
 return error.category==='http'&&Number.isInteger(error.status)&&error.status>=400&&error.status<=599?'http_'+error.status:error.category;
}
// USD card payments, assuming USD settlement. Free/mock orders use separate flows.
export const meetsSandboxMinimum=(unit,quantity)=>Number.isInteger(unit)&&Number.isInteger(quantity)&&unit>=1&&quantity>=1&&unit*quantity>=50;
export function feePreview(totalCents,basisPoints=0){
 if(!Number.isSafeInteger(totalCents)||totalCents<0||totalCents>10000000||!Number.isInteger(basisPoints)||basisPoints<0||basisPoints>10000)throw Error('Invalid fee quote');
 return Math.floor((totalCents*basisPoints+5000)/10000);
}
function validQuote(q){
 return q&&uuid.test(q.reservation_id)&&accountPattern.test(q.account_id)&&typeof q.name==='string'&&q.name.trim().length>0&&q.name.length<=80&&Number.isInteger(q.unit_cents)&&q.unit_cents>=1&&q.unit_cents<=1000000&&Number.isInteger(q.quantity)&&q.quantity>=1&&q.quantity<=10&&meetsSandboxMinimum(q.unit_cents,q.quantity)&&Number.isInteger(q.fee_cents)&&q.fee_cents>=0&&q.fee_cents<=q.unit_cents*q.quantity;
}
export function buildStripeTestCheckout(quote,{successUrl,cancelUrl}){
 if(!validQuote(quote))throw Error('Invalid server reservation quote');
 for(const value of [successUrl,cancelUrl]){
  const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.hash)throw Error('Use a trusted HTTPS return URL without capabilities');
 }
 const params=new URLSearchParams({
  mode:'payment','allowed_payment_method_types[0]':'card','line_items[0][price_data][currency]':'usd',
  'line_items[0][price_data][product_data][name]':quote.name,
  'line_items[0][price_data][unit_amount]':String(quote.unit_cents),
  'line_items[0][quantity]':String(quote.quantity),success_url:successUrl,cancel_url:cancelUrl,
  client_reference_id:quote.reservation_id,'metadata[reservation_id]':quote.reservation_id
 });
 if(quote.expires_at!==undefined){if(!Number.isSafeInteger(quote.expires_at)||quote.expires_at<1)throw Error('Invalid reservation expiry');params.set('expires_at',String(quote.expires_at));}
 if(quote.fee_cents>0)params.set('payment_intent_data[application_fee_amount]',String(quote.fee_cents));
 return params;
}
export function createStripeTestTransport({enabled=false,secretKey,successUrl,cancelUrl,fetcher}={}){
 if(enabled!==true||typeof secretKey!=='string'||!/^(?:sk|rk)_test_[A-Za-z0-9]+$/.test(secretKey)||typeof fetcher!=='function')throw Error('Stripe test transport disabled or unconfigured');
 return Object.freeze({async createCheckout(quote){
  let params;try{params=buildStripeTestCheckout(quote,{successUrl,cancelUrl})}catch{throw new StripeTestTransportError('quote')}
  let response;try{response=await fetcher('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{Authorization:'Bearer '+secretKey,'Stripe-Account':quote.account_id,'Stripe-Version':stripeApiVersion,'Idempotency-Key':'wte-test-checkout-'+quote.reservation_id,'Content-Type':'application/x-www-form-urlencoded'},body:params,signal:AbortSignal.timeout(10000)})}catch{throw new StripeTestTransportError('network')}
  if(!response.ok)throw new StripeTestTransportError('http',response.status);
  let data,url;try{data=await response.json();url=new URL(data.url)}catch{throw new StripeTestTransportError('response')}
  if(data.livemode!==false||!sessionPattern.test(data.id)||url.origin!=='https://checkout.stripe.com'||url.username||url.password)throw new StripeTestTransportError('response');
  return {session_id:data.id,url:url.href,mode:'test'};
 },async retrieveCheckout(account,session){
  if(!accountPattern.test(account)||!sessionPattern.test(session))throw Error('Invalid sandbox identifiers');
  const response=await fetcher('https://api.stripe.com/v1/checkout/sessions/'+encodeURIComponent(session),{method:'GET',headers:{Authorization:'Bearer '+secretKey,'Stripe-Account':account,'Stripe-Version':stripeApiVersion},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Stripe sandbox lookup failed');
  const data=await response.json();
  if(data?.livemode!==false||data.id!==session||data.object!=='checkout.session')throw Error('Untrusted sandbox lookup');
  return data;
 }});
}
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
function same(a,b){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
export async function verifyStripeTestEvent(raw,header,secret,now=Math.floor(Date.now()/1000)){
 if(typeof raw!=='string'||ascii.encode(raw).byteLength>262144||typeof header!=='string'||header.length>2048||typeof secret!=='string'||!secret.startsWith('whsec_')||!Number.isInteger(now))return null;
 const parts=header.split(','),timestamps=parts.filter(x=>x.startsWith('t=')).map(x=>x.slice(2)),signatures=parts.filter(x=>/^v1=[a-f0-9]{64}$/.test(x)).map(x=>x.slice(3));
 if(timestamps.length!==1||!/^\d{1,12}$/.test(timestamps[0])||Math.abs(now-Number(timestamps[0]))>300||!signatures.length)return null;
 const key=await crypto.subtle.importKey('raw',ascii.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const expected=hex(await crypto.subtle.sign('HMAC',key,ascii.encode(timestamps[0]+'.'+raw)));
 let match=false;for(const signature of signatures)match=same(expected,signature)||match;if(!match)return null;
 try{const event=JSON.parse(raw);return event?.livemode===false&&typeof event.id==='string'&&/^evt_[A-Za-z0-9_]+$/.test(event.id)?event:null}catch{return null}
}
// Classification is not fulfillment. Durable unique event/session/payment-intent
// records, reservation locks, reconciliation and provider verification are still required.
export function classifyStripeTestEvent(event,expected){
 if(!event||event.livemode!==false||!expected||!uuid.test(expected.reservation_id)||!accountPattern.test(expected.account_id)||!sessionPattern.test(expected.session_id)||!Number.isSafeInteger(expected.total_cents)||expected.total_cents<1||event.account!==expected.account_id)return 'reject';
 const object=event.data?.object;
 if(!object||object.object!=='checkout.session'||object.livemode!==false||object.id!==expected.session_id||object.mode!=='payment'||object.currency!=='usd'||object.amount_total!==expected.total_cents||object.client_reference_id!==expected.reservation_id||object.metadata?.reservation_id!==expected.reservation_id)return 'reject';
 if(['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)){
  return object.payment_status==='paid'&&typeof object.payment_intent==='string'&&/^pi_[A-Za-z0-9_]+$/.test(object.payment_intent)?'paid_candidate':'pending';
 }
 if(event.type==='checkout.session.expired'&&object.payment_status==='unpaid')return 'expired_candidate';
 if(event.type==='checkout.session.async_payment_failed'&&object.payment_status==='unpaid')return 'failed_candidate';
 return 'ignore';
}
