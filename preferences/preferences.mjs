import {el,notificationRequest,inviteLink} from '../app/runtime.mjs';
import {parseInvitationFragment} from '../app/design.mjs';
const invite=parseInvitationFragment(location.hash);
const status=(s,error=false)=>{el('status').textContent=s;el('status').className=error?'error':''};
const call=(action,data={})=>notificationRequest(action,{...data,token:invite.token});
let busy=false;
async function refresh(){const r=await call('guest.preferences');for(const ch of ['email','sms']){const p=r.preferences.find(x=>x.channel===ch);el(ch+'State').textContent=p?.enabled?'Opted in for testing · verification pending':'Not opted in';el(ch+'Off').disabled=!p?.enabled}el('workspace').hidden=false}
async function change(ch,on){if(busy)return;busy=true;const buttons=[...el('workspace').querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
 try{await call(on?'guest.consent':'guest.optout',on?{channel:ch,destination:el(ch+'Address').value,consent:el(ch+'Consent').checked}:{channel:ch});el(ch+'Form').reset();status(on?'Preference saved for testing. No messages sent.':'Opt-out saved.');}
 catch(e){status(e.message,true)}finally{busy=false;buttons.forEach(b=>b.disabled=false);try{await refresh()}catch(e){status(e.message,true);el('workspace').hidden=true}}}
for(const ch of ['email','sms']){el(ch+'Form').onsubmit=e=>{e.preventDefault();change(ch,true)};el(ch+'Off').onclick=()=>change(ch,false)}
try{if(!invite||invite.shared)throw Error('Open your personal invitation link first.');el('back').href=inviteLink(invite.token);el('back').hidden=false;await refresh()}catch(e){status(e.message,true)}
