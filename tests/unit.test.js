import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeTimeline, clipLayout, totalDuration, wrapText, sanitizeForVideo, captionsFromText, toSrt, parseSrt, splitIntoCues, textBlock,
} from '../shared/timeline.js';
import { PRESETS } from '../shared/presets.js';
import { createSecrets } from '../server/lib/secrets.js';
import { createStore, isValidId } from '../server/lib/store.js';
import { parseDotEnv, buildConfig, assertSafeToListen } from '../server/lib/config.js';
import { buildRenderPlan, planToArgs, RenderError } from '../server/lib/render.js';
import { validateProject } from '../server/lib/qa.js';
import { easterSunday, nthWeekday, commercialCalendar, parseTrendsRss } from '../server/lib/trends.js';
import { composeTimeline, autoFixTimeline } from '../server/lib/compose.js';
import { STYLES, getTemplate, TEMPLATES } from '../server/lib/templates.js';
import { extractJson, createAI } from '../server/ai/manager.js';
import { localReply } from '../server/ai/chat.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vs-test-'));
const MEDIA = { m_aaaaaaaaaaaa: { id: 'm_aaaaaaaaaaaa', kind: 'image', width: 1080, height: 1920 }, m_bbbbbbbbbbbb: { id: 'm_bbbbbbbbbbbb', kind: 'video', duration: 6, hasAudio: true, width: 1080, height: 1920 } };

test('timeline: normalização aplica limites e remove clipes sem mídia', () => {
  const tl = normalizeTimeline({ clips: [{ type: 'media', mediaId: 'm_aaaaaaaaaaaa', duration: 9999 }, { type: 'media' }, null, { type: 'card', duration: -5, card: { title: 'x'.repeat(500) } }] }, MEDIA);
  assert.equal(tl.clips.length, 2);
  assert.equal(tl.clips[0].duration, 600);
  assert.equal(tl.clips[1].duration, 0.3);
  assert.equal(tl.clips[1].card.title.length, 200);
  assert.deepEqual(normalizeTimeline(tl, MEDIA), tl, 'idempotente');
});

test('timeline: duração do vídeo é limitada pela mídia', () => {
  const tl = normalizeTimeline({ clips: [{ type: 'media', mediaId: 'm_bbbbbbbbbbbb', in: 4, duration: 10 }] }, MEDIA);
  assert.equal(tl.clips[0].duration, 2);
});

test('timeline: transições sobrepõem clipes e reduzem a duração total', () => {
  const tl = normalizeTimeline({ clips: [
    { type: 'card', duration: 3, card: {} },
    { type: 'card', duration: 3, card: {}, transition: { type: 'fade', duration: 0.5 } },
    { type: 'card', duration: 3, card: {} },
  ] });
  const L = clipLayout(tl.clips);
  assert.equal(L.total, 8.5);
  assert.equal(L.items[1].start, 2.5);
  assert.equal(L.items[2].start, 5.5);
});

test('texto: quebra balanceada, sem palavra órfã, e palavras longas são partidas', () => {
  assert.deepEqual(wrapText('Pizzaria do Zé traz pizza grande de calabresa', 29), ['Pizzaria do Zé traz pizza', 'grande de calabresa']);
  assert.deepEqual(wrapText('Oferta', 20), ['Oferta']);
  assert.ok(wrapText('Supercalifragilisticexpialidocious', 10).every((l) => l.length <= 10));
  assert.ok(wrapText('a\n\nb', 10).includes(''));
});

test('texto: emojis são removidos para o vídeo', () => {
  assert.equal(sanitizeForVideo('Oferta 🔥🔥 imperdível ✨'), 'Oferta imperdível');
});

test('texto: geometria usa a mesma função para preview e exportação', () => {
  const b = textBlock({ text: 'Peça agora pelo WhatsApp', size: 60, box: true }, 1080, 1920, 0.7, 'center');
  assert.ok(b.lines.length >= 1 && b.baselines.length === b.lines.length);
  assert.ok(b.baselines[0] > 0 && b.baselines.at(-1) < 1920);
  assert.equal(b.borderw, 0);
});

test('legendas: distribuição cobre toda a duração e SRT faz ida e volta', () => {
  const caps = captionsFromText('Primeira frase. Segunda frase um pouco maior! Terceira?', 12, 0);
  assert.equal(caps.length, 3);
  assert.equal(caps[0].start, 0);
  assert.ok(Math.abs(caps.at(-1).end - 12) < 0.01);
  const back = parseSrt(toSrt(caps));
  assert.equal(back.length, 3);
  assert.equal(back[1].text, caps[1].text);
  assert.ok(splitIntoCues('x '.repeat(100), 20).every((c) => c.length <= 20));
});

test('SRT: aceita BOM, CRLF e vírgula/ponto nos milissegundos', () => {
  const srt = '﻿1\r\n00:00:01.500 --> 00:00:03,000\r\nOlá\r\nmundo\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nTchau\r\n';
  const c = parseSrt(srt);
  assert.equal(c.length, 2);
  assert.equal(c[0].start, 1.5);
  assert.equal(c[0].text, 'Olá\nmundo');
});

test('cofre: criptografa em disco e nunca guarda a chave em texto puro', () => {
  const dir = tmp();
  const s = createSecrets(dir);
  s.set('ai:x', 'sk-segredo-1234567890');
  assert.equal(s.get('ai:x'), 'sk-segredo-1234567890');
  assert.equal(s.mask('ai:x'), '••••••••7890');
  const raw = fs.readFileSync(path.join(dir, 'secrets.enc.json'), 'utf8');
  assert.ok(!raw.includes('sk-segredo'));
  assert.equal(createSecrets(dir).get('ai:x'), 'sk-segredo-1234567890', 'persiste com a chave local');
  assert.equal(createSecrets(dir, 'outra-senha').get('ai:x'), null, 'chave errada não decifra');
  s.delete('ai:x'); assert.equal(s.has('ai:x'), false);
});

test('armazenamento: projetos, versões, restauração, backup e identificadores seguros', () => {
  const store = createStore(tmp());
  const p = store.projects.create({ name: 'Teste', preset: 'tiktok' });
  assert.equal(p.preset, 'tiktok');
  store.projects.save(p.id, { name: 'Renomeado' });
  store.projects.save(p.id, { timeline: { clips: [{ type: 'card', duration: 2, card: { title: 'A' } }] } });
  const v = store.projects.versions(p.id);
  assert.ok(v.length >= 1);
  const restored = store.projects.restoreVersion(p.id, v.at(-1).id);
  assert.equal(restored.name, 'Teste');
  const bk = store.projects.exportJson(p.id);
  assert.equal(store.projects.importJson(bk).name, 'Teste (importado)');
  assert.equal(store.projects.duplicate(p.id).name, 'Teste (cópia)');
  assert.equal(isValidId('../etc/passwd'), false);
  assert.throws(() => store.media.dir('../x'));
  store.projects.remove(p.id);
  assert.equal(store.projects.get(p.id), null);
});

test('configuração: .env, host público exige senha', () => {
  assert.deepEqual(parseDotEnv('A=1\n# c\nB="x y"\nC=2 # nota\n'), { A: '1', B: 'x y', C: '2' });
  assert.throws(() => assertSafeToListen(buildConfig({ HOST: '0.0.0.0' }), {}), /APP_PASSWORD/);
  assert.doesNotThrow(() => assertSafeToListen(buildConfig({ HOST: '0.0.0.0', APP_PASSWORD: 'x' }), {}));
  assert.doesNotThrow(() => assertSafeToListen(buildConfig({}), {}));
});

test('exportação: plano do FFmpeg para foto + vídeo + cartão + texto + música', () => {
  const tl = { clips: [
    { type: 'media', mediaId: 'm_aaaaaaaaaaaa', kind: 'image', duration: 3, kenburns: true },
    { type: 'media', mediaId: 'm_bbbbbbbbbbbb', kind: 'video', duration: 4, in: 1, transition: { type: 'slideleft', duration: 0.5 } },
    { type: 'card', duration: 2, card: { title: 'Fim', subtitle: 'zap' }, transition: { type: 'fadeblack', duration: 0.5 } },
  ], texts: [{ text: 'Olá', start: 0.5, duration: 2 }], captions: [{ text: 'legenda', start: 1, end: 2 }], music: { mediaId: 'm_bbbbbbbbbbbb', volume: 0.5 } };
  const plan = buildRenderPlan({ timeline: tl, mediaMap: MEDIA, mediaPath: (id) => `/x/${id}.bin`, preset: PRESETS.reels });
  assert.equal(plan.total, 8);
  assert.match(plan.filterGraph, /xfade=transition=slideleft/);
  assert.match(plan.filterGraph, /acrossfade/);
  assert.match(plan.filterGraph, /zoompan/);
  assert.match(plan.filterGraph, /amix=inputs=2/);
  assert.ok(plan.textFiles.length >= 4);
  assert.ok(!plan.filterGraph.includes('Olá'), 'texto do usuário vai em arquivo, não no filtro (evita injeção)');
  const args = planToArgs(plan, PRESETS.whatsapp, 'out.mp4', { ffmpegMajor: 6, graphFile: 'graph.txt' });
  assert.ok(args.includes('-filter_complex_script') && args.includes('-maxrate'));
  assert.ok(planToArgs(plan, PRESETS.reels, 'o.mp4', { ffmpegMajor: 7, graphFile: 'g.txt' }).includes('-/filter_complex'));
});

test('exportação: erros claros para timeline vazia e mídia removida', () => {
  assert.throws(() => buildRenderPlan({ timeline: { clips: [] }, mediaMap: {}, mediaPath: () => null, preset: PRESETS.reels }), RenderError);
  const tl = { clips: [{ type: 'media', mediaId: 'm_aaaaaaaaaaaa', kind: 'image', duration: 3 }] };
  assert.throws(() => buildRenderPlan({ timeline: tl, mediaMap: MEDIA, mediaPath: () => null, preset: PRESETS.reels }), /não existe mais/);
});

test('controle de qualidade: detecta vazio, falta de CTA e mídia ausente', () => {
  assert.equal(validateProject({ project: { timeline: { clips: [] } }, mediaMap: {} }).podeExportar, false);
  const r = validateProject({ project: { timeline: { clips: [{ type: 'card', duration: 3, card: { title: 'Oi' } }] } }, mediaMap: {}, presetId: 'reels' });
  assert.ok(r.checks.find((c) => c.id === 'cta').status === 'aviso');
  const miss = validateProject({ project: { timeline: { clips: [{ type: 'media', mediaId: 'm_cccccccccccc', kind: 'image', duration: 3 }] } }, mediaMap: {} });
  assert.equal(miss.podeExportar, false);
});

test('tendências: Páscoa, Dia das Mães, Black Friday e RSS', () => {
  assert.equal(easterSunday(2026).toISOString().slice(0, 10), '2026-04-05');
  assert.equal(easterSunday(2025).toISOString().slice(0, 10), '2025-04-20');
  assert.equal(nthWeekday(2026, 5, 0, 2).toISOString().slice(0, 10), '2026-05-10');
  assert.equal(nthWeekday(2026, 11, 5, 4).toISOString().slice(0, 10), '2026-11-27');
  const cal = commercialCalendar(new Date(2026, 10, 1), 60);
  assert.ok(cal.some((e) => e.nome === 'Black Friday' && e.data === '2026-11-27'));
  assert.ok(cal.some((e) => e.nome === 'Natal'));
  const rss = '<rss><channel><item><title>Copa &amp; Cia</title><ht:approx_traffic>200+</ht:approx_traffic><ht:news_item><ht:news_item_title>Notícia</ht:news_item_title><ht:news_item_source>G1</ht:news_item_source><ht:news_item_url>http://x</ht:news_item_url></ht:news_item></item></channel></rss>';
  const it = parseTrendsRss(rss);
  assert.equal(it[0].titulo, 'Copa & Cia'); assert.equal(it[0].trafego, '200+'); assert.equal(it[0].noticias[0].fonte, 'G1');
});

test('compositor: monta timeline com mídias, textos, legendas e música; autoajuste corrige tempos', () => {
  const tpl = getTemplate('oferta-relampago');
  const scenes = tpl.cenas({ negocio: 'Zé', produto: 'Pizza', oferta: 'Leve 2', prazo: 'Hoje', chamada: 'Peça agora', contato: '(61) 99999-0000' });
  const media = [MEDIA.m_aaaaaaaaaaaa, MEDIA.m_bbbbbbbbbbbb];
  const { timeline, stats } = composeTimeline({ scenes, media, style: STYLES.impacto, musicId: 'm_bbbbbbbbbbbb' });
  assert.equal(timeline.clips.length, scenes.length);
  assert.ok(stats.comMidia > 0 && stats.cartoes === 1 && stats.textos > 0 && stats.legendas > 0);
  assert.equal(timeline.music.mediaId, 'm_bbbbbbbbbbbb');
  const bad = { ...timeline, texts: [{ text: 'Uma frase bem longa que precisa de tempo para ler', start: 0, duration: 0.5 }] };
  const fixed = autoFixTimeline(bad, MEDIA);
  assert.ok(fixed.timeline.texts[0].duration > 0.5 && fixed.changes.length > 0);
  const empty = composeTimeline({ scenes, media: [] });
  assert.equal(empty.stats.comMidia, 0, 'sem mídias usa cartões');
});

test('modelos de anúncio: todos geram cena inicial e final de chamada', () => {
  for (const t of TEMPLATES) {
    const c = t.cenas({ negocio: 'X', produto: 'Y', tema: 'T', servico: 'S', depoimento: 'D' });
    assert.equal(c[0].papel, 'gancho', t.id);
    assert.equal(c.at(-1).papel, 'cta', t.id);
  }
});

test('IA: extrai JSON de resposta com cerca e texto em volta; chat local indica agente', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Claro! {"a":[1,2]} pronto'), { a: [1, 2] });
  assert.throws(() => extractJson('sem json'));
  assert.ok(localReply('como exportar para whatsapp?').text.includes('Exportar'));
  assert.equal(localReply('preciso de um roteiro').sugestoes[0].agente, 'roteiro');
});

test('IA: fallback automático entre provedores e disjuntor', async () => {
  const dir = tmp();
  const store = createStore(dir); const secrets = createSecrets(dir);
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('openai.com')) return new Response(JSON.stringify({ error: { message: 'quota' } }), { status: 429, headers: { 'retry-after': '1' } });
    return new Response(JSON.stringify({ message: { content: 'resposta do ollama' } }), { status: 200 });
  };
  try {
    const ai = createAI({ store, secrets, env: {} });
    const ps = ai.list();
    const openai = ps.find((p) => p.type === 'openai'); const ollama = ps.find((p) => p.type === 'ollama');
    ai.upsert({ id: openai.id, enabled: true, apiKey: 'sk-test' });
    ai.upsert({ id: ollama.id, enabled: true });
    ai.reorder([openai.id, ollama.id]);
    assert.ok(ai.isConfigured());
    const r = await ai.chat({ messages: [{ role: 'user', content: 'oi' }] });
    assert.equal(r.text, 'resposta do ollama');
    assert.equal(r.attempts.length, 2);
    assert.equal(r.attempts[0].ok, false);
    assert.equal(r.attempts[0].kind, 'rate_limit');
    const h = ai.list().find((p) => p.id === openai.id).health;
    assert.equal(h.fail, 1); assert.ok(h.cooldownMs > 0);
    calls.length = 0;
    await ai.chat({ messages: [{ role: 'user', content: 'de novo' }] });
    assert.ok(!calls.some((u) => u.includes('openai.com')), 'provedor em pausa é pulado');
    assert.ok(!JSON.stringify(ai.list()).includes('sk-test'), 'a chave nunca é devolvida pela API');
  } finally { globalThis.fetch = realFetch; }
});
