import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {buildPreview} from '../scripts/build-staging-preview.mjs';
test('preview package contains only commercial frontend, with blank backend and dashboard link',async()=>{
 const temp=await mkdtemp(path.join(os.tmpdir(),'wte-preview-'));
 try{
  const out=path.join(temp,'preview');const files=await buildPreview(out);
  for(const route of ['app/index.html','invite/index.html','preferences/index.html','tickets/index.html','app/tickets/index.html'])assert.ok(files.includes(route));
  const config=await readFile(path.join(out,'app/config.mjs'),'utf8');assert.match(config,/url:'',publishableKey:''/);
  const home=await readFile(path.join(out,'index.html'),'utf8');assert.match(home,/href="\/app\/" class="button">Open organizer dashboard/);
  const top=await readdir(out);for(const name of ['CNAME','supabase','docs','.git','.env'])assert.ok(!top.includes(name));
  await assert.rejects(buildPreview(out));
 }finally{await rm(temp,{recursive:true,force:true})}
});
