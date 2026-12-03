// Armazenamento em arquivos (JSON + pastas). Simples, portátil e fácil de fazer backup.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defaultTimeline, normalizeTimeline, totalDuration } from '../../shared/timeline.js';
import { PRESETS, DEFAULT_PRESET } from '../../shared/presets.js';

const ID_RE = /^[pmjr]_[a-z0-9]{6,24}$/;

export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}
export function isValidId(id) {
  return typeof id === 'string' && ID_RE.test(id);
}

function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; }
    catch (e) {
      if (i >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { try { fs.unlinkSync(tmp); } catch {} throw e; }
    }
  }
}
function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export class StoreError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function createStore(dataDir) {
  const dirs = {
    projects: path.join(dataDir, 'projects'),
    media: path.join(dataDir, 'media'),
    exports: path.join(dataDir, 'exports'),
    demo: path.join(dataDir, 'demo'),
    tmp: path.join(dataDir, 'tmp'),
  };
  Object.values(dirs).forEach((d) => fs.mkdirSync(d, { recursive: true }));
  const historyFile = path.join(dataDir, 'history.json');
  const settingsFile = path.join(dataDir, 'settings.json');

  // ------------------------------ Mídias ------------------------------
  const media = {
    dir(id) {
      if (!isValidId(id)) throw new StoreError('Identificador de mídia inválido.');
      return path.join(dirs.media, id);
    },
    metaFile(id) { return path.join(this.dir(id), 'meta.json'); },
    get(id) {
      if (!isValidId(id)) return null;
      return readJson(this.metaFile(id));
    },
    filePath(id) {
      const m = this.get(id);
      return m ? path.join(this.dir(id), m.file) : null;
    },
    thumbPath(id) {
      const m = this.get(id);
      return m?.thumb ? path.join(this.dir(id), m.thumb) : null;
    },
    list() {
      const out = [];
      for (const name of fs.readdirSync(dirs.media)) {
        if (!isValidId(name)) continue;
        const m = readJson(path.join(dirs.media, name, 'meta.json'));
        if (m) out.push(m);
      }
      return out.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    },
    map() {
      const o = {};
      for (const m of this.list()) o[m.id] = m;
      return o;
    },
    begin() {
      const id = newId('m');
      fs.mkdirSync(this.dir(id), { recursive: true });
      return { id, dir: this.dir(id) };
    },
    finalize(meta) {
      writeJsonAtomic(this.metaFile(meta.id), meta);
      return meta;
    },
    abort(id) {
      try { fs.rmSync(this.dir(id), { recursive: true, force: true }); } catch {}
    },
    usedBy(id) {
      return projects.list().filter((p) => {
        const full = projects.get(p.id);
        const tl = full?.timeline;
        return tl && (tl.clips.some((c) => c.mediaId === id) || tl.music?.mediaId === id);
      });
    },
    remove(id) {
      this.dir(id);
      fs.rmSync(this.dir(id), { recursive: true, force: true });
    },
    rename(id, name) {
      const m = this.get(id);
      if (!m) throw new StoreError('Mídia não encontrada.', 404);
      m.name = String(name).slice(0, 120) || m.name;
      return this.finalize(m);
    },
  };

  // ----------------------------- Projetos -----------------------------
  const projectDir = (id) => {
    if (!isValidId(id)) throw new StoreError('Identificador de projeto inválido.');
    return path.join(dirs.projects, id);
  };
  const projectFile = (id) => path.join(projectDir(id), 'project.json');
  const versionsDir = (id) => path.join(projectDir(id), 'versions');
  const SNAPSHOT_EVERY_MS = 2 * 60 * 1000;
  const MAX_VERSIONS = 20;

  function summarize(p) {
    const tl = p.timeline || defaultTimeline();
    const firstMedia = tl.clips.find((c) => c.type === 'media');
    const firstCard = tl.clips.find((c) => c.type === 'card');
    return {
      id: p.id,
      name: p.name,
      preset: p.preset,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      duration: totalDuration(tl),
      clipCount: tl.clips.length,
      thumbMediaId: firstMedia?.mediaId || null,
      thumbColors: firstCard ? [firstCard.card.c1, firstCard.card.c2] : null,
      hasCampaign: !!p.campaign,
    };
  }

  function snapshot(id) {
    const file = projectFile(id);
    if (!fs.existsSync(file)) return;
    const dir = versionsDir(id);
    fs.mkdirSync(dir, { recursive: true });
    const snaps = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    const last = snaps[snaps.length - 1];
    if (last && Date.now() - fs.statSync(path.join(dir, last)).mtimeMs < SNAPSHOT_EVERY_MS) return;
    fs.copyFileSync(file, path.join(dir, `${Date.now()}.json`));
    const all = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    for (const old of all.slice(0, Math.max(0, all.length - MAX_VERSIONS))) fs.unlinkSync(path.join(dir, old));
  }

  const projects = {
    list() {
      const out = [];
      for (const name of fs.readdirSync(dirs.projects)) {
        if (!isValidId(name)) continue;
        const p = readJson(path.join(dirs.projects, name, 'project.json'));
        if (p) out.push(summarize(p));
      }
      return out.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    },
    get(id) {
      if (!isValidId(id)) return null;
      return readJson(projectFile(id));
    },
    create({ name, preset, timeline, campaign } = {}) {
      const id = newId('p');
      const now = new Date().toISOString();
      const project = {
        id,
        name: String(name || 'Novo vídeo').slice(0, 120),
        preset: PRESETS[preset] ? preset : DEFAULT_PRESET,
        createdAt: now,
        updatedAt: now,
        timeline: normalizeTimeline(timeline || defaultTimeline(), media.map()),
        campaign: campaign || null,
      };
      writeJsonAtomic(projectFile(id), project);
      return project;
    },
    save(id, patch) {
      const cur = this.get(id);
      if (!cur) throw new StoreError('Projeto não encontrado.', 404);
      snapshot(id);
      const next = { ...cur };
      if (patch.name !== undefined) next.name = String(patch.name).slice(0, 120) || cur.name;
      if (patch.preset !== undefined && PRESETS[patch.preset]) next.preset = patch.preset;
      if (patch.timeline !== undefined) next.timeline = normalizeTimeline(patch.timeline, media.map());
      if (patch.campaign !== undefined) next.campaign = patch.campaign;
      next.updatedAt = new Date().toISOString();
      writeJsonAtomic(projectFile(id), next);
      return next;
    },
    remove(id) {
      projectDir(id);
      fs.rmSync(projectDir(id), { recursive: true, force: true });
      fs.rmSync(path.join(dirs.exports, id), { recursive: true, force: true });
    },
    duplicate(id) {
      const cur = this.get(id);
      if (!cur) throw new StoreError('Projeto não encontrado.', 404);
      return this.create({ name: `${cur.name} (cópia)`, preset: cur.preset, timeline: cur.timeline, campaign: cur.campaign });
    },
    versions(id) {
      projectDir(id);
      const dir = versionsDir(id);
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse().map((f) => {
        const v = readJson(path.join(dir, f));
        return {
          id: f.replace('.json', ''),
          savedAt: new Date(Number(f.replace('.json', ''))).toISOString(),
          name: v?.name,
          clipCount: v?.timeline?.clips?.length ?? 0,
          duration: v?.timeline ? totalDuration(v.timeline) : 0,
        };
      });
    },
    restoreVersion(id, versionId) {
      if (!/^\d{10,16}$/.test(String(versionId))) throw new StoreError('Versão inválida.');
      const file = path.join(versionsDir(id), `${versionId}.json`);
      const v = readJson(file);
      if (!v) throw new StoreError('Versão não encontrada.', 404);
      // guarda o estado atual antes de restaurar (a restauração também é reversível)
      const cur = this.get(id);
      if (cur) {
        fs.mkdirSync(versionsDir(id), { recursive: true });
        fs.copyFileSync(projectFile(id), path.join(versionsDir(id), `${Date.now()}.json`));
      }
      const restored = { ...v, id, updatedAt: new Date().toISOString() };
      writeJsonAtomic(projectFile(id), restored);
      return restored;
    },
    exportJson(id) {
      const p = this.get(id);
      if (!p) throw new StoreError('Projeto não encontrado.', 404);
      return { format: 'viralstudio-project', version: 1, project: p };
    },
    importJson(obj) {
      const p = obj?.format === 'viralstudio-project' ? obj.project : null;
      if (!p || typeof p !== 'object') throw new StoreError('Arquivo de projeto inválido.');
      return this.create({ name: `${p.name || 'Projeto importado'} (importado)`, preset: p.preset, timeline: p.timeline, campaign: p.campaign });
    },
    exportsDir(id) {
      projectDir(id);
      const d = path.join(dirs.exports, id);
      fs.mkdirSync(d, { recursive: true });
      return d;
    },
    listExports(id) {
      projectDir(id);
      const d = path.join(dirs.exports, id);
      if (!fs.existsSync(d)) return [];
      return fs.readdirSync(d).filter((f) => f.endsWith('.mp4')).map((f) => {
        const st = fs.statSync(path.join(d, f));
        return { file: f, size: st.size, createdAt: st.mtime.toISOString() };
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
  };

  // ----------------------------- Histórico ----------------------------
  const history = {
    list(limit = 100) {
      return (readJson(historyFile, []) || []).slice(0, limit);
    },
    add(entry) {
      const all = readJson(historyFile, []) || [];
      const item = { id: newId('j'), ts: new Date().toISOString(), ...entry };
      all.unshift(item);
      writeJsonAtomic(historyFile, all.slice(0, 300));
      return item;
    },
    update(id, patch) {
      const all = readJson(historyFile, []) || [];
      const i = all.findIndex((h) => h.id === id);
      if (i >= 0) { all[i] = { ...all[i], ...patch }; writeJsonAtomic(historyFile, all); }
    },
  };

  // ---------------------------- Configurações -------------------------
  const settings = {
    get() { return readJson(settingsFile, {}) || {}; },
    set(patch) {
      const next = { ...this.get(), ...patch };
      writeJsonAtomic(settingsFile, next);
      return next;
    },
  };

  function diskUsage() {
    let total = 0;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else { try { total += fs.statSync(p).size; } catch {} }
      }
    };
    try { walk(dataDir); } catch {}
    return total;
  }

  return { dataDir, dirs, media, projects, history, settings, diskUsage, writeJsonAtomic, readJson };
}
