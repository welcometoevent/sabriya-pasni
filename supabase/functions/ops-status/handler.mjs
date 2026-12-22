import {authorizedWorker} from '../notification-worker/worker.mjs';
// Independent operator secret, never public or reused from the notification worker.
export function createOpsStatusHandler(db,{secret,workerSecret}={}){
 const enabled=typeof secret==='string'&&secret.length>=32&&secret!==workerSecret;
 return async req=>{
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(!enabled||!await authorizedWorker(req,secret))return reply({error:'Unauthorized'},401);
  try{
   const snapshot=await db.snapshot();
   if(!snapshot||typeof snapshot!=='object'||!snapshot.notifications||!snapshot.sandbox||!snapshot.admission)throw Error('Missing ops snapshot');
   // Explicit allowlist: never forward arbitrary database rows.
   const count=(obj,key)=>{const value=obj[key];if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid count');return value};
   const pick=(obj,keys)=>Object.fromEntries(keys.map(k=>[k,count(obj,k)]));
   return reply({observed_at:snapshot.observed_at,notifications:{mode:snapshot.notifications.mode==='allowlisted-staging'?'allowlisted-staging':'mock',...pick(snapshot.notifications,['due_schedules','due_jobs','stale_leases','failed_jobs']),...pick(snapshot.notifications,['provider_accepted','provider_delivered','provider_review','estimated_cost_micros_today'])},sandbox:pick(snapshot.sandbox,['held','ambiguous_creates','overdue_sessions','review_required']),admission:{window_start:snapshot.admission.window_start,...pick(snapshot.admission,['guest_owner_requests','sandbox_requests'])}});
  }catch{return reply({error:'Unable to retrieve operational status'},503)}
 };
}
