import test from 'node:test';
import assert from 'node:assert/strict';
import {betaBillingStatus} from '../supabase/functions/_shared/billing-catalog.mjs';
import {createHandler} from '../supabase/functions/invitations/handler.mjs';
const owner='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const make=(body,token='Bearer synthetic')=>new Request('http://localhost/api',{method:'POST',headers:{'Content-Type':'application/json',authorization:token},body:JSON.stringify(body)});
test('versioned offer catalog makes paid products unavailable and cannot be mutated by callers',()=>{
 const status=betaBillingStatus();
 assert.equal(status.active_plan,'free_rsvp');assert.equal(status.checkout_enabled,false);assert.equal(status.subscription_enabled,false);assert.equal(status.paid_entitlement,false);
 assert.deepEqual(status.offers.map(({id,scope,interval,state,price_cents})=>({id,scope,interval,state,price_cents})),[
  {id:'free_rsvp',scope:'account',interval:null,state:'beta',price_cents:0},
  {id:'event_pass',scope:'event',interval:null,state:'planned',price_cents:null},
  {id:'organizer',scope:'account',interval:'month',state:'planned',price_cents:null}
 ]);
 status.offers[1].price_cents=1;status.active_plan='organizer';
 assert.equal(betaBillingStatus().offers[1].price_cents,null);
 assert.equal(betaBillingStatus().active_plan,'free_rsvp');
});
test('billing status requires a validated organizer and uses existing admission limits',async()=>{
 const calls=[];
 const handler=createHandler({admit:async(...x)=>{calls.push(x);return true},authenticate:async token=>token==='synthetic'?{id:owner}:null});
 assert.equal((await handler(make({action:'billing.status'},''))).status,401);
 assert.equal((await handler(make({action:'billing.status'},'Bearer invalid'))).status,401);
 const response=await handler(make({action:'billing.status'}));
 assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(await response.json(),betaBillingStatus());
 assert.deepEqual(calls,[['auth:invitations',120],['auth:invitations',120],['owner:'+owner,60]]);
});
test('no client-set price, owner, scope, paid plan or billing mutation can be accepted',async()=>{
 const handler=createHandler({admit:async()=>true,authenticate:async()=>({id:owner})});
 for(const data of [{owner_id:owner},{active_plan:'organizer'},{price_cents:1},{event_id:owner},{checkout_enabled:true}])
  assert.equal((await handler(make({action:'billing.status',...data}))).status,400);
 for(const action of ['billing.checkout','billing.subscribe','billing.grant','billing.cancel'])
  assert.equal((await handler(make({action}))).status,400);
});
