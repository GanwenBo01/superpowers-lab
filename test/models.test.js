import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REPAIR_CATEGORIES,
  generateId,
  createRecord,
  validateRecord,
  calculatePartsSubtotal,
  calculateTotal,
  sortRecords,
  filterRecords,
  computeStats,
  mergeForEdit,
  getLatestMileageByVehicle,
  listVehicles,
} from '../src/models.js';

test('generateId returns non-empty unique strings', () => {
  const a = generateId();
  const b = generateId();
  assert.ok(typeof a === 'string' && a.length > 0);
  assert.notEqual(a, b);
});

test('REPAIR_CATEGORIES is a non-empty array', () => {
  assert.ok(Array.isArray(REPAIR_CATEGORIES) && REPAIR_CATEGORIES.length > 0);
});

test('createRecord auto-fills id, createdAt and computes total', () => {
  const r = createRecord({
    date: '2024-01-01', vehicle: '本田', mileage: 1000, category: '保养',
    description: '换机油', parts: [{ name: '机油', qty: 1, price: 80 }], laborFee: 50, remark: '',
  });
  assert.ok(r.id);
  assert.ok(r.createdAt);
  assert.equal(r.total, 130);
});

test('createRecord with no parts yields total = laborFee and empty parts', () => {
  const r = createRecord({ date: '2024-01-01', vehicle: '雅马哈', mileage: 0, category: '检查', description: '', laborFee: 30 });
  assert.equal(r.total, 30);
  assert.deepEqual(r.parts, []);
});

test('validateRecord: missing required fields is invalid', () => {
  const v = validateRecord({});
  assert.equal(v.valid, false);
  assert.ok(v.errors.length >= 3);
});

test('validateRecord: negative mileage is blocked', () => {
  const v = validateRecord({ date: '2024-01-01', vehicle: 'x', mileage: -5, category: '保养', description: 'd' });
  assert.equal(v.valid, false);
  assert.ok(v.errors.includes('里程不能为负数'));
});

test('validateRecord: mileage 0 is valid', () => {
  const v = validateRecord({ date: '2024-01-01', vehicle: 'x', mileage: 0, category: '保养', description: 'd' });
  assert.equal(v.valid, true);
});

test('validateRecord: parts quantity <= 0 is blocked with part name', () => {
  const v = validateRecord({
    date: '2024-01-01', vehicle: 'x', mileage: 1, category: '保养', description: 'd',
    parts: [{ name: '火花塞', qty: 0, price: 10 }],
  });
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.includes('火花塞') && e.includes('数量必须大于 0')));
});

test('validateRecord: empty part rows are ignored', () => {
  const v = validateRecord({
    date: '2024-01-01', vehicle: 'x', mileage: 1, category: '保养', description: 'd',
    parts: [{ name: '', qty: '', price: '' }, { name: '机油', qty: 1, price: 80 }],
  });
  assert.equal(v.valid, true);
});

test('calculatePartsSubtotal sums qty * price; empty is 0', () => {
  assert.equal(calculatePartsSubtotal([{ qty: 2, price: 10 }, { qty: 1, price: 5 }]), 25);
  assert.equal(calculatePartsSubtotal([]), 0);
});

test('calculateTotal = parts subtotal + laborFee', () => {
  assert.equal(calculateTotal([{ qty: 2, price: 10 }], 5), 25);
});

test('sortRecords sorts by date descending', () => {
  const a = createRecord({ date: '2024-01-01', vehicle: 'v', mileage: 1, category: '保养', description: '' });
  const b = createRecord({ date: '2024-02-01', vehicle: 'v', mileage: 2, category: '保养', description: '' });
  assert.equal(sortRecords([a, b])[0].date, '2024-02-01');
});

test('filterRecords: category filter only matches that category', () => {
  const a = createRecord({ date: '2024-01-01', vehicle: 'v', mileage: 1, category: '保养', description: '换油' });
  const b = createRecord({ date: '2024-01-01', vehicle: 'v', mileage: 1, category: '维修', description: '补胎' });
  assert.equal(filterRecords([a, b], { category: '保养', keyword: '' }).length, 1);
});

test('filterRecords: multi-keyword AND across searchable fields', () => {
  const a = createRecord({
    date: '2024-01-01', vehicle: '本田', mileage: 1000, category: '保养', description: '换机油',
    parts: [{ name: '机油', qty: 1, price: 1 }],
  });
  const b = createRecord({
    date: '2024-01-01', vehicle: '雅马哈', mileage: 1000, category: '保养', description: '换链条',
    parts: [{ name: '链条', qty: 1, price: 1 }],
  });
  const res = filterRecords([a, b], { category: '', keyword: '本田 机油' });
  assert.equal(res.length, 1);
  assert.equal(res[0].vehicle, '本田');
});

test('computeStats returns count and totalCost', () => {
  const a = createRecord({ date: '2024-01-01', vehicle: 'v', mileage: 1, category: '保养', description: '', laborFee: 10 });
  const b = createRecord({ date: '2024-01-01', vehicle: 'v', mileage: 1, category: '保养', description: '', laborFee: 20 });
  const s = computeStats([a, b]);
  assert.equal(s.count, 2);
  assert.equal(s.totalCost, 30);
});

test('mergeForEdit preserves id/createdAt and recomputes total', () => {
  const a = createRecord({ date: '2024-01-01', vehicle: 'v', mileage: 1, category: '保养', description: '', laborFee: 10 });
  const merged = mergeForEdit(a, { description: 'changed', laborFee: 30 });
  assert.equal(merged.id, a.id);
  assert.equal(merged.createdAt, a.createdAt);
  assert.equal(merged.description, 'changed');
  assert.equal(merged.total, 30);
});

test('getLatestMileageByVehicle returns max mileage per vehicle', () => {
  const a = createRecord({ date: '2024-01-01', vehicle: '本田', mileage: 1000, category: '保养', description: '' });
  const b = createRecord({ date: '2024-02-01', vehicle: '本田', mileage: 5000, category: '保养', description: '' });
  const c = createRecord({ date: '2024-01-01', vehicle: '雅马哈', mileage: 2000, category: '保养', description: '' });
  assert.deepEqual(getLatestMileageByVehicle([a, b, c]), { 本田: 5000, 雅马哈: 2000 });
});

test('listVehicles returns deduped first-seen order', () => {
  const a = createRecord({ date: '2024-01-01', vehicle: '本田', mileage: 1, category: '保养', description: '' });
  const b = createRecord({ date: '2024-01-01', vehicle: '雅马哈', mileage: 1, category: '保养', description: '' });
  const c = createRecord({ date: '2024-01-01', vehicle: '本田', mileage: 1, category: '保养', description: '' });
  assert.deepEqual(listVehicles([a, b, c]), ['本田', '雅马哈']);
});
