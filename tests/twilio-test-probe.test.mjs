import test from 'node:test';
import assert from 'node:assert/strict';
import {runTwilioTestProbe} from '../scripts/twilio-test-probe.mjs';
const options={approved:'yes',accountSid:'AC'+'a'.repeat(32),authToken:'b'.repeat(32)};
test('standalone Twilio simulation requires explicit approval and dedicated test credentials',async()=>{
 let called=0;for(const overrides of [{approved:'no'},{accountSid:'invalid'},{authToken:''}])await assert.rejects(()=>runTwilioTestProbe({...options,...overrides},async()=>{called++}));
 assert.equal(called,0);
});
test('test probe only sends fixed magic and fictional numbers, reports sanitized simulated outcomes',async()=>{
 const calls=[];const fetcher=async(url,opts)=>{calls.push([url,opts]);return new Response(JSON.stringify(calls.length===1?{sid:'SM'+'c'.repeat(32)}:{code:21612}),{status:calls.length===1?201:400})};
 const results=await runTwilioTestProbe(options,fetcher);
 assert.deepEqual(results,[{case:'simulated_acceptance',httpStatus:201,passed:true},{case:'simulated_unroutable',httpStatus:400,passed:true}]);
 assert.equal(calls.length,2);
 for(const [url,req] of calls){assert.equal(url,'https://api.twilio.com/2010-04-01/Accounts/'+options.accountSid+'/Messages.json');assert.equal(req.redirect,'error');assert.equal(req.body.get('From'),'+15005550006');assert.equal(req.body.has('MessagingServiceSid'),false);assert.equal(req.body.has('StatusCallback'),false)}
 assert.equal(calls[0][1].body.get('To'),'+12025550123');assert.equal(calls[1][1].body.get('To'),'+15005550002');
 assert.ok(!JSON.stringify(results).includes(options.authToken));assert.ok(!JSON.stringify(results).includes(options.accountSid));
});
test('probe never retries or continues after unexpected result',async()=>{
 let called=0;
 const results=await runTwilioTestProbe(options,async()=>{called++;return new Response(JSON.stringify({code:20003}),{status:401})});
 assert.equal(called,1);assert.equal(results[0].passed,false);
});
