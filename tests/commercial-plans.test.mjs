import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('commercial preview identifies plans without offering live purchases or implying final pricing',async()=>{
 const home=await readFile(new URL('../index.html',import.meta.url),'utf8');
 const plans=home.match(/<section class="plans"[\s\S]*?<\/section>/)?.[0];
 assert.ok(plans);
 for(const plan of ['free','event','organization'])assert.match(plans,new RegExp('data-plan="'+plan+'"'));
 assert.match(plans,/Paid features, limits and prices are not final/);
 assert.match(plans,/No paid subscriptions, upgrades or charges/);
 assert.deepEqual([...plans.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),['/app/']);
 assert.doesNotMatch(plans,/<form|<script|checkout\.stripe|buy now|subscribe now/i);
});
