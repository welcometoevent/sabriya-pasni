import {connect,el,ticketRequest} from '../runtime.mjs';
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
 el('summary').textContent=summary.orders+' test orders · '+money(summary.test_gross_cents)+' simulated gross · '+summary.checked_in+' checked in · '+(summary.storefront_active?'Test sales open':'Test sales closed');
 el('open').disabled=summary.status!=='published';el('close').disabled=!summary.storefront_active;el('add').disabled=!['draft','published'].includes(summary.status);
 if(!summary.storefront_active){link='';el('link').textContent='';el('copy').hidden=true}
 el('types').replaceChildren();
 for(const t of summary.types){const row=document.createElement('article');row.className='record';const label=document.createElement('strong');label.textContent=t.name;const info=document.createElement('p');info.textContent=money(t.price_cents)+' · '+t.sold+'/'+t.capacity+' issued · '+(t.active?'Open':'Closed');row.append(label,info);
 if(t.active){const b=document.createElement('button');b.className='secondary';b.textContent='Close category';b.onclick=()=>perform(async()=>{if(!confirm('Close this category to new orders?'))return;await call('admin.close_type',{type_id:t.id});status('Category closed.');await refresh()});row.append(b)}el('types').append(row)}
 if(!summary.types.length)el('types').textContent='No ticket categories yet.';
}
async function perform(fn){if(busy)return;busy=true;try{await fn()}catch(e){status(e.message)}finally{busy=false}}
el('refresh').onclick=()=>perform(refresh);
el('category').onsubmit=e=>{e.preventDefault();perform(async()=>{const value=el('price').value;if(!/^\d+(?:\.\d{1,2})?$/.test(value))throw Error('Enter a price with up to two decimal places.');await call('admin.create_type',{name:el('name').value,price_cents:Math.round(Number(value)*100),capacity:Number(el('capacity').value)});el('category').reset();status('Category added.');await refresh()})};
el('open').onclick=()=>perform(async()=>{if(summary.storefront_active&&!confirm('Rotate and invalidate the old test sales link?'))return;const r=await call('admin.open');link=new URL('/tickets/#'+r.token,location.origin).href;el('link').textContent=link;el('copy').hidden=false;status('Copy the new test sales link.');await refresh()});
el('close').onclick=()=>perform(async()=>{if(!confirm('Close test sales?'))return;await call('admin.close');status('Test sales closed.');await refresh()});
el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(link);status('Link copied.')}catch{status('Select and copy the link manually.')}};
el('checkin').onsubmit=e=>{e.preventDefault();perform(async()=>{const r=await call('admin.check_in',{code:el('code').value.trim()});el('checkStatus').textContent=r.state==='checked_in'?'Test ticket checked in.':'Ticket already checked in.';el('checkin').reset();await refresh()})};
try{db=await connect();const {data:{user}}=await db.auth.getUser();if(!user)throw Error('Sign in from My events first.');owner=user.id;db.auth.onAuthStateChange((_,session)=>{if(session?.user?.id!==owner){epoch++;owner=null;link='';summary=null;el('workspace').hidden=true;el('heading').textContent='Ticketing';el('types').replaceChildren();el('summary').textContent='';el('link').textContent='';el('checkStatus').textContent='';el('category').reset();el('checkin').reset();status('Session changed. Sign in again.')}});await refresh()}catch(e){status(e.message)}
