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
} from './models.js';
import { RecordsStorage } from './storage.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const storage = new RecordsStorage();
const state = {
  records: storage.load(),
  editingId: null,
  filters: { keyword: '', category: '' },
};

function init() {
  populateCategoryOptions();
  addPartRow();
  bindEvents();
  renderAll();
  // 默认日期为今天
  $('[name="date"]').value = new Date().toISOString().slice(0, 10);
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
  $('[data-parts-list]').appendChild(row);
  updatePartSubtotal(row);
}

function updatePartSubtotal(row) {
  const qty = Number($('.part-qty', row).value) || 0;
  const price = Number($('.part-price', row).value) || 0;
  $('[data-part-subtotal]', row).textContent = (qty * price).toFixed(2);
}

function collectParts() {
  return $$('.part-row', $('[data-parts-list]')).map((row) => ({
    name: $('.part-name', row).value.trim(),
    quantity: $('.part-qty', row).value,
    unitPrice: $('.part-price', row).value,
  }));
}

function updateFormTotal() {
  const parts = collectParts();
  const labor = Number($('[name="laborFee"]').value) || 0;
  const total = calculatePartsSubtotal(parts) + labor;
  $('[data-form-total]').textContent = total.toFixed(2);
}

/* ---------------- 表单提交 ---------------- */
function collectForm() {
  return {
    date: $('[name="date"]').value,
    vehicle: $('[name="vehicle"]').value,
    mileage: $('[name="mileage"]').value,
    category: $('[data-category-select]').value,
    description: $('[name="description"]').value,
    parts: collectParts(),
    laborFee: $('[name="laborFee"]').value,
    remark: $('[name="remark"]').value,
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
  $('[data-parts-list]').innerHTML = '';
  addPartRow();
  $('[name="date"]').value = new Date().toISOString().slice(0, 10);
  $('[data-category-select]').value = REPAIR_CATEGORIES[0];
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
  $('[name="date"]').value = record.date;
  $('[name="vehicle"]').value = record.vehicle;
  $('[name="mileage"]').value = record.mileage;
  $('[data-category-select]').value = record.category;
  $('[name="description"]').value = record.description;
  $('[name="laborFee"]').value = record.laborFee;
  $('[name="remark"]').value = record.remark;
  $('[data-parts-list]').innerHTML = '';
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
