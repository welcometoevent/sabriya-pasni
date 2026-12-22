import {el,notificationRequest,inviteLink} from '../app/runtime.mjs';
import {parseInvitationFragment} from '../app/design.mjs';
const invite=parseInvitationFragment(location.hash);
const contact=/^#([vu])-([a-f0-9]{64})$/.exec(location.hash);
const status=(s,error=false)=>{el('status').textContent=s;el('status').className=error?'error':''};
const call=(action,data={})=>notificationRequest(action,{...data,token:invite.token});
let busy=false;
async function refresh(){const r=await call('guest.preferences');el('deliveryMode').textContent=r.delivery_mode==='allowlisted-staging'?'Staging rehearsal. Only approved test contact addresses receive messages.':'Test mode only. No real email or text messages are sent.';for(const ch of ['email','sms']){const p=r.preferences.find(x=>x.channel===ch);el(ch+'State').textContent=p?.enabled?'Opted in for testing · '+(p.verified?'contact verified':'verification pending'):'Not opted in';el(ch+'Off').disabled=!p?.enabled}el('workspace').hidden=false}
async function change(ch,on){if(busy)return;busy=true;const buttons=[...el('workspace').querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
 try{await call(on?'guest.consent':'guest.optout',on?{channel:ch,destination:el(ch+'Address').value,consent:el(ch+'Consent').checked}:{channel:ch});el(ch+'Form').reset();status(on?'Preference saved for testing. Check verification status.':'Opt-out saved.');}
 catch(e){status(e.message,true)}finally{busy=false;buttons.forEach(b=>b.disabled=false);try{await refresh()}catch(e){status(e.message,true);el('workspace').hidden=true}}}
for(const ch of ['email','sms']){el(ch+'Form').onsubmit=e=>{e.preventDefault();change(ch,true)};el(ch+'Off').onclick=()=>change(ch,false)}
if(contact){
 const verify=contact[1]==='v';el('contactAction').hidden=false;
 el('contactHeading').textContent=verify?'Verify your contact':'Unsubscribe from this event channel';
 el('contactExplanation').textContent=verify?'Confirm that you control this contact address.':'Confirm to stop notifications for this contact preference.';
 el('contactConfirm').textContent=verify?'Verify contact':'Unsubscribe';
 el('contactConfirm').onclick=async()=>{if(busy)return;busy=true;el('contactConfirm').disabled=true;try{
  await notificationRequest(verify?'guest.verify_contact':'guest.unsubscribe',{token:contact[2]});
  history.replaceState(null,'','/preferences/');el('contactAction').hidden=true;status(verify?'Contact verified.':'Unsubscribed.');
 }catch(e){status(e.message,true);el('contactConfirm').disabled=false}finally{busy=false}};
}else try{if(!invite||invite.shared)throw Error('Open your personal invitation link first.');el('back').href=inviteLink(invite.token);el('back').hidden=false;await refresh()}catch(e){status(e.message,true)}

window.addEventListener('hashchange',()=>location.reload());
