import test from 'node:test';
import assert from 'node:assert/strict';
import {recoveryRedirect,recoveryIntent,validNewPassword} from '../app/auth-safety.mjs';
test('recovery redirect is fixed to the same-origin organizer route without capabilities',()=>{
 assert.equal(recoveryRedirect('https://staging.example.invalid'),'https://staging.example.invalid/app/');
 assert.equal(recoveryRedirect('http://localhost:8000'),'http://localhost:8000/app/');
});
test('recovery intent parses exact parameters, not substring matches',()=>{
 assert.equal(recoveryIntent('https://example.invalid/app/#access_token=synthetic&type=recovery'),true);
 assert.equal(recoveryIntent('https://example.invalid/app/?type=recovery'),true);
 for(const href of ['https://example.invalid/app/#type=notrecovery','https://example.invalid/app/#foo=type%3Drecovery','https://example.invalid/app/#type=signup','https://example.invalid/app/'])assert.equal(recoveryIntent(href),false);
});
test('new password policy enforces length without changing existing login passwords',()=>{
 assert.equal(validNewPassword('a'.repeat(11)),false);
 assert.equal(validNewPassword('a'.repeat(12)),true);
 assert.equal(validNewPassword('a'.repeat(128)),true);
 assert.equal(validNewPassword('a'.repeat(129)),false);
 assert.equal(validNewPassword(null),false);
});
