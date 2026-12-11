'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {Account}=require('../desktop/app/account.cjs');
const base=path.resolve(__dirname,'../desktop/cache/account-tests');
test('Community edition remains allowed for an old local profile without hardware identity',()=>{
 const dir=path.join(base,'old-'+Date.now());fs.mkdirSync(dir,{recursive:true});
 fs.writeFileSync(path.join(dir,'profile.json'),JSON.stringify({id:'local-test-id',nickname:'Test',createdAt:'2000-01-01T00:00:00Z'}));
 const a=new Account(dir),s=a.state();assert.equal(s.membership.allowed,true);assert.equal(s.membership.expiresAt,null);assert.equal(s.binding,'none');assert.equal(s.enforcement,false);assert.equal(s.activationReady,false);assert.doesNotThrow(()=>a.assertAllowed());
});
test('Community profile nickname is persisted and validated',()=>{
 const dir=path.join(base,'new-'+Date.now()),a=new Account(dir),id=a.state().profile.id;
 assert.equal(a.update({nickname:'Local name'}).profile.nickname,'Local name');assert.equal(new Account(dir).state().profile.id,id);assert.throws(()=>a.update({nickname:''}));
});
