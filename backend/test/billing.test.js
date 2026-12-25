import test from 'node:test';
import assert from 'node:assert/strict';
import { allocate, calculateLedger, isOverdue, isScheduled } from '../src/billing.js';

test('shared allocations conserve every paisa and break equal remainders consistently', () => {
  const equal = [{ unit_id: 'b', weight: 1 }, { unit_id: 'a', weight: 1 }, { unit_id: 'c', weight: 1 }];
  assert.deepEqual(Object.fromEntries(allocate(100, equal)), { a: 34, b: 33, c: 33 });
  const weighted = [{ unit_id: 'a', weight: 6250 }, { unit_id: 'b', weight: 3750 }];
  const maximum = 9999999999;
  assert.equal([...allocate(maximum, weighted).values()].reduce((sum, amount) => sum + amount), maximum);
  assert.deepEqual(Object.fromEntries(allocate(0, weighted)), { a: 0, b: 0 });
});

test('monthly intervals cross year boundaries and include the configured last month', () => {
  const rule = { start_month: '2025-10-01', end_month: '2026-04-01', interval_months: 3 };
  for (const [period, expected] of [['2025-07', false], ['2025-10', true], ['2026-01', true],
    ['2026-02', false], ['2026-04', true], ['2026-07', false]]) assert.equal(isScheduled(rule, period), expected);
});

test('carry-forward recalculates across rent changes, arrears, credits and an ended lease', () => {
  const data = {
    lease: { start_month: '2026-01-01', end_month: '2026-02-01', unit_id: 'a' },
    terms: [{ effective_month: '2026-01-01', amount: '10000' }, { effective_month: '2026-02-01', amount: '20000' }],
    rules: [{ id: 'shared', start_month: '2026-01-01', kind: 'variable', interval_months: 1,
      title: 'Water', targets: [{ unit_id: 'a', weight: 1 }, { unit_id: 'b', weight: 1 }] }],
    entries: [{ rule_id: 'shared', month: '2026-02-01', amount: '2000' }],
    expenses: [{ title: 'Repair', month: '2026-02-01', amount: '500' }],
    movements: [{ month: '2026-01-01', kind: 'payment', amount: '15000' },
      { month: '2026-02-01', kind: 'adjustment', amount: '1500' },
      { month: '2026-03-01', kind: 'payment', amount: '20000' }],
  };
  const draft = calculateLedger(data, '2026-03');
  assert.equal(draft.current.status, 'draft');
  assert.equal(draft.current.earlierMissing, 1);
  data.entries.push({ rule_id: 'shared', month: '2026-01-01', amount: '1000' });
  const { current, history } = calculateLedger(data, '2026-03');
  assert.equal(history[2].balance, 4500);
  assert.equal(history[1].opening, 4500);
  assert.equal(history[1].balance, -15500);
  assert.equal(current.charges, 0);
  assert.equal(current.balance, 4500);
  assert.equal(current.status, 'credit');
});


test('an outstanding balance is overdue only after its configured due date', () => {
  assert.equal(isOverdue(-5000, '2025-02-28', '2025-03-01'), true);
  assert.equal(isOverdue(-5000, '2025-02-28', '2025-02-28'), false);
  assert.equal(isOverdue(-5000, '2025-02-28', '2025-02-27'), false);
  assert.equal(isOverdue(-5000, null, '2025-03-01'), false);
  assert.equal(isOverdue(0, '2025-02-28', '2025-03-01'), false);
  assert.equal(isOverdue(5000, '2025-02-28', '2025-03-01'), false);
});
