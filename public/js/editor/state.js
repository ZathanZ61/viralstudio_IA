// Estado do editor: timeline, seleção, desfazer/refazer e salvamento automático.
import { normalizeTimeline, totalDuration, clipLayout, uid, round3, clamp, captionsFromText, MIN_CLIP } from '/shared/timeline.js';
import { PRESETS } from '/shared/presets.js';
import { api } from '../api.js';
import { toast } from '../ui.js';

export function createState(project, mediaList) {
  const S = {
    project,
    media: Object.fromEntries(mediaList.map((m) => [m.id, m])),
    tl: null, sel: null, t: 0, zoom: 60, saving: 'saved',
    undo: [], redo: [], listeners: new Set(),
  };
  S.tl = normalizeTimeline(project.timeline, S.media);
  const emit = (ev) => S.listeners.forEach((fn) => fn(ev));
  S.on = (fn) => { S.listeners.add(fn); return () => S.listeners.delete(fn); };
  S.emit = emit;
  S.preset = () => PRESETS[S.project.preset] || PRESETS.reels;
  S.total = () => totalDuration(S.tl);
  S.layout = () => clipLayout(S.tl.clips);

  // ---------- salvamento ----------
  let timer = null; let inflight = null; let pending = false;
  const setSaving = (s) => { S.saving = s; emit('saving'); };
  async function doSave() {
    if (inflight) { pending = true; return inflight; }
    setSaving('saving');
    inflight = api(`/api/projects/${S.project.id}`, { method: 'PUT', body: { name: S.project.name, preset: S.project.preset, timeline: S.tl } })
      .then(() => { setSaving(pending ? 'dirty' : 'saved'); })
      .catch((e) => { setSaving('error'); toast(`Não consegui salvar: ${e.message}`, 'bad'); })
      .finally(() => { inflight = null; if (pending) { pending = false; scheduleSave(0); } });
    return inflight;
  }
  function scheduleSave(ms = 900) { setSaving('dirty'); clearTimeout(timer); timer = setTimeout(doSave, ms); }
  S.saveNow = async () => { clearTimeout(timer); if (S.saving === 'saved') return; await doSave(); if (inflight) await inflight; };
  S.dispose = () => { clearTimeout(timer); };

  // ---------- alterações ----------
  let lastKey = null; let lastAt = 0;
  function validateSel() {
    const s = S.sel; if (!s) return;
    const ok = s.kind === 'clip' ? S.tl.clips.some((c) => c.id === s.id)
      : s.kind === 'text' ? S.tl.texts.some((c) => c.id === s.id)
      : s.kind === 'caption' ? S.tl.captions.some((c) => c.id === s.id)
      : s.kind === 'music' ? !!S.tl.music : false;
    if (!ok) S.sel = null;
  }
  /** quiet=true: edição de um campo (não reconstrói os painéis, para não perder o foco). */
  S.commit = (fn, { key, quiet = false } = {}) => {
    const now = Date.now();
    if (!(key && key === lastKey && now - lastAt < 800)) { S.undo.push(JSON.stringify(S.tl)); if (S.undo.length > 80) S.undo.shift(); S.redo.length = 0; }
    lastKey = key || null; lastAt = now;
    fn(S.tl);
    S.tl = normalizeTimeline(S.tl, S.media);
    const before = S.sel; validateSel();
    S.t = clamp(S.t, 0, Math.max(0, S.total()));
    scheduleSave();
    emit(quiet && before === S.sel ? 'timeline-quiet' : 'timeline');
  };
  const restore = (json) => { S.tl = normalizeTimeline(JSON.parse(json), S.media); validateSel(); S.t = clamp(S.t, 0, S.total()); lastKey = null; scheduleSave(); emit('timeline'); };
  S.doUndo = () => { if (!S.undo.length) return; S.redo.push(JSON.stringify(S.tl)); restore(S.undo.pop()); };
  S.doRedo = () => { if (!S.redo.length) return; S.undo.push(JSON.stringify(S.tl)); restore(S.redo.pop()); };
  S.select = (kind, id) => { S.sel = kind ? { kind, id } : null; emit('selection'); };
  S.seek = (t) => { S.t = clamp(t, 0, S.total()); emit('seek'); };
  S.setName = (name) => { S.project.name = name.trim().slice(0, 120) || 'Sem nome'; scheduleSave(); emit('meta'); };
  S.setPreset = (id) => { if (!PRESETS[id]) return; S.project.preset = id; scheduleSave(); emit('preset'); };
  S.selected = () => {
    const s = S.sel; if (!s) return null;
    if (s.kind === 'clip') return S.tl.clips.find((c) => c.id === s.id) || null;
    if (s.kind === 'text') return S.tl.texts.find((c) => c.id === s.id) || null;
    if (s.kind === 'caption') return S.tl.captions.find((c) => c.id === s.id) || null;
    if (s.kind === 'music') return S.tl.music;
    return null;
  };

  // ---------- operações ----------
  S.ops = {
    addMedia(m) {
      if (m.kind === 'audio') return S.ops.setMusic(m.id);
      const id = uid('clip');
      S.commit((tl) => {
        tl.clips.push({ id, type: 'media', mediaId: m.id, kind: m.kind, in: 0, duration: m.kind === 'image' ? 3 : Math.min(m.duration || 5, 8), volume: 1, muted: false, filter: 'none',
          fit: m.width && m.height && m.width > m.height * 1.15 ? 'contain' : 'cover', kenburns: m.kind === 'image', transition: { type: 'none', duration: 0.5 } });
      });
      S.sel = { kind: 'clip', id }; const it = S.layout().items.find((x) => x.clip.id === id); if (it) S.t = it.start;
      S.emit('selection'); S.emit('seek');
    },
    addCard() {
      const id = uid('clip');
      S.commit((tl) => { tl.clips.push({ id, type: 'card', duration: 3, card: { title: 'Seu título aqui', subtitle: '', c1: '#ff4d6d', c2: '#7c5cff', color: '#ffffff' }, transition: { type: 'none', duration: 0.5 } }); });
      S.sel = { kind: 'clip', id }; const it = S.layout().items.find((x) => x.clip.id === id); if (it) S.t = it.start;
      S.emit('selection'); S.emit('seek');
    },
    split() {
      const L = S.layout();
      const it = L.items.find((x) => S.t > x.start + 1e-6 && S.t < x.end - 1e-6);
      if (!it) { toast('Coloque o marcador de tempo sobre um clipe para dividi-lo.', 'bad'); return; }
      const local = round3(S.t - it.start);
      if (local < MIN_CLIP || it.clip.duration - local < MIN_CLIP) { toast('Muito perto da borda do clipe. Mova o marcador um pouco.', 'bad'); return; }
      const newId = uid('clip');
      S.commit((tl) => {
        const i = tl.clips.findIndex((c) => c.id === it.clip.id); const c = tl.clips[i];
        const second = JSON.parse(JSON.stringify(c)); second.id = newId; second.transition = { type: 'none', duration: 0.5 };
        if (c.type === 'media' && c.kind === 'video') second.in = round3((c.in || 0) + local);
        second.duration = round3(c.duration - local); c.duration = local;
        tl.clips.splice(i + 1, 0, second);
      });
      S.sel = { kind: 'clip', id: newId }; S.emit('selection');
    },
    removeSelected() {
      const s = S.sel; if (!s) return;
      S.commit((tl) => {
        if (s.kind === 'clip') tl.clips = tl.clips.filter((c) => c.id !== s.id);
        else if (s.kind === 'text') tl.texts = tl.texts.filter((c) => c.id !== s.id);
        else if (s.kind === 'caption') tl.captions = tl.captions.filter((c) => c.id !== s.id);
        else if (s.kind === 'music') tl.music = null;
      });
    },
    duplicateSelected() {
      const s = S.sel; if (!s || s.kind === 'music') return;
      const nid = uid(s.kind === 'clip' ? 'clip' : s.kind === 'text' ? 'txt' : 'cap');
      S.commit((tl) => {
        const arr = s.kind === 'clip' ? tl.clips : s.kind === 'text' ? tl.texts : tl.captions;
        const i = arr.findIndex((c) => c.id === s.id); if (i < 0) return;
        const copy = JSON.parse(JSON.stringify(arr[i])); copy.id = nid;
        if (s.kind === 'text') copy.start = round3(copy.start + 0.5);
        if (s.kind === 'caption') { const d = copy.end - copy.start; copy.start = round3(copy.end + 0.05); copy.end = round3(copy.start + d); }
        if (s.kind === 'clip') copy.transition = { type: 'none', duration: 0.5 };
        arr.splice(i + 1, 0, copy);
      });
      S.sel = { kind: s.kind, id: nid }; S.emit('selection');
    },
    moveClip(id, toIndex) {
      S.commit((tl) => {
        const i = tl.clips.findIndex((c) => c.id === id); if (i < 0) return;
        const [c] = tl.clips.splice(i, 1); tl.clips.splice(clamp(toIndex, 0, tl.clips.length), 0, c);
        if (tl.clips[0]) tl.clips[0].transition = { ...tl.clips[0].transition, type: 'none' };
      });
    },
    addText(init = {}) {
      const id = uid('txt');
      S.commit((tl) => { tl.texts.push({ id, text: 'Seu texto aqui', start: round3(Math.min(S.t, Math.max(0, S.total() - 1))), duration: 3, position: 'center', size: 72, color: '#ffffff', box: false, anim: 'fade', ...init }); });
      S.sel = { kind: 'text', id }; S.emit('selection');
    },
    setCaptionsFromText(text) {
      const total = S.total();
      if (!total) { toast('Adicione clipes antes de gerar legendas.', 'bad'); return false; }
      const caps = captionsFromText(text, total, 0);
      if (!caps.length) { toast('Cole o texto da narração para gerar as legendas.', 'bad'); return false; }
      S.commit((tl) => { tl.captions = caps; }); return true;
    },
    setMusic(mediaId) { S.commit((tl) => { tl.music = { mediaId, volume: 0.5, start: 0, fadeOut: true }; }); S.sel = { kind: 'music', id: 'music' }; S.emit('selection'); },
  };
  return S;
}
