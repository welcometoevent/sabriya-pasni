// Standalone provider API simulation. Never imported by the app, deployed to staging,
// or given live credentials. Does not exercise MessagingServiceSid or actual delivery.
import {fileURLToPath} from 'node:url';
const from='+15005550006'; // Twilio test magic sender, not an owned number
const cases=Object.freeze([
 Object.freeze({label:'simulated_acceptance',to:'+12025550123',expected:201}),
 Object.freeze({label:'simulated_unroutable',to:'+15005550002',expected:400,error:21612})
]);
export async function runTwilioTestProbe({approved,accountSid,authToken}={},fetcher=fetch){
 if(approved!=='yes'||!/^AC[a-f0-9]{32}$/i.test(accountSid||'')||!(/^[a-f0-9]{32}$/i.test(authToken||'')))throw Error('Explicit approval and dedicated Twilio TEST credentials required');
 const url='https://api.twilio.com/2010-04-01/Accounts/'+accountSid+'/Messages.json';
 const results=[];
 for(const c of cases){
  // Fixed synthetic destinations; no real guest, invitation capability or callback.
  const body=new URLSearchParams({From:from,To:c.to,Body:'Welcome To Event synthetic API test'});
  const response=await fetcher(url,{method:'POST',headers:{Authorization:'Basic '+btoa(accountSid+':'+authToken),'Content-Type':'application/x-www-form-urlencoded'},body,redirect:'error',signal:AbortSignal.timeout(10000)});
  let data;try{data=await response.json()}catch{throw Error('Unexpected test response')};
  const passed=response.status===c.expected&&(c.error?data?.code===c.error:/^SM[a-f0-9]{32}$/i.test(data?.sid||''));
  results.push({case:c.label,httpStatus:response.status,passed});
  if(!passed)break; // No retries, no further network attempts after unexpected result.
 }
 return results;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
  const results=await runTwilioTestProbe({approved:process.env.WTE_TWILIO_TEST_APPROVED,accountSid:process.env.WTE_TWILIO_TEST_ACCOUNT_SID,authToken:process.env.WTE_TWILIO_TEST_AUTH_TOKEN});
  console.log(JSON.stringify({mode:'provider-api-simulation',results}));if(results.length!==cases.length||results.some(r=>!r.passed))process.exitCode=1;
 }catch{console.error('Twilio test probe did not complete. Check dedicated test credentials and account access; no retry performed.');process.exitCode=1}
}
