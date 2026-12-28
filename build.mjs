import {cpSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const site='db880620-f991-4da3-9482-3f63dc4c59d3';
if(process.env.SITE_ID!==site||process.env.CONTEXT!=='production')throw new Error('Only the intended commercial Netlify production context can build this candidate.');
const key=process.env.WTE_PUBLIC_SUPABASE_KEY;
if(!key||!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key))throw new Error('A publishable key for the commercial project is required.');
if(existsSync('dist'))throw new Error('Refuse to overwrite an existing output directory.');
cpSync('frontend','dist',{recursive:true,errorOnExist:true,force:false});
writeFileSync(join('dist','app','config.mjs'),'export default Object.freeze('+JSON.stringify({url:'https://yzdjttvgirtngrfycalj.supabase.co',publishableKey:key,allowedOrigin:'https://welcometoevent.com'})+');\n');
