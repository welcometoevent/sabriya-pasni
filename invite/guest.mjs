import {el,request,dateLabel} from '../app/runtime.mjs';
// Fragment is not transmitted in navigation requests or referrers.
const token=location.hash.slice(1);
function toggle(){const yes=el('form').elements.attending.value==='yes';el('party').hidden=!yes;el('count').required=yes;el('count').disabled=!yes}
async function start(){
 try{
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Open the personal link from your host.');
 const data=await request('guest.view',{token});
 el('eventTitle').textContent=data.event.title;
 el('greeting').textContent='Dear '+data.household_name+', we would love to celebrate with you.';
 el('eventDetails').textContent=[dateLabel(data.event.starts_at,data.event.timezone),data.event.venue].filter(Boolean).join(' · ');
 el('description').textContent=data.event.description||'';
 el('count').max=data.max_guests;
 if(data.rsvp){el('name').value=data.rsvp.guest_name;el('form').elements.attending.value=data.rsvp.attending?'yes':'no';el('count').value=data.rsvp.guest_count||1;el('status').textContent='You can update your previous response.'}
 toggle();el('content').hidden=false;
 }catch(e){el('error').textContent=e.message;el('invalid').hidden=false}finally{el('loading').hidden=true}
}
el('form').onchange=toggle;
el('form').onsubmit=async e=>{e.preventDefault();el('submit').disabled=true;try{
 const attending=el('form').elements.attending.value==='yes';
 await request('guest.rsvp',{token,guest_name:el('name').value,attending,guest_count:attending?Number(el('count').value):0});
 el('status').className='success';el('status').textContent='Thank you! Your RSVP has been saved.'
 }catch(e){el('status').className='error';el('status').textContent=e.message}finally{el('submit').disabled=false}};
start();
