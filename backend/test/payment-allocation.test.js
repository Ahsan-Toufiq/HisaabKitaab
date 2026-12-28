import test from 'node:test';
import assert from 'node:assert/strict';
import {applyReceiptHistory} from '../src/payment-allocation.js';

test('a later receipt settles the oldest debt while the previous statement stays closed',()=>{
  const january={month:'2026-01',charges:2500000,adjustments:0,supplierCredits:0,activity:[],balance:-2500000};
  const february={...january,month:'2026-02',activity:[{kind:'payment',received_on:'2026-02-15',amount:3000000}]};
  applyReceiptHistory([january,february]);
  assert.equal(january.balance,-2500000);
  assert.deepEqual(january.activity,[]);
  assert.deepEqual(february.activity[0].applications,[{month:'2026-01',amount:2500000},{month:'2026-02',amount:500000}]);
});
