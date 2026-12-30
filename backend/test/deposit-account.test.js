import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateLedger } from '../src/billing.js';
import { settlement } from '../src/statement-details.js';

const rent = {
  lease: { unit_id: 'a', start_month: '2026-01' },
  terms: [{ effective_month: '2026-01', amount: 38000 }],
  rules: [],
  entries: [],
  expenses: [],
  initial_deposit: 2000,
};
const payment = (month, amount) => ({ month, received_on: month + '-05', kind: 'payment', amount });
const event = (month, kind, amount) => ({ month, occurred_on: month + '-10', kind, amount });

test('deposit funds last, including later partial payments; new rent leaves held cash intact', () => {
  const movements = [payment('2026-01', 39990), payment('2026-02', 38010)];
  const {
    history: [mar, feb, jan],
  } = calculateLedger({ ...rent, movements }, '2026-03');
  assert.deepEqual([jan.balance, jan.deposit.held, jan.deposit.unfunded], [-10, 1990, 10]);
  assert.deepEqual([feb.balance, feb.deposit.held, feb.deposit.unfunded], [0, 2000, 0]);
  assert.equal(mar.balance, -38000);
  assert.equal(mar.deposit.held, 2000);
  assert.equal(
    mar.items.some((i) => i.kind === 'deposit'),
    false,
  );
});
test('waiver, cash return, held credit and repair deduction each change the balance once', () => {
  const deposits = [
    event('2026-01', 'waived', 500),
    event('2026-02', 'returned', 300),
    event('2026-02', 'applied', 400),
    event('2026-02', 'deducted', 200),
  ];
  const movements = [payment('2026-01', 39000)];
  const {
    current,
    history: [, jan],
  } = calculateLedger({ ...rent, movements, deposits }, '2026-02');
  assert.equal(jan.deposit.held, 1000);
  assert.equal(jan.balance, -500);
  assert.deepEqual([current.balance, current.deposit.held, current.deposit.unfunded], [-38100, 100, 500]);
});
test('dedicated receipts and historical bill payments cannot fund the same deposit twice', () => {
  const movements = [payment('2026-01', 40000)];
  const deposits = [event('2026-02', 'received', 2000)];
  const { current } = calculateLedger({ ...rent, movements, deposits }, '2026-02');
  assert.deepEqual([current.balance, current.deposit.held], [-36000, 2000]);
});
test('invoice due date is inclusive; partial seal uses latest payment date', () => {
  const s = { month: '2026-01', balance: -100, paid: 0, supplierCredits: 0, activity: [] };
  assert.equal(settlement(s, '2026-01-10', '2026-01-10').label, 'Amount due');
  assert.equal(settlement(s, '2026-01-11', '2026-01-10').label, 'Closed without payment');
  assert.deepEqual(
    settlement(
      {
        ...s,
        balance: -50001, paid: 80,
        activity: [payment('2026-01', 50), { ...payment('2026-01', 30), received_on: '2026-01-07' }],
      },
      '2026-01-20',
      '2026-01-10',
    ),
    { label: 'Partially paid', date: '2026-01-07' },
  );
});
