// Core RSVP data-only recovery rehearsal. Never point at hosted data.
// Requires an empty, disposable Supabase local database with migrations applied.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export function validateRestoreTarget(env={}){
 const u=new URL(env.WTE_LOCAL_DB_URL||'about:blank');
 if(env.WTE_LOCAL_ACCEPTANCE!=='1'||!['postgres:','postgresql:'].includes(u.protocol)||
    !['localhost','127.0.0.1'].includes(u.hostname)||u.port!=='54322'||u.pathname!=='/postgres'||
    u.username!=='postgres'||u.search||u.hash)throw Error('Restore rehearsal requires the explicit disposable local Supabase database');
 return u.href;
}

export function rehearseRestore(env=process.env){
 const db=validateRestoreTarget(env);
 const tmp=mkdtempSync(join(tmpdir(),'wte-restore-'));
 const dump=join(tmp,'synthetic-rsvp.sql');
 const psql=(...args)=>execFileSync('psql',['-X','--dbname',db,'--set','ON_ERROR_STOP=1',...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const query=sql=>psql('-At','-c',sql);
 const ids={owner:'99999999-9999-4999-8999-999999999991',event:'99999999-9999-4999-8999-999999999992',invite:'99999999-9999-4999-8999-999999999993'};
 const digest=()=>query("select md5(jsonb_build_array((select jsonb_agg(to_jsonb(e) order by id) from public.events e),(select jsonb_agg(to_jsonb(i) order by id) from public.invitations i),(select jsonb_agg(to_jsonb(r) order by id) from public.event_rsvps r))::text)");
 const counts=()=>query("select concat_ws(',',(select count(*) from auth.users),(select count(*) from public.events),(select count(*) from public.invitations),(select count(*) from public.event_rsvps))");
 try{
  if(counts()!=='0,0,0,0')throw Error('Refusing restore rehearsal: database is not empty');
  query(`begin;
   insert into auth.users(id,email) values ('${ids.owner}','recovery-test@example.invalid');
   insert into public.events(id,owner_id,slug,title,starts_at,status) values ('${ids.event}','${ids.owner}','synthetic-recovery-event','Synthetic restore only',now()+interval '1 day','published');
   insert into public.invitations(id,event_id,household_name,token_hash,max_guests,expires_at) values ('${ids.invite}','${ids.event}','Fictional household',repeat('9',64),2,now()+interval '2 days');
   insert into public.event_rsvps(event_id,invitation_id,guest_name,attending,guest_count) values ('${ids.event}','${ids.invite}','Fictional guest',true,2);
   commit;`);
  if(counts()!=='1,1,1,1')throw Error('Synthetic seed not isolated');
  const before=digest();
  execFileSync('pg_dump',['--dbname',db,'--data-only','--no-owner','--no-privileges','--table=public.events','--table=public.invitations','--table=public.event_rsvps','--file',dump],{stdio:['ignore','ignore','pipe']});
  if(statSync(dump).size===0)throw Error('Empty synthetic backup');
  const start=Date.now();
  // Delete only the exact synthetic event. Its child rows cascade.
  query(`delete from public.events where id='${ids.event}' and owner_id='${ids.owner}';`);
  if(counts()!=='1,0,0,0')throw Error('Simulated data loss not isolated');
  psql('--single-transaction','--file',dump);
  if(counts()!=='1,1,1,1'||digest()!==before)throw Error('Restored data differs from synthetic backup');
  const elapsed=Date.now()-start;
  psql('--file','tests/sprint9a_database_acceptance.sql');
  query(`begin; delete from public.events where id='${ids.event}' and owner_id='${ids.owner}'; delete from auth.users where id='${ids.owner}' and email='recovery-test@example.invalid'; commit;`);
  if(counts()!=='0,0,0,0')throw Error('Synthetic cleanup incomplete');
  console.log('Synthetic core RSVP data backup and restore passed; checksums match; access regression passed; restore elapsed '+elapsed+' ms.');
 }finally{rmSync(tmp,{recursive:true,force:true})}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{rehearseRestore()}catch(error){
  // Never print database URLs, credentials, dump contents or command arguments.
  console.error('Local restore rehearsal failed; discard the disposable DB. '+(error.code||error.status||'Check fixture, local tool versions and isolation.'));
  process.exitCode=1;
 }
}
