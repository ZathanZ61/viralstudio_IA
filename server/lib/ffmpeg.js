// Integração com FFmpeg/FFprobe: detecção, análise de mídia, miniaturas e execução com progresso.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

export const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp']);
export const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi', '.3gp']);
export const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus']);

export function kindFromName(name) {
  const ext = path.extname(String(name)).toLowerCase();
  if (IMAGE_EXT.has(ext)) return 'image';
  if (VIDEO_EXT.has(ext)) return 'video';
  if (AUDIO_EXT.has(ext)) return 'audio';
  return null;
}

export class MediaError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function exe(name) {
  return process.platform === 'win32' ? `${name}.exe` : name;
}

function works(cmd) {
  try {
    const r = spawnSync(cmd, ['-version'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    return r.status === 0 && /ffmpeg|ffprobe/i.test(r.stdout || '');
  } catch {
    return false;
  }
}

function resolveBinary(name, explicit, rootDir) {
  const candidates = [];
  if (explicit) candidates.push(explicit);
  candidates.push(path.join(rootDir, 'bin', exe(name)));
  candidates.push(exe(name)); // PATH
  for (const c of candidates) {
    if (c !== exe(name) && !fs.existsSync(c)) continue;
    if (works(c)) return c;
  }
  return null;
}

export function createFfmpeg({ ffmpegPath = '', ffprobePath = '', rootDir }) {
  let cached = null;

  function info(force = false) {
    if (cached && !force) return cached;
    const bin = resolveBinary('ffmpeg', ffmpegPath, rootDir);
    const probe = resolveBinary('ffprobe', ffprobePath, rootDir);
    const result = { available: false, ffmpeg: bin, ffprobe: probe, version: null, major: 0, filters: {}, encoders: {}, drawtextYAlign: false, issues: [] };
    if (!bin) {
      result.issues.push('FFmpeg não encontrado. Instale (Windows: winget install Gyan.FFmpeg) e abra o app de novo.');
    }
    if (!probe) {
      result.issues.push('FFprobe não encontrado (vem junto com o FFmpeg).');
    }
    if (bin && probe) {
      const v = spawnSync(bin, ['-hide_banner', '-version'], { encoding: 'utf8', windowsHide: true });
      const m = /ffmpeg version\s+(\S+)/i.exec(v.stdout || '');
      result.version = m ? m[1] : 'desconhecida';
      const maj = /(\d+)\.\d+/.exec(result.version);
      result.major = maj ? Number(maj[1]) : 0;
      const f = spawnSync(bin, ['-hide_banner', '-filters'], { encoding: 'utf8', windowsHide: true, maxBuffer: 8e6 });
      for (const name of ['drawtext', 'xfade', 'zoompan', 'gradients', 'acrossfade', 'amix', 'boxblur', 'eq', 'colorchannelmixer', 'showwavespic', 'alimiter']) {
        result.filters[name] = new RegExp(`\\s${name}\\s`).test(f.stdout || '');
      }
      const dt = spawnSync(bin, ['-hide_banner', '-h', 'filter=drawtext'], { encoding: 'utf8', windowsHide: true, maxBuffer: 8e6 });
      result.drawtextYAlign = /\sy_align\s/.test(dt.stdout || '') && /\sboxh\s/.test(dt.stdout || '');
      if (!result.drawtextYAlign) result.issues.push('FFmpeg antigo: o alinhamento dos textos no vídeo exportado pode variar um pouco. Atualize para a versão mais recente.');
      const e = spawnSync(bin, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true, maxBuffer: 8e6 });
      result.encoders.libx264 = /\slibx264\s/.test(e.stdout || '');
      result.encoders.aac = /\saac\s/.test(e.stdout || '');
      const required = ['drawtext', 'xfade', 'amix', 'acrossfade'];
      const missing = required.filter((n) => !result.filters[n]);
      if (missing.length) result.issues.push(`Esta versão do FFmpeg não tem os filtros: ${missing.join(', ')}. Instale uma versão "full".`);
      if (!result.encoders.libx264) result.issues.push('Esta versão do FFmpeg não tem o codificador libx264 (H.264).');
      result.available = missing.length === 0 && result.encoders.libx264 && result.encoders.aac;
    }
    cached = result;
    return result;
  }

  function need() {
    const i = info();
    if (!i.available) throw new MediaError(i.issues[0] || 'FFmpeg indisponível.', 503);
    return i;
  }

  // Executa o FFmpeg. onProgress recebe segundos já processados da saída.
  function run(args, { cwd, onProgress, signal, timeoutMs } = {}) {
    const i = need();
    return new Promise((resolve, reject) => {
      const child = spawn(i.ffmpeg, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let tail = '';
      let buf = '';
      let killedBy = null;
      const timer = timeoutMs ? setTimeout(() => { killedBy = 'timeout'; child.kill('SIGKILL'); }, timeoutMs) : null;
      const onAbort = () => { killedBy = 'abort'; child.kill('SIGKILL'); };
      if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      }
      child.stdout.on('data', (d) => {
        buf += d.toString();
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
          if (m && onProgress) onProgress(Number(m[1]) / 1e6);
        }
      });
      child.stderr.on('data', (d) => { tail = (tail + d.toString()).slice(-6000); });
      child.on('error', (e) => { if (timer) clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        if (timer) clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        if (killedBy === 'abort') return reject(Object.assign(new Error('Cancelado.'), { canceled: true }));
        if (killedBy === 'timeout') return reject(new Error('O FFmpeg demorou demais e foi interrompido.'));
        if (code === 0) resolve({ code, tail });
        else reject(Object.assign(new Error(`FFmpeg terminou com erro (código ${code}).`), { tail, code }));
      });
    });
  }

  function probe(file) {
    const i = need();
    const r = spawnSync(i.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], {
      encoding: 'utf8', windowsHide: true, maxBuffer: 16e6, timeout: 30000,
    });
    if (r.status !== 0) throw new MediaError('Não foi possível ler este arquivo. Ele está corrompido ou em formato não suportado.');
    let data;
    try { data = JSON.parse(r.stdout); } catch { throw new MediaError('Resposta inválida do FFprobe.'); }
    const streams = data.streams || [];
    const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
    const a = streams.find((s) => s.codec_type === 'audio');
    let width = v?.width || 0;
    let height = v?.height || 0;
    const rot = Number(v?.tags?.rotate ?? (v?.side_data_list || []).find((x) => x.rotation !== undefined)?.rotation ?? 0);
    if (Math.abs(rot) % 180 === 90) [width, height] = [height, width];
    const dur = Number(data.format?.duration || v?.duration || a?.duration || 0);
    let fps = 0;
    if (v?.avg_frame_rate && v.avg_frame_rate !== '0/0') {
      const [n, d] = v.avg_frame_rate.split('/').map(Number);
      fps = d ? n / d : 0;
    }
    return { hasVideo: !!v, hasAudio: !!a, width, height, duration: dur, fps: Math.round(fps * 100) / 100, format: data.format?.format_name || '' };
  }

  // Analisa um arquivo importado, valida e cria a miniatura.
  async function analyzeMedia(filePath, originalName, outDir) {
    const kind = kindFromName(originalName);
    if (!kind) {
      throw new MediaError('Formato não suportado. Use JPG, PNG, WEBP, MP4, MOV, MKV, WEBM, MP3, WAV ou M4A. (Fotos HEIC do iPhone: converta para JPG.)');
    }
    const p = probe(filePath);
    if (kind === 'audio' && !p.hasAudio) throw new MediaError('Este arquivo não contém áudio.');
    if ((kind === 'video' || kind === 'image') && (!p.hasVideo || !(p.width > 0) || !(p.height > 0))) throw new MediaError('Este arquivo não contém uma imagem ou vídeo válido.');
    if (kind === 'video' && !(p.duration > 0)) throw new MediaError('Não consegui descobrir a duração deste vídeo.');

    const meta = {
      kind,
      duration: kind === 'image' ? 0 : Math.round(p.duration * 1000) / 1000,
      width: p.width, height: p.height, fps: p.fps, hasAudio: p.hasAudio,
    };
    let thumb = null;
    try {
      if (kind === 'image') {
        thumb = 'thumb.jpg';
        await run(['-hide_banner', '-y', '-i', filePath, '-vf', 'scale=480:-2', '-frames:v', '1', '-q:v', '4', path.join(outDir, thumb)], { timeoutMs: 60000 });
      } else if (kind === 'video') {
        thumb = 'thumb.jpg';
        const at = Math.min(1, p.duration / 2).toFixed(2);
        await run(['-hide_banner', '-y', '-ss', at, '-i', filePath, '-vf', 'scale=480:-2', '-frames:v', '1', '-q:v', '4', path.join(outDir, thumb)], { timeoutMs: 60000 });
      } else if (info().filters.showwavespic) {
        thumb = 'thumb.png';
        await run(['-hide_banner', '-y', '-i', filePath, '-filter_complex', 'aformat=channel_layouts=mono,showwavespic=s=480x120:colors=0xff6b8a', '-frames:v', '1', path.join(outDir, thumb)], { timeoutMs: 60000 });
      }
    } catch {
      thumb = null; // miniatura é opcional
      try { fs.rmSync(path.join(outDir, 'thumb.jpg'), { force: true }); fs.rmSync(path.join(outDir, 'thumb.png'), { force: true }); } catch {}
    }
    return { ...meta, thumb };
  }

  return { info, need, run, probe, analyzeMedia };
}
