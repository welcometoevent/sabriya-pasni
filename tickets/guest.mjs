import {el,ticketRequest,dateLabel} from '../app/runtime.mjs';
import {newCapability} from '../app/design.mjs';
import {drawTicket} from '../app/tickets/qr.mjs';
const fragment=location.hash.slice(1),receiptMode=fragment.startsWith('r-'),token=receiptMode?fragment.slice(2):fragment;
const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
let catalog,orderToken,requestKey,busy=false;
const status=s=>el('status').textContent=s;
function selected(){return catalog?.types.find(t=>t.id===el('category').value)}
function total(){const t=selected();if(!t)return;el('quantity').max=Math.min(10,t.remaining);el('total').textContent='Test total: '+money(t.price_cents*Number(el('quantity').value||0))}
function receipt(r,capability){history.replaceState(null,'','/tickets/#r-'+capability);el('catalog').hidden=true;el('receipt').hidden=false;el('heading').textContent=r.title;el('receiptDetails').textContent=r.type_name+' · '+r.quantity+' tickets · '+money(r.total_cents)+' '+(r.state==='free_test'?'free test order':'simulated payment')+' · '+r.event_status+(r.voided?' · Voided / simulated refund':'');el('codes').replaceChildren();for(const t of r.tickets){const p=document.createElement('p');p.className='record';p.style.overflowWrap='anywhere';p.textContent=t.code+(r.voided?' · Voided':t.checked_in?' · Checked in':' · Test ticket');const wrapper=document.createElement('div');wrapper.className='ticket-code';wrapper.append(p);if(!t.checked_in&&r.event_status==='published'&&!r.voided){const canvas=document.createElement('canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Scannable test ticket QR code');canvas.style.cssText='display:block;max-width:100%;height:auto;margin:8px auto';wrapper.append(canvas);drawTicket(canvas,t.code).catch(()=>{canvas.remove();const note=document.createElement('small');note.textContent='QR unavailable; use the ticket code above.';wrapper.append(note)})}el('codes').append(wrapper)}status('Test receipt ready. No payment was collected.')}
async function start(){
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Open your test sales or receipt link.');
 if(receiptMode){receipt(await ticketRequest('guest.receipt',{token}),token);return}
 catalog=await ticketRequest('guest.catalog',{token});el('heading').textContent=catalog.title;el('eventDetails').textContent=dateLabel(catalog.starts_at,catalog.timezone)+' · '+catalog.venue;el('category').replaceChildren();
 for(const t of catalog.types){const option=document.createElement('option');option.value=t.id;option.textContent=t.name+' — '+money(t.price_cents)+' ('+t.remaining+' left)';option.disabled=t.remaining<=0;el('category').append(option)}
 if(!catalog.types.some(t=>t.remaining>0)){status('No test tickets available.');return}
 el('category').value=catalog.types.find(t=>t.remaining>0).id;total();el('catalog').hidden=false;status('');
}
el('order').onchange=total;
el('order').onsubmit=async e=>{e.preventDefault();if(busy)return;const t=selected(),quantity=Number(el('quantity').value);if(!t||!Number.isInteger(quantity)||quantity<1||quantity>Math.min(10,t.remaining))return;
 const key=JSON.stringify([t.id,quantity,t.price_cents]);
 if(requestKey!==key){orderToken=newCapability();requestKey=key}
 busy=true;el('buy').disabled=true;try{const r=await ticketRequest('guest.order',{token,order_token:orderToken,type_id:t.id,quantity,expected_price_cents:t.price_cents,mock_consent:el('consent').checked});receipt(r,orderToken)}
 catch(e){status(e.message+' Retry the same order if needed.')}finally{busy=false;el('buy').disabled=false}};
el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);status('Private receipt link copied.')}catch{status('Copy the address from your browser.')}};
// A sales or receipt link opened in this tab may change only the fragment.
// Reload to discard the old capability, form state and receipt. replaceState does not fire hashchange.
window.addEventListener('hashchange',()=>location.reload());
start().catch(e=>status(e.message));
