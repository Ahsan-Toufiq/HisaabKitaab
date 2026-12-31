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
