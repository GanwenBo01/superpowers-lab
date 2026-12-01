import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  REMINDER_TYPES,
  CYCLE_TYPES,
  createReminder,
  validateReminder,
  getReminderStatus,
  completeReminder,
  countOverdue,
} from '../src/reminders.js';
import { getLatestMileageByVehicle } from '../src/models.js';

const NOW = new Date(2026, 11, 1).getTime(); // 2026-12-01 本地

/* ---------- 创建与校验 ---------- */
test('REMINDER_TYPES / CYCLE_TYPES 枚举齐全', () => {
  assert.deepEqual(REMINDER_TYPES, ['date', 'mileage', 'cycle']);
  assert.deepEqual(CYCLE_TYPES, ['mileage', 'date']);
});

test('createReminder 自动补全 id / createdAt / 初始状态字段', () => {
  const r = createReminder({
    title: '年检',
    type: 'date',
    dueDate: '2026-12-15',
  });
  assert.ok(r.id);
  assert.ok(r.createdAt > 0);
  assert.equal(r.completedAt, null);
  assert.equal(r.notifiedAt, null);
  assert.equal(r.title, '年检');
});

test('createReminder 默认 vehicle 为空字符串（不关联车辆）', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2026-12-15' });
  assert.equal(r.vehicle, '');
});

test('validateReminder 缺少标题时拦截', () => {
  const { valid, errors } = validateReminder({ type: 'date', dueDate: '2026-12-15' });
  assert.equal(valid, false);
  assert.ok(errors.includes('请填写提醒名称'));
});

test('validateReminder 缺少类型时拦截', () => {
  const { valid, errors } = validateReminder({ title: 'x' });
  assert.equal(valid, false);
  assert.ok(errors.includes('请选择提醒类型'));
});

test('validateReminder date 类型缺少 dueDate 时拦截', () => {
  const { valid, errors } = validateReminder({ title: 'x', type: 'date' });
  assert.equal(valid, false);
  assert.ok(errors.includes('请设置到期日期'));
});

test('validateReminder mileage 类型缺少 dueMileage 时拦截', () => {
  const { valid, errors } = validateReminder({ title: 'x', type: 'mileage' });
  assert.equal(valid, false);
  assert.ok(errors.includes('请设置目标里程'));
});

test('validateReminder mileage 不关联车辆且未填当前里程时拦截', () => {
  const { valid, errors } = validateReminder({
    title: 'x', type: 'mileage', dueMileage: 5000, vehicle: '',
  });
  assert.equal(valid, false);
  assert.ok(errors.includes('不关联车辆时请填写当前里程'));
});

test('validateReminder mileage 关联车辆时无需手动填当前里程', () => {
  const { valid } = validateReminder({
    title: 'x', type: 'mileage', dueMileage: 5000, vehicle: '本田 CB400',
  });
  assert.equal(valid, true);
});

test('validateReminder cycle 类型缺少周期参数时拦截', () => {
  const { valid, errors } = validateReminder({ title: 'x', type: 'cycle' });
  assert.equal(valid, false);
  assert.ok(errors.includes('请选择周期类型'));
  assert.ok(errors.includes('请设置周期数值'));
});

test('validateReminder cycle 周期数值必须大于 0', () => {
  const { valid, errors } = validateReminder({
    title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 0,
  });
  assert.equal(valid, false);
  assert.ok(errors.includes('周期数值必须大于 0'));
});

test('validateReminder 合法 cycle 返回 valid=true', () => {
  const { valid } = validateReminder({
    title: '常规保养', type: 'cycle', cycleType: 'mileage', cycleValue: 3000,
  });
  assert.equal(valid, true);
});

/* ---------- 状态派生（实时基于 now，不写死） ---------- */
test('已完成的提醒状态恒为 completed，即使已过期', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2020-01-01' });
  r.completedAt = NOW - 1000;
  assert.equal(getReminderStatus(r, { now: NOW }), 'completed');
});

test('date 类型：未到期 → pending', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2026-12-20' });
  assert.equal(getReminderStatus(r, { now: NOW }), 'pending');
});

test('date 类型：到期当天 → overdue', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2026-12-01' });
  assert.equal(getReminderStatus(r, { now: NOW }), 'overdue');
});

test('date 类型：已过期 → overdue', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2026-11-01' });
  assert.equal(getReminderStatus(r, { now: NOW }), 'overdue');
});

test('mileage 关联车辆：用车辆最新里程判断', () => {
  const r = createReminder({
    title: '保养', type: 'mileage', vehicle: '本田 CB400', dueMileage: 5000,
  });
  const map = { '本田 CB400': 4000 };
  assert.equal(getReminderStatus(r, { now: NOW, latestMileageMap: map }), 'pending');
  assert.equal(
    getReminderStatus(r, { now: NOW, latestMileageMap: { '本田 CB400': 5000 } }),
    'overdue'
  );
});

test('mileage 关联车辆但无记录时回退到 0，不会崩溃', () => {
  const r = createReminder({
    title: '保养', type: 'mileage', vehicle: '本田 CB400', dueMileage: 5000,
  });
  assert.equal(getReminderStatus(r, { now: NOW, latestMileageMap: {} }), 'pending');
});

test('mileage 不关联车辆：用 currentMileage 判断', () => {
  const r = createReminder({
    title: '保养', type: 'mileage', vehicle: '', dueMileage: 5000, currentMileage: 4000,
  });
  assert.equal(getReminderStatus(r, { now: NOW }), 'pending');
  r.currentMileage = 5000;
  assert.equal(getReminderStatus(r, { now: NOW }), 'overdue');
});

test('cycle mileage：基于上次完成里程 + 周期推算下次到期', () => {
  const r = createReminder({
    title: '常规保养', type: 'cycle', cycleType: 'mileage', cycleValue: 3000,
    vehicle: '本田 CB400',
  });
  r.lastDoneMileage = 3000;
  // 下次到期 = 3000 + 3000 = 6000
  assert.equal(
    getReminderStatus(r, { now: NOW, latestMileageMap: { '本田 CB400': 5000 } }),
    'pending'
  );
  assert.equal(
    getReminderStatus(r, { now: NOW, latestMileageMap: { '本田 CB400': 6000 } }),
    'overdue'
  );
});

test('cycle mileage：从未完成时 baseline 为 0', () => {
  const r = createReminder({
    title: '常规保养', type: 'cycle', cycleType: 'mileage', cycleValue: 3000,
    vehicle: '本田 CB400',
  });
  // lastDoneMileage = null → baseline 0 → 下次到期 3000
  assert.equal(
    getReminderStatus(r, { now: NOW, latestMileageMap: { '本田 CB400': 2999 } }),
    'pending'
  );
  assert.equal(
    getReminderStatus(r, { now: NOW, latestMileageMap: { '本田 CB400': 3000 } }),
    'overdue'
  );
});

test('cycle date：基于上次完成日期 + 周期天数推算下次到期', () => {
  const r = createReminder({
    title: '季度保养', type: 'cycle', cycleType: 'date', cycleValue: 90,
  });
  r.lastDoneDate = '2026-09-01'; // +90 天 ≈ 2026-11-30
  assert.equal(getReminderStatus(r, { now: NOW }), 'overdue'); // 2026-12-01 已过
});

test('cycle date：从未完成时用 createdAt 推算', () => {
  const r = createReminder({
    title: '季度保养', type: 'cycle', cycleType: 'date', cycleValue: 90,
  });
  r.createdAt = new Date(2026, 8, 1).getTime(); // 2026-09-01
  r.lastDoneDate = null;
  assert.equal(getReminderStatus(r, { now: NOW }), 'overdue');
});

test('cycle date：未到期 → pending', () => {
  const r = createReminder({
    title: '季度保养', type: 'cycle', cycleType: 'date', cycleValue: 90,
  });
  r.lastDoneDate = '2026-11-01'; // +90 ≈ 2027-01-30
  assert.equal(getReminderStatus(r, { now: NOW }), 'pending');
});

/* ---------- 完成 / 顺延 ---------- */
test('completeReminder 普通 date：标记完成，不顺延', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2026-12-20' });
  const done = completeReminder(r, { now: NOW });
  assert.equal(done.completedAt, NOW);
  assert.equal(getReminderStatus(done, { now: NOW }), 'completed');
});

test('completeReminder 普通 mileage：标记完成', () => {
  const r = createReminder({
    title: 'x', type: 'mileage', vehicle: '', dueMileage: 5000, currentMileage: 5000,
  });
  const done = completeReminder(r, { now: NOW });
  assert.equal(done.completedAt, NOW);
});

test('completeReminder cycle mileage：顺延到下一周期，重置为未完成', () => {
  const r = createReminder({
    title: '常规保养', type: 'cycle', cycleType: 'mileage', cycleValue: 3000,
    vehicle: '本田 CB400',
  });
  r.lastDoneMileage = 3000;
  const next = completeReminder(r, { now: NOW, completedMileage: 6000 });
  assert.equal(next.completedAt, null); // 顺延，不标记完成
  assert.equal(next.notifiedAt, null);  // 重置通知标记
  assert.equal(next.lastDoneMileage, 6000);
  // 下次到期 = 6000 + 3000 = 9000 → 当前 6000 仍 pending
  assert.equal(
    getReminderStatus(next, { now: NOW, latestMileageMap: { '本田 CB400': 6000 } }),
    'pending'
  );
});

test('completeReminder cycle date：顺延到下一周期', () => {
  const r = createReminder({
    title: '季度保养', type: 'cycle', cycleType: 'date', cycleValue: 90,
  });
  r.lastDoneDate = '2026-09-01';
  const next = completeReminder(r, { now: NOW });
  assert.equal(next.completedAt, null);
  assert.equal(next.lastDoneDate, '2026-12-01'); // 完成当天
});

test('completeReminder 不修改原对象（不可变）', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2026-12-20' });
  const done = completeReminder(r, { now: NOW });
  assert.equal(r.completedAt, null); // 原对象不变
  assert.equal(done.completedAt, NOW);
});

/* ---------- 到期统计 ---------- */
test('countOverdue 只统计未完成且到期的提醒', () => {
  const ctx = { now: NOW, latestMileageMap: {} };
  const reminders = [
    createReminder({ title: 'a', type: 'date', dueDate: '2026-11-01' }), // overdue
    createReminder({ title: 'b', type: 'date', dueDate: '2026-12-20' }), // pending
    createReminder({ title: 'c', type: 'date', dueDate: '2026-10-01' }), // overdue
  ];
  reminders[0].completedAt = NOW; // a 已完成 → 不计
  assert.equal(countOverdue(reminders, ctx), 1); // 仅 c
});

/* ---------- 车辆最新里程（来自维修记录） ---------- */
test('getLatestMileageByVehicle 按车辆取最大里程', () => {
  const records = [
    { vehicle: '本田 CB400', mileage: 1000 },
    { vehicle: '本田 CB400', mileage: 5000 },
    { vehicle: '雅马哈 R3', mileage: 3000 },
  ];
  const map = getLatestMileageByVehicle(records);
  assert.equal(map['本田 CB400'], 5000);
  assert.equal(map['雅马哈 R3'], 3000);
});

test('getLatestMileageByVehicle 空记录返回空对象', () => {
  assert.deepEqual(getLatestMileageByVehicle([]), {});
});
