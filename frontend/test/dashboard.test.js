import test from 'node:test';
import assert from 'node:assert/strict';
import { annualTable, snapshot } from '../src/dashboard/report.ts';

test('closing totals use the period end and keep tenant credit separate from arrears', () => {
  const rows = [
    { month: '2026-01', balance: 10000, held: 0 },
    { month: '2026-02', balance: 3000, overdue: true, held: 900 },
    { month: '2026-02', balance: -1200, held: 100 },
  ];
  const { outstanding, credit, overdue, held } = snapshot(rows, '2026-02');
  assert.deepEqual([outstanding, credit, overdue, held], [3000, 1200, 3000, 1000]);
  assert.equal(snapshot([{ ...rows[1], held: null }], '2026-02').held, null);
});
test('annual columns reconcile supplier reimbursement, refunds and prior credit', () => {
  const row = {
    month: '2026-01',
    lease: 'l',
    rent: 100000,
    additional: 1500,
    refunds: 500,
    shared: 4000,
    supplierCredits: 2000,
    depositCharge: 10000,
    charges: 115000,
    opening: -1000,
    adjustments: 3000,
    net: 109000,
    paid: 110000,
    balance: -1000,
    payments: { Bank: 110000 },
    status: 'Paid',
    pending: [],
    held: 10000,
  };
  const report = annualTable(
    [row],
    new Map([['l', { resident: 'A', unit_id: 'u' }]]),
    new Map([['u', { property: 'P', label: '1', floor: 'First' }]]),
  );
  const values = Object.fromEntries(report.columns.map((k, i) => [k, report.rows[0][i]]));
  assert.equal(values.Subtotal, 1010);
  assert.equal(values['Net before payment'], 1090);
  assert.equal(values['Carried Forward'], -10);
  assert.equal(values['Payment mode'], 'Bank');
});
