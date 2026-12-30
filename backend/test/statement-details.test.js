import test from 'node:test';
import assert from 'node:assert/strict';
import {splitBill} from '../src/shared-allocation.js';
import { filenameFor, settlement, meterBreakdown } from '../src/statement-details.js';

test('a month retains its own settlement date and provisional entries cannot receive a paid stamp', () => {
  const statement = {
    month: '2026-02', balance: 0, paid: 7000, supplierCredits: 3000,
    activity: [{kind: 'payment', amount: 7000, received_on: '2026-02-10'},
      {kind: 'supplier_credit', amount: 3000, received_on: '2026-02-08'}],
  };
  assert.deepEqual(settlement(statement,'2026-03-01'), {label:'Paid',date:'2026-02-10'});
  assert.equal(settlement({...statement, status:'draft'},'2026-03-01').label,'Pending entries');
  for (const shortfall of [1, 49999, 50000]) {
    assert.deepEqual(settlement({...statement,balance:-shortfall},'2026-03-01'),{label:'Paid',date:'2026-02-10'});
  }
  assert.equal(settlement({...statement,balance:-50001},'2026-03-01').label,'Partially paid');
  assert.equal(settlement({...statement,balance:-50000,status:'draft'},'2026-03-01').label,'Pending entries');
  assert.equal(settlement({...statement,balance:-1,paid:0,supplierCredits:0},'2026-03-01').label,'Closed without payment');
});

test('each printed meter share reconciles with the four-flat bill', () => {
  const targets = ['flat1','flat2','flat3','flat4'].map(unit => ({unit,weight:1}));
  const meters = [
    {id:'private',label:'Private',parent:null,split:'equal',opening:100000,closing:160000,targets:[targets[2]]},
    {id:'pump',label:'Pump',parent:null,split:'equal',opening:240000,closing:280000,targets},
  ];
  const breakdown = meterBreakdown({amount:700000,meters}, 'flat3');
  assert.equal(breakdown.usage,100);
  assert.equal(breakdown.rate,70);
  assert.deepEqual(breakdown.rows.map(r=>[r.fraction,r.share]),[['1 of 1',420000],['1 of 4',70000]]);
  assert.equal(filenameFor({property:'Garden Court',label:'Flat 3',resident:'Mira'},'2026-12'),
    '2026-12_Garden Court_Flat 3_Mira.pdf');
});

test('reference consumption determines the rate while only the shared pump enters tenant accounts',()=>{
  const targets=['A','B','C','D'].map(unit=>({unit,weight:1}));
  const part={method:'meter',amount:700000,label:'Electricity',meters:[
    {id:'private',parent:null,opening:0,closing:60000,calculationOnly:true,targets:[]},
    {id:'pump',parent:null,opening:0,closing:40000,split:'equal',targets}
  ]};
  assert.deepEqual(splitBill({parts:[part],total:part.amount}).map(s=>s.amount),[70000,70000,70000,70000]);
  const trace=meterBreakdown(part,'C');
  assert.equal(trace.rate,70);
  assert.deepEqual(trace.rows.map(r=>[r.cost,r.share]),[[420000,0],[280000,70000]]);
});

test('a supplier refund alone adjusts the invoice without marking a tenant payment', () => {
  const statement = {month:'2026-01',paid:0,balance:-100,supplierCredits:200,activity:[]};
  assert.deepEqual(settlement(statement,'2026-02-01'),{label:'Closed without payment',date:null});
  assert.deepEqual(settlement({...statement,balance:0},'2026-02-01'),{label:'Settled',date:null});
});
