import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RecordsStorage } from '../src/storage.js';

function makeMemory(initial = {}) {
  const store = { ...initial };
  return {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
}

test('load returns [] when empty', () => {
  const s = new RecordsStorage({ backend: makeMemory(), key: 'k' });
  assert.deepEqual(s.load(), []);
});

test('save then load round-trips data', () => {
  const mem = makeMemory();
  const s = new RecordsStorage({ backend: mem, key: 'k' });
  s.save([{ a: 1 }]);
  assert.deepEqual(s.load(), [{ a: 1 }]);
});

test('load returns [] on corrupt JSON', () => {
  const s = new RecordsStorage({ backend: makeMemory({ k: '{not json' }), key: 'k' });
  assert.deepEqual(s.load(), []);
});

test('clear removes persisted data', () => {
  const mem = makeMemory();
  const s = new RecordsStorage({ backend: mem, key: 'k' });
  s.save([1]);
  s.clear();
  assert.deepEqual(s.load(), []);
});

test('default key is moto-records', () => {
  const mem = makeMemory();
  const s = new RecordsStorage({ backend: mem });
  s.save(['x']);
  assert.equal(mem.getItem('moto-records'), JSON.stringify(['x']));
});
