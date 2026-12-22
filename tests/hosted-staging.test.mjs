import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {validateStagingConfig,buildHostedStaging,stagingHeaders} from '../scripts/build-hosted-staging.mjs';
const stageRef='a'.repeat(20), productionRef='b'.repeat(20), options={stageRef,productionRef,publishableKey:'sb_publishable_'+'c'.repeat(32),origin:'https://staging.welcometoevent.com',commit:'d'.repeat(40),approved:'yes'};
test('hosted package requires explicit isolation, exact origin, commit, and modern public key',()=>{
 for(const invalid of [{approved:'no'},{stageRef:productionRef},{productionRef:''},{origin:'https://welcometoevent.com'},{origin:'https://staging.welcometoevent.com.evil.test'},{publishableKey:'sb_secret_'+'c'.repeat(32)},{publishableKey:'a.b.c'},{commit:'main'},{stageRef:'../../x'}])assert.throws(()=>validateStagingConfig({...options,...invalid}));
 const c=validateStagingConfig(options);assert.equal(c.url,'https://'+stageRef+'.supabase.co');assert.equal(c.allowedOrigin,options.origin);
});
test('configured staging output has only public config, origin lock, and defensive hosting headers',async()=>{
 const tmp=await mkdtemp(path.join(os.tmpdir(),'wte-stage-'));try{
  const out=path.join(tmp,'out');await buildHostedStaging(out,options);
  const config=await readFile(path.join(out,'app/config.mjs'),'utf8');assert.ok(config.includes(options.publishableKey));assert.ok(config.includes(options.origin));assert.ok(!config.includes(productionRef));
  const runtime=await readFile(path.join(out,'app/runtime.mjs'),'utf8');assert.match(runtime,/location.origin!==config.allowedOrigin/);
  const manifest=JSON.parse(await readFile(path.join(out,'PREVIEW.json'),'utf8'));assert.equal(manifest.commit,options.commit);assert.equal(manifest.mode,'configured-staging-only');
  const headers=await readFile(path.join(out,'_headers'),'utf8');assert.match(headers,/frame-ancestors 'none'/);assert.match(headers,/X-Robots-Tag: noindex/);assert.ok(headers.includes(stageRef+'.supabase.co'));assert.ok(!headers.includes(productionRef));
  assert.ok((await readFile(path.join(out,'robots.txt'),'utf8')).includes('Disallow: /'));
  const top=await readdir(out);for(const f of ['CNAME','supabase','docs','.git','.env'])assert.ok(!top.includes(f));
  assert.match(await readFile(path.join(out,'index.html'),'utf8'),/Staging rehearsal/);
  assert.match(await readFile(path.join('app','config.mjs'),'utf8'),/url:'',publishableKey:''/);
 }finally{await rm(tmp,{recursive:true,force:true})}
});
