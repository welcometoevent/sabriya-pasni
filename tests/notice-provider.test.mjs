import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {verifyResend,verifyTwilio,createNoticeProviderWebhook} from '../supabase/functions/notice-provider-webhook/handler.mjs';
const key=Buffer.alloc(32,7),secret='whsec_'+key.toString('base64'),id='msg_Synthetic',now=Math.floor(Date.now()/1000);
const raw=JSON.stringify({type:'email.bounced',data:{email_id:'email_Test',to:['Test@example.invalid']}});
function resendHeaders(body=raw,t=now){return new Headers({'content-type':'application/json','svix-id':id,'svix-timestamp':String(t),'svix-signature':'v1,'+createHmac('sha256',key).update(id+'.'+t+'.'+body).digest('base64')})}
test('Resend callback verifies raw body, signature, freshness, and recipient',async()=>{
 const headers=resendHeaders();assert.deepEqual(await verifyResend(raw,headers,secret,now),{provider:'resend',key:id,kind:'suppress',message:'email_Test',destination:'test@example.invalid'});
 assert.equal(await verifyResend(raw+' ',headers,secret,now),null);assert.equal(await verifyResend(raw,headers,secret,now+301),null);
 const multi=JSON.stringify({type:'email.bounced',data:{email_id:'email_Test',to:['a@example.invalid','b@example.invalid']}});assert.equal(await verifyResend(multi,resendHeaders(multi),secret,now),null);
});
const config={url:'https://stage.example.invalid/functions/v1/notice-provider-webhook/twilio-inbound',authToken:'fake-test-only',accountSid:'AC'+'a'.repeat(32),serviceSid:'MG'+'b'.repeat(32),inbound:true};
const sid='SM'+'c'.repeat(32);
function twilioForm(values={},c=config){
 const params=new URLSearchParams({AccountSid:config.accountSid,MessagingServiceSid:config.serviceSid,MessageSid:sid,OptOutType:'STOP',From:'+12025550123',...values});
 const sig=createHmac('sha1',c.authToken).update(c.url+[...params.keys()].sort().map(k=>k+params.get(k)).join('')).digest('base64');return [params.toString(),sig];
}
test('Twilio exact URL and signed STOP only, START cannot re-enable or change another service',async()=>{
 const [body,sig]=twilioForm();assert.deepEqual(await verifyTwilio(body,sig,config),{provider:'twilio',key:sid+':stop',kind:'stop',message:null,destination:'+12025550123'});
 assert.equal(await verifyTwilio(body,sig,{...config,url:config.url+'/'}),null);assert.equal(await verifyTwilio(body+'&From=%2B12025550456',sig,config),null);
 assert.equal(await verifyTwilio(...twilioForm({MessagingServiceSid:'MG'+'d'.repeat(32)}),config),null);
 assert.deepEqual(await verifyTwilio(...twilioForm({OptOutType:'START'}),config),{ignored:true});
});
test('Twilio delivery callback maps signed status and recipient',async()=>{
 const c={...config,url:config.url.replace('inbound','status'),inbound:false};
 assert.deepEqual(await verifyTwilio(...twilioForm({MessageStatus:'delivered',To:'+12025550123'},c),c),{provider:'twilio',key:sid+':delivered',kind:'delivered',message:sid,destination:'+12025550123'});
});
test('callback handler is disabled by default; unbound event retries; no mutation on forged signature',async()=>{
 const calls=[],send=h=>h(new Request('https://stage.example.invalid/notice-provider-webhook/resend',{method:'POST',headers:resendHeaders(),body:raw}));
 assert.equal((await send(createNoticeProviderWebhook({}))).status,503);
 const h=createNoticeProviderWebhook({apply:async e=>{calls.push(e);return 'unbound'}},{resend:{secret}});
 assert.equal((await send(h)).status,503);assert.equal(calls.length,1);
 assert.equal((await h(new Request('https://stage.example.invalid/notice-provider-webhook/resend',{method:'POST',headers:resendHeaders(),body:raw+' '}))).status,400);assert.equal(calls.length,1);
});
