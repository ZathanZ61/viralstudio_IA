// Converte a timeline em um comando FFmpeg e executa a exportação.
import fs from 'node:fs';
import path from 'node:path';
import {
  clipLayout, normalizeTimeline, textBlock, outlineColorFor, FADE_SECONDS, round3,
} from '../../shared/timeline.js';
import { FILTERS, TEXT_POSITIONS } from '../../shared/presets.js';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const hex0x = (hex) => `0x${String(hex).replace('#', '').toLowerCase()}`;

function alphaExpr(start, end, fade) {
  if (!fade) return null;
  const f = FADE_SECONDS;
  return `min(1,max(0,(t-${round3(start)})/${f}))*min(1,max(0,(${round3(end)}-t)/${f}))`;
}

// Gera os filtros drawtext (uma chamada por linha) e registra os arquivos de texto.
function drawTextFilters(ctx, item, W, H, { frac, anchor = 'center', start, end, fade }) {
  const block = textBlock(item, W, H, frac, anchor);
  const out = [];
  block.lines.forEach((line, i) => {
    if (!line.trim()) return;
    const name = `t${ctx.textFiles.length}.txt`;
    ctx.textFiles.push({ name, content: line });
    const parts = [
      `fontfile=${ctx.fontName}`,
      `textfile=${name}`,
      'expansion=none',
      `fontsize=${block.fontPx}`,
      `fontcolor=${hex0x(item.color)}`,
      `x='(w-text_w)/2'`,
    ];
    if (ctx.yAlign) {
      // y = linha de base exata (FFmpeg >= 6.0)
      parts.push(`y=${block.baselines[i]}`, 'y_align=baseline');
    } else {
      // FFmpeg antigo: y = topo da caixa do texto (aproximação)
      parts.push(`y=${block.baselines[i] - Math.round(0.72 * block.fontPx)}`);
    }
    if (item.box) {
      parts.push('box=1', 'boxcolor=0x000000@0.62', `boxborderw=${block.bw}`);
      if (ctx.yAlign) parts.push(`boxh=${block.boxh}`);
    } else {
      parts.push(`borderw=${block.borderw}`, `bordercolor=${hex0x(outlineColorFor(item.color))}@0.85`);
    }
    parts.push(`enable='between(t,${round3(start)},${round3(end)})'`);
    const a = alphaExpr(start, end, fade);
    if (a) parts.push(`alpha='${a}'`);
    out.push(`drawtext=${parts.join(':')}`);
  });
  return out;
}

export class RenderError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/**
 * Monta o plano de renderização (puro, sem executar nada) — facilita testes.
 * @returns {{ inputs: string[][], filterGraph: string, textFiles: {name,content}[], total: number,
 *            video: string, audio: string }}
 */
export function buildRenderPlan({ timeline, mediaMap, mediaPath, preset, fontName = 'font.ttf', hasGradients = true, yAlign = true }) {
  const tl = normalizeTimeline(timeline, mediaMap);
  if (!tl.clips.length) throw new RenderError('A linha do tempo está vazia. Adicione fotos, vídeos ou um cartão.');

  const W = even(preset.w);
  const H = even(preset.h);
  const FPS = preset.fps;
  const ctx = { textFiles: [], fontName, yAlign };
  const layout = clipLayout(tl.clips);
  const total = layout.total;

  const inputs = [];
  const filters = [];
  let inputCount = 0;
  const addInput = (args) => { inputs.push(args); return inputCount++; };

  const vLabels = [];
  const aLabels = [];

  layout.items.forEach(({ clip, index: i }) => {
    const d = round3(clip.duration);
    const grade = FILTERS[clip.filter]?.ff || '';
    const gradeStr = grade ? `,${grade}` : '';
    const vOut = `v${i}`;
    const aOut = `a${i}`;
    const tail = `tpad=stop_mode=clone:stop_duration=0.6,trim=duration=${d},setpts=PTS-STARTPTS,format=yuv420p,fps=${FPS},settb=AVTB[${vOut}]`;
    let hasClipAudio = false;
    let k;

    if (clip.type === 'card') {
      const c0 = hex0x(clip.card.c1);
      const c1 = hex0x(clip.card.c2);
      const src = hasGradients
        ? `gradients=s=${W}x${H}:c0=${c0}:c1=${c1}:x0=0:y0=0:x1=${W}:y1=${H}:d=${d + 0.7}:r=${FPS}:speed=0.006`
        : `color=c=${c0}:s=${W}x${H}:d=${d + 0.7}:r=${FPS}`;
      k = addInput(['-f', 'lavfi', '-i', src]);
      const txt = [];
      if (clip.card.title) {
        txt.push(...drawTextFilters(ctx, { text: clip.card.title, size: 84, color: clip.card.color, box: false },
          W, H, { frac: 0.5, anchor: 'bottom', start: 0, end: d, fade: true }));
      }
      if (clip.card.subtitle) {
        txt.push(...drawTextFilters(ctx, { text: clip.card.subtitle, size: 50, color: clip.card.color, box: false },
          W, H, { frac: 0.54, anchor: 'top', start: 0, end: d, fade: true }));
      }
      filters.push(`[${k}:v]setsar=1${gradeStr}${txt.length ? ',' + txt.join(',') : ''},${tail}`);
    } else {
      const meta = mediaMap[clip.mediaId];
      const file = mediaPath(clip.mediaId);
      if (!meta || !file) throw new RenderError(`Uma mídia usada na linha do tempo não existe mais (${clip.mediaId}). Remova o clipe ou importe o arquivo de novo.`);
      if (clip.kind === 'image') {
        const useKB = clip.kenburns && clip.fit === 'cover';
        if (useKB) {
          const N = Math.ceil(d * FPS) + 4;
          k = addInput(['-i', file]);
          const z = i % 2 === 0 ? `1+0.12*on/${N}` : `1.12-0.12*on/${N}`;
          filters.push(
            `[${k}:v]scale=${2 * W}:${2 * H}:force_original_aspect_ratio=increase,crop=${2 * W}:${2 * H},` +
            `zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${N}:s=${W}x${H}:fps=${FPS},setsar=1${gradeStr},${tail}`
          );
        } else {
          k = addInput(['-loop', '1', '-framerate', String(FPS), '-t', String(d + 0.7), '-i', file]);
          filters.push(coverOrContain(k, i, clip.fit, W, H, FPS, gradeStr, tail, false));
        }
      } else {
        k = addInput(['-ss', String(round3(clip.in || 0)), '-t', String(d + 0.7), '-i', file]);
        filters.push(coverOrContain(k, i, clip.fit, W, H, FPS, gradeStr, tail, true));
        hasClipAudio = !!meta.hasAudio && !clip.muted;
      }
      if (hasClipAudio) {
        filters.push(
          `[${k}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${round3(clip.volume)},` +
          `apad=whole_dur=${d},atrim=duration=${d},asetpts=PTS-STARTPTS[${aOut}]`
        );
      }
    }
    if (!hasClipAudio) {
      filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${d},asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:channel_layouts=stereo[${aOut}]`);
    }
    vLabels.push(vOut);
    aLabels.push(aOut);
  });

  // Encadeia clipes: xfade/acrossfade quando há transição; concat quando é corte seco.
  let vAcc = vLabels[0];
  let aAcc = aLabels[0];
  let accDur = tl.clips[0].duration;
  for (let i = 1; i < tl.clips.length; i++) {
    const td = round3(layout.items[i].td);
    const vNext = `vx${i}`;
    const aNext = `ax${i}`;
    if (td > 0) {
      filters.push(`[${vAcc}][${vLabels[i]}]xfade=transition=${tl.clips[i].transition.type}:duration=${td}:offset=${round3(accDur - td)},settb=AVTB[${vNext}]`);
      filters.push(`[${aAcc}][${aLabels[i]}]acrossfade=d=${td}:c1=tri:c2=tri[${aNext}]`);
      accDur += tl.clips[i].duration - td;
    } else {
      filters.push(`[${vAcc}][${vLabels[i]}]concat=n=2:v=1:a=0,settb=AVTB[${vNext}]`);
      filters.push(`[${aAcc}][${aLabels[i]}]concat=n=2:v=0:a=1[${aNext}]`);
      accDur += tl.clips[i].duration;
    }
    vAcc = vNext;
    aAcc = aNext;
  }

  // Textos e legendas por cima de tudo (tempos absolutos).
  const overlay = [];
  for (const t of tl.texts) {
    if (!t.text.trim()) continue;
    const frac = TEXT_POSITIONS[t.position].y;
    overlay.push(...drawTextFilters(ctx, t, W, H, {
      frac, start: t.start, end: Math.min(t.start + t.duration, total + 0.01), fade: t.anim === 'fade',
    }));
  }
  const cs = tl.captionStyle;
  for (const c of tl.captions) {
    if (!c.text.trim()) continue;
    overlay.push(...drawTextFilters(ctx, { text: c.text, size: cs.size, color: cs.color, box: cs.box }, W, H, {
      frac: TEXT_POSITIONS[cs.position].y, start: c.start, end: Math.min(c.end, total + 0.01), fade: false,
    }));
  }
  filters.push(`[${vAcc}]${overlay.length ? overlay.join(',') + ',' : ''}format=yuv420p[vout]`);

  // Música de fundo
  let audioLabel = aAcc;
  if (tl.music) {
    const mFile = mediaPath(tl.music.mediaId);
    const mMeta = mediaMap[tl.music.mediaId];
    if (!mFile || !mMeta) throw new RenderError('A música escolhida não existe mais na biblioteca.');
    const mi = addInput(['-stream_loop', '-1', '-i', mFile]);
    const len = Math.max(0.5, total - tl.music.start);
    const fade = tl.music.fadeOut ? `,afade=t=out:st=${round3(Math.max(0, len - 1.5))}:d=1.5` : '';
    const delay = Math.round(tl.music.start * 1000);
    filters.push(
      `[${mi}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${round3(tl.music.volume)},` +
      `atrim=duration=${round3(len)},asetpts=PTS-STARTPTS${fade}${delay > 0 ? `,adelay=${delay}|${delay}` : ''}[mus]`
    );
    // amix divide cada entrada por 2 → compensamos com volume=2; alimiter evita estouro.
    filters.push(`[${aAcc}][mus]amix=inputs=2:duration=first:dropout_transition=0,volume=2,alimiter=limit=0.97[aout]`);
    audioLabel = 'aout';
  } else {
    filters.push(`[${aAcc}]anull[aout]`);
    audioLabel = 'aout';
  }

  return {
    inputs,
    filterGraph: filters.join(';\n'),
    textFiles: ctx.textFiles,
    total: round3(total),
    video: 'vout',
    audio: audioLabel,
    size: { W, H, FPS },
  };
}

function coverOrContain(k, i, fit, W, H, FPS, gradeStr, tail, isVideo) {
  const pre = isVideo ? `fps=${FPS},` : '';
  if (fit === 'contain') {
    // fundo desfocado + imagem inteira no centro (ideal para vídeo horizontal em formato vertical)
    return (
      `[${k}:v]${pre}split=2[bg${i}][fg${i}];` +
      `[bg${i}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},scale=iw/8:ih/8,boxblur=3:2,scale=${W}:${H}:flags=bilinear,eq=brightness=-0.1[bb${i}];` +
      `[fg${i}]scale=${W}:${H}:force_original_aspect_ratio=decrease[fs${i}];` +
      `[bb${i}][fs${i}]overlay=(W-w)/2:(H-h)/2,setsar=1${gradeStr},${tail}`
    );
  }
  return `[${k}:v]${pre}scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1${gradeStr},${tail}`;
}

export function planToArgs(plan, preset, outFile, { ffmpegMajor = 0, graphFile = null } = {}) {
  const args = ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', '-filter_complex_threads', '2'];
  for (const inp of plan.inputs) args.push(...inp);
  if (graphFile) {
    // Evita o limite de tamanho da linha de comando do Windows.
    if (ffmpegMajor >= 7) args.push('-/filter_complex', graphFile);
    else args.push('-filter_complex_script', graphFile);
  } else {
    args.push('-filter_complex', plan.filterGraph);
  }
  args.push('-map', `[${plan.video}]`, '-map', `[${plan.audio}]`);
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(preset.crf), '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-r', String(plan.size.FPS));
  if (preset.maxMB) {
    // limita a taxa de bits para o arquivo final ficar abaixo do teto (ex.: WhatsApp)
    const audioBps = 128000;
    const budget = (preset.maxMB * 1024 * 1024 * 8) / Math.max(1, plan.total) - audioBps;
    const maxrate = Math.max(300000, Math.min(2800000, Math.floor(budget * 0.92)));
    args.push('-maxrate', String(maxrate), '-bufsize', String(maxrate * 2));
  }
  args.push('-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-movflags', '+faststart', '-t', String(plan.total), '-f', 'mp4', outFile);
  return args;
}

/** Executa a exportação. Grava em arquivo .part e só renomeia se tudo deu certo. */
export async function renderProject({ ffmpeg, project, mediaMap, mediaPath, preset, outFile, tmpRoot, fontFile, onProgress, signal }) {
  const info = ffmpeg.need();
  const workDir = fs.mkdtempSync(path.join(tmpRoot, 'render-'));
  const part = `${outFile}.part`;
  try {
    const plan = buildRenderPlan({
      timeline: project.timeline, mediaMap, mediaPath, preset, hasGradients: info.filters.gradients, yAlign: info.drawtextYAlign,
    });
    fs.copyFileSync(fontFile, path.join(workDir, 'font.ttf'));
    for (const tf of plan.textFiles) fs.writeFileSync(path.join(workDir, tf.name), tf.content, 'utf8');
    const graphFile = 'graph.txt';
    fs.writeFileSync(path.join(workDir, graphFile), plan.filterGraph, 'utf8');
    const args = planToArgs(plan, preset, part, { ffmpegMajor: info.major, graphFile });
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    await ffmpeg.run(args, {
      cwd: workDir, signal, timeoutMs: 60 * 60 * 1000,
      onProgress: (sec) => onProgress && onProgress(Math.min(1, sec / plan.total)),
    });
    fs.renameSync(part, outFile);
    return { duration: plan.total, size: fs.statSync(outFile).size };
  } catch (e) {
    try { fs.rmSync(part, { force: true }); } catch {}
    throw e;
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch {}
  }
}
