// Pré-visualização: reproduz a timeline no navegador usando a MESMA geometria de texto do exportador.
import { clipLayout, textBlock, textAlphaAt, outlineColorFor, FADE_SECONDS } from '/shared/timeline.js';
import { FILTERS, TEXT_POSITIONS } from '/shared/presets.js';
import { h, toast } from '../ui.js';
import { mediaUrl, thumbUrl } from '../api.js';

// Posição das linhas no vídeo exportado (medido no FFmpeg com Poppins Bold), em frações do tamanho da fonte
const ASC = 1.05;      // topo da linha de texto até a linha de base
const LINE = 1.4;      // altura da linha de texto
const BOX_TOP = 0.91;  // caixa: da linha de base até o topo
const BOX_H = 1.37;    // altura total da caixa

function lineEl(text, item, blk, i, scale, alpha, boxed) {
  const fp = blk.fontPx * scale;
  const base = blk.baselines[i] * scale;
  const d = h('div', { style: { position: 'absolute', left: '0', right: '0', textAlign: 'center', whiteSpace: 'pre', fontFamily: 'Poppins, sans-serif', fontWeight: '700', fontSize: `${fp}px`, opacity: String(alpha), pointerEvents: 'none' } });
  if (boxed) {
    d.style.top = `${base - BOX_TOP * fp}px`; d.style.height = `${BOX_H * fp}px`; d.style.lineHeight = `${BOX_H * fp}px`;
    d.append(h('span', { style: { display: 'inline-block', height: '100%', padding: '0 0.2em', background: 'rgba(0,0,0,.62)', color: item.color } }, h('span', { style: { position: 'relative', top: '-0.125em' } }, text)));
  } else {
    d.style.top = `${base - ASC * fp}px`; d.style.height = `${LINE * fp}px`; d.style.lineHeight = `${LINE * fp}px`;
    const sw = Math.max(2, blk.borderw) * 2 * scale;
    d.append(h('span', { style: { color: item.color, WebkitTextStroke: `${sw}px ${outlineColorFor(item.color)}`, paintOrder: 'stroke fill' } }, text));
  }
  return d;
}

function renderLines(container, item, W, H, scale, alpha, frac, anchor) {
  container.replaceChildren();
  if (alpha <= 0.01 || !String(item.text).trim()) return;
  const blk = textBlock(item, W, H, frac, anchor);
  blk.lines.forEach((ln, i) => { if (ln.trim()) container.append(lineEl(ln, item, blk, i, scale, alpha, !!item.box)); });
}

export function createPreview(S, host) {
  const stage = h('div', { class: 'stage', 'aria-label': 'Pré-visualização do vídeo' });
  const mediaLayer = h('div', { class: 'layer' });
  const overLayer = h('div', { class: 'layer' });
  const safe = h('div', { class: 'safe', 'aria-hidden': 'true' });
  const empty = h('div', { class: 'stage-empty' }, h('strong', {}, 'Linha do tempo vazia'), h('span', {}, 'Clique em uma foto ou vídeo na aba Mídias para começar.'));
  stage.append(mediaLayer, overLayer, safe, empty);
  const wrap = h('div', { class: 'stage-wrap' }, stage);
  host.append(wrap);

  let scale = 1; let playing = false; let raf = 0; let lastTs = 0; let warned = false; let overSig = '';
  const pool = new Map();
  const music = new Audio(); music.preload = 'auto';

  function fit() {
    const P = S.preset(); const r = wrap.getBoundingClientRect();
    const availW = Math.max(40, r.width - 8); const availH = Math.max(40, r.height - 8);
    const w = Math.min(availW, availH * (P.w / P.h));
    stage.style.width = `${w}px`; stage.style.height = `${w * (P.h / P.w)}px`;
    scale = w / P.w; overSig = '';
  }
  const ro = new ResizeObserver(() => { fit(); render(); });
  ro.observe(wrap);

  function safePlay(v) {
    const p = v.play(); if (p?.catch) p.catch(() => { if (!v.muted) { v.muted = true; v.play().catch(() => {}); if (!warned) { warned = true; toast('O navegador bloqueou o som da pré-visualização. Clique em reproduzir de novo.', 'bad'); } } });
  }

  function makeClipEl(it) {
    const c = it.clip; const meta = S.media[c.mediaId];
    const el = h('div', { class: 'pclip' });
    const rec = { el, vid: null, text: null, sig: '' };
    if (c.type === 'card') {
      el.style.background = `linear-gradient(135deg, ${c.card.c1}, ${c.card.c2})`;
      rec.text = h('div', { class: 'layer' }); rec.text2 = h('div', { class: 'layer' }); el.append(rec.text, rec.text2);
    } else {
      const fg = c.kind === 'video' ? h('video', { playsinline: '', preload: 'auto', src: mediaUrl(c.mediaId) }) : h('img', { src: mediaUrl(c.mediaId), alt: '' });
      fg.className = 'pmedia'; if (c.kind === 'video') rec.vid = fg;
      if (c.fit === 'contain') {
        const bg = h('img', { class: 'pmedia pbg', src: thumbUrl(c.mediaId), alt: '' });
        el.append(bg); fg.style.objectFit = 'contain';
      } else fg.style.objectFit = 'cover';
      rec.fg = fg; el.append(fg);
    }
    mediaLayer.append(el);
    return rec;
  }

  function styleClip(rec, it, t, active, opacity) {
    const c = it.clip; const el = rec.el;
    el.style.display = active ? '' : 'none';
    el.style.zIndex = String(it.index + 1);
    el.style.opacity = String(opacity);
    el.style.filter = FILTERS[c.filter]?.css || '';
    if (c.type === 'media' && c.kind === 'image' && rec.fg) {
      const p = Math.min(1, Math.max(0, (t - it.start) / c.duration));
      const s = c.kenburns && c.fit === 'cover' ? (it.index % 2 === 0 ? 1 + 0.12 * p : 1.12 - 0.12 * p) : 1;
      rec.fg.style.transform = `scale(${s})`;
    }
    if (rec.vid) {
      const target = (c.in || 0) + Math.max(0, t - it.start);
      const m = S.media[c.mediaId];
      rec.vid.muted = !!c.muted || !m?.hasAudio; rec.vid.volume = Math.min(1, Math.max(0, c.volume));
      if (active && playing) {
        if (rec.vid.paused) safePlay(rec.vid);
        if (Math.abs(rec.vid.currentTime - target) > 0.4) rec.vid.currentTime = target;
      } else {
        if (!rec.vid.paused) rec.vid.pause();
        if (Math.abs(rec.vid.currentTime - (active ? target : (c.in || 0))) > 0.06) { try { rec.vid.currentTime = active ? target : (c.in || 0); } catch { /* ainda carregando */ } }
      }
    }
    if (c.type === 'card' && active) {
      const P = S.preset(); const lt = t - it.start;
      const a = textAlphaAt(lt, 0, c.duration, 'fade');
      const sig = `${c.card.title}|${c.card.subtitle}|${c.card.color}|${a.toFixed(2)}|${scale.toFixed(3)}|${P.id}`;
      if (sig !== rec.sig) {
        rec.sig = sig;
        renderLines(rec.text, { text: c.card.title, size: 84, color: c.card.color, box: false }, P.w, P.h, scale, a, 0.5, 'bottom');
        renderLines(rec.text2, { text: c.card.subtitle, size: 50, color: c.card.color, box: false }, P.w, P.h, scale, a, 0.54, 'top');
      }
    }
  }

  function renderAudio(t, total) {
    const m = S.tl.music; const meta = m && S.media[m.mediaId];
    if (!m || !meta) { if (!music.paused) music.pause(); return; }
    if (music.dataset.id !== m.mediaId) { music.src = mediaUrl(m.mediaId); music.dataset.id = m.mediaId; }
    music.volume = Math.min(1, m.volume);
    const local = t - m.start;
    if (playing && local >= 0 && t < total) {
      const target = meta.duration ? local % meta.duration : local;
      if (music.paused) { music.currentTime = target; safePlay(music); }
      else if (Math.abs(music.currentTime - target) > 0.5 && Math.abs(music.currentTime - target) < (meta.duration || 1e9) - 0.5) music.currentTime = target;
    } else if (!music.paused) music.pause();
  }

  function render() {
    const P = S.preset(); const L = clipLayout(S.tl.clips); const total = L.total;
    const t = Math.min(S.t, Math.max(0, total - 0.001));
    empty.style.display = L.items.length ? 'none' : '';
    const active = L.items.filter((it) => t >= it.start - 1e-6 && t < it.end - 1e-6);
    const warm = L.items.filter((it) => it.start > t && it.start - t < 1.5);
    const want = new Set([...active, ...warm].map((it) => it.clip.id));
    for (const [id, rec] of pool) if (!want.has(id)) { rec.vid?.pause(); rec.el.remove(); pool.delete(id); }
    const top = active[active.length - 1];
    for (const it of [...active, ...warm]) {
      let rec = pool.get(it.clip.id); if (!rec) { rec = makeClipEl(it); pool.set(it.clip.id, rec); }
      const isActive = active.includes(it);
      let op = 1;
      if (it === top && it.td > 0 && t < it.start + it.td) op = Math.max(0, Math.min(1, (t - it.start) / it.td));
      styleClip(rec, it, t, isActive, op);
    }
    // Textos e legendas
    const parts = []; const items = [];
    for (const tx of S.tl.texts) { const a = textAlphaAt(t, tx.start, tx.start + tx.duration, tx.box ? 'none' : tx.anim); if (a > 0 && tx.text.trim()) { items.push({ it: tx, a, frac: TEXT_POSITIONS[tx.position].y, anchor: 'center' }); parts.push(`${tx.id}:${tx.text}:${tx.size}:${tx.color}:${tx.box}:${tx.position}:${a.toFixed(2)}`); } }
    const cs = S.tl.captionStyle;
    for (const c of S.tl.captions) if (t >= c.start && t <= c.end && c.text.trim()) { items.push({ it: { text: c.text, size: cs.size, color: cs.color, box: cs.box }, a: 1, frac: TEXT_POSITIONS[cs.position].y, anchor: 'center' }); parts.push(`${c.id}:${c.text}:${cs.size}:${cs.color}:${cs.box}:${cs.position}`); }
    const sig = `${P.id}|${scale.toFixed(3)}|${parts.join('#')}`;
    if (sig !== overSig) {
      overSig = sig; overLayer.replaceChildren();
      for (const x of items) { const l = h('div', { class: 'layer' }); renderLines(l, x.it, P.w, P.h, scale, x.a, x.frac, x.anchor); overLayer.append(l); }
    }
    renderAudio(t, total);
  }

  function tick(ts) {
    if (!playing) return;
    const dt = Math.min(0.1, (ts - lastTs) / 1000); lastTs = ts;
    const total = S.total();
    S.t = Math.min(total, S.t + dt);
    S.emit('playhead'); render();
    if (S.t >= total) return pause();
    raf = requestAnimationFrame(tick);
  }
  function play() {
    const total = S.total(); if (!total) return;
    if (S.t >= total - 0.05) S.t = 0;
    playing = true; lastTs = performance.now(); raf = requestAnimationFrame(tick); S.emit('playstate');
  }
  function pause() {
    playing = false; cancelAnimationFrame(raf);
    for (const rec of pool.values()) rec.vid?.pause(); music.pause();
    render(); S.emit('playstate');
  }

  const off = S.on((ev) => { if (ev === 'preset') { fit(); } if (['timeline', 'timeline-quiet', 'seek', 'preset', 'selection'].includes(ev)) render(); });
  fit(); render();
  return {
    play, pause, toggle: () => (playing ? pause() : play()), isPlaying: () => playing, render,
    destroy() { playing = false; cancelAnimationFrame(raf); off(); ro.disconnect(); for (const rec of pool.values()) { rec.vid?.pause(); } music.pause(); music.removeAttribute('src'); pool.clear(); },
    toggleSafe(on) { safe.style.display = on ? 'block' : 'none'; },
  };
}
