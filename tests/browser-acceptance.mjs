// Real Chromium customer journey; run only against isolated local CI stack.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {localConfig} from './local-integration.mjs';
const {base,anon,service,secret}=localConfig(process.env);
const origin='http://localhost:8000',suffix=randomUUID();
async function http(path,{token=service,key=service,method='POST',body,headers={}}={}){
 const r=await fetch(base+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
 assert.ok(r.ok,'Local API operation failed: '+r.status);const raw=await r.text();return raw?JSON.parse(raw):null;
}
async function createUser(name){
 const email=name+'-'+suffix+'@example.invalid',password=randomUUID()+'!Aa9';
 await http('/auth/v1/admin/users',{body:{email,password,email_confirm:true}});return {email,password};
}
const a=await createUser('browser-a'),b=await createUser('browser-b');
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:900},timezoneId:'UTC'});
const guestContext=await browser.newContext({viewport:{width:390,height:844},timezoneId:'UTC'});
const foreignContext=await browser.newContext({viewport:{width:390,height:844},timezoneId:'UTC'});
const owner=await context.newPage(),guest=await guestContext.newPage(),foreign=await foreignContext.newPage();
for(const p of [owner,guest,foreign])p.setDefaultTimeout(20000);
async function visible(page,selector){await page.locator(selector).waitFor({state:'visible'})}
async function contains(page,selector,word){await page.locator(selector).filter({hasText:word}).waitFor({state:'visible'})}
async function noOverflow(page){const dimensions=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));assert.ok(dimensions.document<=dimensions.viewport+2,'Unexpected page horizontal overflow: '+JSON.stringify(dimensions))}
async function signIn(page,user){await page.goto(origin+'/app/');try{await page.locator('#login:not([disabled])').waitFor({state:'visible'});await page.locator('#email').fill(user.email);await page.locator('#password').fill(user.password);await page.locator('#login').click();await visible(page,'#dashboard')}catch(e){console.error('Login UI diagnostics:',await page.locator('#configuration').textContent(),await page.locator('#authMsg').textContent());throw e}}
try{
 // Commercial plan preview is navigable on mobile and never initiates a purchase.
 await guest.goto(origin+'/');await guest.getByRole('link',{name:'Plans',exact:true}).click();
 await visible(guest,'#plans');await noOverflow(guest);
 assert.equal(await guest.locator('#plans [data-plan]').count(),3);
 await contains(guest,'#plans','No paid subscriptions, upgrades or charges');
 await guest.getByRole('link',{name:'Explore free beta'}).click();
 await visible(guest,'#auth');assert.equal(new URL(guest.url()).pathname,'/app/');
 await signIn(owner,a);console.log('Owner sign-in passed');
 await owner.locator('#billingToggle').click();await contains(owner,'#billingDetails','Free RSVP — beta');
 await contains(owner,'#billingDetails','No active paid subscription');
 await owner.locator('#billingToggle').click();assert.equal(await owner.locator('#billingDetails').textContent(),'');
 await owner.locator('#toggleCreate').click();
 await owner.locator('#title').fill('Synthetic browser event '+suffix.slice(0,8));
 await owner.locator('#date').fill(new Date(Date.now()+86400000*7).toISOString().slice(0,16));
 await owner.locator('#venue').fill('Synthetic venue');
 await owner.locator('#save').click();await visible(owner,'#events article');
 await owner.locator('#events article').getByRole('button',{name:'Publish',exact:true}).click();
 await owner.locator('#events article').getByRole('button',{name:'Unpublish',exact:true}).waitFor();
 const editorUrl=await owner.locator('#events article').getByText('Edit event & invitation').getAttribute('href');
 const editUrl=new URL(editorUrl,owner.url()).href;
 const inviteUrl=new URL(await owner.locator('#events article').getByText('Manage invitations').getAttribute('href'),owner.url()).href;
 const noticeUrl=new URL(await owner.locator('#events article').getByText('Notifications').getAttribute('href'),owner.url()).href;
 console.log('Event creation and publication passed');await owner.goto(editUrl);await visible(owner,'#workspace');
 for(const template of ['classic','summit','garden','celebration','midnight']){
  await owner.locator('[data-id="'+template+'"]').click();
  await visible(owner,'#preview.template-'+template);
 }
 await owner.locator('#access').selectOption('shared_link');await owner.locator('#save').click();await contains(owner,'#notice','Event saved');
 await owner.locator('#mobile').click();await noOverflow(owner);
 await owner.goto(inviteUrl);await visible(owner,'#studio');await owner.locator('#household').fill('Synthetic household');await owner.locator('#maxGuests').fill('2');await owner.locator('#createBtn').click();await visible(owner,'#created');
 const personal=await owner.locator('#newLink').textContent();assert.ok(personal.startsWith(origin+'/invite/#'));
 console.log('Invitation creation passed');await guest.goto(origin+'/invite/#invalid');await visible(guest,'#invalid');assert.equal(await guest.locator('#content').isVisible(),false);await guest.goto(personal);await visible(guest,'#content');await noOverflow(guest);
 await guest.locator('#name').fill('Synthetic guest');await guest.locator('input[name="attending"][value="yes"]').check();await guest.locator('#count').fill('2');
 let rsvpPosts=0;
 await guest.route('**/functions/v1/invitations',async route=>{
  if(route.request().method()==='POST'&&route.request().postDataJSON().action==='guest.rsvp')rsvpPosts++;
  await route.continue();
 });
 // Two submit events in the same task emulate a rapid activation while the first request is pending.
 await guest.evaluate(()=>{const form=document.getElementById('form');form.requestSubmit();form.requestSubmit()});
 await contains(guest,'#status','RSVP has been saved');assert.equal(rsvpPosts,1);
 assert.equal(await guest.locator('#form').getAttribute('aria-busy'),'false');
 await guest.unroute('**/functions/v1/invitations');
 await guest.reload();await visible(guest,'#content');await contains(guest,'#status','Your previous RSVP is saved');
 assert.equal(await guest.locator('#name').inputValue(),'Synthetic guest');assert.equal(await guest.locator('#count').inputValue(),'2');
 await guest.locator('input[name="attending"][value="no"]').check();assert.equal(await guest.locator('#count').isVisible(),false);
 await guest.getByRole('button',{name:'Update RSVP'}).click();await contains(guest,'#status','RSVP has been saved');
 await guest.reload();await visible(guest,'#content');assert.equal(await guest.locator('input[name="attending"][value="no"]').isChecked(),true);
 await guest.locator('input[name="attending"][value="yes"]').check();await guest.locator('#count').fill('2');
 await guest.getByRole('button',{name:'Update RSVP'}).click();await contains(guest,'#status','RSVP has been saved');
 await owner.locator('#refresh').click();await owner.locator('#rows tr').filter({hasText:'Accepted'}).first().waitFor();
 assert.equal(await owner.locator('#attending').textContent(),'2');
 console.log('Mobile guest RSVP passed');await guest.locator('#notificationPreferences').click();await visible(guest,'#workspace');
 await guest.locator('#emailAddress').fill('browser-guest@example.invalid');await guest.locator('#emailConsent').check();await guest.locator('#emailForm button').click();await contains(guest,'#emailState','Opted in');
 await guest.locator('#smsAddress').fill('+12025550123');await guest.locator('#smsConsent').check();await guest.locator('#smsForm button').click();await contains(guest,'#smsState','Opted in');
 await noOverflow(guest);
 console.log('Dual-channel consent passed');await owner.goto(noticeUrl);await visible(owner,'#workspace');
 await owner.locator('#kind').selectOption('event_reminder');await owner.locator('#audience').selectOption('confirmed');await owner.locator('input[value="email"]').check();await owner.locator('input[value="sms"]').check();await owner.locator('#queue').click();await contains(owner,'#status','queued');await owner.locator('#history .record').first().waitFor();
 await http('/functions/v1/notification-worker',{token:secret,key:anon});
 await owner.locator('#refresh').click();await owner.locator('#history .record').filter({hasText:'simulated: 1'}).first().waitFor();
 assert.equal(await owner.locator('#history .record').filter({hasText:'simulated: 1'}).count(),2);
 await guest.locator('#smsOff').click();await contains(guest,'#smsState','Not opted in');
 // Synthetic trusted issuer: no email/SMS is transmitted. GET/render must not consume proof.
 const contactHash=v=>createHash('sha256').update(v).digest('hex');
 const personalToken=new URL(personal).hash.slice(1);
 const [invRow]=await http('/rest/v1/invitations?token_hash=eq.'+contactHash(personalToken)+'&select=id',{method:'GET'});
 const proof=randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','');
 const unsubscribe=randomUUID().replaceAll('-','')+randomUUID().replaceAll('-','');
 const contactRpc=(name,body)=>http('/rest/v1/rpc/'+name,{body});
 assert.equal(await contactRpc('issue_notice_contact_capability',{p_invitation:invRow.id,p_channel:'email',p_purpose:'verify',p_hash:contactHash(proof)}),true);
 await guest.goto(origin+'/preferences/#v-'+proof);await visible(guest,'#contactConfirm');
 let [pref]=await http('/rest/v1/notification_preferences?invitation_id=eq.'+invRow.id+'&channel=eq.email&select=verified_at',{method:'GET'});assert.equal(pref.verified_at,null);
 await guest.locator('#contactConfirm').click();await contains(guest,'#status','Contact verified');
 assert.equal(await contactRpc('issue_notice_contact_capability',{p_invitation:invRow.id,p_channel:'email',p_purpose:'unsubscribe',p_hash:contactHash(unsubscribe)}),true);
 await guest.goto(origin+'/preferences/#u-'+unsubscribe);await visible(guest,'#contactConfirm');await guest.locator('#contactConfirm').click();await contains(guest,'#status','Unsubscribed');
 const [disabled]=await http('/rest/v1/notification_preferences?invitation_id=eq.'+invRow.id+'&channel=eq.email&select=enabled,verified_at',{method:'GET'});assert.equal(disabled.enabled,false);assert.equal(disabled.verified_at,null);
 console.log('Contact proof and unsubscribe browser acceptance passed (synthetic issuer, no delivery).');

 await signIn(foreign,b);await contains(foreign,'#listMsg','No events yet');await noOverflow(foreign);
 await foreign.goto(inviteUrl);await contains(foreign,'#listMessage','Event not found');assert.equal(await foreign.locator('#rows tr').count(),0);
 await owner.setViewportSize({width:390,height:844});await owner.goto(inviteUrl);await visible(owner,'#studio');await noOverflow(owner);
 await owner.goto(editUrl);await visible(owner,'#workspace');await noOverflow(owner);
 const ticketUrl=origin+'/app/tickets/'+new URL(inviteUrl).search;
 await owner.goto(ticketUrl);await visible(owner,'#workspace');await noOverflow(owner);
 await owner.locator('#name').fill('VIP test');await owner.locator('#price').fill('25.00');await owner.locator('#capacity').fill('3');await owner.locator('#add').click();await contains(owner,'#types','VIP test');
 await owner.locator('#open').click();await contains(owner,'#link','/tickets/#');
 const salesLink=await owner.locator('#link').textContent();await guest.goto(salesLink);await visible(guest,'#catalog');await noOverflow(guest);
 await guest.locator('#quantity').fill('2');await guest.locator('#consent').check();await guest.locator('#buy').click();await visible(guest,'#receipt');await contains(guest,'#receiptDetails','$50.00');
 assert.equal(await guest.locator('#codes p').count(),2);
 const code=(await guest.locator('#codes p').first().textContent()).split(' · ')[0];
 await guest.reload();await visible(guest,'#receipt');assert.equal(await guest.locator('#codes p').count(),2);
 await owner.locator('#refresh').click();await contains(owner,'#summary','$50.00');
 await guest.locator('#codes canvas[data-ready="true"]').first().waitFor();
 const png=await guest.locator('#codes canvas[data-ready="true"]').first().evaluate(canvas=>canvas.toDataURL('image/png').split(',')[1]);
 await owner.locator('#qrFile').setInputFiles({name:'synthetic-ticket.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
 await contains(owner,'#scanStatus','Ticket code ready');assert.equal(await owner.locator('#code').inputValue(),code);
 await owner.locator('#checkin button').click();await contains(owner,'#checkStatus','Test ticket checked in');await contains(owner,'#summary','1 checked in');
 await owner.locator('#code').fill(code);await owner.locator('#checkin button').click();await contains(owner,'#checkStatus','already checked in');
 await guest.goto(salesLink);await visible(guest,'#catalog');await guest.locator('#consent').check();await guest.locator('#buy').click();await visible(guest,'#receipt');await contains(guest,'#receiptDetails','$25.00');
 await owner.locator('#refresh').click();await contains(owner,'#summary','$75.00');
 owner.once('dialog',dialog=>dialog.accept());
 await owner.locator('#orders article').filter({hasText:'1 ticket(s)'}).getByRole('button',{name:'Void unused test order'}).click();
 await contains(owner,'#summary','$25.00 simulated refunds');
 await guest.reload();await visible(guest,'#receipt');await contains(guest,'#receiptDetails','Voided / simulated refund');assert.equal(await guest.locator('#codes canvas').count(),0);
 console.log('QR image decoding and mock refund browser acceptance passed.');
 // Sandbox UI and real local ledger: use synthetic provider response only in the test harness.
 // The served provider endpoint remains disabled and no provider URL is contacted.
 await contains(owner,'#sandboxState','account setup required');
 const eventId=new URL(ticketUrl).searchParams.get('event');
 const [eventRow]=await http('/rest/v1/events?id=eq.'+eventId+'&select=owner_id',{method:'GET'});
 await http('/rest/v1/stripe_test_accounts',{body:{owner_id:eventRow.owner_id,account_id:'acct_BrowserSynthetic',enabled:true}});
 await owner.locator('#name').fill('Sandbox browser');await owner.locator('#price').fill('30.00');await owner.locator('#capacity').fill('2');await owner.locator('#add').click();await contains(owner,'#types','Sandbox browser');
 await guest.goto(salesLink);await visible(guest,'#catalog');assert.equal(await guest.locator('#sandboxBuy').isVisible(),false);
 const webhook=await fetch(base+'/functions/v1/stripe-test-webhook',{method:'POST',headers:{apikey:anon,'content-type':'application/json'},body:'{}'});assert.equal(webhook.status,503);
 const rpc=(name,body)=>http('/rest/v1/rpc/'+name,{body});
 const hash=x=>createHash('sha256').update(x).digest('hex');
 let reservationId,receiptCapability;
 await guest.route('**/functions/v1/ticketing',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  const d=route.request().postDataJSON();
  if(d.action==='guest.catalog'){
   const response=await route.fetch();const json=await response.json();
   return route.fulfill({response,json:{...json,sandbox_available:true}});
  }
  if(d.action==='guest.sandbox_checkout'){
   assert.equal(await rpc('platform_admit',{p_bucket:'stripe-test:global',p_limit:60}),true);
   receiptCapability=d.order_token;
   reservationId=await rpc('stripe_test_reserve',{p_store_hash:hash(d.token),p_token_hash:hash(d.order_token),p_type:d.type_id,p_quantity:d.quantity,p_expected_price:d.expected_price_cents});
   assert.ok(reservationId);
   assert.ok(await rpc('stripe_test_claim',{p_id:reservationId,p_hash:hash(d.order_token)}));
   assert.equal(await rpc('stripe_test_bind',{p_id:reservationId,p_session:'cs_test_BrowserSynthetic'}),true);
   return route.fulfill({status:201,contentType:'application/json',headers:{'Access-Control-Allow-Origin':origin},body:JSON.stringify({mode:'stripe_test',checkout_url:'https://checkout.stripe.com/c/pay/cs_test_BrowserSynthetic'})});
  }
  return route.continue();
 });
 await guest.reload();await visible(guest,'#catalog');
 await guest.locator('#category').selectOption({label:(await guest.locator('#category option').filter({hasText:'Sandbox browser'}).textContent())});
 await visible(guest,'#sandboxBuy');await guest.locator('#consent').check();await guest.locator('#sandboxBuy').click();
 await visible(guest,'#checkoutLink');assert.equal(await guest.locator('#checkoutLink').getAttribute('href'),'https://checkout.stripe.com/c/pay/cs_test_BrowserSynthetic');
 assert.ok((await guest.locator('#sandboxLink').textContent()).endsWith('#s-'+receiptCapability));await noOverflow(guest);
 await guest.goto(origin+'/tickets/?checkout=return');await visible(guest,'#receipt');
 await contains(guest,'#receiptDetails','Awaiting verified payment');assert.equal(await guest.locator('#codes p').count(),0);
 assert.equal(await rpc('stripe_test_reconcile',{p_id:reservationId,p_event:'evt_BrowserSynthetic',p_account:'acct_BrowserSynthetic',p_session:'cs_test_BrowserSynthetic',p_total:3000,p_intent:'pi_BrowserSynthetic',p_outcome:'paid'}),'paid');
 await guest.locator('#refreshReceipt').click();await contains(guest,'#receiptDetails','Sandbox payment verified');assert.equal(await guest.locator('#codes p').count(),1);
 await owner.locator('#refresh').click();await contains(owner,'#sandboxTotals','$30.00 test payments');await contains(owner,'#summary','$75.00 simulated gross');await noOverflow(owner);
 console.log('Sandbox browser acceptance passed: simulated provider handoff, real capability receipt, pending return, atomic fulfillment and segregated organizer totals.');

 await foreign.goto(ticketUrl);await contains(foreign,'#status','Event not found');assert.equal(await foreign.locator('#workspace').isVisible(),false);
 console.log('Ticketing browser acceptance passed: category, test sales link, mock checkout, private receipt, revenue, one-time check-in, isolation.');
 // Extend foreign account checks to every organizer workspace.
 await foreign.goto(editUrl);await contains(foreign,'#notice','Event not found');assert.equal(await foreign.locator('#workspace').isVisible(),false);
 await foreign.goto(noticeUrl);await contains(foreign,'#status','Event not found');assert.equal(await foreign.locator('#workspace').isVisible(),false);
 // Private request intake must not reveal other organizer requests or delete data.
 await owner.goto(origin+'/app/');await visible(owner,'#dashboard');await owner.locator('#privacyToggle').click();
 const deletion=owner.locator('#privacyRows article').filter({hasText:'Account deletion review'});
 await deletion.getByRole('button',{name:'Request deletion review'}).waitFor();
 owner.once('dialog',dialog=>dialog.accept());
 await deletion.getByRole('button',{name:'Request deletion review'}).click();
 await contains(owner,'#privacyRows article','Request recorded');
 await foreign.goto(origin+'/app/');await visible(foreign,'#dashboard');await foreign.locator('#privacyToggle').click();
 const foreignDeletion=foreign.locator('#privacyRows article').filter({hasText:'Account deletion review'});
 await foreignDeletion.getByText('No request submitted').waitFor();
 assert.equal(await foreign.locator('#privacyRows article').filter({hasText:'Request recorded'}).count(),0);
 await deletion.getByRole('button',{name:'Cancel request'}).click();
 await contains(owner,'#privacyRows article','Request cancelled');
 await visible(owner,'#events article');
 assert.equal(await owner.locator('#events article').count(),1);
 console.log('Privacy request intake, foreign isolation, cancellation and event preservation passed.');
 // Same-browser sign-out must clear owner content across already-open tabs.
 const tabSpecs=[[editUrl,'#workspace'],[inviteUrl,'#studio'],[noticeUrl,'#workspace'],[ticketUrl,'#workspace']];
 const openTabs=[];
 for(const [url,selector] of tabSpecs){const page=await context.newPage();page.setDefaultTimeout(20000);await page.goto(url);await visible(page,selector);openTabs.push([page,selector])}
 await owner.goto(origin+'/app/');await visible(owner,'#dashboard');await owner.locator('#billingToggle').click();await contains(owner,'#billingDetails','Free RSVP — beta');await owner.locator('#logout').click();await visible(owner,'#auth');
 assert.equal(await owner.locator('#billingDetails').textContent(),'');assert.equal(await owner.locator('#billingPanel').isVisible(),false);
 for(const [page,selector] of openTabs){await page.locator(selector).waitFor({state:'hidden'});await page.close()}
 assert.equal(await owner.locator('#events article').count(),0);
 // Test the real local Auth recovery link, without sending mail to any real address.
 const c=await createUser('browser-recovery');
 const recoveryContext=await browser.newContext();
 const recovery=await recoveryContext.newPage();recovery.setDefaultTimeout(20000);
 const linkData=await http('/auth/v1/admin/generate_link?redirect_to='+encodeURIComponent(origin+'/app/'),{body:{type:'recovery',email:c.email}});
 const link=new URL(linkData.action_link);
 assert.ok(['localhost','127.0.0.1'].includes(link.hostname)&&link.port==='54321'&&link.protocol==='http:'&&link.pathname==='/auth/v1/verify','Expected local Auth recovery URL');
 await recovery.goto(link.href);
 await visible(recovery,'#recoveryForm');assert.equal(await recovery.locator('#dashboard').isVisible(),false);
 await recovery.reload();await visible(recovery,'#recoveryForm');assert.equal(await recovery.locator('#dashboard').isVisible(),false);
 const nextPassword=randomUUID()+'!Aa9';
 await recovery.locator('#recoveryPassword').fill(nextPassword);await recovery.locator('#recoverySave').click();
 await contains(recovery,'#authMsg','Password updated. Sign in again.');await visible(recovery,'#authForm');
 assert.equal(await recovery.locator('#dashboard').isVisible(),false);
 const oldLogin=await fetch(base+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:anon,'Content-Type':'application/json'},body:JSON.stringify({email:c.email,password:c.password})});
 assert.equal(oldLogin.ok,false,'Old password remains valid');
 await signIn(recovery,{email:c.email,password:nextPassword});
 await recoveryContext.close();
 console.log('Recovery flow, old-password rejection, new-password login and cross-tab logout passed.');

 console.log('Browser acceptance passed: real login, event creation/publication, 5 template previews, RSVP, dual-channel consent, mock reminders, opt-out, two-account isolation, desktop/mobile widths.');
}finally{await browser.close()}
