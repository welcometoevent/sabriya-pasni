// Versioned platform product catalog. No provider identifiers, prices or paid access.
// Ticket purchases belong to a separate connected-merchant ledger.
const offers=Object.freeze([
 Object.freeze({id:'free_rsvp',scope:'account',interval:null,state:'beta',price_cents:0,currency:'usd'}),
 Object.freeze({id:'event_pass',scope:'event',interval:null,state:'planned',price_cents:null,currency:null}),
 Object.freeze({id:'organizer',scope:'account',interval:'month',state:'planned',price_cents:null,currency:null})
]);
export function betaBillingStatus(){
 // No account can acquire a paid plan until a reviewed, server-side ledger exists.
 // A caller cannot pick a plan, set a price or create a checkout from this response.
 return {catalog_version:1,active_plan:'free_rsvp',mode:'beta_only',
  checkout_enabled:false,subscription_enabled:false,paid_entitlement:false,
  offers:offers.map(offer=>({...offer}))};
}
