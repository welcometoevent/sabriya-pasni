// Build an inert static staging artifact, never deploy or include backend secrets.
import {mkdir,readFile,readdir,writeFile,copyFile,lstat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const allowedDirs=['app','invite','preferences','tickets'];
const allowedExt=new Set(['.html','.css','.mjs','.js','.svg','.png','.webp','.jpg','.jpeg','.woff2']);
export async function buildPreview(output){
 const out=path.resolve(output);
 if(out===root||root.startsWith(out+path.sep)||out.startsWith(root+path.sep))throw Error('Use a fresh output directory outside source');
 const config=await readFile(path.join(root,'app/config.mjs'),'utf8');
 if(!/Object\.freeze\(\{url:'',publishableKey:''\}\)/.test(config))throw Error('Preview requires blank source configuration');
 await mkdir(out,{recursive:false});
 const copied=[];
 async function copy(relative){
  const src=path.join(root,relative),info=await lstat(src);
  if(info.isSymbolicLink())throw Error('Symlinks forbidden: '+relative);
  if(info.isDirectory()){
   await mkdir(path.join(out,relative));
   for(const name of (await readdir(src)).sort())if(!name.startsWith('.'))await copy(path.join(relative,name));
  }else if(info.isFile()&&allowedExt.has(path.extname(relative))){
   await copyFile(src,path.join(out,relative));copied.push(relative);
  }
 }
 for(const dir of allowedDirs)await copy(dir);
 for(const name of ['index.html','og-home.svg','og-home.png']){
  try{await copy(name)}catch(e){if(name!=='og-home.png'||e.code!=='ENOENT')throw e}
 }
 await writeFile(path.join(out,'PREVIEW.json'),JSON.stringify({mode:'disabled-backend-preview',commit:process.env.GITHUB_SHA||null,files:copied},null,2)+'\n');
 return copied;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 if(!process.argv[2])throw Error('Provide a new output directory outside repository');
 console.log('Packaged '+(await buildPreview(process.argv[2])).length+' public frontend files; backend remains disabled.');
}
