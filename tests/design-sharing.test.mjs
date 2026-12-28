import test from 'node:test';
import assert from 'node:assert/strict';
import {templates,designOf,localField,utcFromLocal,renderInvitation,validateMedia,parseInvitationFragment,sharedInviteLink,newCapability} from '../app/design.mjs';
import {createHandler,hashToken} from '../supabase/functions/invitations/handler.mjs';
const A='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',E='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
const token='a'.repeat(64),responseToken='b'.repeat(64),origin='http://localhost:8000';
test('five distinct original template definitions, allowed font and accent defaults',()=>{assert.equal(templates.length,5);assert.equal(new Set(templates.map(t=>t.id)).size,5);for(const t of templates){const d=designOf({template_id:t.id});assert.equal(d.template_id,t.id);assert.equal(d.accent_color,t.accent);assert.equal(d.font_key,t.font)}});
test('invalid design inputs cannot create CSS classes or inject CSS values',()=>assert.deepEqual(designOf({template_id:'x" onmouseover=',accent_color:'url(https://bad.example)',font_key:'foo'}),designOf({template_id:'classic'})));
test('UTC and New York date conversion round-trip',()=>{assert.equal(utcFromLocal('2027-01-01T18:00','America/New_York'),'2027-01-01T23:00:00.000Z');assert.equal(localField('2027-01-01T23:00:00Z','America/New_York'),'2027-01-01T18:00');assert.equal(utcFromLocal('2027-07-04T12:00','America/New_York'),'2027-07-04T16:00:00.000Z')});
test('fractional offset timezone is preserved',()=>assert.equal(utcFromLocal('2027-04-20T10:00','Asia/Kathmandu'),'2027-04-20T04:15:00.000Z'));
test('DST gaps, overlaps and impossible dates refused',()=>{for(const local of ['2027-03-14T02:30','2027-11-07T01:30'])assert.throws(()=>utcFromLocal(local,'America/New_York'),/clock change/);assert.throws(()=>utcFromLocal('2027-02-30T12:00','UTC'));assert.throws(()=>utcFromLocal('2027-01-01T12:00','invalid-zone'))});
test('cover media type and size allowlist',()=>{assert.equal(validateMedia({type:'image/png',size:100}),'png');assert.equal(validateMedia({type:'image/jpeg',size:5242880}),'jpg');assert.equal(validateMedia({type:'image/webp',size:1}),'webp');for(const file of [{type:'image/svg+xml',size:10},{type:'image/png',size:5242881},{type:'image/png',size:0},null])assert.throws(()=>validateMedia(file))});
test('personal/shared fragments distinguished and invalid capabilities rejected',()=>{assert.deepEqual(parseInvitationFragment('#'+token),{shared:false,token});assert.deepEqual(parseInvitationFragment('#s-'+token),{shared:true,token});assert.equal(sharedInviteLink(token,origin),origin+'/invite/#s-'+token);assert.equal(parseInvitationFragment('#s-bad'),null);assert.throws(()=>sharedInviteLink('bad',origin));assert.match(newCapability(),/^[a-f0-9]{64}$/)});
test('renderer inserts organizer content as literal text rather than HTML',()=>{
 class Node{constructor(tag){this.tag=tag;this.children=[];this.style={setProperty(){}};this.textContent=''}append(...xs){this.children.push(...xs)}replaceChildren(){this.children=[]}}
 const old=globalThis.document;globalThis.document={createElement:tag=>new Node(tag)};
 try{const root=new Node('div'),attack='<img src=x onerror=alert(1)>';renderInvitation(root,{title:attack,description:attack,venue:attack,starts_at:'2027-01-01T00:00:00Z',timezone:'UTC'});const children=root.children[0].children;assert.ok(children.find(x=>x.tag==='h1'&&x.textContent===attack));assert.equal(children.filter(x=>x.tag==='img').length,0)}
 finally{if(old)globalThis.document=old;else delete globalThis.document}
});
function fixture(overrides={}){
 const calls=[];const event={id:E,title:'Synthetic event',starts_at:'2027-01-01T00:00:00Z',status:'published',access_mode:'shared_link'};
 const db={authenticate:async jwt=>jwt==='A'?{id:A}:jwt==='B'?{id:B}:null,admit:async()=>true,ownedEvent:async(owner,id)=>owner===A&&id===E?event:null,
  rotateShare:async (...args)=>{calls.push(['rotate',...args]);return '2027-01-08T00:00:00Z'},
  removeShare:async (...args)=>calls.push(['remove',...args]),
  sharedView:async hash=>{calls.push(['sharedView',hash]);return hash===await hashToken(token)?{max_guests:3,event:{title:'Synthetic event'}}:null},
  sharedRsvp:async (share,response,details)=>{calls.push(['sharedRsvp',share,response,details]);return share===await hashToken(token)&&details.guest_count<=3},
  guestView:async()=>{throw Error('Guest lookup must not run for shared links')},rsvp:async()=>{throw Error('Private RSVP must not run for shared links')},...overrides};
 const handle=createHandler(db);
 const send=(body,jwt)=>handle(new Request(origin,{method:'POST',headers:{origin,'content-type':'application/json',...(jwt?{authorization:'Bearer '+jwt}:{})},body:JSON.stringify(body)}));
 return {calls,event,send};
}
for(const action of ['admin.share','admin.unshare'])test(action+' requires authentication and event ownership',async()=>{const f=fixture();assert.equal((await f.send({action,event_id:E})).status,401);assert.equal((await f.send({action,event_id:E},'B')).status,404);assert.deepEqual(f.calls,[])});
test('owner rotates link through guarded write with hash only',async()=>{const f=fixture();const r=await f.send({action:'admin.share',event_id:E},'A');assert.equal(r.status,201);const {token:issued}=await r.json();assert.deepEqual(f.calls,[['rotate',E,A,await hashToken(issued)]]);assert.ok(!JSON.stringify(f.calls).includes(issued))});
test('draft or invite-only mode cannot rotate shared links',async()=>{const f=fixture();f.event.status='draft';assert.equal((await f.send({action:'admin.share',event_id:E},'A')).status,409);f.event.status='published';f.event.access_mode='invite_only';assert.equal((await f.send({action:'admin.share',event_id:E},'A')).status,409);assert.deepEqual(f.calls,[])});
test('owner revocation is event scoped',async()=>{const f=fixture();assert.equal((await f.send({action:'admin.unshare',event_id:E},'A')).status,200);assert.deepEqual(f.calls,[['remove',E]])});
test('shared view returns event only, no household or private RSVP data',async()=>{const f=fixture();const r=await f.send({action:'shared.view',token,event_id:'wrong'});assert.equal(r.status,200);assert.deepEqual(await r.json(),{max_guests:3,event:{title:'Synthetic event'}});assert.deepEqual(f.calls,[['sharedView',await hashToken(token)]])});
test('shared submission validates both capability values and ignores forged event id',async()=>{const f=fixture(),base={action:'shared.rsvp',token,guest_name:'Guest',attending:true,guest_count:2,event_id:'wrong'};assert.equal((await f.send({...base,response_token:token})).status,400);assert.equal((await f.send({...base,response_token:'bad'})).status,400);assert.equal((await f.send({...base,response_token:responseToken})).status,200);assert.deepEqual(f.calls,[['sharedRsvp',await hashToken(token),await hashToken(responseToken),{guest_name:'Guest',attending:true,guest_count:2}]]);assert.equal((await f.send({...base,response_token:responseToken,guest_count:4})).status,403)});
test('unavailable shared link or rate blocked fails closed',async()=>{const f=fixture();assert.equal((await f.send({action:'shared.view',token:'c'.repeat(64)})).status,403);const denied=fixture({admit:async()=>false});assert.equal((await denied.send({action:'shared.view',token})).status,429);assert.deepEqual(denied.calls,[])});
test('guest listing bounds pages and rejects invalid offset',async()=>{
 const f=fixture({list:async (event,offset,limit)=>{assert.equal(event,E);assert.equal(offset,100);assert.equal(limit,101);return Array.from({length:101},(_,i)=>({id:i}))}});
 const r=await f.send({action:'admin.list',event_id:E,offset:100},'A');assert.equal(r.status,200);const b=await r.json();assert.equal(b.invitations.length,100);assert.equal(b.next_offset,200);
 for(const offset of [-1,0.5,'10',100001])assert.equal((await f.send({action:'admin.list',event_id:E,offset},'A')).status,400)
});
