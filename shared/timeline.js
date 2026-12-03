// Modelo e matemática da timeline. É importado pelo navegador (pré-visualização/edição)
// E pelo servidor (exportação), garantindo que o que se vê é o que se exporta.

import { FILTERS, TRANSITIONS, TEXT_POSITIONS } from './presets.js';

export const MIN_CLIP = 0.3;
export const DEFAULT_TRANSITION = 0.5;

let _uidCounter = 0;
export function uid(prefix = 'id') {
  _uidCounter = (_uidCounter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}${_uidCounter.toString(36)}`;
}

export function clamp(v, a, b) {
  return Math.min(b, Math.max(a, v));
}

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function round3(v) {
  return Math.round(v * 1000) / 1000;
}

export function defaultTimeline() {
  return {
    version: 1,
    clips: [],
    texts: [],
    captions: [],
    captionStyle: { size: 54, position: 'bottom', color: '#ffffff', box: true },
    music: null,
  };
}

// ---------------------------------------------------------------------------
// Layout da trilha principal. Cada clipe (a partir do 2º) pode ter uma transição
// que SOBREPÕE o final do clipe anterior — igual ao xfade do FFmpeg.
// ---------------------------------------------------------------------------

export function transitionFor(clips, i) {
  if (i <= 0) return 0;
  const c = clips[i];
  const t = c.transition;
  if (!t || !t.type || t.type === 'none') return 0;
  const td = num(t.duration, DEFAULT_TRANSITION);
  return Math.max(0, Math.min(td, clips[i - 1].duration * 0.5, c.duration * 0.5));
}

export function clipLayout(clips) {
  const items = [];
  let cursor = 0;
  clips.forEach((clip, index) => {
    const td = transitionFor(clips, index);
    const start = index === 0 ? 0 : cursor - td;
    const end = start + clip.duration;
    items.push({ clip, index, start, end, td });
    cursor = end;
  });
  return { items, total: cursor };
}

export function totalDuration(tl) {
  return clipLayout(tl.clips || []).total;
}

export function clipAt(layout, t) {
  // devolve o último clipe que já começou em t (o "de cima" durante transições)
  let found = null;
  for (const it of layout.items) {
    if (t >= it.start - 1e-6 && t < it.end - 1e-6) found = it;
  }
  return found || (layout.items.length && t >= layout.total ? layout.items[layout.items.length - 1] : null);
}

// ---------------------------------------------------------------------------
// Normalização: aplica padrões e limites. Idempotente.
// ---------------------------------------------------------------------------

const HEX = /^#[0-9a-fA-F]{6}$/;

export function normalizeTimeline(input, mediaMap = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const tl = defaultTimeline();

  const clips = Array.isArray(src.clips) ? src.clips : [];
  for (const raw of clips) {
    if (!raw || typeof raw !== 'object') continue;
    const type = raw.type === 'card' ? 'card' : 'media';
    const clip = {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid('clip'),
      type,
      duration: clamp(num(raw.duration, 3), MIN_CLIP, 600),
      volume: clamp(num(raw.volume, 1), 0, 2),
      muted: !!raw.muted,
      filter: FILTERS[raw.filter] ? raw.filter : 'none',
      fit: raw.fit === 'contain' ? 'contain' : 'cover',
      transition: {
        type: TRANSITIONS[raw.transition?.type] ? raw.transition.type : 'none',
        duration: clamp(num(raw.transition?.duration, DEFAULT_TRANSITION), 0.2, 1.5),
      },
    };
    if (type === 'media') {
      if (typeof raw.mediaId !== 'string' || !raw.mediaId) continue;
      clip.mediaId = raw.mediaId;
      const meta = mediaMap[raw.mediaId];
      clip.kind = raw.kind === 'image' || meta?.kind === 'image' ? 'image' : 'video';
      if (meta && meta.kind && meta.kind !== 'audio') clip.kind = meta.kind;
      clip.in = Math.max(0, num(raw.in, 0));
      clip.kenburns = clip.kind === 'image' ? raw.kenburns !== false : false;
      if (clip.kind === 'video' && meta?.duration) {
        if (clip.in > meta.duration - MIN_CLIP) clip.in = Math.max(0, meta.duration - MIN_CLIP);
        clip.duration = Math.min(clip.duration, Math.max(MIN_CLIP, meta.duration - clip.in));
      }
    } else {
      const c = raw.card || {};
      clip.card = {
        title: String(c.title ?? '').slice(0, 200),
        subtitle: String(c.subtitle ?? '').slice(0, 200),
        c1: HEX.test(c.c1) ? c.c1 : '#ff4d6d',
        c2: HEX.test(c.c2) ? c.c2 : '#7c5cff',
        color: HEX.test(c.color) ? c.color : '#ffffff',
      };
      clip.kenburns = false;
    }
    clip.duration = round3(clip.duration);
    tl.clips.push(clip);
  }

  const texts = Array.isArray(src.texts) ? src.texts : [];
  for (const raw of texts) {
    if (!raw || typeof raw !== 'object') continue;
    const text = String(raw.text ?? '').slice(0, 400);
    tl.texts.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid('txt'),
      text,
      start: round3(Math.max(0, num(raw.start, 0))),
      duration: round3(clamp(num(raw.duration, 3), MIN_CLIP, 600)),
      position: TEXT_POSITIONS[raw.position] ? raw.position : 'center',
      size: clamp(Math.round(num(raw.size, 64)), 20, 200),
      color: HEX.test(raw.color) ? raw.color : '#ffffff',
      box: !!raw.box,
      anim: raw.anim === 'fade' ? 'fade' : 'none',
    });
  }

  const caps = Array.isArray(src.captions) ? src.captions : [];
  for (const raw of caps) {
    if (!raw || typeof raw !== 'object') continue;
    const start = Math.max(0, num(raw.start, 0));
    const end = Math.max(start + 0.2, num(raw.end, start + 2));
    tl.captions.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid('cap'),
      text: String(raw.text ?? '').slice(0, 300),
      start: round3(start),
      end: round3(end),
    });
  }
  tl.captions.sort((a, b) => a.start - b.start);

  const cs = src.captionStyle || {};
  tl.captionStyle = {
    size: clamp(Math.round(num(cs.size, 54)), 20, 140),
    position: TEXT_POSITIONS[cs.position] ? cs.position : 'bottom',
    color: HEX.test(cs.color) ? cs.color : '#ffffff',
    box: cs.box !== false,
  };

  if (src.music && typeof src.music.mediaId === 'string' && src.music.mediaId) {
    tl.music = {
      mediaId: src.music.mediaId,
      volume: clamp(num(src.music.volume, 0.5), 0, 1.5),
      start: round3(Math.max(0, num(src.music.start, 0))),
      fadeOut: src.music.fadeOut !== false,
    };
  }
  return tl;
}

// ---------------------------------------------------------------------------
// Texto: o mesmo algoritmo de quebra de linha é usado na pré-visualização e na exportação.
// ---------------------------------------------------------------------------

// Remove emojis e símbolos que a fonte do vídeo não consegue desenhar.
export function sanitizeForVideo(text) {
  return String(text ?? '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[​-‏⁠︎️\u{1F3FB}-\u{1F3FF}]/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
}

// Largura média de um caractere / tamanho da fonte, medida na Poppins Bold (0,52–0,57) + folga de segurança.
export const CHAR_WIDTH_FACTOR = 0.58;

export function fontPxFor(size, W, H) {
  return Math.round(size * (Math.min(W, H) / 1080));
}

export function maxCharsPerLine(fontPx, W) {
  return Math.max(6, Math.floor((W * 0.86) / (fontPx * CHAR_WIDTH_FACTOR)));
}

function greedyWrap(words, maxChars) {
  const out = [];
  let line = '';
  for (let w of words) {
    while (w.length > maxChars) {
      if (line) { out.push(line); line = ''; }
      out.push(w.slice(0, maxChars));
      w = w.slice(maxChars);
    }
    if (!line) line = w;
    else if ((line + ' ' + w).length <= maxChars) line += ' ' + w;
    else { out.push(line); line = w; }
  }
  if (line) out.push(line);
  return out;
}

// Quebra de linha com balanceamento: usa o MENOR limite que mantém o mesmo número de linhas,
// evitando uma última linha com uma palavra solta ("…grande / de").
export function wrapText(text, maxChars) {
  const out = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let lines = greedyWrap(words, maxChars);
    if (lines.length > 1) {
      const n = lines.length;
      const longest = Math.max(...words.map((w) => Math.min(w.length, maxChars)));
      for (let m = Math.max(longest, Math.ceil(words.join(' ').length / n)); m < maxChars; m++) {
        const t = greedyWrap(words, m);
        if (t.length === n) { lines = t; break; }
      }
    }
    out.push(...lines);
  }
  return out;
}

export function layoutText(text, size, W, H) {
  const clean = sanitizeForVideo(text);
  const fontPx = fontPxFor(size, W, H);
  const lines = wrapText(clean, maxCharsPerLine(fontPx, W));
  return { fontPx, lines };
}

// Métricas de texto (frações do tamanho da fonte), calibradas contra o drawtext do FFmpeg com Poppins Bold.
export const TEXT_METRICS = {
  boxH: 0.98,      // altura fixa da caixa de cada linha (drawtext boxh)
  gap: 0.08,       // folga entre caixas de linhas vizinhas
  baselineOff: 0.3 // a linha de base fica 0,3 em abaixo do centro da linha
};

export function outlineColorFor(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum > 0.55 ? '#000000' : '#ffffff';
}

// Geometria de um bloco de texto. Cada linha é desenhada separadamente (centralizada) com a
// LINHA DE BASE em posição fixa — resultado idêntico no FFmpeg (y_align=baseline) e na pré-visualização.
// anchor: 'center' (padrão) = centro do bloco em frac*H; 'bottom' = borda inferior; 'top' = borda superior.
export function textBlock({ text, size, box = false }, W, H, frac = 0.5, anchor = 'center') {
  const { fontPx, lines } = layoutText(text, size, W, H);
  const bw = box ? Math.round(fontPx * 0.2) : 0;
  const boxh = Math.round(fontPx * TEXT_METRICS.boxH);
  const lineH = box ? boxh + 2 * bw + Math.round(fontPx * TEXT_METRICS.gap) : Math.round(fontPx * 1.2);
  const blockH = lines.length * lineH;
  let top;
  if (anchor === 'bottom') top = frac * H - blockH;
  else if (anchor === 'top') top = frac * H;
  else top = frac * H - blockH / 2;
  top = Math.round(top);
  const baselines = lines.map((_, i) => Math.round(top + i * lineH + lineH / 2 + TEXT_METRICS.baselineOff * fontPx));
  const borderw = box ? 0 : Math.max(2, Math.round(fontPx * 0.055));
  return { fontPx, lines, bw, boxh, lineH, blockH, baselines, borderw };
}

// Opacidade do texto no tempo t (segundos, absolutos) — usada só pela pré-visualização;
// no FFmpeg a mesma curva é feita por expressão de alpha.
export const FADE_SECONDS = 0.25;
export function textAlphaAt(t, start, end, anim) {
  if (t < start || t > end) return 0;
  if (anim !== 'fade') return 1;
  return Math.max(0, Math.min(1, (t - start) / FADE_SECONDS, (end - t) / FADE_SECONDS));
}

// ---------------------------------------------------------------------------
// Legendas
// ---------------------------------------------------------------------------

export function splitIntoCues(text, maxLen = 42) {
  const sentences = String(text)
    .replace(/\r/g, '')
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const cues = [];
  for (const s of sentences) {
    if (s.length <= maxLen) { cues.push(s); continue; }
    let cur = '';
    for (const w of s.split(/\s+/)) {
      if (!cur) cur = w;
      else if ((cur + ' ' + w).length <= maxLen) cur += ' ' + w;
      else { cues.push(cur); cur = w; }
    }
    if (cur) cues.push(cur);
  }
  return cues;
}

// Distribui as frases pelo intervalo [startAt, startAt + total], proporcional ao tamanho.
export function captionsFromText(text, total, startAt = 0) {
  const cues = splitIntoCues(text);
  if (!cues.length || !(total > 0)) return [];
  const weights = cues.map((c) => Math.max(8, c.length));
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = startAt;
  return cues.map((c, i) => {
    const d = (weights[i] / sum) * total;
    const cap = { id: uid('cap'), text: c, start: round3(t), end: round3(t + d) };
    t += d;
    return cap;
  });
}

function pad(n, l = 2) { return String(n).padStart(l, '0'); }
function srtTime(sec) {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
}

export function toSrt(captions) {
  return captions
    .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
    .join('\n');
}

export function parseSrt(content) {
  const blocks = String(content).replace(/\r/g, '').replace(/^﻿/, '').split(/\n{2,}/);
  const out = [];
  const re = /(\d+):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d+):(\d{2}):(\d{2})[,.](\d{1,3})/;
  for (const b of blocks) {
    const lines = b.split('\n').map((l) => l.trim()).filter((l, idx) => l !== '' || idx > 0);
    const ti = lines.findIndex((l) => re.test(l));
    if (ti < 0) continue;
    const m = lines[ti].match(re);
    const ms = (x) => Number(String(x).padEnd(3, '0'));
    const start = +m[1] * 3600 + +m[2] * 60 + +m[3] + ms(m[4]) / 1000;
    const end = +m[5] * 3600 + +m[6] * 60 + +m[7] + ms(m[8]) / 1000;
    const text = lines.slice(ti + 1).join('\n').trim();
    if (text && end > start) out.push({ id: uid('cap'), text, start: round3(start), end: round3(end) });
  }
  return out;
}

export function formatTime(sec, withFrac = false) {
  const s = Math.max(0, sec || 0);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return withFrac ? `${pad(m)}:${r.toFixed(1).padStart(4, '0')}` : `${pad(m)}:${pad(Math.floor(r))}`;
}
