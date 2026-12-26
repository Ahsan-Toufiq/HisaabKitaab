import test from 'node:test';
import assert from 'node:assert/strict';
import {openingBalanceSources} from '../src/balance-trace.ts';
const month=(month,charges,paid,adjustments=0,supplierCredits=0)=>({month,charges,paid,adjustments,supplierCredits});

test('a payment can clear an old month while the running balance stays due',()=>{
  const months=[month('January',100,0),month('February',100,110),month('March',100,10)];
  assert.deepEqual(openingBalanceSources(months.reverse()),[{month:'February',amount:-80},{month:'March',amount:-100}]);
});

test('tracks remaining advance, supplier credits, refunds and signed corrections to their months',()=>{
  const months=[month('January',0,100),month('February',80,0,-10,25),month('March',-25,0)];
  assert.deepEqual(openingBalanceSources(months.reverse()),[{month:'January',amount:10},{month:'February',amount:25},{month:'March',amount:25}]);
  assert.deepEqual(openingBalanceSources([month('May',50,50)]),[]);
});
