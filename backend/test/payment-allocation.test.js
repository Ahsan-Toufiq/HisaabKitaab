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

test('imported opening balances and funded deposits retain their amounts without a new receipt', async ()=>{
  const {calculateLedger}=await import('../src/billing.js');
  const {current}=calculateLedger({lease:{start_month:'2020-09-01'},opening_balance:-1500,opening_deposit_held:25000,initial_deposit:25000,
    terms:[],rules:[],entries:[],expenses:[],movements:[]},'2020-09');
  assert.equal(current.opening,-1500);assert.equal(current.balance,-1500);
  assert.equal(current.deposit.held,25000);assert.equal(current.paid,0);assert.equal(current.charges,0);
});
