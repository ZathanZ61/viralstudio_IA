// Linha do tempo: régua, trilhas, arrastar, aparar e marcador de tempo.
import { clipLayout, round3, clamp, MIN_CLIP } from '/shared/timeline.js';
import { TRANSITIONS } from '/shared/presets.js';
import { h, icon, fmtTime } from '../ui.js';
import { thumbUrl } from '../api.js';

const LABEL_W = 78;
const snap = (v) => Math.round(v * 10) / 10;

export function createTimeline(S, host, preview) {
  const playBtn = h('button', { class: 'tbtn play', type: 'button', 'aria-label': 'Reproduzir', onClick: () => preview.toggle() });
  const timeLbl = h('span', { class: 'tl-time', 'aria-live': 'off' });
  const zoom = h('input', { type: 'range', min: '15', max: '220', value: String(S.zoom), 'aria-label': 'Zoom da linha do tempo', onInput: (e) => { S.zoom = Number(e.target.value); drawAll(); } });
  const tool = (ic, label, fn) => h('button', { class: 'tbtn', type: 'button', title: label, 'aria-label': label, onClick: fn }, icon(ic), h('span', { class: 'lbl' }, label));
  const bar = h('div', { class: 'tl-bar' },
    h('button', { class: 'tbtn', type: 'button', 'aria-label': 'Ir para o início', onClick: () => { preview.pause(); S.seek(0); } }, icon('back')), playBtn, timeLbl,
    h('span', { class: 'tl-sep' }),
    tool('split', 'Dividir', () => S.ops.split()), tool('copy', 'Duplicar', () => S.ops.duplicateSelected()), tool('trash', 'Excluir', () => S.ops.removeSelected()),
    h('span', { class: 'grow' }), h('span', { class: 'tl-zoom' }, icon('clock'), zoom));

  const labels = h('div', { class: 'tl-labels' });
  const scroller = h('div', { class: 'tl-scroll' });
  const content = h('div', { class: 'tl-content' });
  scroller.append(content);
  const body = h('div', { class: 'tl-body' }, labels, scroller);
  const root = h('div', { class: 'tl' }, bar, body);
  host.append(root);

  let playhead; let rulerEl;

  function xOf(t) { return t * S.zoom; }
  function dragger(e, onMove, onEnd) {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX; let moved = false;
    const mv = (ev) => { const dx = ev.clientX - x0; if (Math.abs(dx) > 3) moved = true; onMove(dx, moved, ev); };
    const up = (ev) => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); onEnd?.(ev.clientX - x0, moved); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }
  function timeFromEvent(ev) { const r = content.getBoundingClientRect(); return clamp((ev.clientX - r.left) / S.zoom, 0, S.total()); }
  function scrubFrom(e) {
    preview.pause(); S.seek(timeFromEvent(e));
    dragger(e, (dx, m, ev) => S.seek(timeFromEvent(ev)));
  }

  function ruler(total, width) {
    const r = h('div', { class: 'tl-ruler', onPointerdown: scrubFrom });
    const steps = [0.5, 1, 2, 5, 10, 30, 60]; const step = steps.find((s) => s * S.zoom >= 64) || 60;
    for (let t = 0; t * S.zoom <= width; t += step) r.append(h('span', { class: 'tick', style: { left: `${xOf(t)}px` } }, fmtTime(t, step < 1)));
    return r;
  }

  function clipEl(it) {
    const c = it.clip; const m = S.media[c.mediaId];
    const el = h('div', { class: `tl-item clip ${c.type === 'card' ? 'card' : c.kind}${S.sel?.kind === 'clip' && S.sel.id === c.id ? ' sel' : ''}`, tabindex: '0', role: 'button', 'aria-label': `Clipe ${it.index + 1}: ${c.type === 'card' ? 'cartão de texto' : m?.name || 'mídia removida'}, ${c.duration.toFixed(1)} segundos`,
      style: { left: `${xOf(it.start)}px`, width: `${Math.max(14, c.duration * S.zoom)}px` } });
    if (c.type === 'card') el.style.background = `linear-gradient(90deg, ${c.card.c1}, ${c.card.c2})`;
    else if (m?.hasThumb) { el.style.backgroundImage = `url(${thumbUrl(c.mediaId)})`; }
    if (c.type === 'media' && !m) el.classList.add('missing');
    el.append(h('span', { class: 'cap' }, c.type === 'card' ? c.card.title || 'Cartão' : m?.name || 'Mídia removida', h('small', {}, ` ${c.duration.toFixed(1)}s`)));
    if (it.td > 0) el.append(h('span', { class: 'tr', title: `Transição: ${TRANSITIONS[c.transition.type]?.label}`, style: { width: `${it.td * S.zoom}px` } }));
    if (c.type === 'media' && c.kind === 'video') el.append(h('span', { class: 'hd l', onPointerdown: (e) => trimLeft(e, c) }));
    el.append(h('span', { class: 'hd r', onPointerdown: (e) => trimRight(e, c) }));
    el.addEventListener('pointerdown', (e) => { if (e.target.classList.contains('hd')) return; S.select('clip', c.id); reorder(e, it, el); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.select('clip', c.id); } });
    return el;
  }

  function reorder(e, it, el) {
    const L = S.layout();
    dragger(e, (dx, moved) => { if (!moved) return; el.style.transform = `translateX(${dx}px)`; el.style.zIndex = '20'; el.style.opacity = '.85'; },
      (dx, moved) => {
        el.style.transform = ''; el.style.zIndex = ''; el.style.opacity = '';
        if (!moved) { preview.pause(); S.seek(clamp(timeFromEventAt(e.clientX), it.start, it.end - 0.01)); return; }
        const center = (it.start + it.clip.duration / 2) * S.zoom + dx;
        const others = L.items.filter((x) => x.clip.id !== it.clip.id);
        const idx = others.filter((x) => (x.start + x.end) / 2 * S.zoom < center).length;
        if (idx !== it.index) S.ops.moveClip(it.clip.id, idx);
      });
  }
  function timeFromEventAt(clientX) { const r = content.getBoundingClientRect(); return (clientX - r.left) / S.zoom; }

  function trimRight(e, c) {
    S.select('clip', c.id);
    const d0 = c.duration; const meta = S.media[c.mediaId];
    const max = c.type === 'media' && c.kind === 'video' && meta?.duration ? meta.duration - (c.in || 0) : 600;
    dragger(e, (dx) => { S.commit((tl) => { const x = tl.clips.find((k) => k.id === c.id); if (x) x.duration = round3(clamp(snap(d0 + dx / S.zoom), MIN_CLIP, max)); }, { key: `trimR-${c.id}`, quiet: true }); });
  }
  function trimLeft(e, c) {
    S.select('clip', c.id);
    const d0 = c.duration; const in0 = c.in || 0;
    dragger(e, (dx) => {
      const d = clamp(snap(dx / S.zoom), -in0, d0 - MIN_CLIP);
      S.commit((tl) => { const x = tl.clips.find((k) => k.id === c.id); if (x) { x.in = round3(in0 + d); x.duration = round3(d0 - d); } }, { key: `trimL-${c.id}`, quiet: true });
    });
  }

  function textItemEl(kind, obj, start, end, label, lane) {
    const selected = S.sel?.kind === kind && S.sel.id === obj.id;
    const el = h('div', { class: `tl-item ${kind}${selected ? ' sel' : ''}`, tabindex: '0', role: 'button', 'aria-label': `${kind === 'text' ? 'Texto' : 'Legenda'}: ${label}`,
      style: { left: `${xOf(start)}px`, width: `${Math.max(14, (end - start) * S.zoom)}px`, top: `${4 + lane * 28}px` } }, h('span', { class: 'cap' }, label || '(vazio)'), h('span', { class: 'hd r' }));
    el.querySelector('.hd').addEventListener('pointerdown', (e) => {
      S.select(kind, obj.id); const d0 = end - start;
      dragger(e, (dx) => S.commit((tl) => {
        const arr = kind === 'text' ? tl.texts : tl.captions; const x = arr.find((k) => k.id === obj.id); if (!x) return;
        const nd = clamp(snap(d0 + dx / S.zoom), MIN_CLIP, 600);
        if (kind === 'text') x.duration = round3(nd); else x.end = round3(x.start + nd);
      }, { key: `dur-${obj.id}`, quiet: true }));
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('hd')) return;
      S.select(kind, obj.id); const s0 = start;
      dragger(e, (dx, moved) => { if (!moved) return; S.commit((tl) => {
        const arr = kind === 'text' ? tl.texts : tl.captions; const x = arr.find((k) => k.id === obj.id); if (!x) return;
        const ns = Math.max(0, snap(s0 + dx / S.zoom));
        if (kind === 'text') x.start = round3(ns); else { const d = x.end - x.start; x.start = round3(ns); x.end = round3(ns + d); }
      }, { key: `mv-${obj.id}`, quiet: true }); }, (dx, moved) => { if (!moved) { preview.pause(); S.seek(clamp(timeFromEventAt(e.clientX), 0, S.total())); } });
    });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.select(kind, obj.id); } });
    return el;
  }

  function lanes(items) {
    const ends = []; return items.map((it) => { let l = ends.findIndex((e) => e <= it.start + 1e-6); if (l < 0) { l = ends.length; ends.push(0); } ends[l] = it.end; return l; });
  }

  function drawAll() {
    const L = S.layout(); const total = L.total; const need = Math.max(total + 3, (scroller.clientWidth || 600) / S.zoom);
    const width = need * S.zoom;
    content.style.width = `${width}px`; content.replaceChildren();
    rulerEl = ruler(total, width); content.append(rulerEl);

    const vTrack = h('div', { class: 'track v', onPointerdown: (e) => { if (e.target === vTrack) { S.select(null); scrubFrom(e); } } });
    L.items.forEach((it) => vTrack.append(clipEl(it)));
    if (!L.items.length) vTrack.append(h('span', { class: 'track-hint' }, 'Adicione fotos e vídeos pela aba Mídias'));

    const texts = S.tl.texts.map((t) => ({ obj: t, start: t.start, end: t.start + t.duration }));
    const tl_ = lanes(texts);
    const tTrack = h('div', { class: 'track t', style: { height: `${8 + Math.max(1, Math.max(0, ...tl_) + 1) * 28}px` }, onPointerdown: (e) => { if (e.target === tTrack) { S.select(null); scrubFrom(e); } } });
    texts.forEach((x, i) => tTrack.append(textItemEl('text', x.obj, x.start, x.end, x.obj.text, tl_[i])));

    const cTrack = h('div', { class: 'track c', onPointerdown: (e) => { if (e.target === cTrack) { S.select(null); scrubFrom(e); } } });
    S.tl.captions.forEach((c) => cTrack.append(textItemEl('caption', c, c.start, c.end, c.text, 0)));

    const mTrack = h('div', { class: 'track m', onPointerdown: (e) => { if (e.target === mTrack) { S.select(null); scrubFrom(e); } } });
    if (S.tl.music) {
      const m = S.tl.music; const meta = S.media[m.mediaId];
      const el = h('div', { class: `tl-item music${S.sel?.kind === 'music' ? ' sel' : ''}`, tabindex: '0', role: 'button', 'aria-label': `Música: ${meta?.name || ''}`, style: { left: `${xOf(m.start)}px`, width: `${Math.max(20, (Math.max(total - m.start, 0.5)) * S.zoom)}px`, top: '4px' } }, h('span', { class: 'cap' }, icon('music'), ` ${meta?.name || 'Música removida'}`));
      el.addEventListener('pointerdown', (e) => { S.select('music', 'music'); const s0 = m.start; dragger(e, (dx, moved) => { if (moved) S.commit((tl) => { if (tl.music) tl.music.start = round3(Math.max(0, snap(s0 + dx / S.zoom))); }, { key: 'music-start', quiet: true }); }); });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.select('music', 'music'); } });
      mTrack.append(el);
    } else mTrack.append(h('span', { class: 'track-hint' }, 'Sem música'));

    content.append(vTrack, tTrack, cTrack, mTrack);
    playhead = h('div', { class: 'playhead', 'aria-hidden': 'true' }, h('span', { class: 'knob' })); content.append(playhead);
    labels.replaceChildren(h('div', { class: 'lab ruler-lab' }), ...[['Vídeo', 'film', vTrack], ['Texto', 'text', tTrack], ['Legenda', 'caption', cTrack], ['Música', 'music', mTrack]].map(([t, ic, el]) => h('div', { class: 'lab', style: { height: `${el.style.height || ''}` } }, icon(ic), h('span', {}, t))));
    // alturas das etiquetas acompanham as trilhas
    requestAnimationFrame(() => { [...labels.children].slice(1).forEach((lab, i) => { lab.style.height = `${[vTrack, tTrack, cTrack, mTrack][i].offsetHeight}px`; }); });
    movePlayhead(false); drawTime();
  }

  function movePlayhead(follow) {
    if (!playhead) return;
    const x = xOf(S.t); playhead.style.transform = `translateX(${x}px)`;
    if (follow) { const vw = scroller.clientWidth; if (x > scroller.scrollLeft + vw - 40) scroller.scrollLeft = x - 40; else if (x < scroller.scrollLeft) scroller.scrollLeft = Math.max(0, x - 40); }
  }
  function drawTime() { timeLbl.textContent = `${fmtTime(S.t, true)} / ${fmtTime(S.total(), true)}`; }
  function drawPlay() { playBtn.replaceChildren(icon(preview.isPlaying() ? 'pause' : 'play')); playBtn.setAttribute('aria-label', preview.isPlaying() ? 'Pausar' : 'Reproduzir'); }

  const off = S.on((ev) => {
    if (ev === 'timeline' || ev === 'timeline-quiet' || ev === 'selection' || ev === 'preset') drawAll();
    else if (ev === 'seek') { movePlayhead(true); drawTime(); }
    else if (ev === 'playhead') { movePlayhead(true); drawTime(); }
    else if (ev === 'playstate') drawPlay();
  });
  const ro = new ResizeObserver(() => drawAll()); ro.observe(scroller);
  drawAll(); drawPlay();
  return { el: root, destroy() { off(); ro.disconnect(); } };
}
