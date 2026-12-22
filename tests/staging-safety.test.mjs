import test from 'node:test';
import assert from 'node:assert/strict';
import {localConfig} from './local-integration.mjs';
const env={WTE_LOCAL_ACCEPTANCE:'1',WTE_LOCAL_ANON_KEY:'fake',WTE_LOCAL_SERVICE_KEY:'fake',WTE_NOTIFICATION_WORKER_SECRET:'x'.repeat(32)};
test('live acceptance refuses execution without disposable-local opt-in',()=>assert.throws(()=>localConfig({...env,WTE_LOCAL_ACCEPTANCE:''}),/disposable/));
test('local acceptance rejects hosted and malformed endpoints',()=>{for(const url of ['https://welcometoevent.com','https://abc.supabase.co','http://localhost:54321.evil.invalid','http://localhost:54321/other','http://localhost:54321?x=1','http://user@localhost:54321','http://localhost:8000'])assert.throws(()=>localConfig({...env,WTE_LOCAL_URL:url}));});
test('local acceptance requires all secrets and loopback port',()=>{assert.equal(localConfig(env).base,'http://127.0.0.1:54321');assert.equal(localConfig({...env,WTE_LOCAL_URL:'http://localhost:54321'}).base,'http://localhost:54321');assert.throws(()=>localConfig({...env,WTE_NOTIFICATION_WORKER_SECRET:'short'}));assert.throws(()=>localConfig({...env,WTE_LOCAL_SERVICE_KEY:''}));});
test('ops secret must be independent and sufficiently long',()=>{assert.throws(()=>localConfig({...env,WTE_OPS_SECRET:env.WTE_NOTIFICATION_WORKER_SECRET}));assert.throws(()=>localConfig({...env,WTE_OPS_SECRET:'short'}));assert.equal(localConfig({...env,WTE_OPS_SECRET:'o'.repeat(32)}).ops,'o'.repeat(32))});
