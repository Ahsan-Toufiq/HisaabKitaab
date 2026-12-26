import test from 'node:test';
import assert from 'node:assert/strict';
import { filenameFor, settlement, utilityLines } from '../src/statement-details.js';

test('a month retains its own settlement date and provisional entries cannot receive a paid stamp', () => {
  const statement = {
    month: '2026-02', balance: 0, paid: 7000, supplierCredits: 3000,
    activity: [{kind: 'payment', amount: 7000, received_on: '2026-02-10'},
      {kind: 'supplier_credit', amount: 3000, received_on: '2026-02-08'}],
  };
  assert.deepEqual(settlement(statement,'2026-03-01'), {label:'Paid',date:'2026-02-10'});
  assert.equal(settlement({...statement, status:'draft'},'2026-03-01').label,'Pending entries');
  assert.equal(settlement({...statement,balance:-1},'2026-03-01').label,'Partially paid');
  assert.equal(settlement({...statement,balance:-1,paid:0,supplierCredits:0},'2026-03-01').label,'Closed without payment');
});

test('each printed meter share reconciles with the four-flat bill', () => {
  const targets = ['flat1','flat2','flat3','flat4'].map(unit => ({unit,weight:1}));
  const meters = [
    {id:'private',label:'Private',parent:null,split:'equal',opening:100000,closing:160000,targets:[targets[2]]},
    {id:'pump',label:'Pump',parent:null,split:'equal',opening:240000,closing:280000,targets},
  ];
  const rows = utilityLines({title:'Electricity',month:'2026-12',total:700000,share:490000,
    parts:[{label:'Both meters',method:'meter',amount:700000,meters}]},'flat3').flat();
  assert.ok(rows.some(line => line.includes('Your split 1 of 1 · PKR 4,200.00')));
  assert.ok(rows.some(line => line.includes('Your split 1 of 4 · PKR 700.00')));
  assert.ok(rows.includes('Your charge · PKR 4,900.00'));
  assert.equal(filenameFor({property:'Garden Court',label:'Flat 3',resident:'Mira'},'2026-12'),
    '2026-12_Garden Court_Flat 3_Mira.pdf');
});
