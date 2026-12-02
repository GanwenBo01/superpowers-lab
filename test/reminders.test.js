import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REMINDER_TYPES, CYCLE_TYPES, createReminder, validateReminder,
  getCurrentMileage, getReminderStatus, completeReminder, countOverdue,
} from '../src/reminders.js';

const NOW = Date.UTC(2024, 5, 1, 12);
const ctx = { now: NOW, latestMileageMap: {} };
test('types defined', () => {
  assert.deepEqual(REMINDER_TYPES, ['date', 'mileage', 'cycle']);
  assert.deepEqual(CYCLE_TYPES, ['mileage', 'date']);
});
test('createReminder defaults', () => {
  const r = createReminder({ title: '换机油', type: 'date', dueDate: '2024-07-01' });
  assert.ok(r.id); assert.ok(r.createdAt); assert.equal(r.completedAt, null);
  assert.equal(r.vehicle, ''); assert.equal(r.lastDoneMileage, null);
});
test('validateReminder title required', () => { assert.equal(validateReminder({ type: 'date', dueDate: 'd' }).valid, false); });
test('validateReminder date needs dueDate', () => {
  assert.equal(validateReminder({ title: 'x', type: 'date' }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'date', dueDate: '2024-07-01' }).valid, true);
});
test('validateReminder mileage needs numeric dueMileage', () => {
  assert.equal(validateReminder({ title: 'x', type: 'mileage', dueMileage: 'abc' }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'mileage', dueMileage: 5000, vehicle: '本田' }).valid, true);
});
test('validateReminder mileage no vehicle requires currentMileage', () => {
  assert.equal(validateReminder({ title: 'x', type: 'mileage', dueMileage: 5000 }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'mileage', dueMileage: 5000, currentMileage: 3000 }).valid, true);
});
test('validateReminder cycle needs cycleType + cycleValue>0', () => {
  assert.equal(validateReminder({ title: 'x', type: 'cycle' }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 0 }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000 }).valid, true);
  assert.equal(validateReminder({ title: 'x', type: 'cycle', cycleType: 'date', cycleValue: 30 }).valid, true);
});
test('getCurrentMileage uses vehicle map or falls back to field', () => {
  const a = createReminder({ title: 'x', type: 'mileage', dueMileage: 5000, vehicle: '本田' });
  assert.equal(getCurrentMileage(a, { 本田: 4000 }), 4000);
  const b = createReminder({ title: 'x', type: 'mileage', dueMileage: 5000, currentMileage: 3000 });
  assert.equal(getCurrentMileage(b, {}), 3000);
});
test('getReminderStatus completed returns completed', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2024-01-01', completedAt: NOW });
  assert.equal(getReminderStatus(r, ctx), 'completed');
});
test('getReminderStatus date pending/overdue', () => {
  assert.equal(getReminderStatus(createReminder({ title: 'x', type: 'date', dueDate: '2024-07-01' }), ctx), 'pending');
  assert.equal(getReminderStatus(createReminder({ title: 'x', type: 'date', dueDate: '2024-06-01' }), ctx), 'overdue');
});
test('getReminderStatus mileage pending/overdue', () => {
  assert.equal(getReminderStatus(createReminder({ title: 'x', type: 'mileage', dueMileage: 5000, currentMileage: 3000 }), ctx), 'pending');
  assert.equal(getReminderStatus(createReminder({ title: 'x', type: 'mileage', dueMileage: 5000, currentMileage: 5000 }), ctx), 'overdue');
});
test('getReminderStatus cycle mileage threshold = lastDoneMileage + cycleValue', () => {
  assert.equal(getReminderStatus(createReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000, currentMileage: 0, lastDoneMileage: 5000 }), ctx), 'pending');
  assert.equal(getReminderStatus(createReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000, currentMileage: 8000, lastDoneMileage: 5000 }), ctx), 'overdue');
});
test('getReminderStatus cycle mileage lastDoneMileage null => 0', () => {
  assert.equal(getReminderStatus(createReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000, currentMileage: 3000 }), ctx), 'overdue');
});
test('getReminderStatus cycle date', () => {
  assert.equal(getReminderStatus(createReminder({ title: 'x', type: 'cycle', cycleType: 'date', cycleValue: 30, lastDoneDate: '2024-05-01' }), ctx), 'overdue');
});
test('completeReminder normal date immutable sets completedAt', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: 'd' });
  const done = completeReminder(r, { now: NOW });
  assert.equal(r.completedAt, null); assert.equal(done.completedAt, NOW);
});
test('completeReminder cycle mileage rolls over lastDoneMileage', () => {
  const r = createReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000,
    currentMileage: 8000, lastDoneMileage: 5000, notifiedAt: 100 });
  const done = completeReminder(r, { now: NOW, completedMileage: 8000 });
  assert.equal(done.lastDoneMileage, 8000); assert.equal(done.completedAt, null); assert.equal(done.notifiedAt, null);
});
test('completeReminder cycle date rolls over to today', () => {
  const r = createReminder({ title: 'x', type: 'cycle', cycleType: 'date', cycleValue: 30, lastDoneDate: '2024-05-01' });
  const done = completeReminder(r, { now: NOW });
  assert.equal(done.lastDoneDate, '2024-06-01'); assert.equal(done.completedAt, null);
});
test('countOverdue counts only overdue', () => {
  const list = [
    createReminder({ title: 'a', type: 'date', dueDate: '2024-01-01' }),
    createReminder({ title: 'b', type: 'date', dueDate: '2024-12-01' }),
    createReminder({ title: 'c', type: 'date', dueDate: '2024-01-01', completedAt: NOW }),
  ];
  assert.equal(countOverdue(list, ctx), 1);
});
