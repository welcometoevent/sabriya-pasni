import {connect,el,dateLabel,request,platformBillingRequest} from './runtime.mjs';
import {RECOVERY_KEY,recoveryRedirect,recoveryIntent,validNewPassword} from './auth-safety.mjs';
import {sandboxBillingOrigin,sandboxBillingStatus,testBillingUrl,testBillingReturn,testBillingObservation} from './billing-sandbox.mjs';
let db,user=null,recoveryOwner=null,authBusy=false,sessionEpoch=0,passwordUpdated=false;
const incomingRecovery=recoveryIntent(location.href);
const marker=()=>{try{return sessionStorage.getItem(RECOVERY_KEY)}catch{return null}};
const setMarker=value=>{try{if(value)sessionStorage.setItem(RECOVERY_KEY,value);else sessionStorage.removeItem(RECOVERY_KEY)}catch{}};
const msg=(id,t,err=false)=>{el(id).textContent=t;el(id).className='notice '+(err?'error':'success')};
const buttons=()=>el('authForm').querySelectorAll('button');
function view(){
 el('auth').classList.toggle('hidden',!!user);
 el('dashboard').classList.toggle('hidden',!user);
 el('logout').classList.toggle('hidden',!user);
 if(!user){clearPrivacy();clearBilling();el('events').replaceChildren();el('eventForm').reset();el('slug').dataset.edited='';el('create').classList.add('hidden');el('createMsg').textContent='';el('listMsg').textContent=''}
}
let privacyGeneration=0,privacyBusy=null;
function clearPrivacy(){privacyGeneration++;privacyBusy=null;el('privacyPanel').hidden=true;el('privacyRows').replaceChildren();el('privacyStatus').textContent=''}
async function accountCall(action,data,owner,epoch,call=request){
 const {data:{session}}=await db.auth.getSession();
 if(!session||session.user.id!==owner||user?.id!==owner||sessionEpoch!==epoch)throw Error('Session changed.');
 const result=await call(action,data,session);
 if(user?.id!==owner||sessionEpoch!==epoch)throw Error('Session changed.');
 return result;
}
let billingGeneration=0,billingPending=null;
let billingReturn=testBillingReturn(location.href);
if(billingReturn){const u=new URL(location.href);for(const k of ['billing_return','billing_cancel','billing_portal_return'])u.searchParams.delete(k);history.replaceState(history.state,'',u.href)}
function clearBilling(){
 billingGeneration++;
 el('billingPanel').hidden=true;el('billingToggle').setAttribute('aria-expanded','false');
 el('billingDetails').replaceChildren();el('billingStatus').textContent='';
}
async function loadBilling(){
 if(!user||el('billingPanel').hidden)return;
 const owner=user.id,epoch=sessionEpoch,generation=++billingGeneration;
 el('billingDetails').replaceChildren();msg('billingStatus','Loading plan status…');
 try{
  const result=await accountCall('billing.status',{},owner,epoch);
  if(generation!==billingGeneration)return;
  // This client understands only the free-beta contract, not future paid states.
  if(result.catalog_version!==1||result.mode!=='beta_only'||result.active_plan!=='free_rsvp'||
     result.checkout_enabled!==false||result.subscription_enabled!==false||result.paid_entitlement!==false)
   throw Error('Unrecognized plan status');
  const title=document.createElement('h3'),detail=document.createElement('p');
  title.textContent='Free RSVP — beta';
  detail.textContent='No active paid subscription. No platform upgrade, payment or recurring charge is available.';
  el('billingDetails').append(title,detail);el('billingStatus').textContent='';
  // Commercial preview stays inert outside the exact team-protected origin.
  if(location.origin!==sandboxBillingOrigin)return;
  const testStatus=await accountCall('status',{},owner,epoch,platformBillingRequest).catch(()=>null);
  if(generation!==billingGeneration||user?.id!==owner||epoch!==sessionEpoch)return;
  const sandbox=sandboxBillingStatus(testStatus);if(!sandbox)return;
  const area=document.createElement('article'),heading=document.createElement('h3'),copy=document.createElement('p'),note=document.createElement('p');
  heading.textContent='Private Stripe test subscription';
  copy.textContent=sandbox.offer?'QA amount: '+new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(sandbox.offer.price_cents/100)+' per month (test mode only). No real charges or paid access.':'Test subscription attempt. No real charges or paid access.';
  if(billingReturn){note.textContent='Returned from Stripe. Check test status independently; the return does not prove payment.';billingReturn=null}
  else if(sandbox.attempt)note.textContent='A previous attempt exists. Check its status; do not start another checkout.';
  area.append(heading,copy,note);
  const action=(label,run)=>{
   const btn=document.createElement('button');btn.type='button';btn.className='secondary';btn.textContent=label;
   btn.onclick=async()=>{
    if(billingPending||generation!==billingGeneration||user?.id!==owner||epoch!==sessionEpoch)return;
    const lock={};billingPending=lock;btn.disabled=true;
    try{await run()}catch{if(generation===billingGeneration)note.textContent='Unable to complete the test action. Refresh status before retrying.'}
    finally{if(billingPending===lock)billingPending=null;if(generation===billingGeneration)btn.disabled=false}
   };area.append(btn);return btn;
  };
  const live=()=>generation===billingGeneration&&user?.id===owner&&epoch===sessionEpoch;
  if(sandbox.checkout)action('Start sandbox checkout',async()=>{
   if(!confirm('Start a simulated recurring Stripe subscription for '+new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(sandbox.offer.price_cents/100)+' per month? Use Stripe test card details only. No real payment or paid access.'))return;
   const response=await accountCall('checkout',{request_id:crypto.randomUUID(),offer_version:sandbox.offer.offer_version,expected_price_cents:sandbox.offer.price_cents,sandbox_consent:true},owner,epoch,platformBillingRequest);
   if(!live())return;
   const url=response?.mode==='stripe_test'?testBillingUrl(response.checkout_url,'checkout'):null;
   if(url){location.assign(url);return}
   await loadBilling();
  });
  if(sandbox.refresh)action('Check test subscription status',async()=>{
   const response=await accountCall('refresh',{},owner,epoch,platformBillingRequest);
   if(live())note.textContent=testBillingObservation(response);
  });
  if(sandbox.portal)action('Open test cancellation portal',async()=>{
   const response=await accountCall('portal',{},owner,epoch,platformBillingRequest);
   if(!live())return;
   const url=response?.mode==='stripe_test'?testBillingUrl(response.portal_url,'portal'):null;
   if(!url)throw Error('Invalid test portal link');location.assign(url);
  });
  el('billingDetails').append(area);
 }catch{if(generation===billingGeneration)msg('billingStatus','Plan status unavailable. Try again later. No payment can be started here.',true)}
}
async function loadPrivacy(){
 if(!user||el('privacyPanel').hidden)return;
 const owner=user.id,epoch=sessionEpoch,generation=++privacyGeneration;
 el('privacyRows').replaceChildren();msg('privacyStatus','Loading privacy requests…');
 try{
  const result=await accountCall('privacy.list',{},owner,epoch);if(generation!==privacyGeneration)return;
  const list=result.requests;
  for(const kind of ['export','deletion']){
   const record=list.find(r=>r.kind===kind),row=document.createElement('article'),heading=document.createElement('h3'),state=document.createElement('p'),button=document.createElement('button');
   heading.textContent=kind==='export'?'Account data export':'Account deletion review';
   state.textContent=record?.state==='requested'?'Request recorded — awaiting manual review':record?.state==='cancelled'?'Request cancelled':'No request submitted';
   button.type='button';button.className='secondary';button.textContent=record?.state==='requested'?'Cancel request':kind==='export'?'Request export':'Request deletion review';
   button.onclick=async()=>{
    if(privacyBusy||generation!==privacyGeneration||user?.id!==owner)return;
    const cancelling=record?.state==='requested';
    if(!cancelling&&!confirm(kind==='export'?'Record a request for a reviewed account data export? No export is sent automatically.':'Record a request for account deletion review? This does not delete your account or data automatically.'))return;
    const lock={};privacyBusy=lock;button.disabled=true;
    try{
     if(cancelling)await accountCall('privacy.cancel',{request_id:record.id},owner,epoch);
     else await accountCall('privacy.submit',{kind,confirmation:'REQUEST '+kind.toUpperCase(),expected_id:record?.id??null},owner,epoch);
     if(generation===privacyGeneration)await loadPrivacy()
    }catch{if(generation===privacyGeneration)msg('privacyStatus','Unable to update request. Refresh and try again.',true)}
    finally{if(privacyBusy===lock)privacyBusy=null;button.disabled=false}
   };
   row.append(heading,state,button);el('privacyRows').append(row)
  }
  el('privacyStatus').textContent='';
 }catch{if(generation===privacyGeneration)msg('privacyStatus','Unable to load privacy requests. Try again.',true)}
}
async function refresh(){
 if(!user)return;
 const owner=user.id,epoch=sessionEpoch;
 const {data,error}=await db.from('events').select('id,title,slug,status,starts_at,timezone,venue').eq('owner_id',owner).order('created_at',{ascending:false});
 if(user?.id!==owner||epoch!==sessionEpoch)return;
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
 e.preventDefault();if(authBusy||recoveryOwner)return;authBusy=true;buttons().forEach(x=>x.disabled=true);
 try{const {data,error}=await db.auth.signInWithPassword({email:el('email').value.trim(),password:el('password').value});
 if(error)throw Error('Sign in failed. Check your credentials.');user=data.user;el('password').value='';view();await refresh()}
 catch(e){msg('authMsg',e.message,true)}finally{authBusy=false;buttons().forEach(x=>x.disabled=false)}
}
async function signup(){
 if(authBusy||recoveryOwner||!el('authForm').reportValidity())return;
 if(!validNewPassword(el('password').value)){msg('authMsg','Choose a password of 12 to 128 characters.',true);return}
 authBusy=true;buttons().forEach(x=>x.disabled=true);
 try{const {data,error}=await db.auth.signUp({email:el('email').value.trim(),password:el('password').value,options:{emailRedirectTo:recoveryRedirect(location.origin)}});
 if(error)throw Error('Unable to create account.');
 el('password').value='';msg('authMsg','Check your email for confirmation.');if(data.session){user=data.user;view();await refresh()}}
 catch(e){msg('authMsg',e.message,true)}finally{authBusy=false;buttons().forEach(x=>x.disabled=false)}
}
function clearRecovery(){
 recoveryOwner=null;passwordUpdated=false;setMarker(null);
 el('recoveryForm').reset();el('recoveryForm').hidden=true;el('authForm').hidden=false;
 el('recoverySave').textContent='Update password';el('recoveryPassword').disabled=false;buttons().forEach(x=>x.disabled=false);
}
function showRecovery(owner){
 if(recoveryOwner===owner)return;
 sessionEpoch++;user=null;view();recoveryOwner=owner;passwordUpdated=false;setMarker(owner);
 el('authForm').hidden=true;el('recoveryForm').hidden=false;el('recoveryForm').reset();el('recoveryPassword').disabled=false;
 el('recoverySave').textContent='Update password';msg('authMsg','Choose a new password of 12 to 128 characters.');
}
async function leaveRecovery(message,scope="global"){
 if(authBusy)return;
 authBusy=true;el('recoverySave').disabled=true;el('cancelRecovery').disabled=true;
 try{
  const {error}=await db.auth.signOut({scope});if(error)throw error;
  sessionEpoch++;user=null;clearRecovery();view();msg('authMsg',message);
 }catch{msg('authMsg','Unable to end the recovery session. Try again before signing in.',true)}
 finally{authBusy=false;el('recoverySave').disabled=false;el('cancelRecovery').disabled=false}
}
async function finishRecovery(e){
 e.preventDefault();if(authBusy||!recoveryOwner)return;
 if(passwordUpdated){await leaveRecovery('Password updated. Sign in again.');return}
 const owner=recoveryOwner,epoch=sessionEpoch,password=el('recoveryPassword').value;
 if(!validNewPassword(password)){msg('authMsg','Choose a password of 12 to 128 characters.',true);return}
 authBusy=true;el('recoverySave').disabled=true;el('cancelRecovery').disabled=true;
 try{
  const {data,error}=await db.auth.getUser();
  if(error||data.user?.id!==owner||epoch!==sessionEpoch||recoveryOwner!==owner)throw Error('Recovery session changed.');
  const result=await db.auth.updateUser({password});if(result.error)throw result.error;
  if(epoch!==sessionEpoch||recoveryOwner!==owner)return;
  passwordUpdated=true;el('recoveryPassword').value='';el('recoveryPassword').disabled=true;el('recoverySave').textContent='Sign out and continue';
 }catch{msg('authMsg','Unable to update password. Request a new link if this one has expired.',true)}
 finally{authBusy=false;el('recoverySave').disabled=false;el('cancelRecovery').disabled=false}
 if(passwordUpdated)await leaveRecovery('Password updated. Sign in again.');
}
async function init(){
 try{db=await connect()}catch(e){el('configuration').textContent=e.message;buttons().forEach(x=>x.disabled=true);return}
 el('authForm').addEventListener('submit',signIn);
 el('signup').onclick=signup;
 el('reset').onclick=async()=>{
  if(authBusy||recoveryOwner||!el('email').reportValidity())return;
  authBusy=true;buttons().forEach(x=>x.disabled=true);
  try{await db.auth.resetPasswordForEmail(el('email').value.trim(),{redirectTo:recoveryRedirect(location.origin)})}catch{}
  finally{msg('authMsg','If eligible, a password reset email will arrive shortly.');authBusy=false;buttons().forEach(x=>x.disabled=false)}
 };
 db.auth.onAuthStateChange((event,session)=>{
  if(event==='PASSWORD_RECOVERY'&&session?.user?.id){showRecovery(session.user.id)}
  else if(event==='SIGNED_OUT'||(recoveryOwner&&session?.user?.id!==recoveryOwner)||(user&&session?.user?.id!==user.id)){
   sessionEpoch++;user=null;clearRecovery();view();el('password').value='';msg('authMsg','Session changed. Sign in again.')
  }
 });
 el('recoveryForm').onsubmit=finishRecovery;
 el('cancelRecovery').onclick=async()=>{
  if(authBusy)return;
  await leaveRecovery('Password reset cancelled. Sign in again.','local')
 };
 el('logout').onclick=async()=>{const {error}=await db.auth.signOut();if(error){msg('listMsg','Unable to sign out. Try again.',true);return}user=null;view()};
 el('billingToggle').onclick=()=>{if(!user)return;if(!el('billingPanel').hidden){clearBilling();return}el('billingPanel').hidden=false;el('billingToggle').setAttribute('aria-expanded','true');loadBilling()};
 el('privacyToggle').onclick=()=>{if(!user)return;if(!el('privacyPanel').hidden){clearPrivacy();return}el('privacyPanel').hidden=false;loadPrivacy()};
 el('toggleCreate').onclick=()=>el('create').classList.toggle('hidden');
 el('title').oninput=()=>{if(!el('slug').dataset.edited)el('slug').value=el('title').value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g,'').trim().replace(/\s+/g,'-').slice(0,80)};
 el('slug').oninput=()=>el('slug').dataset.edited='1';
 el('eventForm').onsubmit=async e=>{e.preventDefault();if(!user)return;el('save').disabled=true;try{
  const starts=new Date(el('date').value);if(!Number.isFinite(starts.valueOf()))throw Error('Enter a valid date.');
  const {error}=await db.from('events').insert({title:el('title').value.trim(),slug:el('slug').value.trim(),starts_at:starts.toISOString(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',venue:el('venue').value.trim(),description:el('description').value.trim()});
  if(error)throw Error('Could not create event. Check the details and try another URL name.');
  el('eventForm').reset();el('slug').dataset.edited='';msg('createMsg','Draft event created.');await refresh()
 }catch(err){msg('createMsg',err.message,true)}finally{el('save').disabled=false}};
 const {data:{user:current},error}=await db.auth.getUser();
 if(recoveryOwner){if(error||current?.id!==recoveryOwner){clearRecovery();user=null;view();msg('authMsg','Recovery session expired. Request another link.',true)}return}
 if(marker()&&current?.id===marker()&&!error){showRecovery(current.id);return}
 if(incomingRecovery||marker()){
  clearRecovery();user=null;view();msg('authMsg','Recovery link is invalid or expired. Request another link.',true);buttons().forEach(x=>x.disabled=false);return
 }
 user=error?null:current;view();buttons().forEach(x=>x.disabled=false);if(user){await refresh();if(billingReturn&&location.origin===sandboxBillingOrigin){el('billingPanel').hidden=false;el('billingToggle').setAttribute('aria-expanded','true');await loadBilling()}}
}
init().catch(()=>msg('authMsg','Unable to initialize organizer portal.',true));
