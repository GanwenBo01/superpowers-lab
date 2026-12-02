import { generateId } from './models.js';

export const REMINDER_TYPES = ['date', 'mileage', 'cycle'];
export const CYCLE_TYPES = ['mileage', 'date'];

function pad(n) {
  return String(n).padStart(2, '0');
}

export function toDateStr(d) {
  const date = d instanceof Date ? d : new Date(d);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDate(str) {
  const [y, m, d] = String(str).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDaysStr(str, days) {
  const base = parseDate(str);
  base.setDate(base.getDate() + Number(days));
  return toDateStr(base);
}

function toNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function numOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function createReminder(input) {
  return {
    id: generateId(),
    createdAt: Date.now(),
    title: String(input?.title ?? '').trim(),
    type: input?.type,
    dueDate: input?.dueDate ? String(input.dueDate).trim() : '',
    dueMileage: numOrNull(input?.dueMileage),
    cycleType: input?.cycleType || '',
    cycleValue: numOrNull(input?.cycleValue),
    vehicle: String(input?.vehicle ?? '').trim(),
    currentMileage: numOrNull(input?.currentMileage),
    remark: String(input?.remark ?? '').trim(),
    completedAt: input?.completedAt ?? null,
    notifiedAt: input?.notifiedAt ?? null,
    lastDoneMileage: input?.lastDoneMileage ?? null,
    lastDoneDate: input?.lastDoneDate ? String(input.lastDoneDate).trim() : null,
  };
}

export function validateReminder(input) {
  const errors = [];
  const title = String(input?.title ?? '').trim();
  if (!title) errors.push('请填写标题');
  const type = input?.type;
  if (!REMINDER_TYPES.includes(type)) errors.push('请选择提醒类型');

  if (type === 'date') {
    if (!String(input?.dueDate ?? '').trim()) errors.push('请选择到期日期');
  } else if (type === 'mileage') {
    const dm = numOrNull(input?.dueMileage);
    if (dm === null || dm <= 0) errors.push('请填写到期里程（大于 0）');
    const vehicle = String(input?.vehicle ?? '').trim();
    if (!vehicle) {
      if (numOrNull(input?.currentMileage) === null) errors.push('未关联车辆时需填写当前里程');
    }
  } else if (type === 'cycle') {
    if (!CYCLE_TYPES.includes(input?.cycleType)) errors.push('请选择周期类型');
    const cv = numOrNull(input?.cycleValue);
    if (cv === null || cv <= 0) errors.push('请填写周期值（大于 0）');
  }
  return { valid: errors.length === 0, errors };
}

export function getCurrentMileage(reminder, latestMileageMap) {
  const v = String(reminder?.vehicle ?? '').trim();
  if (v && latestMileageMap && latestMileageMap[v] != null) return latestMileageMap[v];
  return reminder?.currentMileage == null ? 0 : Number(reminder.currentMileage);
}

export function getReminderStatus(reminder, { now = Date.now(), latestMileageMap = {} } = {}) {
  if (reminder.completedAt) return 'completed';
  const today = toDateStr(now);

  if (reminder.type === 'date') {
    return today >= reminder.dueDate ? 'overdue' : 'pending';
  }
  if (reminder.type === 'mileage') {
    const cur = getCurrentMileage(reminder, latestMileageMap);
    return cur >= Number(reminder.dueMileage) ? 'overdue' : 'pending';
  }
  if (reminder.type === 'cycle') {
    if (reminder.cycleType === 'mileage') {
      const base = reminder.lastDoneMileage == null ? 0 : Number(reminder.lastDoneMileage);
      const threshold = base + Number(reminder.cycleValue);
      const cur = getCurrentMileage(reminder, latestMileageMap);
      return cur >= threshold ? 'overdue' : 'pending';
    }
    if (reminder.cycleType === 'date') {
      const base = reminder.lastDoneDate || toDateStr(reminder.createdAt);
      const threshold = addDaysStr(base, reminder.cycleValue);
      return today >= threshold ? 'overdue' : 'pending';
    }
  }
  return 'pending';
}

export function completeReminder(reminder, { now = Date.now(), completedMileage = null } = {}) {
  const r = { ...reminder };
  if (r.type === 'cycle') {
    if (r.cycleType === 'mileage') {
      r.lastDoneMileage = completedMileage == null ? getCurrentMileage(r, {}) : Number(completedMileage);
    } else if (r.cycleType === 'date') {
      r.lastDoneDate = toDateStr(now);
    }
    r.completedAt = null;
    r.notifiedAt = null;
  } else {
    r.completedAt = now;
  }
  return r;
}

export function countOverdue(reminders, ctx) {
  return reminders.filter((r) => getReminderStatus(r, ctx) === 'overdue').length;
}

export function getDueInfo(reminder, ctx) {
  const status = getReminderStatus(reminder, ctx);
  const map = ctx?.latestMileageMap || {};
  if (status === 'completed') return { status, label: '已完成' };
  if (reminder.type === 'date') {
    return { status, label: status === 'overdue' ? `已到期（${reminder.dueDate}）` : `到期日 ${reminder.dueDate}` };
  }
  if (reminder.type === 'mileage') {
    const cur = getCurrentMileage(reminder, map);
    return { status, label: `${cur} / ${reminder.dueMileage} km` };
  }
  if (reminder.type === 'cycle') {
    if (reminder.cycleType === 'mileage') {
      const base = reminder.lastDoneMileage == null ? 0 : Number(reminder.lastDoneMileage);
      const threshold = base + Number(reminder.cycleValue);
      const cur = getCurrentMileage(reminder, map);
      return { status, label: `${cur} / ${threshold} km（每 ${reminder.cycleValue} km）` };
    }
    const base = reminder.lastDoneDate || toDateStr(reminder.createdAt);
    const threshold = addDaysStr(base, reminder.cycleValue);
    return { status, label: `下次 ${threshold}（每 ${reminder.cycleValue} 天）` };
  }
  return { status, label: '' };
}
