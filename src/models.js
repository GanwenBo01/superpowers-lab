// 摩托车维修记录 - 纯逻辑模型层（无 DOM 依赖，可在 Node 与浏览器中运行）

export const REPAIR_CATEGORIES = ['保养', '维修', '改装', '轮胎', '其他'];

export function generateId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'rec-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function toNumber(value, fallback = 0) {
  if (value === '' || value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** 规范化配件列表：过滤空行，数量/单价转数字 */
export function normalizeParts(parts) {
  if (!Array.isArray(parts)) return [];
  return parts
    .map((p) => ({
      name: String(p?.name ?? '').trim(),
      quantity: toNumber(p?.quantity, 0),
      unitPrice: toNumber(p?.unitPrice, 0),
    }))
    .filter((p) => p.name !== '' || p.quantity > 0 || p.unitPrice > 0);
}

/** 配件小计 = Σ(数量 × 单价) */
export function calculatePartsSubtotal(parts) {
  return normalizeParts(parts).reduce(
    (sum, p) => sum + toNumber(p.quantity) * toNumber(p.unitPrice),
    0
  );
}

/** 总费用 = 配件小计 + 工时费 */
export function calculateTotal(parts, laborFee) {
  return calculatePartsSubtotal(parts) + toNumber(laborFee);
}

/** 由表单输入创建一条完整记录（自动补 id / createdAt / total） */
export function createRecord(input = {}) {
  const parts = normalizeParts(input.parts);
  const laborFee = toNumber(input.laborFee);
  return {
    id: generateId(),
    createdAt: Date.now(),
    date: input.date ?? '',
    vehicle: String(input.vehicle ?? '').trim(),
    mileage: toNumber(input.mileage),
    category: input.category ?? '其他',
    description: String(input.description ?? '').trim(),
    parts,
    laborFee,
    total: calculatePartsSubtotal(parts) + laborFee,
    remark: String(input.remark ?? '').trim(),
  };
}

/** 校验表单输入，返回 { valid, errors } */
export function validateRecord(input = {}) {
  const errors = [];
  if (!input.date) errors.push('请填写维修日期');
  if (!String(input.vehicle ?? '').trim()) errors.push('请填写车型/车牌');
  if (input.mileage === '' || input.mileage === null || input.mileage === undefined) {
    errors.push('请填写里程');
  } else if (!Number.isFinite(Number(input.mileage))) {
    errors.push('里程必须为数字');
  } else if (Number(input.mileage) < 0) {
    errors.push('里程不能为负数');
  }
  // 配件数量校验：空行已被 normalizeParts 过滤，仅校验保留行
  normalizeParts(input.parts).forEach((p) => {
    if (p.quantity <= 0) {
      errors.push(`配件「${p.name || '未命名'}」数量必须大于 0`);
    }
  });
  return { valid: errors.length === 0, errors };
}

/** 排序：默认按日期倒序 */
export function sortRecords(records, field = 'date', dir = 'desc') {
  const copy = [...records];
  copy.sort((a, b) => {
    const av = a?.[field];
    const bv = b?.[field];
    if (av === bv) return (b?.createdAt ?? 0) - (a?.createdAt ?? 0);
    return av > bv ? 1 : -1;
  });
  if (dir === 'desc') copy.reverse();
  return copy;
}

/** 筛选：关键词（车型/描述/备注，空格分隔多词 AND）+ 维修类型 */
export function filterRecords(records, { keyword = '', category = '' } = {}) {
  const tokens = String(keyword).trim().toLowerCase().split(/\s+/).filter(Boolean);
  return records.filter((r) => {
    if (category && r.category !== category) return false;
    if (!tokens.length) return true;
    const haystack = `${r.vehicle ?? ''} ${r.description ?? ''} ${r.remark ?? ''}`.toLowerCase();
    return tokens.every((t) => haystack.includes(t));
  });
}

/** 统计汇总 */
export function computeStats(records) {
  if (!records.length) return { count: 0, totalCost: 0, latestMileage: 0 };
  const totalCost = records.reduce((s, r) => s + toNumber(r.total), 0);
  const latest = sortRecords(records, 'date', 'desc')[0];
  return {
    count: records.length,
    totalCost,
    latestMileage: toNumber(latest.mileage),
  };
}

/** 编辑合并：保留 id / createdAt 与未在表单出现的字段，并重新计算 total */
export function mergeForEdit(existing, patch) {
  const parts = patch.parts !== undefined ? normalizeParts(patch.parts) : existing.parts;
  const laborFee = patch.laborFee !== undefined ? toNumber(patch.laborFee) : toNumber(existing.laborFee);
  return {
    ...existing,
    ...patch,
    id: existing.id,
    createdAt: existing.createdAt,
    parts,
    laborFee,
    total: calculatePartsSubtotal(parts) + laborFee,
  };
}

/** 按车辆聚合维修记录，取每辆车的最新（最大）里程 */
export function getLatestMileageByVehicle(records) {
  const map = {};
  for (const r of records) {
    const vehicle = String(r?.vehicle ?? '').trim();
    if (!vehicle) continue;
    const mileage = Number(r?.mileage) || 0;
    if (map[vehicle] === undefined || mileage > map[vehicle]) {
      map[vehicle] = mileage;
    }
  }
  return map;
}

/** 提取记录中出现过的不重复车辆列表（供提醒关联下拉使用） */
export function listVehicles(records) {
  const seen = new Set();
  const list = [];
  for (const r of records) {
    const vehicle = String(r?.vehicle ?? '').trim();
    if (vehicle && !seen.has(vehicle)) {
      seen.add(vehicle);
      list.push(vehicle);
    }
  }
  return list;
}
