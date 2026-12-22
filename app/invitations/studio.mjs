import {connect,el,request,csvCell,inviteLink} from '../runtime.mjs';
let db,eventId=new URLSearchParams(location.search).get('event'),items=[],lastLink='',eventTitle='';
const msg=(id,text)=>el(id).textContent=text;
const responseOf=i=>Array.isArray(i.event_rsvps)?i.event_rsvps[0]:i.event_rsvps;
const statusOf=i=>i.revoked_at?'Revoked':Date.parse(i.expires_at)<=Date.now()?'Expired':responseOf(i)?(responseOf(i).attending?'Accepted':'Declined'):'Pending';
function display(ok){el('login').classList.toggle('hidden',ok);el('studio').classList.toggle('hidden',!ok);el('logout').classList.toggle('hidden',!ok)}
async function call(action,data={}){
 const {data:{session}}=await db.auth.getSession();if(!session)throw Error('Sign in again.');
 return request(action,{...data,event_id:eventId},session)
}
async function load(){
 try{const result=await call('admin.list');items=result.invitations||[];eventTitle=result.event.title;
 el('studio').querySelector('h1').textContent=eventTitle+' · Invitations';el('createBtn').disabled=result.event.status!=='published';render();
 msg('listMessage',result.event.status==='published'?items.length+' household invitations'+(items.length===1000?' (first 1,000 only)':''):'Event is not published. Publish it in My events before creating links.')
 }catch(e){items=[];lastLink='';render();el('createBtn').disabled=true;el('created').classList.add('hidden');msg('listMessage',e.message)}
}
function render(){
 const visible=items.filter(i=>!['Revoked','Expired'].includes(statusOf(i)));
 el('invited').textContent=items.length;el('responded').textContent=visible.filter(responseOf).length;
 el('pending').textContent=visible.filter(i=>!responseOf(i)).length;
 el('attending').textContent=visible.reduce((n,i)=>n+(responseOf(i)?.attending?responseOf(i).guest_count:0),0);
 const q=el('search').value.toLowerCase(),body=el('rows');body.replaceChildren();
 for(const i of items.filter(i=>[i.household_name,i.email,i.phone].some(v=>String(v||'').toLowerCase().includes(q)))){
  const tr=document.createElement('tr');
  for(const v of [i.household_name,[i.email,i.phone].filter(Boolean).join(' / ')||'—',statusOf(i),responseOf(i)?.guest_count??'—',new Date(i.created_at).toLocaleDateString()]){
   const td=document.createElement('td');td.textContent=String(v);tr.append(td)
  }
  const td=document.createElement('td'),btn=document.createElement('button');btn.textContent='Revoke';btn.className='secondary';btn.disabled=!!i.revoked_at;
  btn.onclick=async()=>{if(!confirm('Revoke this private invitation link?'))return;btn.disabled=true;try{await call('admin.revoke',{invitation_id:i.id});await load()}catch(e){msg('listMessage',e.message);btn.disabled=false}};
  td.append(btn);tr.append(td);body.append(tr)
 }
}
async function init(){
 try{db=await connect()}catch(e){msg('loginMessage',e.message);el('signIn').disabled=true;return}
 if(!eventId){msg('loginMessage','Select an event from My events.');el('signIn').disabled=true;return}
 const {data:{user}}=await db.auth.getUser();display(!!user);if(user)await load();
 el('loginForm').onsubmit=async e=>{e.preventDefault();el('signIn').disabled=true;try{const {error}=await db.auth.signInWithPassword({email:el('email').value.trim(),password:el('password').value});if(error)throw Error('Sign in failed.');el('password').value='';display(true);await load()}catch(e){msg('loginMessage',e.message)}finally{el('signIn').disabled=false}};
 el('logout').onclick=async()=>{const {error}=await db.auth.signOut();if(error){msg('listMessage','Unable to sign out.');return}items=[];lastLink='';el('newLink').textContent='';el('created').classList.add('hidden');render();display(false)};
 el('createForm').onsubmit=async e=>{e.preventDefault();el('createBtn').disabled=true;el('created').classList.add('hidden');lastLink='';try{
 const data=await call('admin.create',{household_name:el('household').value,email:el('emailGuest').value||null,phone:el('phone').value||null,max_guests:Number(el('maxGuests').value)});
 lastLink=inviteLink(data.token);el('newLink').textContent=lastLink;el('created').classList.remove('hidden');el('createForm').reset();msg('createMessage','Invitation created. Copy the link now.');await load()
 }catch(e){msg('createMessage',e.message);await load()}};
 el('copy').onclick=async()=>{if(lastLink)try{await navigator.clipboard.writeText(lastLink);msg('createMessage','Link copied.')}catch{msg('createMessage','Select and copy the link manually.')}};
 el('emailShare').onclick=()=>{if(lastLink)location.href='mailto:?subject='+encodeURIComponent('Invitation: '+eventTitle)+'&body='+encodeURIComponent(lastLink)};
 el('smsShare').onclick=()=>{if(lastLink)location.href='sms:?body='+encodeURIComponent('Invitation: '+eventTitle+' '+lastLink)};
 el('refresh').onclick=load;el('search').oninput=render;
 el('export').onclick=()=>{const rows=[['Household','Email','Phone','Status','Attendees','Created'],...items.map(i=>[i.household_name,i.email,i.phone,statusOf(i),responseOf(i)?.guest_count??0,i.created_at])];
 const u=URL.createObjectURL(new Blob([rows.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='invitations.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
}
init().catch(()=>msg('loginMessage','Unable to initialize invitation manager.'));
