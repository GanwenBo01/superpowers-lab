import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  INITIAL_COUNT,
  MIN_COUNT,
  increment,
  decrement,
  reset,
  canDecrement,
} from '../src/counter.js';

test('初始计数为 0', () => {
  assert.equal(INITIAL_COUNT, 0);
});

test('increment 从 0 加 1 得到 1', () => {
  assert.equal(increment(0), 1);
});

test('increment 连续递增', () => {
  assert.equal(increment(increment(0)), 2);
});

test('decrement 从 1 减到 0', () => {
  assert.equal(decrement(1), 0);
});

test('decrement 在 0 时保持 0（不允许负数）', () => {
  assert.equal(decrement(0), MIN_COUNT);
  assert.equal(decrement(0), 0);
});

test('decrement 从较大值正常递减', () => {
  assert.equal(decrement(42), 41);
});

test('reset 总能回到初始计数', () => {
  assert.equal(reset(), INITIAL_COUNT);
});

test('canDecrement 仅在大于最小值时为 true', () => {
  assert.equal(canDecrement(0), false);
  assert.equal(canDecrement(1), true);
});
