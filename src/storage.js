export class RecordsStorage {
  constructor({ backend, key = 'moto-records' } = {}) {
    this.backend = backend;
    this.key = key;
  }

  load() {
    if (!this.backend) return [];
    try {
      const raw = this.backend.getItem(this.key);
      if (!raw) return [];
      const data = JSON.parse(raw);
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  save(data) {
    if (!this.backend) return;
    this.backend.setItem(this.key, JSON.stringify(data));
  }

  clear() {
    if (!this.backend) return;
    this.backend.removeItem(this.key);
  }
}
