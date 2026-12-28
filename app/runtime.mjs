import config from './config.mjs';
export const el=id=>document.getElementById(id);
export function endpoint(){
 if(!config.url||!config.publishableKey)throw Error('Staging configuration required. The commercial portal is not activated.');
 if(config.allowedOrigin&&location.origin!==config.allowedOrigin)throw Error('This package is restricted to the approved staging origin.');
 const url=new URL(config.url);
 if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('Invalid backend URL.');
 if(!config.publishableKey.startsWith('sb_publishable_')){
  let role;
  try{const payload=config.publishableKey.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');role=JSON.parse(atob(payload)).role}catch{}
  if(role!=='anon')throw Error('A publishable or legacy anon key is required.');
 }
 return url.origin;
}
export async function connect(){
 const base=endpoint();
 const {createClient}=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
 return createClient(base,config.publishableKey);
}
export const request=(action,data={},session=null)=>api('invitations',action,data,session);
export const platformBillingRequest=(action,data={},session=null)=>api('platform-billing-test',action,data,session);
export const ticketRequest=(action,data={},session=null)=>api('ticketing',action,data,session);
export const notificationRequest=(action,data={},session=null)=>api('notifications',action,data,session);
async function api(functionName,action,data,session){
 const headers={'Content-Type':'application/json','apikey':config.publishableKey};
 if(session)headers.Authorization='Bearer '+session.access_token;
 const response=await fetch(endpoint()+'/functions/v1/'+functionName,{method:'POST',headers,body:JSON.stringify({...data,action}),cache:'no-store',referrerPolicy:'no-referrer'});
 const result=await response.json().catch(()=>({}));
 // Never automatically retry a mutation after throttling.
 if(response.status===429)throw Error('Too many requests. Wait a minute and try again.');
 if(!response.ok)throw Error(result.error||'Request failed.');
 return result;
}
export function csvCell(value){
 let str=String(value??'');
 if(/^[\s\u0000-\u001f]*[=+@-]/.test(str)||/^[\t\r\n]/.test(str))str="'"+str;
 return '"'+str.replace(/"/g,'""')+'"';
}
export function inviteLink(token,origin=location.origin){
 return new URL('/invite/#'+token,origin).href;
}
export function dateLabel(date,timezone='UTC'){
 try{return new Date(date).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:timezone})}catch{return new Date(date).toISOString()}
}
export function coverUrl(path){
 if(typeof path!=='string'||!path.startsWith('/storage/v1/object/sign/event-covers/'))return null;
 const result=new URL(path,endpoint());
 if(result.origin!==endpoint()||!result.pathname.startsWith('/storage/v1/object/sign/event-covers/'))return null;
 return result.href;
}
