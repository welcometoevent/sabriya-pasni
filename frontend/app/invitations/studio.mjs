import {connect,el,request,csvCell,inviteLink} from '../runtime.mjs';
import {sharedInviteLink} from '../design.mjs';
let db,eventId=new URLSearchParams(location.search).get('event'),items=[],lastLink='',eventTitle='',sharedLink='',nextOffset=null,loading=false,epoch=0,activeUser=null;
const msg=(id,text)=>el(id).textContent=text;
const responseOf=i=>Array.isArray(i.event_rsvps)?i.event_rsvps[0]:i.event_rsvps;
const statusOf=i=>i.revoked_at?'Revoked':Date.parse(i.expires_at)<=Date.now()?'Expired':responseOf(i)?(responseOf(i).attending?'Accepted':'Declined'):'Pending';
function display(ok){el('login').classList.toggle('hidden',ok);el('studio').classList.toggle('hidden',!ok);el('logout').classList.toggle('hidden',!ok)}
async function call(action,data={}){
 const generation=epoch;const {data:{session}}=await db.auth.getSession();
 if(!session||session.user.id!==activeUser||generation!==epoch)throw Error('Sign in again.');
 const result=await request(action,{...data,event_id:eventId},session);
 if(generation!==epoch)throw Error('Session changed.');
 return result;
}
function clearSession(){
 epoch++;activeUser=null;loading=false;items=[];nextOffset=null;lastLink='';eventTitle='';sharedLink='';
 for(const key of ['moreGuests','sharedResult','sharedPanel','created'])el(key).classList.add('hidden');
 for(const key of ['sharedUrl','newLink','listMessage','createMessage','sharedMessage'])el(key).textContent='';
 el('studio').querySelector('h1').textContent='Invitation manager';el('createForm').reset();el('search').value='';el('createBtn').disabled=true;render();display(false)
}
async function load(append=false){
 if(loading||!activeUser)return;const generation=epoch;loading=true;el('moreGuests').disabled=true;
 try{
  const offset=append?nextOffset:0;if(offset===null)return;
  const result=await call('admin.list',{offset});if(generation!==epoch)return;
  if(!append)items=[];
  const seen=new Set(items.map(i=>i.id));
  for(const row of result.invitations||[])if(!seen.has(row.id)){items.push(row);seen.add(row.id)}
  nextOffset=result.next_offset??null;eventTitle=result.event.title;
  el('studio').querySelector('h1').textContent=eventTitle+' · Invitations';el('createBtn').disabled=result.event.status!=='published';
  const sharable=result.event.status==='published'&&result.event.access_mode==='shared_link';el('sharedPanel').classList.toggle('hidden',!sharable);
  if(!sharable){sharedLink='';el('sharedUrl').textContent='';el('sharedResult').classList.add('hidden')}
  el('moreGuests').classList.toggle('hidden',nextOffset===null);render();
  msg('listMessage',items.length+' households loaded. Statistics, search and CSV cover loaded guests only.'+(nextOffset!==null?' Load more for additional records.':'')+(result.event.status==='published'?'':' Event is not published.'))
 }catch(e){
  if(generation!==epoch)return;
  if(!append){items=[];nextOffset=null;lastLink='';sharedLink='';el('sharedPanel').classList.add('hidden');el('moreGuests').classList.add('hidden');render();el('createBtn').disabled=true;el('created').classList.add('hidden')}
  msg('listMessage',e.message)
 }finally{if(generation===epoch){loading=false;el('moreGuests').disabled=false}}
}
function render(){
 const visible=items.filter(i=>!['Revoked','Expired'].includes(statusOf(i)));
 el('invited').textContent=items.length;el('responded').textContent=visible.filter(responseOf).length;
 el('pending').textContent=visible.filter(i=>!responseOf(i)).length;
 el('attending').textContent=visible.reduce((n,i)=>n+(responseOf(i)?.attending?responseOf(i).guest_count:0),0);
 const q=el('search').value.toLowerCase(),body=el('rows');body.replaceChildren();
 for(const i of items.filter(i=>[i.household_name,i.email,i.phone].some(v=>String(v||'').toLowerCase().includes(q)))){
  const tr=document.createElement('tr');
  for(const v of [i.household_name,[i.email,i.phone].filter(Boolean).join(' / ')||'—',i.source==='shared'?'Shared link':'Household',statusOf(i),responseOf(i)?.guest_count??'—',new Date(i.created_at).toLocaleDateString()]){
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
 const {data:{user}}=await db.auth.getUser();activeUser=user?.id||null;display(!!user);
 db.auth.onAuthStateChange((event,session)=>{if(event==='PASSWORD_RECOVERY'||event==='SIGNED_OUT'||(activeUser&&session?.user?.id!==activeUser))clearSession()});
 if(user)await load();
 el('loginForm').onsubmit=async e=>{e.preventDefault();el('signIn').disabled=true;try{const {data,error}=await db.auth.signInWithPassword({email:el('email').value.trim(),password:el('password').value});if(error)throw Error('Sign in failed.');el('password').value='';activeUser=data.user.id;epoch++;display(true);await load()}catch(e){msg('loginMessage',e.message)}finally{el('signIn').disabled=false}};
 el('logout').onclick=async()=>{const {error}=await db.auth.signOut();if(error){msg('listMessage','Unable to sign out.');return}clearSession()};
 el('createForm').onsubmit=async e=>{e.preventDefault();el('createBtn').disabled=true;el('created').classList.add('hidden');lastLink='';try{
 const data=await call('admin.create',{household_name:el('household').value,email:el('emailGuest').value||null,phone:el('phone').value||null,max_guests:Number(el('maxGuests').value)});
 lastLink=inviteLink(data.token);el('newLink').textContent=lastLink;el('created').classList.remove('hidden');el('createForm').reset();msg('createMessage','Invitation created. Copy the link now.');await load()
 }catch(e){msg('createMessage',e.message);await load()}};
 el('copy').onclick=async()=>{if(lastLink)try{await navigator.clipboard.writeText(lastLink);msg('createMessage','Link copied.')}catch{msg('createMessage','Select and copy the link manually.')}};
 el('emailShare').onclick=()=>{if(lastLink)location.href='mailto:?subject='+encodeURIComponent('Invitation: '+eventTitle)+'&body='+encodeURIComponent(lastLink)};
 el('smsShare').onclick=()=>{if(lastLink)location.href='sms:?body='+encodeURIComponent('Invitation: '+eventTitle+' '+lastLink)};
 el('whatsappShare').onclick=()=>{if(lastLink)location.href='https://wa.me/?text='+encodeURIComponent('Invitation: '+eventTitle+' '+lastLink)};
 el('makeShared').onclick=async()=>{
  if(!confirm('Generate a shared link? The previous shared link, if any, will stop working.'))return;
  el('makeShared').disabled=true;el('revokeShared').disabled=true;sharedLink='';el('sharedResult').classList.add('hidden');
  try{const result=await call('admin.share');sharedLink=sharedInviteLink(result.token);el('sharedUrl').textContent=sharedLink;el('sharedResult').classList.remove('hidden');msg('sharedMessage','Copy this link now. It is shown only once.')}catch(e){msg('sharedMessage',e.message)}finally{el('makeShared').disabled=false;el('revokeShared').disabled=false}
 };
 el('revokeShared').onclick=async()=>{if(!confirm('Disable the event shared link? Existing personal RSVP links will remain valid.'))return;el('makeShared').disabled=true;el('revokeShared').disabled=true;try{await call('admin.unshare');sharedLink='';el('sharedUrl').textContent='';el('sharedResult').classList.add('hidden');msg('sharedMessage','Shared link revoked.')}catch(e){msg('sharedMessage',e.message)}finally{el('makeShared').disabled=false;el('revokeShared').disabled=false}};
 el('copyShared').onclick=async()=>{if(sharedLink)try{await navigator.clipboard.writeText(sharedLink);msg('sharedMessage','Link copied.')}catch{msg('sharedMessage','Select and copy the link manually.')}};
 el('nativeShared').onclick=async()=>{if(!sharedLink)return;try{if(navigator.share){await navigator.share({title:eventTitle,text:'You’re invited!',url:sharedLink});return;}await navigator.clipboard.writeText(sharedLink);msg('sharedMessage','Link copied. Paste it into your preferred messaging app.')}catch(e){if(e.name!=='AbortError')msg('sharedMessage','Use Copy link or one of the other share options.')}};
 el('emailShared').onclick=()=>{if(sharedLink)location.href='mailto:?subject='+encodeURIComponent('Invitation: '+eventTitle)+'&body='+encodeURIComponent(sharedLink)};
 el('smsShared').onclick=()=>{if(sharedLink)location.href='sms:?body='+encodeURIComponent('Invitation: '+eventTitle+' '+sharedLink)};
 el('whatsappShared').onclick=()=>{if(sharedLink)location.href='https://wa.me/?text='+encodeURIComponent('Invitation: '+eventTitle+' '+sharedLink)};
 el('signIn').disabled=false;el('refresh').onclick=()=>load();el('moreGuests').onclick=()=>load(true);el('search').oninput=render;
 el('export').onclick=()=>{const rows=[['Household','Email','Phone','Source','Status','Attendees','Created'],...items.map(i=>[i.household_name,i.email,i.phone,i.source||'household',statusOf(i),responseOf(i)?.guest_count??0,i.created_at])];
 const u=URL.createObjectURL(new Blob([rows.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=u;a.download='invitations.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
}
init().catch(()=>msg('loginMessage','Unable to initialize invitation manager.'));
