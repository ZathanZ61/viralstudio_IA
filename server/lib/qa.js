// Controle de qualidade determinístico: verifica o projeto antes de exportar.
import { normalizeTimeline, clipLayout, totalDuration, sanitizeForVideo, layoutText, TEXT_METRICS } from '../../shared/timeline.js';
import { PRESETS, TEXT_POSITIONS } from '../../shared/presets.js';

const CTA_WORDS = /(whatsapp|chame|compre|peça|peca|garanta|aproveite|ligue|acesse|link|siga|comente|clique|reserve|agende|saiba mais|visite|\(\d{2}\)|\d{4,5}[-\s]?\d{4})/i;

export function validateProject({ project, mediaMap = {}, presetId }) {
  const preset = PRESETS[presetId || project.preset] || PRESETS.reels;
  const tl = normalizeTimeline(project.timeline, mediaMap);
  const checks = [];
  const add = (id, label, status, detail = '') => checks.push({ id, label, status, detail });

  const total = totalDuration(tl);
  if (!tl.clips.length) {
    add('vazio', 'A linha do tempo tem conteúdo', 'erro', 'Adicione fotos, vídeos ou um cartão de texto.');
    return summarize(checks, total, preset);
  }
  add('vazio', 'A linha do tempo tem conteúdo', 'ok', `${tl.clips.length} clipe(s), ${total.toFixed(1)} s.`);

  const missing = tl.clips.filter((c) => c.type === 'media' && !mediaMap[c.mediaId]);
  if (tl.music && !mediaMap[tl.music.mediaId]) missing.push({ mediaId: tl.music.mediaId });
  add('midias', 'Todas as mídias existem na biblioteca', missing.length ? 'erro' : 'ok',
    missing.length ? `${missing.length} mídia(s) foram removidas da biblioteca. Troque ou apague esses clipes.` : '');

  if (total > preset.warnSeconds) {
    add('duracao', `Duração adequada para ${preset.short}`, 'aviso',
      `${total.toFixed(0)} s é mais longo que o recomendado (${preset.warnSeconds} s). Vídeos curtos tendem a reter mais.`);
  } else if (total < 5) {
    add('duracao', `Duração adequada para ${preset.short}`, 'aviso', 'Menos de 5 s pode ficar curto demais para passar a mensagem.');
  } else {
    add('duracao', `Duração adequada para ${preset.short}`, 'ok', `${total.toFixed(1)} s.`);
  }

  // Resolução das mídias vs. formato de saída
  const low = tl.clips.filter((c) => {
    const m = mediaMap[c.mediaId];
    return c.type === 'media' && m && m.width && m.height && Math.max(m.width, m.height) < Math.max(preset.w, preset.h) * 0.5;
  });
  add('resolucao', 'Resolução das mídias é suficiente', low.length ? 'aviso' : 'ok',
    low.length ? `${low.length} mídia(s) têm resolução baixa para ${preset.w}×${preset.h} e podem ficar desfocadas.` : '');

  // Textos
  const issues = [];
  for (const t of tl.texts) {
    const clean = sanitizeForVideo(t.text);
    if (!clean) { issues.push('há um texto vazio'); continue; }
    const { lines } = layoutText(clean, t.size, preset.w, preset.h);
    if (lines.length > 4) issues.push(`o texto "${clean.slice(0, 24)}…" ocupa ${lines.length} linhas`);
    if (t.start >= total) issues.push(`o texto "${clean.slice(0, 24)}…" começa depois do fim do vídeo`);
    const readable = Math.max(1, clean.length / 17);
    if (t.duration < readable - 0.01) issues.push(`o texto "${clean.slice(0, 24)}…" fica ${t.duration.toFixed(1)} s na tela (leitura confortável: ${readable.toFixed(1)} s)`);
    if (clean !== t.text.trim()) issues.push(`o texto "${clean.slice(0, 24)}…" tem emoji/símbolo que será removido no vídeo`);
  }
  add('textos', 'Textos legíveis e dentro do vídeo', issues.length ? 'aviso' : 'ok', issues.slice(0, 3).join('; '));

  // Sobreposição de textos na mesma posição
  const overlaps = [];
  const byPos = {};
  for (const t of tl.texts) (byPos[t.position] ||= []).push(t);
  for (const [pos, list] of Object.entries(byPos)) {
    const sorted = [...list].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].start < sorted[i - 1].start + sorted[i - 1].duration - 0.05) overlaps.push(TEXT_POSITIONS[pos].label.toLowerCase());
    }
  }
  const capPosOverlap = tl.captions.length && tl.texts.some((t) => t.position === tl.captionStyle.position
    && tl.captions.some((c) => c.start < t.start + t.duration && c.end > t.start));
  if (capPosOverlap) overlaps.push('mesma posição das legendas');
  add('sobreposicao', 'Textos não se sobrepõem', overlaps.length ? 'aviso' : 'ok',
    overlaps.length ? `Há textos sobrepostos (${[...new Set(overlaps)].join(', ')}). Mude a posição ou o tempo.` : '');

  // Chamada para ação
  const lastWindowStart = Math.max(0, total - Math.max(4, total * 0.25));
  const ctaTexts = [
    ...tl.texts.filter((t) => t.start + t.duration >= lastWindowStart).map((t) => t.text),
    ...tl.clips.filter((c) => c.type === 'card').map((c) => `${c.card.title} ${c.card.subtitle}`),
    ...tl.captions.filter((c) => c.end >= lastWindowStart).map((c) => c.text),
  ].join(' ');
  add('cta', 'Há chamada para ação no final', CTA_WORDS.test(ctaTexts) ? 'ok' : 'aviso',
    CTA_WORDS.test(ctaTexts) ? '' : 'Diga o que a pessoa deve fazer (ex.: "Peça pelo WhatsApp") perto do final.');

  // Legendas
  const capIssue = tl.captions.some((c) => c.start >= total);
  add('legendas', 'Legendas presentes e dentro do vídeo', capIssue ? 'aviso' : tl.captions.length ? 'ok' : 'aviso',
    capIssue ? 'Há legendas depois do fim do vídeo.' : tl.captions.length ? `${tl.captions.length} legenda(s).` : 'Sem legendas: muita gente assiste sem som.');

  // Áudio
  const hasClipAudio = tl.clips.some((c) => c.type === 'media' && c.kind === 'video' && mediaMap[c.mediaId]?.hasAudio && !c.muted);
  add('audio', 'O vídeo tem áudio (música ou som original)', tl.music || hasClipAudio ? 'ok' : 'aviso',
    tl.music || hasClipAudio ? '' : 'Vídeo sem trilha. Adicione uma música para dar ritmo.');

  // Gancho nos primeiros segundos
  const first = clipLayout(tl.clips).items[0];
  const hookText = tl.texts.some((t) => t.start < 2) || (first.clip.type === 'card' && first.clip.card.title);
  add('gancho', 'Há texto de gancho nos primeiros 2 segundos', hookText ? 'ok' : 'aviso',
    hookText ? '' : 'Comece com uma frase forte nos 2 primeiros segundos para prender a atenção.');

  return summarize(checks, total, preset);
}

function summarize(checks, total, preset) {
  const weights = { ok: 1, aviso: 0.5, erro: 0 };
  const score = Math.round((checks.reduce((s, c) => s + weights[c.status], 0) / checks.length) * 100);
  return {
    score,
    duracao: Math.round(total * 10) / 10,
    preset: preset.id,
    erros: checks.filter((c) => c.status === 'erro').length,
    avisos: checks.filter((c) => c.status === 'aviso').length,
    podeExportar: !checks.some((c) => c.status === 'erro'),
    checks,
  };
}

export { TEXT_METRICS };
