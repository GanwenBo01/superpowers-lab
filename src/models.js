export const REPAIR_CATEGORIES = ['保养', '维修', '改装', '检查', '其他'];

export function generateId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function toNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function normalizeParts(parts) {
  if (!Array.isArray(parts)) return [];
  return parts
    .filter((p) => {
      const hasName = String(p?.name ?? '').trim() !== '';
      const hasQty = Number(p?.qty) > 0;
      const hasPrice = Number(p?.price) > 0;
      return hasName || hasQty || hasPrice;
    })
    .map((p) => ({
      name: String(p?.name ?? '').trim(),
      qty: toNumber(p?.qty),
      price: toNumber(p?.price),
    }));
}

export function calculatePartsSubtotal(parts) {
  return normalizeParts(parts).reduce((sum, p) => sum + p.qty * p.price, 0);
}

export function calculateTotal(parts, laborFee) {
  return calculatePartsSubtotal(parts) + toNumber(laborFee);
}

export function validateRecord(input) {
  const errors = [];
  const date = String(input?.date ?? '').trim();
  const vehicle = String(input?.vehicle ?? '').trim();
  const mileageRaw = input?.mileage;
  const category = String(input?.category ?? '').trim();
  const description = String(input?.description ?? '').trim();

  if (!date) errors.push('请选择日期');
  if (!vehicle) errors.push('请填写车辆');
  if (mileageRaw === '' || mileageRaw === null || mileageRaw === undefined) {
    errors.push('请填写里程');
  } else {
    const m = Number(mileageRaw);
    if (!Number.isFinite(m)) errors.push('里程必须是数字');
    else if (m < 0) errors.push('里程不能为负数');
  }
  if (!category) errors.push('请选择分类');
  if (!description) errors.push('请填写描述');

  const parts = normalizeParts(input?.parts);
  for (const p of parts) {
    if (p.qty <= 0) errors.push(`配件「${p.name}」数量必须大于 0`);
  }
  return { valid: errors.length === 0, errors };
}

export function createRecord(input) {
  const parts = normalizeParts(input?.parts);
  return {
    id: generateId(),
    createdAt: Date.now(),
    date: String(input?.date ?? '').trim(),
    vehicle: String(input?.vehicle ?? '').trim(),
    mileage: toNumber(input?.mileage),
    category: String(input?.category ?? '').trim(),
    description: String(input?.description ?? '').trim(),
    parts,
    laborFee: toNumber(input?.laborFee),
    remark: String(input?.remark ?? '').trim(),
    total: calculateTotal(parts, input?.laborFee),
  };
}

export function mergeForEdit(original, patch) {
  const merged = { ...original, ...patch };
  merged.id = original.id;
  merged.createdAt = original.createdAt;
  merged.parts = normalizeParts(patch.parts !== undefined ? patch.parts : original.parts);
  merged.laborFee = toNumber(patch.laborFee !== undefined ? patch.laborFee : original.laborFee);
  merged.total = calculateTotal(merged.parts, merged.laborFee);
  return merged;
}

export function sortRecords(records) {
  return [...records].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

function recordSearchText(r) {
  const partsText = (r.parts || []).map((p) => p.name).join(' ');
  return [r.date, r.vehicle, String(r.mileage), r.category, r.description, r.remark, partsText]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function filterRecords(records, { category = '', keyword = '' } = {}) {
  const kws = String(keyword).trim().toLowerCase().split(/\s+/).filter(Boolean);
  return records.filter((r) => {
    if (category && r.category !== category) return false;
    if (kws.length === 0) return true;
    const text = recordSearchText(r);
    return kws.every((kw) => text.includes(kw));
  });
}

export function computeStats(records) {
  return {
    count: records.length,
    totalCost: records.reduce((sum, r) => sum + toNumber(r.total), 0),
  };
}

export function getLatestMileageByVehicle(records) {
  const map = {};
  for (const r of records) {
    const v = String(r.vehicle ?? '').trim();
    if (!v) continue;
    const m = toNumber(r.mileage);
    if (map[v] === undefined || m > map[v]) map[v] = m;
  }
  return map;
}

export function listVehicles(records) {
  const seen = [];
  for (const r of records) {
    const v = String(r.vehicle ?? '').trim();
    if (v && !seen.includes(v)) seen.push(v);
  }
  return seen;
}
