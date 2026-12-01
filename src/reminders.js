// 摩托车维修提醒 - 纯逻辑模型层（无 DOM 依赖，Node 与浏览器共用）
import { generateId } from './models.js';

export const REMINDER_TYPES = ['date', 'mileage', 'cycle'];
export const CYCLE_TYPES = ['mileage', 'date'];

function toNumber(value, fallback = 0) {
  if (value === '' || value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** 本地时间戳 → YYYY-MM-DD（避免 UTC 时区偏移） */
function toDateStr(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** YYYY-MM-DD → 本地 Date（强制本地零点，避免被当作 UTC 解析） */
function parseDate(str) {
  const [y, m, d] = String(str).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** YYYY-MM-DD 加 n 天，返回 YYYY-MM-DD */
function addDaysStr(str, n) {
  const d = parseDate(str);
  d.setDate(d.getDate() + toNumber(n));
  return toDateStr(d.getTime());
}

/** 创建提醒（自动补 id / createdAt / 初始状态字段） */
export function createReminder(input = {}) {
  return {
    id: generateId(),
    createdAt: Date.now(),
    title: String(input.title ?? '').trim(),
    vehicle: String(input.vehicle ?? '').trim(),
    type: REMINDER_TYPES.includes(input.type) ? input.type : 'date',
    dueDate: input.dueDate ?? '',
    dueMileage: toNumber(input.dueMileage),
    currentMileage: toNumber(input.currentMileage),
    cycleType: CYCLE_TYPES.includes(input.cycleType) ? input.cycleType : '',
    cycleValue: toNumber(input.cycleValue),
    lastDoneMileage: input.lastDoneMileage ?? null,
    lastDoneDate: input.lastDoneDate ?? null,
    note: String(input.note ?? '').trim(),
    completedAt: null,
    notifiedAt: null,
  };
}

/** 校验提醒输入，返回 { valid, errors } */
export function validateReminder(input = {}) {
  const errors = [];
  if (!String(input.title ?? '').trim()) errors.push('请填写提醒名称');
  if (!REMINDER_TYPES.includes(input.type)) errors.push('请选择提醒类型');

  if (input.type === 'date') {
    if (!input.dueDate) errors.push('请设置到期日期');
  } else if (input.type === 'mileage') {
    if (input.dueMileage === '' || input.dueMileage === null || input.dueMileage === undefined
        || !Number.isFinite(Number(input.dueMileage))) {
      errors.push('请设置目标里程');
    }
    if (!String(input.vehicle ?? '').trim()) {
      if (input.currentMileage === '' || input.currentMileage === null
          || input.currentMileage === undefined
          || !Number.isFinite(Number(input.currentMileage))) {
        errors.push('不关联车辆时请填写当前里程');
      }
    }
  } else if (input.type === 'cycle') {
    if (!CYCLE_TYPES.includes(input.cycleType)) errors.push('请选择周期类型');
    if (input.cycleValue === '' || input.cycleValue === null || input.cycleValue === undefined) {
      errors.push('请设置周期数值');
    } else if (!Number.isFinite(Number(input.cycleValue)) || Number(input.cycleValue) <= 0) {
      errors.push('周期数值必须大于 0');
    }
  }
  return { valid: errors.length === 0, errors };
}

/** 取提醒对应的当前里程：关联车辆用记录最新里程，否则用手动填写值 */
export function getCurrentMileage(reminder, latestMileageMap = {}) {
  if (reminder.vehicle && latestMileageMap[reminder.vehicle] != null) {
    return toNumber(latestMileageMap[reminder.vehicle]);
  }
  return toNumber(reminder.currentMileage);
}

/** 实时派生状态：pending / overdue / completed（基于 now 计算，不写死） */
export function getReminderStatus(reminder, { now = Date.now(), latestMileageMap = {} } = {}) {
  if (reminder.completedAt != null) return 'completed';

  if (reminder.type === 'date') {
    return toDateStr(now) >= String(reminder.dueDate) ? 'overdue' : 'pending';
  }

  if (reminder.type === 'mileage') {
    return getCurrentMileage(reminder, latestMileageMap) >= toNumber(reminder.dueMileage)
      ? 'overdue'
      : 'pending';
  }

  if (reminder.type === 'cycle') {
    if (reminder.cycleType === 'mileage') {
      const baseline = toNumber(reminder.lastDoneMileage, 0);
      const nextDue = baseline + toNumber(reminder.cycleValue);
      return getCurrentMileage(reminder, latestMileageMap) >= nextDue ? 'overdue' : 'pending';
    }
    if (reminder.cycleType === 'date') {
      const baseline = reminder.lastDoneDate || toDateStr(reminder.createdAt);
      const nextDue = addDaysStr(baseline, toNumber(reminder.cycleValue));
      return toDateStr(now) >= nextDue ? 'overdue' : 'pending';
    }
  }
  return 'pending';
}

/** 完成提醒：普通类型标记完成；周期类型顺延到下一周期并重置为未完成（不可变） */
export function completeReminder(reminder, { now = Date.now(), completedMileage } = {}) {
  if (reminder.type === 'cycle' && reminder.cycleType === 'mileage') {
    return {
      ...reminder,
      lastDoneMileage: completedMileage != null ? toNumber(completedMileage) : reminder.lastDoneMileage,
      completedAt: null,
      notifiedAt: null,
    };
  }
  if (reminder.type === 'cycle' && reminder.cycleType === 'date') {
    return {
      ...reminder,
      lastDoneDate: toDateStr(now),
      completedAt: null,
      notifiedAt: null,
    };
  }
  return { ...reminder, completedAt: now };
}

/** 统计未完成且已到期的提醒数量 */
export function countOverdue(reminders, ctx = {}) {
  return reminders.filter((r) => getReminderStatus(r, ctx) === 'overdue').length;
}

/** 计算提醒的到期展示信息（供 UI 渲染） */
export function getDueInfo(reminder, { now = Date.now(), latestMileageMap = {} } = {}) {
  if (reminder.type === 'date') {
    return { label: reminder.dueDate, kind: 'date' };
  }
  if (reminder.type === 'mileage') {
    const cur = getCurrentMileage(reminder, latestMileageMap);
    return { label: `${cur.toLocaleString()} / ${toNumber(reminder.dueMileage).toLocaleString()} km`, kind: 'mileage' };
  }
  if (reminder.type === 'cycle') {
    if (reminder.cycleType === 'mileage') {
      const cur = getCurrentMileage(reminder, latestMileageMap);
      const next = toNumber(reminder.lastDoneMileage, 0) + toNumber(reminder.cycleValue);
      return { label: `${cur.toLocaleString()} / ${next.toLocaleString()} km（每 ${toNumber(reminder.cycleValue).toLocaleString()} km）`, kind: 'mileage' };
    }
    const baseline = reminder.lastDoneDate || toDateStr(reminder.createdAt);
    const next = addDaysStr(baseline, toNumber(reminder.cycleValue));
    return { label: `${next}（每 ${toNumber(reminder.cycleValue)} 天）`, kind: 'date' };
  }
  return { label: '-', kind: 'date' };
}
