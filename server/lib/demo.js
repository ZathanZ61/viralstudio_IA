// Gera mídias de demonstração 100% locais (sem baixar nada): fotos, um vídeo com áudio e uma trilha.
import fs from 'node:fs';
import path from 'node:path';

const FONT_NAME = 'Poppins-Bold.ttf';

const IMAGES = [
  { file: 'demo-produto-1.jpg', label: 'Produto 1', w: 1080, h: 1920, c0: '0xff4d6d', c1: '0xff8a3d' },
  { file: 'demo-produto-2.jpg', label: 'Produto 2', w: 1080, h: 1920, c0: '0x3ee0c0', c1: '0x2563eb' },
  { file: 'demo-vitrine.jpg', label: 'Vitrine (paisagem)', w: 1600, h: 900, c0: '0x7c5cff', c1: '0xff4d6d' },
];

export async function generateDemoAssets({ ffmpeg, outDir, fontDir }) {
  fs.mkdirSync(outDir, { recursive: true });
  const info = ffmpeg.need();
  const useGradients = info.filters.gradients;
  const results = [];

  const src = (w, h, c0, c1, d, extra = '') =>
    useGradients
      ? `gradients=s=${w}x${h}:c0=${c0}:c1=${c1}:x0=0:y0=0:x1=${w}:y1=${h}:d=${d}:r=30${extra}`
      : `color=c=${c0}:s=${w}x${h}:d=${d}:r=30`;

  for (const im of IMAGES) {
    const out = path.join(outDir, im.file);
    if (!fs.existsSync(out)) {
      const fs_ = Math.round(Math.min(im.w, im.h) * 0.09);
      await ffmpeg.run([
        '-hide_banner', '-y', '-f', 'lavfi', '-i', src(im.w, im.h, im.c0, im.c1, 1),
        '-vf', `drawtext=fontfile=${FONT_NAME}:text='${im.label}':fontcolor=white:fontsize=${fs_}:x=(w-text_w)/2:y=(h-text_h)/2:borderw=3:bordercolor=black@0.35`,
        '-frames:v', '1', '-q:v', '3', out,
      ], { cwd: fontDir, timeoutMs: 60000 });
    }
    results.push({ path: out, name: im.file });
  }

  const video = path.join(outDir, 'demo-video.mp4');
  if (!fs.existsSync(video)) {
    await ffmpeg.run([
      '-hide_banner', '-y',
      '-f', 'lavfi', '-i', src(1080, 1920, '0x16a34a', '0xfacc15', 6, ':speed=0.03'),
      '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6:sample_rate=44100',
      '-vf', `drawtext=fontfile=${FONT_NAME}:text='Vídeo de demonstração':fontcolor=white:fontsize=84:x=(w-text_w)/2:y=h*0.45+40*sin(2*PI*t/3):borderw=4:bordercolor=black@0.35`,
      '-af', 'volume=0.12,afade=t=out:st=5:d=1',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p', '-r', '30',
      '-c:a', 'aac', '-b:a', '96k', '-shortest', video,
    ], { cwd: fontDir, timeoutMs: 120000 });
  }
  results.push({ path: video, name: 'demo-video.mp4' });

  const music = path.join(outDir, 'demo-trilha-sintetizada.m4a');
  if (!fs.existsSync(music)) {
    // acorde simples (Lá menor) com tremolo — trilha original, sem direitos autorais
    await ffmpeg.run([
      '-hide_banner', '-y',
      '-f', 'lavfi', '-i', 'sine=frequency=220:duration=24',
      '-f', 'lavfi', '-i', 'sine=frequency=261.63:duration=24',
      '-f', 'lavfi', '-i', 'sine=frequency=329.63:duration=24',
      '-filter_complex', '[0:a][1:a][2:a]amix=inputs=3:normalize=0,tremolo=f=3:d=0.35,volume=0.5,afade=t=in:d=1.5,afade=t=out:st=22:d=2,aformat=channel_layouts=stereo[a]',
      '-map', '[a]', '-c:a', 'aac', '-b:a', '128k', music,
    ], { cwd: fontDir, timeoutMs: 120000 }).catch(async () => {
      // versões antigas do amix não têm "normalize"
      await ffmpeg.run([
        '-hide_banner', '-y',
        '-f', 'lavfi', '-i', 'sine=frequency=220:duration=24',
        '-f', 'lavfi', '-i', 'sine=frequency=261.63:duration=24',
        '-f', 'lavfi', '-i', 'sine=frequency=329.63:duration=24',
        '-filter_complex', '[0:a][1:a][2:a]amix=inputs=3,volume=1.5,tremolo=f=3:d=0.35,afade=t=in:d=1.5,afade=t=out:st=22:d=2,aformat=channel_layouts=stereo[a]',
        '-map', '[a]', '-c:a', 'aac', '-b:a', '128k', music,
      ], { cwd: fontDir, timeoutMs: 120000 });
    });
  }
  results.push({ path: music, name: 'demo-trilha-sintetizada.m4a' });
  return results;
}
