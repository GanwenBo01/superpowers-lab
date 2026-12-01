---
name: "vanilla-js-tdd"
description: "TDD workflow for native HTML/CSS/JS apps: write failing node:test cases, implement to green, verify in browser. Invoke when building/extending a no-build front-end project with TDD delivery."
---

# Vanilla JS TDD Delivery

适用于**无构建步骤**的原生 HTML + CSS + JavaScript 前端项目（数据存 localStorage），用 TDD 方式交付并在真实浏览器里端到端验证。

## 何时调用

- 用户要求「新建 / 继续开发」一个原生 HTML/CSS/JS 小应用，且强调 TDD 或测试驱动
- 为已有原生 JS 项目**补充边界场景测试**或新增功能并要求测试先行
- 涉及纯逻辑层（可在 Node 跑）+ DOM 界面层（需浏览器验证）的分层交付

## 分层原则（关键）

把代码拆成两层，让测试稳定、不依赖 DOM：

| 层 | 文件 | 可单测？ | 说明 |
|---|---|---|---|
| 纯逻辑层 | `src/models.js` | ✅ Node `node:test` | 无 DOM 依赖：创建/校验/排序/筛选/统计/费用计算 |
| 存储层 | `src/storage.js` | ✅ Node `node:test` | 可注入 backend（默认 `globalThis.localStorage`），测试用内存 mock |
| 界面层 | `src/app.js` | ❌ 需浏览器 | DOM 渲染与交互，调用逻辑层 + 存储层 |

> 经验：当业务既有 UI 又有数据层时，**优先为纯计算/存储读写写稳定单测**，UI 变动不会导致测试频繁破。界面层通过浏览器走查验证。

## TDD 循环（红 → 绿 → 回归）

1. **红**：先在 `test/*.test.js` 写用例（覆盖功能 + 边界 + 回归防护），运行 `npm test` 确认**按预期失败**。
2. **绿**：在 `src/` 实现最小逻辑使新增用例通过。
3. **回归**：`npm test` 确认**旧用例零破坏**。
4. **浏览器走查**：启动静态服务器，用浏览器 agent 验证 UI 实际行为。

### 测试写法（Node 内置运行器，零依赖）

```bash
# package.json
{ "type": "module", "scripts": { "test": "node --test" } }
```

```js
// test/models.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecord, validateRecord } from '../src/models.js';

test('负数里程被拦截', () => {
  const { valid, errors } = validateRecord({ mileage: -1 });
  assert.equal(valid, false);
  assert.ok(errors.includes('里程不能为负数'));
});
```

存储层用内存 mock 隔离：

```js
function makeMemoryBackend() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}
```

### 边界测试设计要点（踩坑总结）

- **冻结期望输出**：边界用例 FAIL 时，先按规则推导期望值，再决定改代码还是改用例；**不要靠改测试数据去适配现有实现**，否则会掩盖真实缺陷。
- **防回归用例**：对已修复的关键行为（如「编辑时 id 不被覆盖」）写**显式断言**锁定，即使当前已通过也要保留。
- **空行 / 默认值**：区分「空行应被忽略」与「填了名称但数量为 0 应报错」，避免误伤。

## 模块同构（Node + 浏览器共用）

用 ES Module，`package.json` 加 `"type": "module"`。纯逻辑层避免引用 `window`/`document`；需要 `crypto`/`localStorage` 时走 `globalThis` 降级：

```js
export function generateId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'rec-' + Date.now().toString(36);
}
```

`index.html` 用 `<script type="module" src="./src/app.js">` 加载（需经 http 服务器，`file://` 会被 CORS 拦截）。

## 浏览器端到端走查

```bash
python3 -m http.server 8000   # 或 npx serve
```

用浏览器 agent 验证（每项给出可观测的 Done 条件）：

1. 提交非法输入 → 错误区显示对应文案、记录不增加、统计不变
2. 提交合法记录 → 列表出现卡片、统计同步、toast 反馈
3. 刷新页面 → 数据仍在（localStorage 持久化）
4. 编辑 → 字段回填、保存后总费用重算、原记录 id 不变（不产生重复记录）
5. 删除 → 确认后记录消失、计数归零
6. 筛选 → 多关键词 AND、清除筛选恢复
7. 安全 → 错误区/列表对用户输入做 HTML 转义，注入 `<img onerror=...>` 不执行脚本
8. 导入/导出 → 导出文件再导入，记录被追加且无 id 冲突

## 安全清单（界面层必查）

- 所有 `innerHTML` 注入用户输入处必须先 `escapeHtml`；能用 `textContent` 就不用 `innerHTML`
- 编辑保存走**增量合并** `{ ...old, ...patch, id: old.id }`，保留未在表单出现的字段，不丢数据
- 状态枚举（如维修类型）用**单一常量源**，表单下拉 / 筛选下拉 / 徽章渲染全部引用同一数组

## 交付检查

- [ ] `npm test` 全绿，新增用例确实经历过「先失败后通过」
- [ ] 浏览器走查每项有 PASS 证据，Console 无应用报错
- [ ] 旧功能无回归（编辑不丢 id、筛选单关键词行为不变等）
