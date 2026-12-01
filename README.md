# 摩托车维修数据记录清单

原生 HTML + CSS + JavaScript 实现的摩托车维修记录管理工具，数据保存在浏览器本地（localStorage）。

## 功能

- 录入维修记录：日期、车型/车牌、里程、维修类型、内容描述
- 配件清单：动态增删配件行，自动计算配件小计（数量 × 单价）
- 费用统计：自动汇总 配件小计 + 工时费 = 总费用
- 记录管理：列表展示、编辑、删除
- 统计概览：维修次数、累计费用、最新里程
- 筛选搜索：按关键词 / 维修类型筛选
- 本地存储：数据持久化到 localStorage，刷新不丢失
- 导出 JSON：一键备份全部记录

## 技术与 TDD

- 纯前端，无构建依赖，`index.html` 直接在浏览器打开（建议用本地服务器以支持 ES Module）
- 逻辑层与界面层分离：
  - `src/models.js` — 纯函数（创建/校验/排序/筛选/统计/费用计算），无 DOM 依赖
  - `src/storage.js` — 可注入 backend 的本地存储封装
  - `src/app.js` — DOM 渲染与交互
- 测试使用 Node 内置测试运行器（`node:test` + `node:assert`）

## 运行

```bash
# 启动本地静态服务器（任选其一）
python3 -m http.server 8000
# 或 npx serve

# 浏览器打开
http://localhost:8000/
```

## 测试

```bash
npm test
```
