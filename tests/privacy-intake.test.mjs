import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../supabase/functions/invitations/handler.mjs';
const owner='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',foreign='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',id='cccccccc-cccc-cccc-cccc-cccccccccccc';
const req=(body,authorization='Bearer synthetic')=>new Request('http://localhost/api',{method:'POST',headers:{'Content-Type':'application/json',authorization},body:JSON.stringify(body)});
function fixture(){
 const calls=[],db={admit:async()=>true,authenticate:async()=>({id:owner}),privacyList:async(o)=>{calls.push(['list',o]);return []},privacySubmit:async(...args)=>{calls.push(['submit',...args]);return {id,kind:args[1],state:'requested'}},privacyCancel:async(...args)=>{calls.push(['cancel',...args]);return null}};
 return {calls,handler:createHandler(db)};
}
test('privacy intake requires authentication and explicit request confirmation',async()=>{
 const {handler,calls}=fixture();
 assert.equal((await handler(req({action:'privacy.list'},''))).status,401);
 for(const input of [{kind:'deletion'},{kind:'delete',confirmation:'REQUEST DELETE'},{kind:'export',confirmation:'REQUEST EXPORT',expected_id:'invalid'}])assert.equal((await handler(req({action:'privacy.submit',...input}))).status,400);
 assert.deepEqual(calls,[]);
});
test('privacy operations always scope to authenticated owner and never accept client owner',async()=>{
 const {handler,calls}=fixture();
 let r=await handler(req({action:'privacy.list',owner_id:foreign}));assert.equal(r.status,200);assert.deepEqual(await r.json(),{requests:[]});
 r=await handler(req({action:'privacy.submit',kind:'deletion',confirmation:'REQUEST DELETION',owner_id:foreign,expected_id:id}));assert.equal(r.status,200);assert.equal((await r.json()).request.state,'requested');
 r=await handler(req({action:'privacy.cancel',request_id:id,owner_id:foreign}));assert.equal(r.status,404);
 assert.deepEqual(calls,[['list',owner],['submit',owner,'deletion',id],['cancel',owner,id]]);
 assert.equal(r.headers.get('cache-control'),'no-store');
});
test('privacy route rejects invalid cancellation and nonexistent fulfillment actions',async()=>{
 const {handler,calls}=fixture();
 assert.equal((await handler(req({action:'privacy.cancel',request_id:'invalid'}))).status,400);
 assert.equal((await handler(req({action:'privacy.delete_account',confirmation:'DELETE'}))).status,400);
 assert.deepEqual(calls,[]);
});
