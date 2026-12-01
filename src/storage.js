// 本地存储封装：可注入 backend（默认使用浏览器 localStorage），便于测试

const DEFAULT_KEY = 'moto-records';

export class RecordsStorage {
  constructor({ backend, key = DEFAULT_KEY } = {}) {
    this.key = key;
    this.backend = backend ?? (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
  }

  load() {
    if (!this.backend) return [];
    const raw = this.backend.getItem(this.key);
    if (!raw) return [];
    try {
      const data = JSON.parse(raw);
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  save(records) {
    if (!this.backend) return;
    this.backend.setItem(this.key, JSON.stringify(records));
  }

  clear() {
    if (!this.backend) return;
    this.backend.removeItem(this.key);
  }
}
