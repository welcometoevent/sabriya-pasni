// Real HTTP integration acceptance. Explicitly local-only, synthetic records, no vendor calls.
// Run only on a fresh disposable Supabase installation; see docs/STAGING_ACCEPTANCE.md.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export function localConfig(env){
 if(env.WTE_LOCAL_ACCEPTANCE!=='1')throw Error('Set WTE_LOCAL_ACCEPTANCE=1 only for a disposable local database.');
 const raw=env.WTE_LOCAL_URL||'http://127.0.0.1:54321',u=new URL(raw);
 if(u.protocol!=='http:'||!['127.0.0.1','localhost'].includes(u.hostname)||u.port!=='54321'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Only local Supabase on port 54321 is accepted.');
 for(const key of ['WTE_LOCAL_ANON_KEY','WTE_LOCAL_SERVICE_KEY','WTE_NOTIFICATION_WORKER_SECRET'])if(!env[key])throw Error('Missing local configuration: '+key);
 if(env.WTE_NOTIFICATION_WORKER_SECRET.length<32)throw Error('Worker secret must be 32+ characters.');
 if(env.WTE_OPS_SECRET&&(env.WTE_OPS_SECRET.length<32||env.WTE_OPS_SECRET===env.WTE_NOTIFICATION_WORKER_SECRET))throw Error('Independent ops secret must be 32+ characters.');
 return {base:u.origin,anon:env.WTE_LOCAL_ANON_KEY,service:env.WTE_LOCAL_SERVICE_KEY,secret:env.WTE_NOTIFICATION_WORKER_SECRET,ops:env.WTE_OPS_SECRET};
}
export async function runLocal(env=process.env){
 const {base,anon,service,secret,ops}=localConfig(env);
 const suffix=randomUUID(),users=[],events=[];
 async function http(path,{method='GET',token=anon,key=anon,body,headers={}}={}){
  assert.ok(path.startsWith('/')&&!path.startsWith('//'));
  const r=await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=null}
  return {status:r.status,data};
 }
 const expect=(r,code,label)=>{assert.equal(r.status,code,label);return r.data};
 async function user(label){
  const email=label+'-'+suffix+'@example.invalid',password=randomUUID()+'!aA9';
  const created=expect(await http('/auth/v1/admin/users',{method:'POST',token:service,key:service,body:{email,password,email_confirm:true}}),200,'create synthetic user');
  users.push(created.id);
  return expect(await http('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),200,'sign in synthetic user').access_token;
 }
 const api=(fn,action,body={},token=anon)=>http('/functions/v1/'+fn,{method:'POST',token,body:{...body,action},headers:{Origin:'http://localhost:8000'}});
 try{
  // Actual Edge Function and database, not a mock: unauthorized callers cannot see ops metrics.
  expect(await http('/functions/v1/ops-status',{method:'POST',token:secret}),401,'worker secret cannot access ops');
  if(ops){
   const metrics=expect(await http('/functions/v1/ops-status',{method:'POST',token:ops}),200,'operator status');
   assert.equal(metrics.notifications.mode,'mock');assert.equal(typeof metrics.sandbox.review_required,'number');
   assert.equal(metrics.account_id,undefined);
  }else expect(await http('/functions/v1/ops-status',{method:'POST',token:'unconfigured'}),401,'ops disabled without secret');
  expect(await http('/functions/v1/notice-provider-webhook/resend',{method:'POST',body:{}}),503,'provider callbacks disabled by default');
  expect(await http('/functions/v1/notice-staging-dispatch',{method:'POST',token:secret}),503,'staging dispatch disabled by default');
  expect(await http('/functions/v1/platform-billing-test',{method:'POST',body:{action:'status'}}),503,'platform billing sandbox disabled by default');
  expect(await http('/functions/v1/platform-billing-test-webhook',{method:'POST',body:{}}),503,'platform billing webhook disabled by default');
  expect(await http('/functions/v1/platform-billing-test-worker',{method:'POST',token:secret}),503,'subscription worker disabled by default');
  // Verify PostgREST can resolve the composite-FK inner embeds and nested
  // time predicates used by the worker in the real disposable database.
  const n=new Date().toISOString(),due=new Date(Date.now()-300000).toISOString();
  const candidateQuery=new URLSearchParams({select:'request_id,owner_id,customer_id,offer_id,offer_version,state,session_id,subscription_id,customer:platform_billing_test_customers!inner(enabled),offer:platform_billing_test_offers!inner(price_id,price_cents,currency,interval)','customer.enabled':'eq.true',state:'in.(open,review)',subscription_id:'not.is.null',session_id:'not.is.null',or:'(and(or(reconcile_until.is.null,reconcile_until.lte.'+n+'),or(reconciled_at.is.null,reconciled_at.lte.'+due+')))',order:'reconciled_at.asc.nullsfirst,created_at.asc,request_id.asc',limit:'1'});
  assert.deepEqual(expect(await http('/rest/v1/platform_billing_test_attempts?'+candidateQuery,{token:service,key:service}),200,'worker candidate query'),[]);
  const a=await user('a'),b=await user('b');
  expect(await api('invitations','billing.status',{}),401,'billing status requires organizer');
  const billing=expect(await api('invitations','billing.status',{},a),200,'server billing status');
  assert.equal(billing.active_plan,'free_rsvp');assert.equal(billing.checkout_enabled,false);assert.equal(billing.paid_entitlement,false);
  expect(await api('invitations','billing.status',{active_plan:'organizer'},a),400,'client cannot choose paid entitlement');

  const event=expect(await http('/rest/v1/events',{method:'POST',token:a,headers:{Prefer:'return=representation'},body:{title:'Synthetic stage event',slug:'stage-'+suffix,starts_at:new Date(Date.now()+86400000).toISOString()}}),201,'create draft')[0];
  const event_id=event.id;events.push(event_id);assert.equal(event.status,'draft');
  const owner={event_id};
  assert.deepEqual(expect(await http('/rest/v1/events?id=eq.'+event_id,{token:b}),200,'foreign RLS select'),[]);
  expect(await api('invitations','admin.create',{...owner,household_name:'Guest',max_guests:2},a),409,'draft create denied');
  expect(await http('/rest/v1/events?id=eq.'+event_id,{method:'PATCH',token:a,body:{status:'published',access_mode:'shared_link'}}),204,'publish');
  expect(await api('invitations','admin.list',owner,b),404,'foreign organizer denied');
  const personal=expect(await api('invitations','admin.create',{...owner,household_name:'Synthetic guest',max_guests:2},a),201,'issue household invitation');
  const token=personal.token;
  const view=expect(await api('invitations','guest.view',{token}),200,'read invitation');
  assert.equal(view.max_guests,2);assert.equal(view.event.title,event.title);assert.equal(view.event.owner_id,undefined);
  expect(await api('invitations','guest.rsvp',{token,guest_name:'Synthetic guest',attending:true,guest_count:3}),403,'oversize party rejected');
  expect(await api('invitations','guest.rsvp',{token,guest_name:'Synthetic guest',attending:true,guest_count:2}),200,'RSVP');
  expect(await api('notifications','guest.consent',{token,channel:'email',destination:'guest@example.invalid',consent:true}),200,'mock consent');
  const request_id=randomUUID(),settings={...owner,request_id,kind:'event_reminder',channel:'email',audience:'confirmed'};
  expect(await api('notifications','admin.schedule',settings,b),404,'foreign schedule denied');
  const schedule=expect(await api('notifications','admin.schedule',settings,a),201,'queue mock notification');
  assert.equal(expect(await api('notifications','admin.schedule',settings,a),201,'idempotency').schedule_id,schedule.schedule_id);
  const run=()=>http('/functions/v1/notification-worker',{method:'POST',token:secret});
  expect(await http('/functions/v1/notification-worker',{method:'POST',token:'invalid'}),401,'worker auth');
  const results=await Promise.all([run(),run()]);for(const r of results)assert.equal(expect(r,200,'mock worker').mode,'mock');
  let history=expect(await api('notifications','admin.history',owner,a),200,'history');
  assert.equal(Number(history.schedules.find(s=>s.id===schedule.schedule_id).simulated),1);
  expect(await api('notifications','guest.optout',{token,channel:'email'}),200,'opt out');
  const second=expect(await api('notifications','admin.schedule',{...settings,request_id:randomUUID()},a),201,'second schedule');
  expect(await run(),200,'second worker');
  history=expect(await api('notifications','admin.history',owner,a),200,'history after opt out');
  assert.equal(Number(history.schedules.find(s=>s.id===second.schedule_id).simulated),0);
  const share=expect(await api('invitations','admin.share',owner,a),201,'shared link');
  const response_token=randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','');
  expect(await api('invitations','shared.rsvp',{token:share.token,response_token,guest_name:'Shared guest',attending:false,guest_count:0}),200,'shared RSVP');
  expect(await api('invitations','shared.view',{token:share.token}),200,'shared view');
  expect(await api('invitations','admin.unshare',owner,a),200,'unshare');
  expect(await api('invitations','shared.view',{token:share.token}),403,'old shared link denied');
  expect(await api('invitations','guest.view',{token:response_token}),200,'private response retained');
  expect(await http('/rest/v1/events?id=eq.'+event_id,{method:'PATCH',token:a,body:{status:'cancelled'}}),204,'cancel event');
  expect(await api('invitations','guest.view',{token}),403,'cancelled event guest denial');
  expect(await api('notifications','guest.optout',{token,channel:'email'}),200,'cancelled event opt-out');
  console.log('Local HTTP acceptance passed: authentication, RLS, invitation/RSVP, sharing, mock notification concurrency, consent and cancellation.');
 }finally{
  let cleanupFailed=false;
  for(const id of events){const r=await http('/rest/v1/events?id=eq.'+id,{method:'DELETE',token:service,key:service});if(r.status!==204)cleanupFailed=true}
  for(const id of users){const r=await http('/auth/v1/admin/users/'+id,{method:'DELETE',token:service,key:service});if(r.status!==200&&r.status!==204)cleanupFailed=true}
  if(cleanupFailed)console.warn('Synthetic cleanup incomplete; reset disposable local project after acceptance.');
 }
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href)runLocal().catch(e=>{console.error(e.message);process.exitCode=1});
