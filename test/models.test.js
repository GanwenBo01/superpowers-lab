import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  REPAIR_CATEGORIES,
  generateId,
  calculatePartsSubtotal,
  calculateTotal,
  createRecord,
  validateRecord,
  sortRecords,
  filterRecords,
  computeStats,
  mergeForEdit,
} from '../src/models.js';

test('维修类型枚举包含常用项', () => {
  assert.ok(REPAIR_CATEGORIES.includes('保养'));
  assert.ok(REPAIR_CATEGORIES.includes('维修'));
});

test('generateId 生成非空且不重复的 id', () => {
  const a = generateId();
  const b = generateId();
  assert.ok(typeof a === 'string' && a.length > 0);
  assert.notEqual(a, b);
});

test('calculatePartsSubtotal 累加 数量 × 单价', () => {
  const parts = [
    { name: '机油', quantity: 2, unitPrice: 60 },
    { name: '机滤', quantity: 1, unitPrice: 35 },
  ];
  assert.equal(calculatePartsSubtotal(parts), 155);
});

test('calculatePartsSubtotal 空配件返回 0', () => {
  assert.equal(calculatePartsSubtotal([]), 0);
  assert.equal(calculatePartsSubtotal(undefined), 0);
});

test('calculateTotal = 配件小计 + 工时费', () => {
  const parts = [{ name: '刹车片', quantity: 1, unitPrice: 200 }];
  assert.equal(calculateTotal(parts, 50), 250);
});

test('createRecord 自动补全 id / createdAt / total', () => {
  const record = createRecord({
    date: '2026-11-01',
    vehicle: '本田 CB400',
    mileage: 12000,
    category: '保养',
    description: '更换机油机滤',
    parts: [
      { name: '机油', quantity: 2, unitPrice: 60 },
      { name: '机滤', quantity: 1, unitPrice: 35 },
    ],
    laborFee: 30,
    remark: '5000 公里保养',
  });

  assert.ok(record.id);
  assert.ok(record.createdAt > 0);
  assert.equal(record.total, 185); // 155 + 30
  assert.equal(record.vehicle, '本田 CB400');
});

test('createRecord 缺省配件与工时费时 total 为 0', () => {
  const record = createRecord({
    date: '2026-11-02',
    vehicle: '雅马哈 R3',
    mileage: 3000,
    category: '检查',
    description: '车况检查',
  });
  assert.equal(record.total, 0);
  assert.deepEqual(record.parts, []);
});

test('validateRecord 必填字段缺失时返回错误', () => {
  const result = validateRecord({ vehicle: '', mileage: '' });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes('请填写维修日期'));
  assert.ok(result.errors.includes('请填写车型/车牌'));
  assert.ok(result.errors.includes('请填写里程'));
});

test('validateRecord 里程非数字时返回错误', () => {
  const result = validateRecord({
    date: '2026-11-01',
    vehicle: '车',
    mileage: 'abc',
  });
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes('里程必须为数字'));
});

test('validateRecord 合法记录返回 valid=true', () => {
  const result = validateRecord({
    date: '2026-11-01',
    vehicle: '本田 CB400',
    mileage: 12000,
  });
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test('sortRecords 默认按日期倒序', () => {
  const records = [
    { id: 'a', date: '2026-01-01' },
    { id: 'b', date: '2026-12-01' },
    { id: 'c', date: '2026-06-01' },
  ];
  const sorted = sortRecords(records);
  assert.deepEqual(sorted.map((r) => r.id), ['b', 'c', 'a']);
});

test('filterRecords 按关键词匹配车型与描述', () => {
  const records = [
    { id: 'a', vehicle: '本田 CB400', description: '换机油' },
    { id: 'b', vehicle: '雅马哈 R3', description: '换轮胎' },
  ];
  const byVehicle = filterRecords(records, { keyword: '本田' });
  assert.deepEqual(byVehicle.map((r) => r.id), ['a']);
  const byDesc = filterRecords(records, { keyword: '轮胎' });
  assert.deepEqual(byDesc.map((r) => r.id), ['b']);
});

test('filterRecords 按维修类型筛选', () => {
  const records = [
    { id: 'a', category: '保养' },
    { id: 'b', category: '维修' },
  ];
  const result = filterRecords(records, { category: '保养' });
  assert.deepEqual(result.map((r) => r.id), ['a']);
});

test('computeStats 汇总记录数、总费用与最新里程', () => {
  const records = [
    { id: 'a', date: '2026-01-01', mileage: 1000, total: 100 },
    { id: 'b', date: '2026-12-01', mileage: 5000, total: 250 },
  ];
  const stats = computeStats(records);
  assert.equal(stats.count, 2);
  assert.equal(stats.totalCost, 350);
  assert.equal(stats.latestMileage, 5000);
});

test('computeStats 空记录返回零值', () => {
  const stats = computeStats([]);
  assert.deepEqual(stats, { count: 0, totalCost: 0, latestMileage: 0 });
});

test('mergeForEdit 保留 id 与未在表单中出现的字段', () => {
  const existing = {
    id: 'rec-1',
    createdAt: 123,
    legacyNote: '历史备注',
    date: '2026-01-01',
    vehicle: '旧车',
    mileage: 1000,
  };
  const updated = mergeForEdit(existing, {
    date: '2026-02-01',
    vehicle: '新车',
    mileage: 2000,
    parts: [{ name: '机油', quantity: 1, unitPrice: 60 }],
    laborFee: 0,
  });
  assert.equal(updated.id, 'rec-1');
  assert.equal(updated.createdAt, 123);
  assert.equal(updated.legacyNote, '历史备注');
  assert.equal(updated.vehicle, '新车');
  assert.equal(updated.total, 60);
});
