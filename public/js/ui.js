// Utilitários de interface: criação de elementos, ícones, avisos, janelas e formatação.
const SVG_NS = 'http://www.w3.org/2000/svg';

// O append() nativo escreve "null"/"false" na tela. Este ajuste ignora valores vazios e achata listas,
// para que `root.append(condicao ? elemento : null)` funcione em todas as telas.
for (const m of ['append', 'prepend']) {
  const orig = Element.prototype[m];
  Element.prototype[m] = function (...args) {
    return orig.apply(this, args.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  };
}

const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  plus: 'M12 5v14M5 12h14',
  film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4',
  library: 'M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M9 9.5h.01',
  trend: 'M3 17l6-6 4 4 8-8M15 7h6v6',
  agents: 'M12 3a4 4 0 014 4v1h1a3 3 0 013 3v5a3 3 0 01-3 3H7a3 3 0 01-3-3v-5a3 3 0 013-3h1V7a4 4 0 014-4zM9 13h.01M15 13h.01M9.5 16.5h5',
  chat: 'M4 5h16v11H9l-5 4zM8 9.5h8M8 12.5h5',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  history: 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 2',
  play: 'M7 4.5v15l12-7.5z', pause: 'M8 5v14M16 5v14',
  scissors: 'M6 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  caption: 'M3 6h18v12H3zM7 11h3M7 14h6M14 11h3',
  music: 'M9 18V5l12-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM21 16a3 3 0 11-6 0 3 3 0 016 0z',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
  check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  magic: 'M5 19L19 5M14 4l.8 2.2L17 7l-2.2.8L14 10l-.8-2.2L11 7l2.2-.8zM18 12l.6 1.6L20 14l-1.4.4L18 16l-.6-1.6L16 14l1.4-.4zM6 5l.6 1.6L8 7l-1.4.4L6 9l-.6-1.6L4 7l1.4-.4z',
  volume: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 010 7',
  mute: 'M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  alert: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  back: 'M15 5l-7 7 7 7',
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6',
  send: 'M4 12l16-8-6 16-3-7z',
  image: 'M4 5h16v14H4zM4 16l4.5-4.5 4 4L16 12l4 4M9 9.5h.01',
  video: 'M3 6h12v12H3zM15 10l6-3v10l-6-3z',
  refresh: 'M20 5v5h-5M4 19v-5h5M5.6 9A7 7 0 0118 7.5L20 10M18.4 15A7 7 0 016 16.5L4 14',
  key: 'M15 7a4 4 0 11-3.9 4.9L3 20v-3l2-2h2v-2h2l2-2A4 4 0 0115 7zM16.5 8.5h.01',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  split: 'M12 3v18M7 8l-4 4 4 4M17 8l4 4-4 4',
  card: 'M3 5h18v14H3zM7 10h10M7 14h6',
};

export function icon(name, cls = '') {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', `ic ${cls}`.trim()); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', ICONS[name] || ICONS.more);
  if (name === 'play') p.setAttribute('fill', 'currentColor');
  s.appendChild(p);
  return s;
}

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export function clear(el) { el.replaceChildren(); return el; }
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function btn(label, opts = {}) {
  const { cls = '', icon: ic, onClick, title, disabled, type = 'button' } = opts;
  return h('button', { type, class: `btn ${cls}`.trim(), title, 'aria-label': opts.aria, disabled, onClick }, ic ? icon(ic) : null, label ? h('span', {}, label) : null);
}

// ---------------- Avisos ----------------
export function toast(message, kind = '') {
  const box = document.getElementById('toasts');
  const t = h('div', { class: `toast ${kind}`, role: kind === 'bad' ? 'alert' : 'status' }, icon(kind === 'bad' ? 'alert' : 'check'), h('span', {}, message));
  box.append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 8000 : 4000);
}

// ---------------- Janelas ----------------
export function modal({ title, body, actions = [], wide = false, onClose }) {
  const prevFocus = document.activeElement;
  const back = h('div', { class: 'modal-back' });
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); prevFocus?.focus?.(); onClose?.(); };
  const box = h('div', { class: `modal ${wide ? 'wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const acts = h('div', { class: 'actions' });
  for (const a of actions) {
    acts.append(btn(a.label, { cls: a.cls, onClick: async (e) => { const r = await a.onClick?.(e, close); if (r !== false && !a.keepOpen) close(); } }));
  }
  box.append(h('h2', {}, title), body instanceof Node ? body : h('p', {}, body), actions.length ? acts : null);
  back.append(box);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  document.body.append(back);
  (box.querySelector('input,textarea,select') || box.querySelector('.btn.primary,.btn.hot') || box.querySelector('button'))?.focus();
  return { close, box };
}
export function confirmBox(title, message, { ok = 'Confirmar', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    modal({ title, body: h('p', {}, message), onClose: () => fin(false), actions: [
      { label: 'Cancelar', onClick: () => fin(false) },
      { label: ok, cls: danger ? 'danger' : 'primary', onClick: () => fin(true) },
    ] });
  });
}
export function promptBox(title, label, value = '', { ok = 'Salvar' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; resolve(v); } };
    const input = h('input', { class: 'input', value, 'aria-label': label, maxlength: 120 });
    modal({ title, body: h('div', { class: 'field' }, h('label', {}, label), input), onClose: () => fin(null), actions: [
      { label: 'Cancelar', onClick: () => fin(null) },
      { label: ok, cls: 'primary', onClick: () => { const v = input.value.trim(); if (!v) return false; fin(v); } },
    ] });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const v = input.value.trim(); if (v) { fin(v); document.querySelector('.modal-back')?.remove(); } } });
  });
}

// ---------------- Formatação ----------------
export function fmtTime(sec, frac = false) {
  const s = Math.max(0, sec || 0);
  const m = Math.floor(s / 60); const r = s - m * 60;
  return frac ? `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}` : `${String(m).padStart(2, '0')}:${String(Math.floor(r)).padStart(2, '0')}`;
}
export function fmtBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0; let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}
export function fmtDate(iso) {
  try { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return ''; }
}
export function fmtDay(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return { day: String(d).padStart(2, '0'), mon: new Date(Date.UTC(y, m - 1, d)).toLocaleString('pt-BR', { month: 'short', timeZone: 'UTC' }).replace('.', '') };
}
export function debounce(fn, ms) {
  let t; const w = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; w.flush = (...a) => { clearTimeout(t); fn(...a); }; w.cancel = () => clearTimeout(t); return w;
}
export function safeStorage() {
  return {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignora */ } },
  };
}
