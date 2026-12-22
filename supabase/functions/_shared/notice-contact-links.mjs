// Trusted server helper only. No route or worker currently invokes issuance.
// Deliver only to the destination matching the persisted preference revision.
import {newToken,hashToken} from '../invitations/handler.mjs';
export async function issueContactLink({db,origin,invitationId,channel,purpose}){
 const u=new URL(origin);
 if(u.protocol!=='https:'||u.href!==u.origin+'/'||u.username||u.password)throw Error('Trusted HTTPS site origin required');
 if(!['email','sms'].includes(channel)||!['verify','unsubscribe'].includes(purpose)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(invitationId))throw Error('Invalid contact link request');
 const token=newToken();
 if(!await db.issue(invitationId,channel,purpose,await hashToken(token)))return null;
 return new URL('/preferences/#'+(purpose==='verify'?'v-':'u-')+token,u.origin).href;
}
