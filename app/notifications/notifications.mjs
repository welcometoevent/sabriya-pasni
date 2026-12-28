import {connect,el,notificationRequest,dateLabel} from '../runtime.mjs';
const eventId=new URLSearchParams(location.search).get('event');
let db,owner,epoch=0,event,keys={},submitting=false;
const status=(s,error=false)=>{el('status').textContent=s;el('status').className=error?'error':''};
async function call(action,data={}){
 const generation=epoch,{data:{session}}=await db.auth.getSession();
 if(!session||session.user.id!==owner||generation!==epoch)throw Error('Sign in from My events.');
 const result=await notificationRequest(action,{...data,event_id:eventId},session);
 if(generation!==epoch)throw Error('Session changed.');return result;
}
async function refresh(){
 try{const r=await call('admin.history');event=r.event;el('heading').textContent=event.title+' · Notifications';el('workspace').hidden=false;el('queue').disabled=submitting||event.status!=='published';
 el('deliveryMode').textContent=r.delivery_mode==='allowlisted-staging'?'Staging rehearsal — approved test recipients only. Provider acceptance is not delivery.':'Test mode — email and SMS delivery is simulated. No real messages are sent.';
 const list=el('history');list.replaceChildren();
 for(const s of r.schedules){const row=document.createElement('article');row.className='record';const title=document.createElement('strong');title.textContent=s.kind.replaceAll('_',' ')+' · '+s.channel.toUpperCase();const info=document.createElement('p');info.textContent=dateLabel(s.due_at,event.timezone)+' · '+s.status+' · '+s.audience;const counts=document.createElement('p');counts.textContent=['queued','processing','simulated','suppressed','failed','cancelled'].map(k=>k+': '+Number(s[k]||0)).join(' · ');row.append(title,info,counts);
 const providerKeys=['provider_accepted','provider_delivered','provider_failed','provider_suppressed','provider_review','provider_reserved'];if(providerKeys.some(k=>Number(s[k])>0)||r.delivery_mode==='allowlisted-staging'){const p=document.createElement('p');p.textContent='Provider: '+providerKeys.map(k=>k.replace('provider_','')+': '+Number(s[k]||0)).join(' · ');row.append(p)}
 if(s.status==='scheduled'||Number(s.queued)+Number(s.processing)>0){const b=document.createElement('button');b.className='secondary';b.textContent='Cancel schedule';b.onclick=async()=>{b.disabled=true;try{await call('admin.cancel',{schedule_id:s.id});await refresh()}catch(e){status(e.message,true);b.disabled=false}};row.append(b)}list.append(row)}
 if(!r.schedules.length)list.textContent='No notification schedules yet.';
 }catch(e){status(e.message,true)}
}
el('refresh').onclick=refresh;
el('schedule').onchange=()=>{keys={};const relative=['rsvp_reminder','event_reminder'].includes(el('kind').value);if(!relative)el('timing').value='';for(const o of el('timing').options)o.disabled=!!o.value&&!relative};
el('schedule').onsubmit=async e=>{
 e.preventDefault();if(submitting||event?.status!=='published')return;
 const channels=[...new FormData(el('schedule')).getAll('channel')];if(!channels.length){status('Choose at least one channel.',true);return}
 submitting=true;el('queue').disabled=true;const controls=[...el('schedule').querySelectorAll('input,select')];controls.forEach(c=>c.disabled=true);
 try{for(const channel of channels){keys[channel]??=crypto.randomUUID();await call('admin.schedule',{request_id:keys[channel],channel,kind:el('kind').value,audience:el('audience').value,lead_minutes:el('timing').value?Number(el('timing').value):null})}keys={};status('Test notification schedules queued. Check history for processing status.')}
 catch(e){status(e.message+' Retry with the same settings to avoid duplicate schedules.',true)}
 finally{submitting=false;controls.forEach(c=>c.disabled=false);await refresh()}
};
try{db=await connect();const {data:{user}}=await db.auth.getUser();if(!user)throw Error('Sign in from My events first.');owner=user.id;db.auth.onAuthStateChange((authEvent,session)=>{if(authEvent==='PASSWORD_RECOVERY'||session?.user?.id!==owner){epoch++;owner=null;event=null;el('workspace').hidden=true;el('history').replaceChildren();el('heading').textContent='Event notifications';el('schedule').reset();keys={};status('Sign in again.')}});await refresh()}catch(e){status(e.message,true)}
