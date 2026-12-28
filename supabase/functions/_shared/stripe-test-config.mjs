import {createStripeTestTransport} from './stripe-test.mjs';
import {createStripeTestLifecycle} from './stripe-test-lifecycle.mjs';
import {createStripeTestDb} from './stripe-test-db.mjs';
// Explicit opt-in. No defaults, no localhost provider URLs, no live mode.
export function configureStripeSandbox(env,admin,origins,fetcher){
 if(env('WTE_STRIPE_SANDBOX_ENABLED')!=='true')return null;
 const site=new URL(env('WTE_STRIPE_RETURN_ORIGIN')||'');
 if(site.protocol!=='https:'||site.origin!==site.href.slice(0,-1)||!origins.includes(site.origin)||site.username||site.password)throw Error('Invalid sandbox return origin');
 const secret=env('WTE_STRIPE_TEST_WEBHOOK_SECRET');
 const db=createStripeTestDb(admin);
 const transport=createStripeTestTransport({enabled:true,secretKey:env('WTE_STRIPE_TEST_SECRET_KEY'),successUrl:site.origin+'/tickets/?checkout=return',cancelUrl:site.origin+'/tickets/?checkout=cancel',fetcher});
 const lifecycle=createStripeTestLifecycle({enabled:true,db,transport,webhookSecret:secret});
 return Object.freeze({db,lifecycle});
}
