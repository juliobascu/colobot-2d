/**
 * Biblioteca de programas CBOT (localStorage).
 * Compartidos entre todos los robots.
 */
const STORAGE_KEY = 'colobot2d_cbot_library_v1';

export class ProgramLibrary {
  constructor() {
    this.programs = this.#load();
  }

  #load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  #persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.programs));
    } catch {
      /* ignore quota */
    }
  }

  list() {
    return [...this.programs].sort((a, b) => (b.updated || 0) - (a.updated || 0));
  }

  get(id) {
    return this.programs.find((p) => p.id === id) || null;
  }

  save(name, source, id = null) {
    const trimmed = String(name || '').trim() || 'Sin nombre';
    const code = String(source || '');
    const now = Date.now();
    if (id) {
      const existing = this.get(id);
      if (existing) {
        existing.name = trimmed;
        existing.source = code;
        existing.updated = now;
        this.#persist();
        return existing;
      }
    }
    const prog = {
      id: `p_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmed,
      source: code,
      updated: now,
    };
    this.programs.push(prog);
    this.#persist();
    return prog;
  }

  remove(id) {
    const n = this.programs.length;
    this.programs = this.programs.filter((p) => p.id !== id);
    if (this.programs.length !== n) this.#persist();
    return this.programs.length < n;
  }

  rename(id, name) {
    const p = this.get(id);
    if (!p) return null;
    p.name = String(name || '').trim() || p.name;
    p.updated = Date.now();
    this.#persist();
    return p;
  }
}

/** Requisitos del paso 12 del tutorial */
export function analyzeLoopProgram(source) {
  const src = String(source || '');
  const missing = [];
  if (!/loop\s*\{/i.test(src)) missing.push('loop { ... }');
  if (!/radar\s*\(\s*["']titaniumOre["']/i.test(src)) missing.push('radar("titaniumOre")');
  if (!/radar\s*\(\s*["']converter["']/i.test(src)) missing.push('radar("converter")');
  if (!/radar\s*\(\s*["']titanium["']/i.test(src)) missing.push('radar("titanium")');
  if (!/radar\s*\(\s*["']storage/i.test(src)) missing.push('radar("storage")');
  if (!/\bgrab\s*\(/i.test(src)) missing.push('grab()');
  if (!/\bdrop\s*\(/i.test(src)) missing.push('drop()');
  return { ok: missing.length === 0, missing };
}
