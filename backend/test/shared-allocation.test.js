import test from 'node:test';
import assert from 'node:assert/strict';
import { splitBill } from '../src/shared-allocation.js';

const equal = (...units) => units.map((unit) => ({ unit, weight: 1 }));
const meter = (id, parent, used, targets) => ({ id, parent, label: id, opening: 40, closing: 40 + used, targets });
const measured = (meters) => ({ method: 'meter', label: 'Usage', amount: 9900, meters });
const run = (parts) => splitBill({ parts, total: parts.reduce((s, p) => s + p.amount, 0) });
test('nested meter residuals, independent meters and an equal standing charge conserve the supplier total', () => {
  const parts = [
    measured([
      meter('main', null, 100, equal('A', 'B')),
      meter('wing', 'main', 70, equal('B')),
      meter('flat', 'wing', 40, equal('A')),
      meter('annex', null, 10, equal('property')),
    ]),
    { method: 'equal', label: 'Fixed', amount: 101, targets: equal('A', 'B') },
  ];
  assert.deepEqual(
    run(parts).map((s) => [s.unit, s.amount]),
    [
      ['A', 4950],
      ['B', 4050],
      ['property', 900],
      ['A', 51],
      ['B', 50],
    ],
  );
});
test('rejects negative usage, invalid hierarchy, omitted recipients and unreconciled amounts', () => {
  for (const meters of [
    [meter('a', null, -1, [])],
    [meter('a', null, 2, []), meter('b', 'a', 4, [])],
    [meter('a', 'b', 2, [])],
    [meter('a', null, 2, [])],
    [meter('a', null, 0, [])],
  ])
    assert.throws(() => run([measured(meters)]));
  assert.throws(() => splitBill({ total: 99, parts: [{ amount: 100 }] }));
  assert.throws(() => run([{ method: 'percent', label: 'Fee', amount: 100, targets: equal('A', 'B') }]));
});
