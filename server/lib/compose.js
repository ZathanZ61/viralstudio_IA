// Compositor: transforma CENAS + MÍDIAS + ESTILO em uma timeline editável.
// Totalmente determinístico (não usa IA), por isso funciona sem nenhum provedor configurado.
import {
  defaultTimeline, normalizeTimeline, clipLayout, captionsFromText, sanitizeForVideo, uid, round3, totalDuration,
} from '../../shared/timeline.js';
import { STYLES } from './templates.js';

const TRANSITION_SECONDS = 0.4;

const ROLE_TEXT = {
  gancho:    { position: 'center', size: 96, accent: true,  box: false, anim: 'fade' },
  produto:   { position: 'center', size: 80, accent: false, box: false, anim: 'fade' },
  oferta:    { position: 'center', size: 90, accent: true,  box: false, anim: 'fade' },
  beneficio: { position: 'top',    size: 64, accent: false, box: true,  anim: 'fade' },
  prova:     { position: 'top',    size: 58, accent: false, box: true,  anim: 'fade' },
};

/**
 * @param {object} p
 * @param {Array}  p.scenes  [{papel, duracao, texto_tela, subtexto?, narracao?}]
 * @param {Array}  p.media   mídias na ordem desejada [{id, kind:'image'|'video', duration, ...}]
 * @param {object} p.style   um item de STYLES
 * @param {boolean} p.captions gerar legendas a partir da narração
 * @param {string|null} p.musicId
 */
export function composeTimeline({ scenes, media = [], style = STYLES.vibrante, captions = true, musicId = null, musicVolume = 0.45 }) {
  const visual = media.filter((m) => m.kind === 'image' || m.kind === 'video');
  const tl = defaultTimeline();
  const clipForScene = [];
  const videoOffset = {}; // quanto de cada vídeo já foi usado, para não repetir o mesmo trecho
  let cardToggle = 0;
  let mediaIdx = 0;

  scenes.forEach((scene, i) => {
    const dur = Math.max(1.2, Number(scene.duracao) || 3);
    const transition = i === 0 ? { type: 'none', duration: TRANSITION_SECONDS } : { type: style.transicao, duration: TRANSITION_SECONDS };
    const common = { id: uid('clip'), duration: dur, volume: 1, muted: false, filter: style.filtro, fit: 'cover', transition };

    const isCta = scene.papel === 'cta';
    if (isCta || !visual.length) {
      const flip = cardToggle++ % 2 === 1;
      tl.clips.push({
        ...common, type: 'card', filter: 'none',
        card: {
          title: scene.texto_tela || '', subtitle: scene.subtexto || '',
          c1: flip ? style.c2 : style.c1, c2: flip ? style.c1 : style.c2, color: style.text,
        },
      });
      clipForScene.push({ scene, hasOwnText: true });
      return;
    }

    const m = visual[mediaIdx++ % visual.length];
    if (m.kind === 'image') {
      tl.clips.push({
        ...common, type: 'media', mediaId: m.id, kind: 'image', kenburns: true,
        fit: m.width && m.height && m.width > m.height * 1.15 ? 'contain' : 'cover',
      });
    } else {
      const used = videoOffset[m.id] || 0;
      const avail = Math.max(0, (m.duration || 0) - used);
      let start = used;
      if (avail < Math.min(dur, 2)) start = 0; // acabou o vídeo: recomeça
      const maxDur = Math.max(0.5, (m.duration || dur) - start);
      const d = Math.min(dur, maxDur);
      videoOffset[m.id] = start + d;
      tl.clips.push({
        ...common, type: 'media', mediaId: m.id, kind: 'video', in: round3(start), duration: round3(d),
        fit: m.width && m.height && m.width > m.height * 1.15 ? 'contain' : 'cover',
        muted: !!musicId, // com música de fundo, o som original some para não competir
      });
    }
    clipForScene.push({ scene, hasOwnText: false });
  });

  // Textos e legendas dependem dos tempos reais (com transições sobrepostas)
  const layout = clipLayout(normalizeTimeline(tl).clips);
  layout.items.forEach((it, i) => {
    const info = clipForScene[i];
    if (!info) return;
    const nextTd = layout.items[i + 1]?.td || 0;
    const visStart = it.start + (it.td ? 0 : 0);
    const visEnd = it.end - nextTd;
    const visible = Math.max(0.6, visEnd - visStart);
    const role = ROLE_TEXT[info.scene.papel];
    const text = sanitizeForVideo(info.scene.texto_tela || '');
    if (!info.hasOwnText && role && text) {
      tl.texts.push({
        id: uid('txt'), text, start: round3(visStart + 0.15), duration: round3(Math.max(0.8, visible - 0.3)),
        position: role.position, size: role.size, color: role.accent ? style.accent : style.text, box: role.box, anim: role.anim,
      });
    }
    if (captions && info.scene.narracao) {
      tl.captions.push(...captionsFromText(sanitizeForVideo(info.scene.narracao), Math.max(0.8, visible - 0.2), visStart + 0.1));
    }
  });

  // Quando há texto de cena no centro/topo, as legendas ficam embaixo. Sem narração, nada é gerado.
  tl.captionStyle = { size: 50, position: 'bottom', color: '#ffffff', box: true };
  if (musicId) tl.music = { mediaId: musicId, volume: musicVolume, start: 0, fadeOut: true };

  const timeline = normalizeTimeline(tl, Object.fromEntries(media.map((m) => [m.id, m])));
  return {
    timeline,
    stats: {
      clipes: timeline.clips.length,
      duracao: round3(totalDuration(timeline)),
      textos: timeline.texts.length,
      legendas: timeline.captions.length,
      cartoes: timeline.clips.filter((c) => c.type === 'card').length,
      comMidia: timeline.clips.filter((c) => c.type === 'media').length,
    },
  };
}

// Ajustes automáticos de qualidade (usado pelo agente de edição). Devolve a timeline corrigida + lista de mudanças.
export function autoFixTimeline(input, mediaMap = {}) {
  const tl = normalizeTimeline(input, mediaMap);
  const changes = [];
  const total = totalDuration(tl);

  tl.texts = tl.texts.filter((t) => {
    if (!sanitizeForVideo(t.text)) { changes.push('Removi um texto vazio.'); return false; }
    return true;
  });

  for (const t of tl.texts) {
    const clean = sanitizeForVideo(t.text);
    if (clean !== t.text) { t.text = clean; changes.push(`Removi emojis/símbolos do texto "${clean.slice(0, 24)}".`); }
    const need = Math.max(1, clean.length / 17);
    if (t.duration < need) {
      const room = Math.max(0, total - t.start);
      const nd = Math.min(need, room);
      if (nd > t.duration) { changes.push(`Estendi "${clean.slice(0, 24)}" de ${t.duration.toFixed(1)} s para ${nd.toFixed(1)} s (tempo de leitura).`); t.duration = round3(nd); }
    }
    if (t.start + t.duration > total + 0.01) {
      const nd = Math.max(0.5, total - t.start);
      if (nd !== t.duration) { t.duration = round3(nd); changes.push(`Ajustei "${clean.slice(0, 24)}" para terminar junto com o vídeo.`); }
    }
  }

  const caps = [...tl.captions].sort((a, b) => a.start - b.start);
  for (let i = 0; i < caps.length; i++) {
    if (caps[i].end > total) { caps[i].end = round3(total); changes.push('Cortei uma legenda que passava do fim do vídeo.'); }
    if (i > 0 && caps[i].start < caps[i - 1].end) {
      caps[i - 1].end = round3(Math.max(caps[i - 1].start + 0.3, caps[i].start));
      changes.push('Corrigi legendas sobrepostas.');
    }
  }
  tl.captions = caps.filter((c) => c.end - c.start >= 0.2 && c.start < total);
  return { timeline: normalizeTimeline(tl, mediaMap), changes: [...new Set(changes)] };
}
