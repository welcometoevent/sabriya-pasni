// Transport adapters are intentionally not registered in the mock worker.
// Never retry an ambiguous SMS submission blindly or report acceptance as delivery.
export function mockProvider(){
 return Object.freeze({mode:'mock',async send(){return {status:'simulated',provider:'mock'}}});
}
function safeLink(value){
 if(!value)return '';
 const u=new URL(value);if(u.protocol!=='https:')throw Error('HTTPS link required');
 return u.href;
}
export function buildMessage({kind,eventTitle,startsAt,timezone='UTC',invitationLink,preferencesLink}){
 const title=String(eventTitle||'Your event').replace(/[\r\n]+/g,' ').slice(0,120);
 const labels={invitation:'Invitation',rsvp_confirmation:'RSVP confirmation',rsvp_reminder:'RSVP reminder',event_reminder:'Event reminder',event_update:'Event update',event_cancellation:'Event cancelled'};
 if(!Object.hasOwn(labels,kind))throw Error('Unknown notice type');
 const subject=labels[kind]+': '+title;
 let time='';if(startsAt&&kind!=='event_cancellation')time=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:timezone}).format(new Date(startsAt));
 const summary={invitation:'Your organizer has shared an invitation with you.',rsvp_confirmation:'Your response has been recorded.',rsvp_reminder:'Please respond to your invitation if you have not already.',event_reminder:'Your event is coming up.',event_update:'Your organizer has updated the event details.',event_cancellation:'Your organizer has cancelled this event.'}[kind];
 const link=safeLink(invitationLink),prefs=safeLink(preferencesLink);
 const text=[subject,summary,time?'Event time: '+time:'',link?'View invitation: '+link:'',prefs?'Manage notification preferences: '+prefs:'','Welcome To Event'].filter(Boolean).join('\n');
 const sms=[subject,summary,link||'',prefs?'Preferences: '+prefs:'','Reply STOP to opt out.'].filter(Boolean).join(' ');
 return {subject,text,sms};
}
export function createResendAdapter(config,fetcher=fetch){
 if(config?.liveEnabled!==true||!config.apiKey||!config.from)throw Error('Live email adapter disabled or unconfigured');
 return {async send({destination,message,idempotencyKey}){
  if(!idempotencyKey||!destination||!message?.text)throw Error('Invalid email request');
  const r=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json','Idempotency-Key':idempotencyKey},body:JSON.stringify({from:config.from,to:[destination],subject:message.subject,text:message.text}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('Email provider rejected request ('+r.status+')');
  const data=await r.json();if(typeof data.id!=='string')throw Error('Email provider response ambiguous');
  return {status:'accepted',provider:'resend',id:data.id};
 }};
}
export function createTwilioAdapter(config,fetcher=fetch){
 if(config?.liveEnabled!==true||!/^AC[a-f0-9]{32}$/i.test(config.accountSid||'')||!config.authToken||!/^MG[a-f0-9]{32}$/i.test(config.messagingServiceSid||''))throw Error('Live SMS adapter disabled or unconfigured');
 return {async send({destination,message}){
  if(!/^\+[1-9]\d{7,14}$/.test(destination||'')||!message?.sms)throw Error('Invalid SMS request');
  const data=new URLSearchParams({To:destination,MessagingServiceSid:config.messagingServiceSid,Body:message.sms});
  if(config.statusCallback)data.set('StatusCallback',config.statusCallback);
  const r=await fetcher('https://api.twilio.com/2010-04-01/Accounts/'+config.accountSid+'/Messages.json',{method:'POST',headers:{Authorization:'Basic '+btoa(config.accountSid+':'+config.authToken),'Content-Type':'application/x-www-form-urlencoded'},body:data,redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('SMS provider rejected request ('+r.status+')');
  const result=await r.json();if(typeof result.sid!=='string')throw Error('SMS provider response ambiguous');
  return {status:'accepted',provider:'twilio',id:result.sid};
 }};
}
// Candidate link-token derivation for the gated live integration. Only a hash
// should be persisted using a secondary per-invitation capability; not wired here.
export async function deriveNotificationCapability(secret,invitationId){
 if(typeof secret!=='string'||secret.length<32||!/^[a-f0-9-]{36}$/i.test(invitationId))throw Error('Invalid capability input');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const bytes=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('wte-notification-v1:'+invitationId));
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
