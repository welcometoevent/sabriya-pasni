// These are UI safety helpers, not an authorization boundary. Supabase Auth
// and database RLS remain responsible for authenticating every request.
export const RECOVERY_KEY='wte-password-recovery-owner';
export const MIN_NEW_PASSWORD=12;
export const MAX_PASSWORD=128;
export function recoveryRedirect(origin){return new URL('/app/',origin).href}
export function recoveryIntent(href){
 const url=new URL(href);
 const fragment=new URLSearchParams(url.hash.slice(1));
 return fragment.get('type')==='recovery'||url.searchParams.get('type')==='recovery';
}
export function validNewPassword(password){return typeof password==='string'&&password.length>=MIN_NEW_PASSWORD&&password.length<=MAX_PASSWORD}
