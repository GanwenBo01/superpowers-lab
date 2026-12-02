import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REMINDER_TYPES,
  CYCLE_TYPES,
  createReminder,
  validateReminder,
  getCurrentMileage,
  getReminderStatus,
  completeReminder,
  countOverdue,
} from '../src/reminders.js';

const NOW = Date.UTC(2024, 5, 1, 12); // 2024-06-01 noon UTC
const TODAY = '2024-06-01';
const ctx = { now: NOW, latestMileageMap: {} };

test('REMINDER_TYPES and CYCLE_TYPES are defined', () => {
  assert.deepEqual(REMINDER_TYPES, ['date', 'mileage', 'cycle']);
  assert.deepEqual(CYCLE_TYPES, ['mileage', 'date']);
});

test('createReminder auto-fills defaults', () => {
  const r = createReminder({ title: '换机油', type: 'date', dueDate: '2024-07-01' });
  assert.ok(r.id);
  assert.ok(r.createdAt);
  assert.equal(r.completedAt, null);
  assert.equal(r.notifiedAt, null);
  assert.equal(r.vehicle, '');
  assert.equal(r.lastDoneMileage, null);
  assert.equal(r.lastDoneDate, null);
});

test('validateReminder: title is required', () => {
  assert.equal(validateReminder({ type: 'date', dueDate: '2024-07-01' }).valid, false);
});

test('validateReminder: date type needs dueDate', () => {
  assert.equal(validateReminder({ title: 'x', type: 'date' }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'date', dueDate: '2024-07-01' }).valid, true);
});

test('validateReminder: mileage type needs numeric dueMileage', () => {
  assert.equal(validateReminder({ title: 'x', type: 'mileage', dueMileage: 'abc' }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'mileage', dueMileage: 5000, vehicle: '本田' }).valid, true);
});

test('validateReminder: mileage without vehicle requires currentMileage', () => {
  assert.equal(validateReminder({ title: 'x', type: 'mileage', dueMileage: 5000 }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'mileage', dueMileage: 5000, currentMileage: 3000 }).valid, true);
});

test('validateReminder: cycle type needs cycleType and cycleValue > 0', () => {
  assert.equal(validateReminder({ title: 'x', type: 'cycle' }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 0 }).valid, false);
  assert.equal(validateReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000 }).valid, true);
  assert.equal(validateReminder({ title: 'x', type: 'cycle', cycleType: 'date', cycleValue: 30 }).valid, true);
});

test('getCurrentMileage uses vehicle map when associated', () => {
  const r = createReminder({ title: 'x', type: 'mileage', dueMileage: 5000, vehicle: '本田' });
  assert.equal(getCurrentMileage(r, { 本田: 4000 }), 4000);
});

test('getCurrentMileage falls back to currentMileage field when no vehicle', () => {
  const r = createReminder({ title: 'x', type: 'mileage', dueMileage: 5000, currentMileage: 3000 });
  assert.equal(getCurrentMileage(r, {}), 3000);
});

test('getReminderStatus: completed returns completed', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2024-01-01', completedAt: NOW });
  assert.equal(getReminderStatus(r, ctx), 'completed');
});

test('getReminderStatus: date pending before due, overdue on/after due', () => {
  const pending = createReminder({ title: 'x', type: 'date', dueDate: '2024-07-01' });
  assert.equal(getReminderStatus(pending, ctx), 'pending');
  const due = createReminder({ title: 'x', type: 'date', dueDate: TODAY });
  assert.equal(getReminderStatus(due, ctx), 'overdue');
});

test('getReminderStatus: mileage pending below due, overdue at/above due', () => {
  const below = createReminder({ title: 'x', type: 'mileage', dueMileage: 5000, currentMileage: 3000 });
  assert.equal(getReminderStatus(below, ctx), 'pending');
  const at = createReminder({ title: 'x', type: 'mileage', dueMileage: 5000, currentMileage: 5000 });
  assert.equal(getReminderStatus(at, ctx), 'overdue');
});

test('getReminderStatus: cycle mileage threshold = lastDoneMileage + cycleValue', () => {
  const r = createReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000, currentMileage: 0, lastDoneMileage: 5000 });
  assert.equal(getReminderStatus(r, ctx), 'pending');
  const r2 = createReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000, currentMileage: 8000, lastDoneMileage: 5000 });
  assert.equal(getReminderStatus(r2, ctx), 'overdue');
});

test('getReminderStatus: cycle mileage uses 0 when lastDoneMileage null', () => {
  const r = createReminder({ title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000, currentMileage: 3000 });
  assert.equal(getReminderStatus(r, ctx), 'overdue');
});

test('getReminderStatus: cycle date threshold = lastDoneDate + cycleValue days', () => {
  const r = createReminder({ title: 'x', type: 'cycle', cycleType: 'date', cycleValue: 30, lastDoneDate: '2024-05-01' });
  assert.equal(getReminderStatus(r, ctx), 'overdue');
});

test('completeReminder: normal date sets completedAt immutably', () => {
  const r = createReminder({ title: 'x', type: 'date', dueDate: '2024-01-01' });
  const done = completeReminder(r, { now: NOW });
  assert.equal(r.completedAt, null);
  assert.equal(done.completedAt, NOW);
});

test('completeReminder: cycle mileage rolls over lastDoneMileage and resets notifiedAt', () => {
  const r = createReminder({
    title: 'x', type: 'cycle', cycleType: 'mileage', cycleValue: 3000,
    currentMileage: 8000, lastDoneMileage: 5000, notifiedAt: 100,
  });
  const done = completeReminder(r, { now: NOW, completedMileage: 8000 });
  assert.equal(done.lastDoneMileage, 8000);
  assert.equal(done.completedAt, null);
  assert.equal(done.notifiedAt, null);
  assert.equal(getReminderStatus(done, ctx), 'pending');
});

test('completeReminder: cycle date rolls over lastDoneDate to today', () => {
  const r = createReminder({ title: 'x', type: 'cycle', cycleType: 'date', cycleValue: 30, lastDoneDate: '2024-05-01' });
  const done = completeReminder(r, { now: NOW });
  assert.equal(done.lastDoneDate, TODAY);
  assert.equal(done.completedAt, null);
  assert.equal(getReminderStatus(done, ctx), 'pending');
});

test('countOverdue counts only overdue items', () => {
  const list = [
    createReminder({ title: 'a', type: 'date', dueDate: '2024-01-01' }),
    createReminder({ title: 'b', type: 'date', dueDate: '2024-12-01' }),
    createReminder({ title: 'c', type: 'date', dueDate: '2024-01-01', completedAt: NOW }),
  ];
  assert.equal(countOverdue(list, ctx), 1);
});
