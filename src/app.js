import {
  REPAIR_CATEGORIES, createRecord, validateRecord, calculateTotal,
  sortRecords, filterRecords, computeStats, mergeForEdit,
  getLatestMileageByVehicle, listVehicles,
} from './models.js';
import { RecordsStorage } from './storage.js';
import {
  createReminder, validateReminder, getReminderStatus,
  completeReminder, countOverdue, getDueInfo,
} from './reminders.js';

// Scoped reads for the RECORD form only.
// LESSON: a second form (reminders) on the page also has a [name="vehicle"];
// unscoped querySelector matched the wrong element and broke every record save.
const rf = () => document.querySelector('#record-form');
// MUST use rf().querySelector(sel), NOT document.querySelector(sel, rf()) —
// the second arg of querySelector is thisArg for callbacks, NOT a scope root.
const $rf = (sel) => rf().querySelector(sel);

const state = {
  records: [], reminders: [], editingId: null, editingReminderId: null,
  filters: { keyword: '', category: '' },
};

const recordStorage = new RecordsStorage({ backend: localStorage, key: 'moto-records' });
const reminderStorage = new RecordsStorage({ backend: localStorage, key: 'moto-reminders' });

const NOTIFY_COOLDOWN_MS = 4 * 60 * 60 * 1000;
let activeModalReminderId = null;
let toastTimer = null;

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const fmt = (n) => Number(n).toFixed(2);
const reminderCtx = () => ({ now: Date.now(), latestMileageMap: getLatestMileageByVehicle(state.records) });

function showToast(msg) {
  const el = document.querySelector('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
}
function showErrors(scope, errors) {
  const box = document.querySelector(`[data-errors-for="${scope}"]`);
  if (!errors || errors.length === 0) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  box.innerHTML = '<ul>' + errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('') + '</ul>';
  box.classList.remove('hidden');
}
function populateCategorySelects() {
  const opts = REPAIR_CATEGORIES;
  $rf('[name="category"]').innerHTML = opts.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  document.querySelector('#filter-category').innerHTML =
    ['', ...opts].map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c || '全部分类')}</option>`).join('');
}

// ---------- parts ----------
function partRowHtml(p = {}) {
  return `<div class="part-row">
    <input name="part-name" type="text" placeholder="配件名" value="${escapeHtml(p.name ?? '')}" />
    <input name="part-qty" type="number" min="0" step="1" placeholder="数量" value="${escapeHtml(p.qty ?? '')}" />
    <input name="part-price" type="number" min="0" step="0.01" placeholder="单价" value="${escapeHtml(p.price ?? '')}" />
    <button type="button" class="btn btn-ghost btn-sm" data-rm-part>×</button>
  </div>`;
}
function addPartRow(p) {
  document.querySelector('#parts-rows').insertAdjacentHTML('beforeend', partRowHtml(p));
  updateFormTotal();
}
function collectParts() {
  return Array.from(document.querySelectorAll('.part-row', rf())).map((row) => ({
    name: row.querySelector('[name="part-name"]').value,
    qty: row.querySelector('[name="part-qty"]').value,
    price: row.querySelector('[name="part-price"]').value,
  }));
}
function updateFormTotal() {
  document.querySelector('#form-total').textContent = fmt(calculateTotal(collectParts(), $rf('[name="laborFee"]').value));
}

// ---------- record form ----------
function collectForm() {
  return {
    date: $rf('[name="date"]').value,
    vehicle: $rf('[name="vehicle"]').value,
    mileage: $rf('[name="mileage"]').value,
    category: $rf('[name="category"]').value,
    description: $rf('[name="description"]').value,
    parts: collectParts(),
    laborFee: $rf('[name="laborFee"]').value,
    remark: $rf('[name="remark"]').value,
  };
}
function resetForm() {
  rf().reset();
  document.querySelector('#parts-rows').innerHTML = '';
  addPartRow();
  state.editingId = null;
  document.querySelector('#form-title').textContent = '新增维修记录';
  document.querySelector('#btn-submit-record').textContent = '保存记录';
  document.querySelector('#btn-cancel-edit').classList.add('hidden');
  showErrors('record', []);
  updateFormTotal();
}
function editRecord(id) {
  const r = state.records.find((x) => x.id === id);
  if (!r) return;
  state.editingId = id;
  $rf('[name="date"]').value = r.date;
  $rf('[name="vehicle"]').value = r.vehicle;
  $rf('[name="mileage"]').value = r.mileage;
  $rf('[name="category"]').value = r.category;
  $rf('[name="description"]').value = r.description;
  $rf('[name="laborFee"]').value = r.laborFee;
  $rf('[name="remark"]').value = r.remark;
  document.querySelector('#parts-rows').innerHTML = '';
  (r.parts.length ? r.parts : [{}]).forEach(addPartRow);
  document.querySelector('#form-title').textContent = '编辑维修记录';
  document.querySelector('#btn-submit-record').textContent = '更新记录';
  document.querySelector('#btn-cancel-edit').classList.remove('hidden');
  updateFormTotal();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function deleteRecord(id) {
  if (!confirm('确定删除这条记录？')) return;
  state.records = state.records.filter((r) => r.id !== id);
  persistRecords(); render(); showToast('已删除');
}
function onRecordSubmit(e) {
  e.preventDefault();
  const input = collectForm();
  const { valid, errors } = validateRecord(input);
  showErrors('record', errors);
  if (!valid) return;
  if (state.editingId) {
    const orig = state.records.find((r) => r.id === state.editingId);
    state.records = state.records.map((r) => (r.id === state.editingId ? mergeForEdit(orig, input) : r));
    showToast('已更新');
  } else {
    state.records.push(createRecord(input));
    showToast('已保存');
  }
  persistRecords(); resetForm(); render();
}

// ---------- render ----------
function renderStats() {
  const s = computeStats(state.records);
  const overdue = countOverdue(state.reminders, reminderCtx());
  document.querySelector('#stats').innerHTML =
    `<span class="stat-chip">记录<strong>${s.count}</strong></span>` +
    `<span class="stat-chip">总费用<strong>¥${fmt(s.totalCost)}</strong></span>` +
    `<span class="stat-chip">车辆<strong>${listVehicles(state.records).length}</strong></span>` +
    (overdue ? `<span class="stat-chip">到期提醒<strong>${overdue}</strong></span>` : '');
}
function renderList() {
  const filtered = filterRecords(sortRecords(state.records), state.filters);
  const tbody = document.querySelector('#record-list');
  document.querySelector('#empty-hint').classList.toggle('hidden', filtered.length > 0);
  tbody.innerHTML = filtered.map((r) => {
    const parts = r.parts.map((p) => `${escapeHtml(p.name)} ×${p.qty}`).join('；') || '—';
    return `<tr data-id="${escapeHtml(r.id)}">
      <td>${escapeHtml(r.date)}</td>
      <td>${escapeHtml(r.vehicle)}</td>
      <td>${r.mileage}</td>
      <td><span class="badge badge-muted">${escapeHtml(r.category)}</span></td>
      <td>${escapeHtml(r.description)}</td>
      <td class="parts-cell">${parts}</td>
      <td>${fmt(r.laborFee)}</td>
      <td><strong>${fmt(r.total)}</strong></td>
      <td>${escapeHtml(r.remark) || '—'}</td>
      <td class="row-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-edit>编辑</button>
        <button type="button" class="btn btn-ghost btn-sm btn-danger" data-del>删除</button>
      </td>
    </tr>`;
  }).join('');
}

// ---------- reminders ----------
function openReminderForm() {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
  state.editingReminderId = null;
  remFormReset();
  document.querySelector('#reminder-form').classList.remove('hidden');
}
function closeReminderForm() {
  document.querySelector('#reminder-form').classList.add('hidden');
  state.editingReminderId = null;
  showErrors('reminder', []);
}
function remFormReset() {
  const f = document.querySelector('#reminder-form');
  f.reset();
  f.querySelector('[name="type"]').value = 'date';
  syncReminderTypeFields();
  showErrors('reminder', []);
}
function populateVehicleSelects() {
  const f = document.querySelector('#reminder-form');
  const vehicles = listVehicles(state.records);
  const mk = (sel) => {
    if (!sel) return;
    const cur = sel.value;
    const placeholder = sel.querySelector('option').outerHTML;
    sel.innerHTML = placeholder + vehicles.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
    if (cur === '' || vehicles.includes(cur)) sel.value = cur;
  };
  mk(f.querySelector('[name="vehicle"]'));
  mk(f.querySelector('[name="cycleVehicle"]'));
}
function syncReminderTypeFields() {
  const f = document.querySelector('#reminder-form');
  const type = f.querySelector('[name="type"]').value;
  f.querySelectorAll('[data-rem]').forEach((el) => el.classList.add('hidden'));
  const block = f.querySelector(`[data-rem="${type}"]`);
  if (block) block.classList.remove('hidden');
  populateVehicleSelects();
  const veh = f.querySelector('[name="vehicle"]').value;
  const cm = f.querySelector('[data-rem="currentMileage"]');
  if (cm) cm.classList.toggle('hidden', !!veh);
}
function collectReminderForm() {
  const f = document.querySelector('#reminder-form');
  const type = f.querySelector('[name="type"]').value;
  const data = { title: f.querySelector('[name="title"]').value, type, remark: f.querySelector('[name="remark"]').value };
  if (type === 'date') data.dueDate = f.querySelector('[name="dueDate"]').value;
  if (type === 'mileage') {
    data.dueMileage = f.querySelector('[name="dueMileage"]').value;
    data.vehicle = f.querySelector('[name="vehicle"]').value;
    if (!data.vehicle) data.currentMileage = f.querySelector('[name="currentMileage"]').value;
  }
  if (type === 'cycle') {
    data.cycleType = f.querySelector('[name="cycleType"]').value;
    data.cycleValue = f.querySelector('[name="cycleValue"]').value;
    data.vehicle = f.querySelector('[name="cycleVehicle"]').value;
  }
  return data;
}
function onReminderSubmit(e) {
  e.preventDefault();
  const input = collectReminderForm();
  const { valid, errors } = validateReminder(input);
  showErrors('reminder', errors);
  if (!valid) return;
  if (state.editingReminderId) {
    const orig = state.reminders.find((r) => r.id === state.editingReminderId);
    state.reminders = state.reminders.map((r) => r.id === state.editingReminderId ? createReminder({
      ...orig, ...input, id: orig.id, createdAt: orig.createdAt,
      completedAt: orig.completedAt, notifiedAt: orig.notifiedAt,
      lastDoneMileage: orig.lastDoneMileage, lastDoneDate: orig.lastDoneDate,
    }) : r);
    showToast('已更新提醒');
  } else {
    state.reminders.push(createReminder(input));
    showToast('已创建提醒');
  }
  persistReminders(); closeReminderForm(); render(); checkAndNotify();
}
function editReminder(id) {
  const r = state.reminders.find((x) => x.id === id);
  if (!r) return;
  openReminderForm();
  state.editingReminderId = id;
  const f = document.querySelector('#reminder-form');
  f.querySelector('[name="title"]').value = r.title;
  f.querySelector('[name="type"]').value = r.type;
  f.querySelector('[name="remark"]').value = r.remark || '';
  if (r.type === 'date') f.querySelector('[name="dueDate"]').value = r.dueDate || '';
  if (r.type === 'mileage') {
    f.querySelector('[name="dueMileage"]').value = r.dueMileage ?? '';
    f.querySelector('[name="vehicle"]').value = r.vehicle || '';
    f.querySelector('[name="currentMileage"]').value = r.currentMileage ?? '';
  }
  if (r.type === 'cycle') {
    f.querySelector('[name="cycleType"]').value = r.cycleType || 'mileage';
    f.querySelector('[name="cycleValue"]').value = r.cycleValue ?? '';
    f.querySelector('[name="cycleVehicle"]').value = r.vehicle || '';
  }
  syncReminderTypeFields();
}
function deleteReminder(id) {
  if (!confirm('删除该提醒？')) return;
  state.reminders = state.reminders.filter((r) => r.id !== id);
  persistReminders(); render(); showToast('已删除提醒');
}
function completeReminderById(id) {
  const idx = state.reminders.findIndex((r) => r.id === id);
  if (idx < 0) return;
  const ctx = reminderCtx();
  const target = state.reminders[idx];
  const completedMileage = target.vehicle ? ctx.latestMileageMap[target.vehicle] : null;
  state.reminders[idx] = completeReminder(target, { now: ctx.now, completedMileage });
  persistReminders(); render();
}
function renderReminders() {
  const ctx = reminderCtx();
  const overdue = countOverdue(state.reminders, ctx);
  const badge = document.querySelector('#reminder-overdue-badge');
  badge.textContent = overdue ? `${overdue} 项到期` : '';
  badge.classList.toggle('hidden', !overdue);
  const list = document.querySelector('#reminder-list');
  if (state.reminders.length === 0) {
    list.innerHTML = '<li class="empty-hint">暂无提醒，点击「新建提醒」添加</li>'; return;
  }
  list.innerHTML = state.reminders.map((r) => {
    const info = getDueInfo(r, ctx);
    const cls = info.status === 'overdue' ? 'is-overdue' : info.status === 'completed' ? 'is-completed' : '';
    const badgeCls = info.status === 'overdue' ? 'badge-danger' : info.status === 'completed' ? 'badge-ok' : 'badge-muted';
    const label = { pending: '待办', overdue: '到期', completed: '已完成' }[info.status];
    const completeBtn = info.status === 'completed'
      ? ''
      : r.type === 'cycle'
        ? '<button type="button" class="btn btn-secondary btn-sm" data-r-complete>顺延</button>'
        : '<button type="button" class="btn btn-ghost btn-sm" data-r-complete>完成</button>';
    return `<li class="reminder-item ${cls}" data-rid="${escapeHtml(r.id)}">
      <div class="reminder-main">
        <span class="reminder-title">${escapeHtml(r.title)} <span class="badge ${badgeCls}">${label}</span></span>
        <span class="reminder-sub">${escapeHtml(info.label)}${r.vehicle ? ' · ' + escapeHtml(r.vehicle) : ''}</span>
      </div>
      <div class="reminder-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-r-edit>编辑</button>
        ${completeBtn}
        <button type="button" class="btn btn-ghost btn-sm btn-danger" data-r-del>删除</button>
      </div>
    </li>`;
  }).join('');
}

// ---------- modal / browser notify ----------
function shouldNotify(r) {
  const ctx = reminderCtx();
  if (getReminderStatus(r, ctx) !== 'overdue' || r.completedAt) return false;
  if (r.notifiedAt && Date.now() - r.notifiedAt < NOTIFY_COOLDOWN_MS) return false;
  return true;
}
function notifyBrowser(r) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try { new Notification('保养提醒到期', { body: r.title }); } catch { /* ignore */ }
}
function showModal(title, body, reminderId) {
  if (activeModalReminderId) return;
  activeModalReminderId = reminderId;
  document.querySelector('#modal-title').textContent = title;
  document.querySelector('#modal-body').textContent = body;
  document.querySelector('#modal-overlay').classList.remove('hidden');
}
function hideModal() {
  activeModalReminderId = null;
  document.querySelector('#modal-overlay').classList.add('hidden');
}
function checkAndNotify() {
  if (activeModalReminderId) return;
  const due = state.reminders.filter(shouldNotify);
  if (due.length === 0) return;
  const r = due[0];
  const info = getDueInfo(r, reminderCtx());
  showModal('提醒到期', `${r.title}：${info.label}`, r.id);
  notifyBrowser(r);
}

// ---------- persistence ----------
const persistRecords = () => recordStorage.save(state.records);
const persistReminders = () => reminderStorage.save(state.reminders);
function render() { renderStats(); renderList(); renderReminders(); }

// ---------- import / export ----------
function exportJSON() {
  const blob = new Blob([JSON.stringify(state.records, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `moto-records-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('已导出');
}
function importJSON(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!Array.isArray(data)) throw new Error('bad format');
      const existing = new Set(state.records.map((r) => r.id));
      let added = 0;
      for (const item of data) {
        if (!item || !item.id || existing.has(item.id)) continue;
        state.records.push(item); existing.add(item.id); added++;
      }
      persistRecords(); render(); showToast(`已导入 ${added} 条`);
    } catch { showToast('导入失败：文件格式错误'); }
  };
  reader.readAsText(file);
}

// ---------- boot ----------
function init() {
  state.records = recordStorage.load();
  state.reminders = reminderStorage.load();

  populateCategorySelects();
  resetForm(); syncReminderTypeFields(); render();

  rf().addEventListener('submit', onRecordSubmit);
  document.querySelector('#parts-rows').addEventListener('click', (e) => {
    if (e.target.matches('[data-rm-part]')) { e.target.closest('.part-row').remove(); updateFormTotal(); }
  });
  rf().addEventListener('input', (e) => {
    if (e.target.matches('input[name="laborFee"], .part-row input')) updateFormTotal();
  });
  document.querySelector('#btn-add-part').addEventListener('click', () => addPartRow());
  document.querySelector('#btn-cancel-edit').addEventListener('click', resetForm);

  document.querySelector('#record-list').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const id = tr.dataset.id;
    if (e.target.matches('[data-edit]')) editRecord(id);
    if (e.target.matches('[data-del]')) deleteRecord(id);
  });

  document.querySelector('#filter-keyword').addEventListener('input', (e) => { state.filters.keyword = e.target.value; renderList(); });
  document.querySelector('#filter-category').addEventListener('change', (e) => { state.filters.category = e.target.value; renderList(); });
  document.querySelector('#btn-clear-filter').addEventListener('click', () => {
    state.filters = { keyword: '', category: '' };
    document.querySelector('#filter-keyword').value = '';
    document.querySelector('#filter-category').value = '';
    renderList();
  });

  document.querySelector('#btn-export').addEventListener('click', exportJSON);
  document.querySelector('#import-file').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (f) importJSON(f); e.target.value = '';
  });

  document.querySelector('#btn-new-reminder').addEventListener('click', openReminderForm);
  document.querySelector('#btn-cancel-reminder').addEventListener('click', closeReminderForm);
  const remForm = document.querySelector('#reminder-form');
  remForm.addEventListener('submit', onReminderSubmit);
  remForm.addEventListener('change', (e) => {
    if (e.target.matches('[name="type"], [name="vehicle"]')) syncReminderTypeFields();
  });
  document.querySelector('#reminder-list').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-rid]');
    if (!li) return;
    const id = li.dataset.rid;
    if (e.target.matches('[data-r-edit]')) editReminder(id);
    if (e.target.matches('[data-r-complete]')) { completeReminderById(id); checkAndNotify(); showToast('已处理'); }
    if (e.target.matches('[data-r-del]')) deleteReminder(id);
  });

  document.querySelector('#modal-complete').addEventListener('click', () => {
    if (activeModalReminderId) { completeReminderById(activeModalReminderId); hideModal(); checkAndNotify(); showToast('已完成'); }
  });
  document.querySelector('#modal-later').addEventListener('click', () => {
    if (activeModalReminderId) {
      const idx = state.reminders.findIndex((r) => r.id === activeModalReminderId);
      if (idx >= 0) { state.reminders[idx] = { ...state.reminders[idx], notifiedAt: Date.now() }; persistReminders(); }
      hideModal(); checkAndNotify();
    }
  });

  setTimeout(checkAndNotify, 300);
  setInterval(checkAndNotify, 60000);
}
init();
