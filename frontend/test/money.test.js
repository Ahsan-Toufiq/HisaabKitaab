import test from 'node:test';
import assert from 'node:assert/strict';
import { money } from '../src/money.ts';

test('amounts use a minus only for negative balances', () => {
  for (const [input, expected] of [[3233, '32.33'], ['688474', '6,884.74'], [-3233, '-32.33'], [0, '0.00'], [-0, '0.00']]) {
    assert.equal(money(input), expected);
  }
});
