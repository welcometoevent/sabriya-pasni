import test from 'node:test';
import assert from 'node:assert/strict';
import {createNotificationHandler} from '../supabase/functions/notifications/handler.mjs';
import {issueContactLink} from '../supabase/functions/_shared/notice-contact-links.mjs';
import {hashToken} from '../supabase/functions/invitations/handler.mjs';
const id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',token='a'.repeat(64);
test('server-only issuer generates random fragment capability, persists only hash, uses HTTPS',async()=>{
 const calls=[],db={issue:async(...a)=>{calls.push(a);return true}};
 const args={db,origin:'https://stage.example.invalid',invitationId:id,channel:'email',purpose:'verify'};
 const url=await issueContactLink(args);const raw=new URL(url).hash.slice(3);
 assert.match(raw,/^[a-f0-9]{64}$/);assert.deepEqual(calls[0],[id,'email','verify',await hashToken(raw)]);assert.ok(!JSON.stringify(calls).includes(raw));
 assert.notEqual(url,await issueContactLink(args));
 assert.equal(await issueContactLink({...args,db:{issue:async()=>false}}),null);
 await assert.rejects(issueContactLink({...args,origin:'http://localhost'}));await assert.rejects(issueContactLink({...args,origin:'https://stage.example.invalid/path'}));
});
test('contact capability purpose is fixed by route and cannot be issued or confirmed with extra fields',async()=>{
 const calls=[],h=createNotificationHandler({admit:async()=>true,consumeContact:async(...a)=>{calls.push(a);return true}});
 const send=d=>h(new Request('http://localhost/notifications',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d)}));
 for(const action of ['guest.verify_contact','guest.unsubscribe']){
  assert.equal((await send({action,token,destination:'victim@example.invalid'})).status,400);
  assert.equal((await send({action,token:'bad'})).status,403);
  assert.equal((await send({action,token})).status,200);
 }
 assert.deepEqual(calls,[[await hashToken(token),'verify'],[await hashToken(token),'unsubscribe']]);
 assert.equal((await send({action:'guest.issue_contact',token})).status,400);
});
test('expired or wrong-purpose proof gives a generic rejection',async()=>{
 const h=createNotificationHandler({admit:async()=>true,consumeContact:async()=>false});
 const r=await h(new Request('http://localhost',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'guest.verify_contact',token})}));
 assert.equal(r.status,403);assert.deepEqual(await r.json(),{error:'Link unavailable or expired'});
});
