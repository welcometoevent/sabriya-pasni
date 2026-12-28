import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler,hashToken,newToken,validRsvp} from '../supabase/functions/invitations/handler.mjs';
import {csvCell,inviteLink} from '../app/runtime.mjs';
const A='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', B='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', E='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', I='11111111-1111-1111-1111-111111111111';
const token='a'.repeat(64), origin='http://localhost:8000';
function fixture(overrides={}){
 const calls=[];
 const event={id:E,title:'Test celebration',status:'published',starts_at:'2027-01-01T00:00:00Z'};
 const db={
  authenticate:async jwt=>jwt==='A'?{id:A}:jwt==='B'?{id:B}:null,
  admit:async (...args)=>{calls.push(['admit',...args]);return true},
  ownedEvent:async (owner,id)=>owner===A&&id===E?event:null,
  list:async id=>{calls.push(['list',id]);return []},
  create:async (id,details,owner)=>{calls.push(['create',id,details,owner]);return {id:I,expires_at:'2027-01-08T00:00:00Z'}},
  revoke:async(id,inv)=>{calls.push(['revoke',id,inv]);return inv===I},
  guestView:async hash=>{calls.push(['guestView',hash]);return hash===await hashToken(token)?{event:{title:'Test'},max_guests:2}:null},
  rsvp:async(hash,d)=>{calls.push(['rsvp',hash,d]);return hash===await hashToken(token)&&d.guest_count<=2},
  ...overrides
 };
 const handler=createHandler(db);
 const send=(body,jwt,extra={})=>handler(new Request(origin+'/functions/v1/invitations',{method:'POST',headers:{origin,'content-type':'application/json',...(jwt?{authorization:'Bearer '+jwt}:{}),...extra},body:JSON.stringify(body)}));
 return {calls,event,send,handler};
}
test('random 256-bit tokens hashed, distinct',async()=>{const one=newToken(),two=newToken();assert.match(one,/^[a-f0-9]{64}$/);assert.notEqual(one,two);assert.notEqual(await hashToken(one),one);assert.equal(await hashToken('abc'),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')});
test('guest link uses fragment rather than query',()=>assert.equal(inviteLink(token,origin),origin+'/invite/#'+token));
test('anonymous organizer action fails before data access',async()=>{const {send,calls}=fixture();assert.equal((await send({action:'admin.list',event_id:E})).status,401);assert.deepEqual(calls,[])});
test('invalid organizer bearer fails',async()=>{const {send,calls}=fixture();assert.equal((await send({action:'admin.list',event_id:E},'fake')).status,401);assert.deepEqual(calls,[['admit','auth:invitations',120]])});
for(const action of ['admin.list','admin.create','admin.revoke'])test('account B blocked before '+action,async()=>{const {send,calls}=fixture();assert.equal((await send({action,event_id:E,invitation_id:I},'B')).status,404);assert.ok(calls.every(x=>x[0]==='admit'))});
test('owner can list event invitations',async()=>{const {send,calls}=fixture();const r=await send({action:'admin.list',event_id:E},'A');assert.equal(r.status,200);assert.equal((await r.json()).event.id,E);assert.deepEqual(calls.at(-1),['list',E])});
test('owner creates token without storing raw value',async()=>{const {send,calls}=fixture();const r=await send({action:'admin.create',event_id:E,household_name:'Family',email:'test@example.com',phone:'+14105550123',max_guests:2},'A');assert.equal(r.status,201);const body=await r.json(),details=calls.at(-1)[2];assert.equal(details.token_hash,await hashToken(body.token));assert.ok(!JSON.stringify(details).includes(body.token));assert.equal(details.max_guests,2)});
test('draft cannot create invitations',async()=>{const f=fixture();f.event.status='draft';assert.equal((await f.send({action:'admin.create',event_id:E,household_name:'Family',max_guests:2},'A')).status,409);assert.ok(!f.calls.some(x=>x[0]==='create'))});
test('malformed details rejected',async()=>{const {send,calls}=fixture();for(const input of [{max_guests:0},{max_guests:'2'},{phone:'123'},{email:'invalid'},{household_name:' '}])assert.equal((await send({action:'admin.create',event_id:E,household_name:'Family',max_guests:2,...input},'A')).status,400);assert.ok(!calls.some(x=>x[0]==='create'))});
test('revoke is scoped to event and invitation',async()=>{const {send,calls}=fixture();assert.equal((await send({action:'admin.revoke',event_id:E,invitation_id:I},'A')).status,200);assert.deepEqual(calls.at(-1),['revoke',E,I])});
test('guest access does not require account or event id',async()=>{const {send,calls}=fixture();const r=await send({action:'guest.view',token,event_id:B});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(calls.at(-1),['guestView',await hashToken(token)])});
test('malformed or unavailable token rejected',async()=>{const {send}=fixture();for(const t of ['bad','b'.repeat(64)])assert.equal((await send({action:'guest.view',token:t})).status,403)});
test('RSVP count and boolean validation',()=>{for(const x of [{attending:true,guest_count:0},{attending:false,guest_count:1},{attending:'yes',guest_count:1},{attending:true,guest_count:31},{attending:true,guest_count:'1'}])assert.equal(validRsvp({guest_name:'Test',...x}),null);assert.deepEqual(validRsvp({guest_name:' Test ',attending:false,guest_count:0}),{guest_name:'Test',attending:false,guest_count:0})});
test('guest can submit, cannot exceed max; event id not trusted',async()=>{const {send,calls}=fixture();const base={action:'guest.rsvp',token,event_id:B,guest_name:'Test',attending:true};assert.equal((await send({...base,guest_count:2})).status,200);assert.equal((await send({...base,guest_count:3})).status,403);assert.deepEqual(calls.at(-1),['rsvp',await hashToken(token),{guest_name:'Test',attending:true,guest_count:3}])});
test('limits fail closed',async()=>{const {send,calls}=fixture({admit:async()=>false});assert.equal((await send({action:'guest.view',token})).status,429);assert.deepEqual(calls,[])});
test('untrusted origin denied',async()=>{const {send,calls}=fixture();const r=await send({action:'guest.view',token},null,{origin:'https://other.example'});assert.equal(r.status,403);assert.equal(r.headers.get('access-control-allow-origin'),null);assert.deepEqual(calls,[])});
test('malformed JSON and oversized payload denied',async()=>{const {handler,send}=fixture();assert.equal((await handler(new Request(origin,{method:'POST',headers:{'content-type':'application/json'},body:'{'}))).status,400);assert.equal((await send({action:'guest.view',token,extra:'x'.repeat(9000)})).status,413)});
test('server error does not disclose provider exception',async()=>{const {send}=fixture({guestView:async()=>{throw Error('secret data')}});const r=await send({action:'guest.view',token});assert.equal(r.status,500);assert.equal((await r.json()).error,'Unable to process request')});
test('CSV formula injection neutralized and quotes escaped',()=>{for(const value of ['=SUM(1,2)',' +1','\tcmd','@foo','-2'])assert.ok(csvCell(value).startsWith('"\''));assert.equal(csvCell('a"b'),'"a""b"')});

test('event unpublished between read and create fails closed',async()=>{const {send}=fixture({create:async()=>null});const r=await send({action:'admin.create',event_id:E,household_name:'Family',max_guests:2},'A');assert.equal(r.status,409);assert.equal((await r.json()).token,undefined)});
