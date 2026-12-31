import test from 'node:test';
import assert from 'node:assert/strict';
import {destination,returnPath} from '../src/routes.ts';
test('landings and restricted workspace pages follow the signed-in role',()=>{
 for(const role of ['platform','admin','manager','resident']){
  const user={role};assert.equal(destination(user,'/'),role==='platform'?'/admin':'/dashboard');
  assert.equal(destination(user,'/access'),role==='platform'?'/admin':role==='admin'?'/access':'/dashboard');
  assert.equal(destination(user,'/ledgers'),role==='platform'?'/admin':'/ledgers');
 }
});
test('sign-in returns only to known internal pages',()=>{
 assert.equal(returnPath('?next=%2Fproperties'),'/properties');
 for(const target of ['//other.example','https://other.example','/sign-in','/admin','/unknown','/../access']){
  assert.equal(returnPath('?next='+encodeURIComponent(target)),undefined);
 }
});
test('nested views and bookmarked statements survive sign-in with role checks',()=>{
 const manager={role:'manager',permissions:['ownerLedger']};
 assert.equal(destination(manager,'/ledgers/owner'),'/ledgers/owner');
 assert.equal(destination({...manager,permissions:[]},'/ledgers/owner'),'/ledgers');
 const resident={role:'resident',lease_id:'lease-1',permissions:[]};
 assert.equal(destination(resident,'/billing/rules'),'/dashboard');
 assert.equal(destination(manager,'/billing/rules.html'),'/billing/rules');
 const url='/ledgers?lease=lease-1&month=2026-12';
 assert.equal(returnPath('?'+new URLSearchParams({next:url})),url);
 assert.equal(destination(resident,url),url);
 assert.equal(destination({...resident,lease_id:'lease-2'},url),'/ledgers');
 assert.equal(destination(manager,'/ledgers?lease=%2Fother&month=2026-13'),'/ledgers');
});
test('signup request reviews stay in the platform portal after authentication',()=>{
 const path='/admin/requests';
 assert.equal(returnPath('?next=%2Fadmin%2Frequests'),path);
 assert.equal(destination({role:'platform'},path),path);
 for(const role of ['resident','manager','admin'])assert.equal(destination({role,permissions:[]},path),'/dashboard');
});
