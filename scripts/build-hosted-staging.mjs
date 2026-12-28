// Configured staging package only; no deploy, login, production DB, or secrets.
// Owner must independently verify the project ref and production ref before invocation.
import {execFileSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildPreview} from './build-staging-preview.mjs';
import {stagingOrigin} from '../supabase/functions/_shared/staging-origin.mjs';
export function validateStagingConfig({stageRef,productionRef,publishableKey,origin,commit,approved}={}){
 if(approved!=='yes'||!stagingOrigin(origin)||!(/^[a-z0-9]{20}$/.test(stageRef||''))||!(/^[a-z0-9]{20}$/.test(productionRef||''))||stageRef===productionRef||!(/^[a-f0-9]{40}$/.test(commit||'')))throw Error('Explicit approval, verified distinct project refs, stage origin and commit required');
 // Only modern public key permitted for hosted staging. No JWT, secret or service key.
 if(!/^sb_publishable_[A-Za-z0-9_-]{16,200}$/.test(publishableKey||''))throw Error('A staging publishable key is required');
 return {url:'https://'+stageRef+'.supabase.co',publishableKey,allowedOrigin:origin};
}
export function stagingHeaders(config){
 const backend=new URL(config.url);
 return {
  'Content-Security-Policy':["default-src 'self'","script-src 'self' https://cdn.jsdelivr.net","style-src 'self' 'unsafe-inline' https://fonts.googleapis.com","font-src 'self' https://fonts.gstatic.com","img-src 'self' data: blob: "+backend.origin,"connect-src 'self' https://cdn.jsdelivr.net "+backend.origin+' wss://'+backend.host,"object-src 'none'","base-uri 'none'","frame-ancestors 'none'","form-action 'self'","worker-src 'self' blob:"].join('; '),
  'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(self), microphone=(), geolocation=()','Strict-Transport-Security':'max-age=31536000','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store'
 };
}
export async function buildHostedStaging(out,options){
 const config=validateStagingConfig(options);
 const files=await buildPreview(out);
 await writeFile(path.join(out,'app/config.mjs'),'// Public staging configuration only.\nexport default Object.freeze('+JSON.stringify(config)+');\n');
 const home=path.join(out,'index.html');
 let html=await readFile(home,'utf8');
 // Do not expose preview in search engines or impersonate production.
 html=html.replace('<head>','<head><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">').replaceAll('https://welcometoevent.com/',config.allowedOrigin+'/').replace('<body>','<body><div class="announcement">Staging rehearsal — test data only</div>');
 await writeFile(home,html);
 const headers=stagingHeaders(config);
 await writeFile(path.join(out,'_headers'),'/*\n'+Object.entries(headers).map(([k,v])=>'  '+k+': '+v).join('\n')+'\n');
 await writeFile(path.join(out,'robots.txt'),'User-agent: *\nDisallow: /\n');
 await writeFile(path.join(out,'PREVIEW.json'),JSON.stringify({mode:'configured-staging-only',commit:options.commit,origin:options.origin,project_ref:options.stageRef,files:[...files,'_headers','robots.txt'],notes:'Host must enforce headers and private access; no deployment was performed.'},null,2)+'\n');
 return files;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 if(!process.argv[2])throw Error('Specify a new output directory outside source');
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
 const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
 if(git('rev-parse','HEAD')!==process.env.WTE_RELEASE_SHA||git('status','--porcelain','--untracked-files=all'))throw Error('Use a clean checkout at the approved release SHA');
 await buildHostedStaging(process.argv[2],{stageRef:process.env.WTE_STAGE_PROJECT_REF,productionRef:process.env.WTE_PRODUCTION_PROJECT_REF,publishableKey:process.env.WTE_STAGE_PUBLISHABLE_KEY,origin:process.env.WTE_STAGE_ORIGIN,commit:process.env.WTE_RELEASE_SHA,approved:process.env.WTE_STAGE_APPROVED});
 console.log('Staging package prepared locally. No deployment performed.');
}
