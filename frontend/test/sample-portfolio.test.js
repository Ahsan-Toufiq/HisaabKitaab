import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocate,
  currentMonth,
  makeReport,
  seed,
} from '../src/demo/portfolio.ts';
test('fixture bills reconcile in paisa; previous balances flow into the next month', () => {
  const demo = seed(),
    report = makeReport(demo);
  assert.equal(report.units.length, 12);
  for (const bill of demo.bills) {
    assert.equal(
      bill.meters.reduce((sum, m) => sum + m.share, 0),
      bill.amount,
    );
    for (const meter of bill.meters) {
      assert.equal(
        demo.entries.find(
          (e) =>
            e.unit === meter.unit &&
            e.kind === 'utility' &&
            e.month === bill.month,
        ).amount,
        meter.share,
      );
    }
  }
  for (const lease of report.leases) {
    let carried = 0;
    for (const row of report.rows.filter((r) => r.lease === lease.id)) {
      assert.equal(row.opening, carried);
      assert.equal(row.balance, row.opening + row.charges - row.paid);
      carried = row.balance;
    }
  }
});
test('receipt changes the open statement without rewriting the previous month', () => {
  const demo = seed(),
    unit = 'garden-0',
    before = makeReport(demo).rows.filter((r) => r.lease === unit);
  demo.entries.push({
    id: 'test',
    unit,
    month: currentMonth,
    title: 'Cash',
    kind: 'payment',
    amount: 500000,
    date: currentMonth + '-18',
  });
  const after = makeReport(demo).rows.filter((r) => r.lease === unit);
  assert.deepEqual(after.slice(0, -1), before.slice(0, -1));
  assert.equal(after.at(-1).balance, 250000);
});
test('meter allocations preserve fractional remainders and reject zero total use', () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocate(100, [0, 4, 1]), [0, 80, 20]);
  assert.throws(() => allocate(100, [0, 0]));
});
