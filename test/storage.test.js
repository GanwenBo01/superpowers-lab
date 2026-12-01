import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RecordsStorage } from '../src/storage.js';

function makeMemoryBackend() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

test('无数据时 load 返回空数组', () => {
  const storage = new RecordsStorage({ backend: makeMemoryBackend() });
  assert.deepEqual(storage.load(), []);
});

test('save 后 load 能取回相同记录', () => {
  const backend = makeMemoryBackend();
  const storage = new RecordsStorage({ backend });
  const records = [{ id: 'a', vehicle: '本田', total: 100 }];
  storage.save(records);
  assert.deepEqual(storage.load(), records);
});

test('同 key 的两个实例共享数据', () => {
  const backend = makeMemoryBackend();
  const a = new RecordsStorage({ backend, key: 'moto-records' });
  const b = new RecordsStorage({ backend, key: 'moto-records' });
  a.save([{ id: 'x' }]);
  assert.deepEqual(b.load(), [{ id: 'x' }]);
});

test('不同 key 相互隔离', () => {
  const backend = makeMemoryBackend();
  const a = new RecordsStorage({ backend, key: 'k1' });
  const b = new RecordsStorage({ backend, key: 'k2' });
  a.save([{ id: 'x' }]);
  assert.deepEqual(b.load(), []);
});

test('clear 清空数据', () => {
  const backend = makeMemoryBackend();
  const storage = new RecordsStorage({ backend });
  storage.save([{ id: 'x' }]);
  storage.clear();
  assert.deepEqual(storage.load(), []);
});

test('损坏的 JSON 数据回退为空数组', () => {
  const backend = makeMemoryBackend();
  backend.setItem('moto-records', '{not valid json');
  const storage = new RecordsStorage({ backend });
  assert.deepEqual(storage.load(), []);
});
