import {connect,el,ticketRequest} from '../runtime.mjs';
import {readTicketImage} from './qr.mjs';
const event_id=new URLSearchParams(location.search).get('event');
const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
let db,owner,epoch=0,link='',busy=false,summary;
const status=s=>el('status').textContent=s;
async function call(action,data={}){
 const generation=epoch,{data:{session}}=await db.auth.getSession();
 if(!session||session.user.id!==owner||generation!==epoch)throw Error('Sign in from My events.');
 const result=await ticketRequest(action,{...data,event_id},session);
 if(generation!==epoch)throw Error('Session changed.');return result;
}
async function refresh(){
 summary=await call('admin.summary');el('heading').textContent=summary.title+' · Tickets';el('workspace').hidden=false;
 el('summary').textContent=summary.orders+' test orders · '+money(summary.test_gross_cents)+' simulated gross · '+money(summary.test_refunded_cents||0)+' simulated refunds · '+money(summary.test_gross_cents-(summary.test_refunded_cents||0))+' simulated net · '+summary.checked_in+' checked in · '+(summary.storefront_active?'Test sales open':'Test sales closed');
 const sandbox=summary.sandbox;
 el('sandboxState').textContent=sandbox?.available?'Sandbox checkout available for paid tickets.':sandbox?.account_ready?'Sandbox account assigned; provider configuration disabled.':'Sandbox checkout disabled — account setup required.';
 el('sandboxTotals').textContent=sandbox?money(sandbox.paid_cents)+' test payments · '+money(sandbox.fee_cents)+' platform test fees · '+sandbox.paid_orders+' paid · '+sandbox.pending_orders+' pending · '+sandbox.review_orders+' require review':'No sandbox payments.';
 el('sandboxOrders').replaceChildren();
 for(const o of sandbox?.recent||[]){const row=document.createElement('p');row.className='record';row.textContent=o.quantity+' ticket(s) · '+money(o.total_cents)+' · '+o.state;el('sandboxOrders').append(row)}
 el('open').disabled=summary.status!=='published';el('close').disabled=!summary.storefront_active;el('add').disabled=!['draft','published'].includes(summary.status);
 if(!summary.storefront_active){link='';el('link').textContent='';el('copy').hidden=true}
 el('types').replaceChildren();
 for(const t of summary.types){const row=document.createElement('article');row.className='record';const label=document.createElement('strong');label.textContent=t.name;const info=document.createElement('p');info.textContent=money(t.price_cents)+' · '+t.sold+'/'+t.capacity+' issued · '+(t.active?'Open':'Closed');row.append(label,info);
 if(t.active){const b=document.createElement('button');b.className='secondary';b.textContent='Close category';b.onclick=()=>perform(async()=>{if(!confirm('Close this category to new orders?'))return;await call('admin.close_type',{type_id:t.id});status('Category closed.');await refresh()});row.append(b)}el('types').append(row)}
 if(!summary.types.length)el('types').textContent='No ticket categories yet.';
 el('orders').replaceChildren();for(const o of summary.recent_orders||[]){const row=document.createElement('article');row.className='record';const description=document.createElement('p');description.textContent=o.quantity+' ticket(s) · '+money(o.total_cents)+' · '+(o.voided?'Voided / simulated refund':'Test order');row.append(description);if(!o.voided){const b=document.createElement('button');b.className='secondary';b.textContent='Void unused test order';b.onclick=()=>perform(async()=>{if(!confirm('Void all unused tickets in this order? No real payment is refunded.'))return;await call('admin.void_order',{order_id:o.id});status('Test order voided.');await refresh()});row.append(b)}el('orders').append(row)}if(!summary.recent_orders?.length)el('orders').textContent='No test orders.';
}
async function perform(fn){if(busy)return;busy=true;try{await fn()}catch(e){status(e.message)}finally{busy=false}}
el('refresh').onclick=()=>perform(refresh);
el('category').onsubmit=e=>{e.preventDefault();perform(async()=>{const value=el('price').value;if(!/^\d+(?:\.\d{1,2})?$/.test(value))throw Error('Enter a price with up to two decimal places.');await call('admin.create_type',{name:el('name').value,price_cents:Math.round(Number(value)*100),capacity:Number(el('capacity').value)});el('category').reset();status('Category added.');await refresh()})};
el('open').onclick=()=>perform(async()=>{if(summary.storefront_active&&!confirm('Rotate and invalidate the old test sales link?'))return;const r=await call('admin.open');link=new URL('/tickets/#'+r.token,location.origin).href;el('link').textContent=link;el('copy').hidden=false;status('Copy the new test sales link.');await refresh()});
el('close').onclick=()=>perform(async()=>{if(!confirm('Close test sales?'))return;await call('admin.close');status('Test sales closed.');await refresh()});
el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(link);status('Link copied.')}catch{status('Select and copy the link manually.')}};
el('checkin').onsubmit=e=>{e.preventDefault();perform(async()=>{const r=await call('admin.check_in',{code:el('code').value.trim()});el('checkStatus').textContent=r.state==='checked_in'?'Test ticket checked in.':'Ticket already checked in.';el('checkin').reset();await refresh()})};
let stream=null,scanGeneration=0;
function stopCamera(){scanGeneration++;if(stream)for(const t of stream.getTracks())t.stop();stream=null;el('camera').srcObject=null;el('camera').hidden=true;el('scanStart').disabled=false;el('scanStop').hidden=true}
function scanned(code){el('code').value=code;el('scanStatus').textContent='Ticket code ready. Press Check in to confirm.'}
el('scanStart').onclick=async()=>{stopCamera();const generation=scanGeneration;el('scanStart').disabled=true;try{
 if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera unavailable. Use an image or paste the code.');
 const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
 if(generation!==scanGeneration||!owner){for(const t of next.getTracks())t.stop();return}
 stream=next;el('camera').srcObject=stream;el('camera').hidden=false;el('scanStop').hidden=false;await el('camera').play();
 el('scanStatus').textContent='Position a test QR ticket in the camera.';
 async function frame(){if(generation!==scanGeneration||!stream)return;try{const v=el('camera');const code=v.videoWidth?await readTicketImage(v,v.videoWidth,v.videoHeight):null;if(generation!==scanGeneration)return;if(code){scanned(code);stopCamera();return}setTimeout(frame,300)}catch{stopCamera();el('scanStatus').textContent='Unable to scan. Use an image or paste the code.'}}
 frame();
 }catch{if(generation===scanGeneration){stopCamera();el('scanStatus').textContent='Camera unavailable or permission denied. Use an image or paste the code.'}}};
el('scanStop').onclick=stopCamera;
el('qrFile').onchange=async()=>{stopCamera();const generation=scanGeneration;const file=el('qrFile').files[0];el('qrFile').value='';if(!file)return;let bitmap;try{if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5*1024*1024)throw Error('Choose a PNG, JPEG or WebP up to 5 MB.');bitmap=await createImageBitmap(file);const code=await readTicketImage(bitmap,bitmap.width,bitmap.height);if(generation!==scanGeneration||!owner)return;if(!code)throw Error('No valid test ticket QR found.');scanned(code)}catch(e){if(generation===scanGeneration)el('scanStatus').textContent=e.message}finally{bitmap?.close()}};
window.addEventListener('pagehide',stopCamera);
try{db=await connect();const {data:{user}}=await db.auth.getUser();if(!user)throw Error('Sign in from My events first.');owner=user.id;db.auth.onAuthStateChange((authEvent,session)=>{if(authEvent==='PASSWORD_RECOVERY'||session?.user?.id!==owner){epoch++;owner=null;stopCamera();link='';summary=null;el('workspace').hidden=true;el('heading').textContent='Ticketing';el('types').replaceChildren();el('orders').replaceChildren();el('summary').textContent='';el('sandboxState').textContent='';el('sandboxTotals').textContent='';el('sandboxOrders').replaceChildren();el('link').textContent='';el('checkStatus').textContent='';el('scanStatus').textContent='';el('category').reset();el('checkin').reset();status('Session changed. Sign in again.')}});await refresh()}catch(e){status(e.message)}
