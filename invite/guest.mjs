import {el,request,coverUrl,inviteLink} from '../app/runtime.mjs';
import {renderInvitation,parseInvitationFragment,newCapability} from '../app/design.mjs';
let invitation=parseInvitationFragment(location.hash),responseToken=null,loaded=false,storageKey=null,submitting=false;
function toggle(){const yes=el('form').elements.attending.value==='yes';el('party').hidden=!yes;el('count').required=yes;el('count').disabled=!yes}
async function prepareResponse(){
 if(responseToken)return responseToken;
 // Tab-local retry key only. On a successful submission it is removed
 // and the personal response link replaces the shared fragment.
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(invitation.token))),x=>x.toString(16).padStart(2,'0')).join('');
 storageKey='wte-response:'+hash;
 try{const stored=sessionStorage.getItem(storageKey);if(stored&&/^[a-f0-9]{64}$/.test(stored))responseToken=stored}catch{}
 if(!responseToken){responseToken=newCapability();try{sessionStorage.setItem(storageKey,responseToken)}catch{}}
 return responseToken;
}
function preferencesLink(){if(invitation&&!invitation.shared){el("notificationPreferences").href="/preferences/#"+invitation.token;el("notificationPreferences").hidden=false}}
async function start(){
 preferencesLink();
 try{
 if(!invitation)throw Error('Open the link from your host.');
 const data=await request(invitation.shared?'shared.view':'guest.view',{token:invitation.token});
 renderInvitation(el('invitationPreview'),data.event,{image:coverUrl(data.event.cover_url),greeting:data.household_name?'Dear '+data.household_name+', we look forward to seeing you.':''});
 el('count').max=data.max_guests;
 if(data.rsvp){el('name').value=data.rsvp.guest_name;el('form').elements.attending.value=data.rsvp.attending?'yes':'no';el('count').value=data.rsvp.guest_count||1;el('status').textContent='Your previous RSVP is saved. You can update it below.';el('submit').textContent='Update RSVP'}
 toggle();loaded=true;el('content').hidden=false;
 }catch(e){el('error').textContent=e.message;el('invalid').hidden=false}finally{el('loading').hidden=true}
}
el('form').onchange=toggle;
el('form').onsubmit=async e=>{e.preventDefault();if(!loaded||submitting)return;submitting=true;el('submit').disabled=true;el('form').setAttribute('aria-busy','true');el('status').className='';el('status').textContent='Saving your RSVP…';try{
 const attending=el('form').elements.attending.value==='yes';
 const details={token:invitation.token,guest_name:el('name').value,attending,guest_count:attending?Number(el('count').value):0};
 if(invitation.shared){
  const response_token=await prepareResponse();await request('shared.rsvp',{...details,response_token});
  const personal=inviteLink(response_token);history.replaceState(null,'',personal);
  invitation={shared:false,token:response_token};preferencesLink();
  try{if(storageKey)sessionStorage.removeItem(storageKey)}catch{}
  el('responseUrl').href=personal;el('responseUrl').textContent='Open my private response link';el('personalLink').hidden=false;
 }else await request('guest.rsvp',details);
 el('status').className='success';el('status').textContent='Thank you! Your RSVP has been saved.';el('submit').textContent='Update RSVP';
 }catch(e){el('status').className='error';el('status').textContent=e.message}finally{submitting=false;el('submit').disabled=false;el('form').setAttribute('aria-busy','false')}};
el('copyResponse').onclick=async()=>{try{await navigator.clipboard.writeText(el('responseUrl').href);el('status').textContent='Private response link copied.'}catch{el('status').textContent='Open your private response link and copy it manually.'}};
// A new invitation fragment in the same tab must revalidate its capability.
// history.replaceState for a shared RSVP does not dispatch hashchange.
addEventListener('hashchange',()=>location.reload());
start();
