import {stagingOrigin} from './staging-origin.mjs';
import {createPlatformBillingTestTransport} from './platform-billing-test.mjs';
import {createPlatformBillingTestDb} from './platform-billing-test-db.mjs';
// Initial approved staging sandbox is deliberately pinned. A future production
// adapter must be reviewed independently; merely changing a key cannot enable it.
const stageBackend='https://yiyjbqvhsrbvtmswrwcu.supabase.co';
export function configurePlatformBillingTest(env,admin,fetcher){
 if(env('WTE_PLATFORM_BILLING_TEST_ENABLED')!=='true')return null;
 const origin=env('WTE_PLATFORM_BILLING_TEST_ORIGIN'),secret=env('WTE_PLATFORM_BILLING_TEST_WEBHOOK_SECRET');
 if(env('SUPABASE_URL')!==stageBackend||!stagingOrigin(origin)||typeof secret!=='string'||!/^whsec_[A-Za-z0-9_]{8,200}$/.test(secret)||secret===env('WTE_STRIPE_TEST_WEBHOOK_SECRET'))throw Error('Invalid separate test billing configuration');
 const portalConfiguration=env('WTE_PLATFORM_BILLING_TEST_PORTAL_CONFIG')||null;
 if(portalConfiguration&&!/^bpc_[A-Za-z0-9_]{1,150}$/.test(portalConfiguration))throw Error('Invalid test portal configuration');
 return Object.freeze({origin,webhookSecret:secret,portalConfiguration,db:createPlatformBillingTestDb(admin),
  transport:createPlatformBillingTestTransport({enabled:true,secretKey:env('WTE_PLATFORM_BILLING_TEST_SECRET_KEY'),origin,fetcher})});
}
