import {mockProvider,buildMessage} from '../_shared/notification-providers.mjs';
export async function authorizedWorker(request,secret){
 if(typeof secret!=='string'||secret.length<32)return false;
 const auth=request.headers.get('authorization')||'';
 if(!auth.startsWith('Bearer ')||auth.length>1024)return false;
 const digest=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
 const a=await digest(auth.slice(7)),b=await digest(secret);let diff=0;
 for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;
}
export function createMockWorker(db,{secret,provider=mockProvider()}={}){
 if(provider.mode!=='mock')throw Error('Only mock provider is permitted');
 return async request=>{
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  if(request.method!=='POST')return reply({error:'Method not allowed'},405);
  if(!await authorizedWorker(request,secret))return reply({error:'Unauthorized'},401);
  try{
   const queued=await db.materialize(),jobs=await db.claim();let finished=0,errors=0,lost=0;
   for(const job of jobs){
    let ok=false;
    try{
     // No real destination, credentials, token or outbound request.
     const message=buildMessage({kind:job.kind,eventTitle:job.event_title,startsAt:job.starts_at,timezone:job.timezone,invitationLink:'https://example.invalid/invite/',preferencesLink:'https://example.invalid/preferences/'});
     const result=await provider.send({channel:job.channel,message});
     ok=result?.status==='simulated';
    }catch{}
    if(!ok)errors++;
    if(await db.finish(job.job_id,job.lease,ok))finished++;else lost++;
   }
   return reply({mode:'mock',queued,claimed:jobs.length,processed:finished,errors,lost_leases:lost});
  }catch{return reply({error:'Unable to process mock notification batch'},500)}
 };
}
