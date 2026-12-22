import {connect,el,dateLabel} from './runtime.mjs';
let db,user=null,recovering=false;
const msg=(id,t,err=false)=>{el(id).textContent=t;el(id).className='notice '+(err?'error':'success')};
const buttons=()=>el('authForm').querySelectorAll('button');
function view(){
 el('auth').classList.toggle('hidden',!!user);
 el('dashboard').classList.toggle('hidden',!user);
 el('logout').classList.toggle('hidden',!user);
 if(!user){el('events').replaceChildren();el('eventForm').reset();el('slug').dataset.edited='';el('create').classList.add('hidden');el('createMsg').textContent='';el('listMsg').textContent=''}
}
async function refresh(){
 if(!user)return;
 const owner=user.id;
 const {data,error}=await db.from('events').select('id,title,slug,status,starts_at,timezone,venue').eq('owner_id',owner).order('created_at',{ascending:false});
 if(user?.id!==owner)return;
 if(error){msg('listMsg','Could not load events.',true);return}
 const box=el('events');box.replaceChildren();
 for(const ev of data){
  const card=document.createElement('article');card.className='event';
  const state=document.createElement('small');state.textContent=ev.status.toUpperCase();
  const heading=document.createElement('h3');heading.textContent=ev.title;
  const info=document.createElement('p');info.textContent=[dateLabel(ev.starts_at,ev.timezone),ev.venue].filter(Boolean).join(' · ');
  const link=document.createElement('a');link.textContent='Manage invitations';link.href='./invitations/?event='+encodeURIComponent(ev.id);
  const publish=document.createElement('button');publish.className='secondary';publish.style.marginTop='12px';
  publish.textContent=ev.status==='published'?'Unpublish':'Publish';
  publish.disabled=['archived','cancelled'].includes(ev.status);
  publish.onclick=async()=>{publish.disabled=true;try{
   const {data:changed,error}=await db.from('events').update({status:ev.status==='published'?'draft':'published'}).eq('id',ev.id).eq('owner_id',owner).eq('status',ev.status).select('id').maybeSingle();
   if(error||!changed)throw Error('Unable to change status.');
   await refresh()
  }catch(e){msg('listMsg',e.message,true);publish.disabled=false}};
  const edit=document.createElement('a');edit.href='./editor/?event='+encodeURIComponent(ev.id);edit.textContent='Edit event & invitation';if(['archived','cancelled'].includes(ev.status))edit.hidden=true;const notices=document.createElement('a');notices.href='./notifications/?event='+encodeURIComponent(ev.id);notices.textContent='Notifications';const tickets=document.createElement('a');tickets.href='./tickets/?event='+encodeURIComponent(ev.id);tickets.textContent='Ticketing (test mode)';card.append(state,heading,info,edit,document.createElement('br'),link,document.createElement('br'),notices,document.createElement('br'),tickets,document.createElement('br'),publish);box.append(card);
 }
 msg('listMsg',data.length?data.length+' event(s)':'No events yet. Create your first one!');
}
async function signIn(e){
 e.preventDefault();buttons().forEach(x=>x.disabled=true);
 try{const {data,error}=await db.auth.signInWithPassword({email:el('email').value.trim(),password:el('password').value});
 if(error)throw Error('Sign in failed. Check your credentials.');user=data.user;el('password').value='';view();await refresh()}
 catch(e){msg('authMsg',e.message,true)}finally{buttons().forEach(x=>x.disabled=false)}
}
async function signup(){
 if(!el('authForm').reportValidity())return;
 buttons().forEach(x=>x.disabled=true);
 try{const {data,error}=await db.auth.signUp({email:el('email').value.trim(),password:el('password').value,options:{emailRedirectTo:new URL('./',location.href).href}});
 if(error)throw Error('Unable to create account.');
 el('password').value='';msg('authMsg','Check your email for confirmation.');if(data.session){user=data.user;view();await refresh()}}
 catch(e){msg('authMsg',e.message,true)}finally{buttons().forEach(x=>x.disabled=false)}
}
async function init(){
 try{db=await connect()}catch(e){el('configuration').textContent=e.message;buttons().forEach(x=>x.disabled=true);return}
 el('authForm').addEventListener('submit',signIn);
 el('signup').onclick=signup;
 el('reset').onclick=async()=>{if(!el('email').reportValidity())return;try{
 const {error}=await db.auth.resetPasswordForEmail(el('email').value.trim(),{redirectTo:new URL('./',location.href).href});
 if(error)throw error;msg('authMsg','If eligible, a password reset email will arrive shortly.')
 }catch{msg('authMsg','Unable to request password reset.',true)}};
 db.auth.onAuthStateChange((event,session)=>{
 if(event==='PASSWORD_RECOVERY'){
 recovering=true;
  // Defer network/UI work out of the auth callback.
  setTimeout(()=>{user=null;view();el('authForm').hidden=true;const form=document.createElement('form');const label=document.createElement('label');label.textContent='New password';const input=document.createElement('input');input.type='password';input.autocomplete='new-password';input.minLength=8;input.required=true;const save=document.createElement('button');save.textContent='Update password';label.append(input);form.append(label,save);el('auth').append(form);form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{const {error}=await db.auth.updateUser({password:input.value});if(error)throw error;form.remove();el('authForm').hidden=false;recovering=false;await db.auth.signOut();user=null;view();msg('authMsg','Password updated. Sign in again.')}catch{msg('authMsg','Unable to update password.',true)}finally{save.disabled=false}}},0);
 }else if(event==='SIGNED_OUT'||(user&&session?.user?.id!==user.id)){user=null;view();el('password').value='';msg('authMsg','Session changed. Sign in again.')}
 });
 el('logout').onclick=async()=>{const {error}=await db.auth.signOut();if(error){msg('listMsg','Unable to sign out. Try again.',true);return}user=null;view()};
 el('toggleCreate').onclick=()=>el('create').classList.toggle('hidden');
 el('title').oninput=()=>{if(!el('slug').dataset.edited)el('slug').value=el('title').value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g,'').trim().replace(/\s+/g,'-').slice(0,80)};
 el('slug').oninput=()=>el('slug').dataset.edited='1';
 el('eventForm').onsubmit=async e=>{e.preventDefault();if(!user)return;el('save').disabled=true;try{
  const starts=new Date(el('date').value);if(!Number.isFinite(starts.valueOf()))throw Error('Enter a valid date.');
  const {error}=await db.from('events').insert({title:el('title').value.trim(),slug:el('slug').value.trim(),starts_at:starts.toISOString(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',venue:el('venue').value.trim(),description:el('description').value.trim()});
  if(error)throw Error('Could not create event. Check the details and try another URL name.');
  el('eventForm').reset();el('slug').dataset.edited='';msg('createMsg','Draft event created.');await refresh()
 }catch(err){msg('createMsg',err.message,true)}finally{el('save').disabled=false}};
 const {data:{user:current}}=await db.auth.getUser();if(recovering||location.hash.includes('type=recovery'))return;user=current;view();buttons().forEach(x=>x.disabled=false);if(user)await refresh()
}
init().catch(()=>msg('authMsg','Unable to initialize organizer portal.',true));
