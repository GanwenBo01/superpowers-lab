// 摩托车维修记录 - 界面层（DOM 渲染与交互）
import {
  REPAIR_CATEGORIES,
  createRecord,
  validateRecord,
  sortRecords,
  filterRecords,
  computeStats,
  mergeForEdit,
  calculatePartsSubtotal,
  generateId,
  getLatestMileageByVehicle,
  listVehicles,
} from './models.js';
import { RecordsStorage } from './storage.js';
import {
  createReminder,
  validateReminder,
  getReminderStatus,
  completeReminder,
  countOverdue,
  getDueInfo,
} from './reminders.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
// 限定在维修记录表单内查询，避免与提醒表单的同名字段（如 name="vehicle"）冲突
const rf = () => $('#record-form');
const $rf = (sel) => $(sel, rf());

const storage = new RecordsStorage();
const reminderStorage = new RecordsStorage({ key: 'moto-reminders' });
const state = {
  records: storage.load(),
  editingId: null,
  filters: { keyword: '', category: '' },
  reminders: reminderStorage.load(),
};

// 稍后冷却：到期提醒被"稍后"后，4 小时内不再重复弹窗
const NOTIFY_COOLDOWN_MS = 4 * 60 * 60 * 1000;
// 当前正在弹窗中处理的提醒 id（逐条处理）
let activeModalReminderId = null;

function init() {
  populateCategoryOptions();
  addPartRow();
  bindEvents();
  renderAll();
  // 默认日期为今天
  $rf('[name="date"]').value = new Date().toISOString().slice(0, 10);
  // 启动时扫描到期提醒，并每分钟复查（处理时间推进产生的新到期）
  setTimeout(checkAndNotify, 300);
  setInterval(checkAndNotify, 60 * 1000);
}

function populateCategoryOptions() {
  const formSelect = $('[data-category-select]');
  const filterSelect = $('[data-filter-category]');
  REPAIR_CATEGORIES.forEach((cat) => {
    formSelect.insertAdjacentHTML('beforeend', `<option value="${cat}">${cat}</option>`);
    filterSelect.insertAdjacentHTML('beforeend', `<option value="${cat}">${cat}</option>`);
  });
  formSelect.value = REPAIR_CATEGORIES[0];
}

function bindEvents() {
  $('#record-form').addEventListener('submit', onSubmit);
  $('#record-form').addEventListener('input', updateFormTotal);
  $('[data-action="add-part"]').addEventListener('click', () => addPartRow());
  $('[data-action="cancel-edit"]').addEventListener('click', cancelEdit);
  $('[data-filter-keyword]').addEventListener('input', (e) => {
    state.filters.keyword = e.target.value;
    renderList();
  });
  $('[data-filter-category]').addEventListener('change', (e) => {
    state.filters.category = e.target.value;
    renderList();
  });
  $('[data-action="export"]').addEventListener('click', exportJSON);
  $('[data-action="clear-filter"]').addEventListener('click', clearFilters);
  $('[data-action="import"]').addEventListener('click', () => $('[data-import-file]').click());
  $('[data-import-file]').addEventListener('change', onImportFile);

  // 维修提醒
  $('[data-action="add-reminder"]').addEventListener('click', openReminderForm);
  $('[data-action="cancel-reminder"]').addEventListener('click', closeReminderForm);
  $('[data-reminder-form]').addEventListener('submit', onReminderSubmit);
  $('[data-reminder-type]').addEventListener('change', toggleReminderFields);
  $('[data-reminder-vehicle]').addEventListener('change', toggleReminderFields);
  $('[data-reminders-list]').addEventListener('click', onReminderListClick);
  $('[data-action="modal-complete"]').addEventListener('click', onModalComplete);
  $('[data-action="modal-later"]').addEventListener('click', onModalLater);
}

/* ---------------- 配件行 ---------------- */
function addPartRow(prefill = {}) {
  const tpl = $('#part-row-template');
  const row = tpl.content.firstElementChild.cloneNode(true);
  $('.part-name', row).value = prefill.name ?? '';
  $('.part-qty', row).value = prefill.quantity ?? '';
  $('.part-price', row).value = prefill.unitPrice ?? '';
  $('.part-qty', row).addEventListener('input', () => updatePartSubtotal(row));
  $('.part-price', row).addEventListener('input', () => updatePartSubtotal(row));
  $('[data-action="remove-part"]', row).addEventListener('click', () => {
    row.remove();
    updateFormTotal();
  });
  $rf('[data-parts-list]').appendChild(row);
  updatePartSubtotal(row);
}

function updatePartSubtotal(row) {
  const qty = Number($('.part-qty', row).value) || 0;
  const price = Number($('.part-price', row).value) || 0;
  $('[data-part-subtotal]', row).textContent = (qty * price).toFixed(2);
}

function collectParts() {
  return $$('.part-row', $rf('[data-parts-list]')).map((row) => ({
    name: $('.part-name', row).value.trim(),
    quantity: $('.part-qty', row).value,
    unitPrice: $('.part-price', row).value,
  }));
}

function updateFormTotal() {
  const parts = collectParts();
  const labor = Number($rf('[name="laborFee"]').value) || 0;
  const total = calculatePartsSubtotal(parts) + labor;
  $('[data-form-total]').textContent = total.toFixed(2);
}

/* ---------------- 表单提交 ---------------- */
function collectForm() {
  return {
    date: $rf('[name="date"]').value,
    vehicle: $rf('[name="vehicle"]').value,
    mileage: $rf('[name="mileage"]').value,
    category: $rf('[data-category-select]').value,
    description: $rf('[name="description"]').value,
    parts: collectParts(),
    laborFee: $rf('[name="laborFee"]').value,
    remark: $rf('[name="remark"]').value,
  };
}

function showErrors(errors) {
  const box = $('[data-form-errors]');
  if (!errors.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = false;
  // 错误信息可能含用户输入（如配件名），必须转义防止 XSS
  box.innerHTML = '<ul>' + errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('') + '</ul>';
}

function onSubmit(e) {
  e.preventDefault();
  const input = collectForm();
  const { valid, errors } = validateRecord(input);
  showErrors(errors);
  if (!valid) return;

  const wasEditing = !!state.editingId;
  if (wasEditing) {
    const idx = state.records.findIndex((r) => r.id === state.editingId);
    if (idx >= 0) {
      state.records[idx] = mergeForEdit(state.records[idx], input);
    }
    state.editingId = null;
  } else {
    state.records.push(createRecord(input));
  }

  storage.save(state.records);
  resetForm();
  renderAll();
  showToast(wasEditing ? '记录已更新' : '记录已保存');
}

function resetForm() {
  $('#record-form').reset();
  $rf('[data-parts-list]').innerHTML = '';
  addPartRow();
  $rf('[name="date"]').value = new Date().toISOString().slice(0, 10);
  $rf('[data-category-select]').value = REPAIR_CATEGORIES[0];
  $('[data-form-title]').textContent = '新增维修记录';
  $('[data-submit-text]').textContent = '保存记录';
  $('[data-action="cancel-edit"]').hidden = true;
  showErrors([]);
  updateFormTotal();
}

function cancelEdit() {
  state.editingId = null;
  resetForm();
}

/* ---------------- 编辑 / 删除 ---------------- */
function editRecord(id) {
  const record = state.records.find((r) => r.id === id);
  if (!record) return;
  state.editingId = id;
  $rf('[name="date"]').value = record.date;
  $rf('[name="vehicle"]').value = record.vehicle;
  $rf('[name="mileage"]').value = record.mileage;
  $rf('[data-category-select]').value = record.category;
  $rf('[name="description"]').value = record.description;
  $rf('[name="laborFee"]').value = record.laborFee;
  $rf('[name="remark"]').value = record.remark;
  $rf('[data-parts-list]').innerHTML = '';
  record.parts.forEach((p) => addPartRow(p));
  if (!record.parts.length) addPartRow();
  $('[data-form-title]').textContent = '编辑维修记录';
  $('[data-submit-text]').textContent = '更新记录';
  $('[data-action="cancel-edit"]').hidden = false;
  showErrors([]);
  updateFormTotal();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function deleteRecord(id) {
  if (!confirm('确定删除这条维修记录吗？此操作不可撤销。')) return;
  state.records = state.records.filter((r) => r.id !== id);
  if (state.editingId === id) cancelEdit();
  storage.save(state.records);
  renderAll();
  showToast('记录已删除');
}

/* ---------------- 渲染 ---------------- */
function renderAll() {
  renderStats();
  renderList();
  renderReminders();
}

/** 提醒相关共用上下文：当前时间 + 各车辆最新里程 */
function reminderCtx() {
  return { now: Date.now(), latestMileageMap: getLatestMileageByVehicle(state.records) };
}

function renderStats() {
  const stats = computeStats(state.records);
  $('[data-stat-count]').textContent = stats.count;
  $('[data-stat-cost]').textContent = stats.totalCost.toFixed(2);
  $('[data-stat-mileage]').textContent = stats.latestMileage.toLocaleString();
}

function renderList() {
  updateFilterUI();
  const container = $('[data-records]');
  const filtered = filterRecords(sortRecords(state.records), state.filters);
  const empty = $('[data-empty]');

  if (!filtered.length) {
    container.innerHTML = '';
    empty.hidden = false;
    empty.querySelector('p').textContent = state.records.length
      ? '没有符合筛选条件的记录'
      : '暂无维修记录';
    return;
  }
  empty.hidden = true;

  container.innerHTML = filtered
    .map((r) => {
      const partsText = r.parts.length
        ? r.parts
            .map((p) => `${p.name} ×${p.quantity}（¥${Number(p.unitPrice).toFixed(2)}）`)
            .join('；')
        : '无配件';
      return `
        <article class="record-card" data-id="${r.id}">
          <div class="record-head">
            <div>
              <div class="record-title">${escapeHtml(r.vehicle)}
                <span class="badge badge-${escapeHtml(r.category)}">${escapeHtml(r.category)}</span>
              </div>
              <div class="record-meta">
                <span>📅 ${escapeHtml(r.date || '-')}</span>
                <span>🛣️ ${Number(r.mileage).toLocaleString()} km</span>
                <span>工时费 ¥${Number(r.laborFee).toFixed(2)}</span>
              </div>
            </div>
            <div class="record-total">¥${Number(r.total).toFixed(2)}</div>
          </div>
          ${r.description ? `<div class="record-desc">${escapeHtml(r.description)}</div>` : ''}
          <div class="record-parts">🔧 ${escapeHtml(partsText)}</div>
          ${r.remark ? `<div class="record-meta">📝 ${escapeHtml(r.remark)}</div>` : ''}
          <div class="record-actions">
            <button type="button" class="btn btn-ghost" data-action="edit" data-id="${r.id}">编辑</button>
            <button type="button" class="btn btn-danger" data-action="delete" data-id="${r.id}">删除</button>
          </div>
        </article>`;
    })
    .join('');

  $$('[data-action="edit"]', container).forEach((btn) =>
    btn.addEventListener('click', () => editRecord(btn.dataset.id))
  );
  $$('[data-action="delete"]', container).forEach((btn) =>
    btn.addEventListener('click', () => deleteRecord(btn.dataset.id))
  );
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---------------- 反馈 / 筛选 / 导入 ---------------- */
function showToast(message, type = 'success') {
  const container = $('[data-toast-container]');
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message; // textContent 自动转义，防 XSS
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('is-visible'));
  setTimeout(() => {
    toast.classList.remove('is-visible');
    setTimeout(() => toast.remove(), 250);
  }, 2200);
}

function updateFilterUI() {
  const active = state.filters.keyword.trim() !== '' || state.filters.category !== '';
  const btn = $('[data-action="clear-filter"]');
  if (btn) btn.hidden = !active;
}

function clearFilters() {
  state.filters = { keyword: '', category: '' };
  $('[data-filter-keyword]').value = '';
  $('[data-filter-category]').value = '';
  updateFilterUI();
  renderList();
}

function onImportFile(e) {
  const file = e.target.files?.[0];
  e.target.value = ''; // 重置，允许重复导入同一文件
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!Array.isArray(data)) throw new Error('文件格式不正确：应为记录数组');
      const existingIds = new Set(state.records.map((r) => r.id));
      const imported = [];
      for (const r of data) {
        if (!r || typeof r !== 'object') continue;
        // 防止 id 冲突：缺失或与现有重复时重新生成，避免覆盖已有记录
        const id = r.id && !existingIds.has(r.id) ? r.id : generateId();
        existingIds.add(id);
        imported.push({ ...r, id });
      }
      if (!imported.length) throw new Error('文件中没有可导入的有效记录');
      if (!confirm(`即将导入 ${imported.length} 条记录并追加到现有数据，是否继续？`)) return;
      state.records.push(...imported);
      storage.save(state.records);
      renderAll();
      showToast(`成功导入 ${imported.length} 条记录`);
    } catch (err) {
      showToast(err.message || '导入失败', 'error');
    }
  };
  reader.onerror = () => showToast('读取文件失败', 'error');
  reader.readAsText(file);
}

/* ---------------- 维修提醒 ---------------- */
function refreshReminderVehicleOptions() {
  const select = $('[data-reminder-vehicle]');
  const current = select.value;
  select.innerHTML = '<option value="">不关联车辆</option>';
  listVehicles(state.records).forEach((v) => {
    select.insertAdjacentHTML(
      'beforeend',
      `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`
    );
  });
  if ([...select.options].some((o) => o.value === current)) {
    select.value = current;
  } else {
    select.value = '';
  }
}

/** 根据提醒类型与是否关联车辆，切换表单字段显隐 */
function toggleReminderFields() {
  const type = $('[data-reminder-type]').value;
  const vehicle = $('[data-reminder-vehicle]').value;
  const fields = {
    dueDate: $('[data-field="dueDate"]'),
    dueMileage: $('[data-field="dueMileage"]'),
    currentMileage: $('[data-field="currentMileage"]'),
    cycleType: $('[data-field="cycleType"]'),
    cycleValue: $('[data-field="cycleValue"]'),
  };
  Object.values(fields).forEach((f) => (f.hidden = true));
  if (type === 'date') {
    fields.dueDate.hidden = false;
  } else if (type === 'mileage') {
    fields.dueMileage.hidden = false;
    if (!vehicle) fields.currentMileage.hidden = false;
  } else if (type === 'cycle') {
    fields.cycleType.hidden = false;
    fields.cycleValue.hidden = false;
  }
}

function openReminderForm() {
  $('[data-reminder-form]').hidden = false;
  $('[data-reminder-form]').reset();
  refreshReminderVehicleOptions();
  $('[data-reminder-type]').value = 'date';
  toggleReminderFields();
  showReminderErrors([]);
  requestNotificationPermission(); // 在用户手势内请求通知权限
}

function closeReminderForm() {
  $('[data-reminder-form]').hidden = true;
  showReminderErrors([]);
}

function requestNotificationPermission() {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}

function collectReminderForm() {
  const f = $('[data-reminder-form]');
  return {
    title: f.title.value,
    vehicle: f.vehicle.value,
    type: f.type.value,
    dueDate: f.dueDate.value,
    dueMileage: f.dueMileage.value,
    currentMileage: f.currentMileage.value,
    cycleType: f.cycleType.value,
    cycleValue: f.cycleValue.value,
    note: f.note.value,
  };
}

function showReminderErrors(errors) {
  const box = $('[data-reminder-errors]');
  if (!errors.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = false;
  box.innerHTML = '<ul>' + errors.map((e) => `<li>${escapeHtml(e)}</li>`).join('') + '</ul>';
}

function onReminderSubmit(e) {
  e.preventDefault();
  const input = collectReminderForm();
  const { valid, errors } = validateReminder(input);
  showReminderErrors(errors);
  if (!valid) return;
  state.reminders.push(createReminder(input));
  reminderStorage.save(state.reminders);
  closeReminderForm();
  renderReminders();
  showToast('提醒已创建');
  checkAndNotify(); // 新建提醒可能立即到期
}

function statusLabel(status) {
  return status === 'overdue' ? '已到期' : status === 'completed' ? '已完成' : '待提醒';
}

function renderReminders() {
  refreshReminderVehicleOptions();
  const ctx = reminderCtx();
  const overdueCount = countOverdue(state.reminders, ctx);
  const badge = $('[data-reminder-count]');
  badge.hidden = overdueCount === 0;
  badge.textContent = `${overdueCount} 项到期`;

  const container = $('[data-reminders-list]');
  if (!state.reminders.length) {
    container.innerHTML = '<div class="reminder-empty">暂无提醒，点击「新增提醒」创建第一条</div>';
    return;
  }

  // 排序：已到期 → 待提醒 → 已完成；同级按创建时间倒序
  const order = { overdue: 0, pending: 1, completed: 2 };
  const sorted = [...state.reminders].sort((a, b) => {
    const sa = order[getReminderStatus(a, ctx)];
    const sb = order[getReminderStatus(b, ctx)];
    if (sa !== sb) return sa - sb;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  container.innerHTML = sorted
    .map((r) => {
      const status = getReminderStatus(r, ctx);
      const due = getDueInfo(r, ctx);
      const vehicleTag = r.vehicle ? escapeHtml(r.vehicle) : '通用';
      const isCompleted = status === 'completed';
      return `
        <article class="reminder-card ${status === 'overdue' ? 'is-overdue' : ''} ${isCompleted ? 'is-completed' : ''}" data-id="${r.id}">
          <div class="reminder-main">
            <div class="reminder-title">${escapeHtml(r.title)}</div>
            <div class="reminder-meta">
              <span>🚗 ${vehicleTag}</span>
              <span class="modal-due">⏳ ${escapeHtml(due.label)}</span>
            </div>
            ${r.note ? `<div class="reminder-note">${escapeHtml(r.note)}</div>` : ''}
          </div>
          <div class="reminder-status">
            <span class="status-badge ${status}">${statusLabel(status)}</span>
            <div class="reminder-actions">
              ${isCompleted ? '' : `<button type="button" class="btn btn-ghost" data-action="complete-reminder" data-id="${r.id}">完成</button>`}
              <button type="button" class="btn btn-danger" data-action="delete-reminder" data-id="${r.id}">删除</button>
            </div>
          </div>
        </article>`;
    })
    .join('');
}

function onReminderListClick(e) {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const id = btn.dataset.id;
  if (btn.dataset.action === 'complete-reminder') {
    completeReminderById(id);
  } else if (btn.dataset.action === 'delete-reminder') {
    deleteReminderById(id);
  }
}

/** 纯数据：完成提醒（列表与弹窗共用，不依赖 DOM 参数，避免入口差异崩溃） */
function completeReminderById(id) {
  const idx = state.reminders.findIndex((r) => r.id === id);
  if (idx < 0) return;
  const r = state.reminders[idx];
  const ctx = reminderCtx();
  const completedMileage = r.vehicle
    ? ctx.latestMileageMap[r.vehicle]
    : Number(r.currentMileage) || 0;
  state.reminders[idx] = completeReminder(r, { now: Date.now(), completedMileage });
  reminderStorage.save(state.reminders);
  const wasModal = activeModalReminderId === id;
  renderReminders();
  if (wasModal) closeReminderModal();
  showToast(r.type === 'cycle' ? '已完成，提醒已顺延到下一周期' : '提醒已完成');
  checkAndNotify(); // 继续处理下一条到期
}

function deleteReminderById(id) {
  if (!confirm('确定删除这条提醒吗？')) return;
  state.reminders = state.reminders.filter((r) => r.id !== id);
  reminderStorage.save(state.reminders);
  renderReminders();
  showToast('提醒已删除');
}

/* ---------- 到期扫描 / 弹窗 / 浏览器通知 ---------- */
function shouldNotify(reminder, ctx) {
  if (getReminderStatus(reminder, ctx) !== 'overdue') return false;
  if (reminder.notifiedAt == null) return true;
  return Date.now() - reminder.notifiedAt > NOTIFY_COOLDOWN_MS;
}

function checkAndNotify() {
  if (activeModalReminderId) return; // 已有弹窗处理中，不叠加
  const ctx = reminderCtx();
  const next = state.reminders.find((r) => shouldNotify(r, ctx));
  if (!next) return;
  showReminderModal(next);
  notifyBrowser(next);
}

function showReminderModal(reminder) {
  const modal = $('[data-reminder-modal]');
  const body = $('[data-modal-body]');
  if (!modal || !body) return; // 防御：DOM 缺失时不抛错、不占用 active 锁
  activeModalReminderId = reminder.id;
  const due = getDueInfo(reminder, reminderCtx());
  body.innerHTML = `
    <div><strong>${escapeHtml(reminder.title)}</strong></div>
    <div style="margin-top:6px;color:var(--text-muted);font-size:13px;">
      ${reminder.vehicle ? `车辆：${escapeHtml(reminder.vehicle)}` : '通用提醒'}
    </div>
    <div style="margin-top:6px;">到期：<span class="modal-due">${escapeHtml(due.label)}</span></div>
    ${reminder.note ? `<div style="margin-top:6px;color:var(--text-muted);font-size:13px;">${escapeHtml(reminder.note)}</div>` : ''}
  `;
  $('[data-reminder-modal]').hidden = false;
}

function closeReminderModal() {
  activeModalReminderId = null;
  $('[data-reminder-modal]').hidden = true;
}

function onModalComplete() {
  if (!activeModalReminderId) return;
  completeReminderById(activeModalReminderId);
}

function onModalLater() {
  const id = activeModalReminderId;
  if (!id) return;
  const idx = state.reminders.findIndex((r) => r.id === id);
  if (idx >= 0) {
    state.reminders[idx] = { ...state.reminders[idx], notifiedAt: Date.now() };
    reminderStorage.save(state.reminders);
  }
  closeReminderModal();
  renderReminders();
  checkAndNotify(); // 继续处理下一条到期
}

function notifyBrowser(reminder) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const due = getDueInfo(reminder, reminderCtx());
    const n = new Notification('🏍️ 维修提醒', {
      body: `${reminder.title}（${reminder.vehicle || '通用'}）— ${due.label}`,
      tag: reminder.id,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // 通知创建失败时静默降级
  }
}

/* ---------------- 导出 ---------------- */
function exportJSON() {
  if (!state.records.length) {
    alert('暂无记录可导出');
    return;
  }
  const blob = new Blob([JSON.stringify(state.records, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `moto-repair-records-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

init();
