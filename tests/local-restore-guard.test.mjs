import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRestoreTarget} from '../scripts/rehearse-local-restore.mjs';
const local='postgresql://postgres:fake@127.0.0.1:54322/postgres';
test('recovery rehearsal requires explicit opt-in and exact loopback database',()=>{
 assert.equal(validateRestoreTarget({WTE_LOCAL_ACCEPTANCE:'1',WTE_LOCAL_DB_URL:local}),local);
 for(const url of [
   '', 'https://localhost:54322/postgres','postgresql://postgres:fake@project.supabase.co:54322/postgres',
   'postgresql://postgres:fake@127.0.0.1:5432/postgres','postgresql://postgres:fake@127.0.0.1:54322/other',
   'postgresql://postgres:fake@127.0.0.1:54322/postgres?host=remote.example',
   'postgresql://other:fake@127.0.0.1:54322/postgres','postgresql://postgres:fake@127.0.0.1:54322/postgres#remote'
 ])assert.throws(()=>validateRestoreTarget({WTE_LOCAL_ACCEPTANCE:'1',WTE_LOCAL_DB_URL:url}));
 assert.throws(()=>validateRestoreTarget({WTE_LOCAL_DB_URL:local}));
});
