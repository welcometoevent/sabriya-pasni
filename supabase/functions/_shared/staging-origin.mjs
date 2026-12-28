// Exact, explicitly reviewed rehearsal origins. Never use suffix/wildcard matching.
// This does not itself authorize dispatch, enable providers or establish site ownership.
const origins=new Set(['https://staging.welcometoevent.com','https://welcometoevent-staging.netlify.app']);
export function stagingOrigin(value){
 return typeof value==='string'&&origins.has(value)?value:null;
}
