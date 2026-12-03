// Teste de integração: sobe o servidor de verdade e percorre o fluxo completo
// (demonstração → upload → campanha com agentes → exportação → download) e as proteções.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { createApp } from '../server/app.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-api-'));
let app; let base;
const hasFfmpeg = (() => { try { return spawnSync('ffmpeg', ['-version']).status === 0; } catch { return false; } })();

before(async () => {
  app = createApp({ dataDir, port: 0, host: '127.0.0.1', trendsOptions: { fetchImpl: async () => { throw new Error('offline'); } } });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(() => { app.server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const j = async (p, opt = {}) => {
  const res = await fetch(base + p, { ...opt, headers: { ...(opt.body ? { 'content-type': 'application/json' } : {}), ...opt.headers }, body: opt.body && typeof opt.body !== 'string' && !(opt.body instanceof Uint8Array) ? JSON.stringify(opt.body) : opt.body });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch { /* */ }
  return { status: res.status, data, text, headers: res.headers };
};
async function waitJob(id, ms = 120000) {
  const t0 = Date.now();
  for (;;) { const { data } = await j(`/api/jobs/${id}`); if (['done', 'error', 'canceled'].includes(data.job.status)) return data.job; if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 300)); }
}

test('status, catálogo e página inicial', async () => {
  assert.equal((await j('/api/health')).data.ok, true);
  const st = (await j('/api/status')).data;
  assert.equal(st.ai.configured, false);
  const cat = (await j('/api/catalog')).data;
  assert.equal(cat.agents.length, 9); assert.equal(cat.presets.length, 6); assert.ok(cat.templates.length >= 6);
  const html = await j('/');
  assert.equal(html.status, 200); assert.match(html.text, /ViralStudio AI/);
  assert.equal((await j('/js/main.js')).status, 200);
  assert.equal((await j('/shared/timeline.js')).status, 200);
});

test('segurança: host, origem, path traversal, pasta de dados e identificadores', async () => {
  const spoofed = await new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: app.server.address().port, path: '/api/status', headers: { host: 'evil.com' } }, (res) => { res.resume(); resolve(res.statusCode); });
    r.on('error', reject); r.end();
  });
  assert.equal(spoofed, 403);
  assert.equal((await j('/api/projects', { method: 'POST', body: {}, headers: { origin: 'http://evil.com' } })).status, 403);
  for (const p of ['/../server/app.js', '/shared/..%2f..%2fpackage.json', '/%2e%2e/package.json', '/data/secrets.enc.json', '/server/lib/secrets.js']) {
    const r = await fetch(base + p, { redirect: 'manual' });
    assert.ok([400, 403, 404].includes(r.status), `${p} → ${r.status}`);
  }
  assert.equal((await j('/api/projects/..%2f..%2fx')).status, 400);
  assert.equal((await j('/api/projects/p_aaaaaaaaaaaa')).status, 404);
  assert.equal((await j('/api/media/upload', { method: 'POST', body: new Uint8Array([1, 2, 3]), headers: { 'x-filename': 'malware.exe' } })).status, 400);
  assert.equal((await j('/api/media/upload', { method: 'POST', body: new Uint8Array(0), headers: { 'x-filename': 'a.jpg' } })).status, 400);
});

test('projetos: criar, salvar, listar, duplicar, backup, excluir', async () => {
  const { data } = await j('/api/projects', { method: 'POST', body: { name: 'Meu vídeo', preset: 'shorts' } });
  const id = data.project.id;
  assert.equal((await j(`/api/projects/${id}`, { method: 'PUT', body: { name: 'Novo nome', timeline: { clips: [{ type: 'card', duration: 3, card: { title: 'Oi' } }] } } })).data.project.timeline.clips.length, 1);
  assert.ok((await j('/api/projects')).data.projects.some((p) => p.id === id && p.name === 'Novo nome'));
  const bk = await j(`/api/projects/${id}/backup`); assert.equal(bk.data.format, 'viralstudio-project');
  assert.equal((await j('/api/projects/import', { method: 'POST', body: bk.data })).status, 200);
  assert.equal((await j(`/api/projects/${id}/duplicate`, { method: 'POST' })).status, 200);
  assert.equal((await j(`/api/projects/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await j(`/api/projects/${id}`)).status, 404);
});

test('chat local e provedores de IA (sem expor chaves)', async () => {
  const chat = await j('/api/chat', { method: 'POST', body: { messages: [{ role: 'user', content: 'como exportar para whatsapp?' }] } });
  assert.equal(chat.data.modo, 'local');
  assert.equal((await j('/api/chat', { method: 'POST', body: { messages: [] } })).data.ok, false);
  const { data } = await j('/api/ai/providers');
  assert.equal(data.providers.length, 4);
  const g = data.providers.find((p) => p.type === 'gemini');
  const up = await j(`/api/ai/providers/${g.id}`, { method: 'PUT', body: { enabled: true, apiKey: 'AIza-segredo-123456', model: 'gemini-2.5-flash' } });
  assert.equal(up.data.provider.ready, true);
  assert.ok(!up.text.includes('AIza-segredo'), 'resposta não contém a chave');
  assert.ok(!fs.readFileSync(path.join(dataDir, 'secrets.enc.json'), 'utf8').includes('AIza-segredo'));
  assert.ok(!fs.readFileSync(path.join(dataDir, 'ai-config.json'), 'utf8').includes('AIza-segredo'));
  await j(`/api/ai/providers/${g.id}`, { method: 'PUT', body: { apiKey: null, enabled: false } });
  assert.equal((await j('/api/status')).data.ai.configured, false);
});

test('tendências: calendário offline e aviso claro quando a internet falha', async () => {
  const cal = (await j('/api/trends/calendar?dias=200')).data.eventos;
  assert.ok(cal.length > 0 && cal[0].ideia);
  const live = (await j('/api/trends/live')).data;
  assert.equal(live.ok, false); assert.match(live.erro, /internet/i);
});

test('fluxo completo: demonstração → upload → campanha → exportação → download', { skip: !hasFfmpeg && 'FFmpeg não instalado', timeout: 240000 }, async () => {
  const demo = (await j('/api/demo', { method: 'POST' })).data.media;
  assert.equal(demo.length, 5);
  const imgs = demo.filter((m) => m.kind !== 'audio').map((m) => m.id);
  const music = demo.find((m) => m.kind === 'audio').id;

  // upload real (streaming) de uma foto
  const jpg = fs.readFileSync(path.join(dataDir, 'media', demo.find((m) => m.name === 'demo-produto-1.jpg').id, 'original.jpg'));
  const up = await j('/api/media/upload', { method: 'POST', body: jpg, headers: { 'x-filename': encodeURIComponent('minha foto ç.jpg'), 'content-type': 'application/octet-stream' } });
  assert.equal(up.status, 200, up.text); assert.equal(up.data.media.kind, 'image'); assert.equal(up.data.media.name, 'minha foto ç.jpg');
  assert.equal((await j('/api/media/upload', { method: 'POST', body: Buffer.from('isto não é uma imagem'), headers: { 'x-filename': 'falsa.jpg' } })).status, 400);

  const thumb = await fetch(`${base}/api/media/${up.data.media.id}/thumb`); assert.equal(thumb.status, 200);
  const rng = await fetch(`${base}/api/media/${music}/file`, { headers: { range: 'bytes=0-99' } }); assert.equal(rng.status, 206);

  // campanha com os 9 agentes
  const camp = await j('/api/campaign/run', { method: 'POST', body: { useAI: true, input: { negocio: 'Pizzaria do Zé', produto: 'Pizza grande', nicho: 'pizzaria', cidade: 'Brasília', objetivo: 'vender', oferta: 'Leve 2 e pague 1', prazo: 'Só até domingo', contato: '(61) 99999-0000', midiaIds: imgs, musicaId: music } } });
  const job = await waitJob(camp.data.job.id);
  assert.equal(job.status, 'done');
  assert.equal(job.steps.length, 9);
  for (const s of job.steps) { assert.equal(s.status, 'ok', `${s.agente}: ${s.erro}`); assert.ok(s.verificacao.length > 0, `${s.agente} sem verificações`); }
  assert.ok(job.result.timeline.clips.length >= 4);
  assert.ok(job.result.results.seo.hashtags.every((h) => /^#\S+$/.test(h)));
  assert.ok(job.result.results.revisao.score >= 80);

  // salvar como projeto e exportar para dois formatos
  const { project } = (await j('/api/projects', { method: 'POST', body: { name: 'Pizzaria — Oferta', preset: 'reels', timeline: job.result.timeline } })).data;
  for (const preset of ['whatsapp', 'youtube']) {
    const ex = await j(`/api/projects/${project.id}/export`, { method: 'POST', body: { preset } });
    assert.equal(ex.status, 200, ex.text);
    const done = await waitJob(ex.data.job.id);
    assert.equal(done.status, 'done', done.error);
    const dl = await fetch(`${base}/api/projects/${project.id}/exports/${encodeURIComponent(done.file)}?download=1`);
    assert.equal(dl.status, 200); assert.match(dl.headers.get('content-disposition'), /attachment/);
    const file = path.join(dataDir, `t-${preset}.mp4`); fs.writeFileSync(file, Buffer.from(await dl.arrayBuffer()));
    const pr = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file], { encoding: 'utf8' }).stdout);
    const v = pr.streams.find((s) => s.codec_type === 'video'); const a = pr.streams.find((s) => s.codec_type === 'audio');
    assert.equal(v.codec_name, 'h264'); assert.ok(a, 'tem áudio');
    assert.deepEqual([v.width, v.height], preset === 'whatsapp' ? [720, 1280] : [1920, 1080]);
    assert.ok(Math.abs(Number(pr.format.duration) - done.duration) < 0.6, `duração ${pr.format.duration} vs ${done.duration}`);
    if (preset === 'whatsapp') assert.ok(done.size < 16 * 1024 * 1024);
  }
  assert.ok((await j('/api/history')).data.history.some((h) => h.tipo === 'exportacao' && h.status === 'concluído'));

  // exportação cancelável e projeto vazio bloqueado
  const empty = (await j('/api/projects', { method: 'POST', body: { name: 'Vazio' } })).data.project;
  assert.equal((await j(`/api/projects/${empty.id}/export`, { method: 'POST', body: {} })).status, 400);

  // mídia em uso não é removida sem confirmação
  const used = job.result.timeline.clips.find((c) => c.type === 'media').mediaId;
  const del = await j(`/api/media/${used}`, { method: 'DELETE' });
  assert.equal(del.status, 409); assert.ok(del.data.usedBy.length >= 1);
});

test('autenticação por senha quando configurada', async () => {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-auth-'));
  const a2 = createApp({ dataDir: dir2, port: 0, host: '127.0.0.1', appPassword: 'senha-forte' });
  await new Promise((r) => a2.server.listen(0, '127.0.0.1', r));
  const b2 = `http://127.0.0.1:${a2.server.address().port}`;
  try {
    assert.equal((await fetch(`${b2}/api/projects`)).status, 401);
    assert.equal((await fetch(`${b2}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'errada' }) })).status, 401);
    const ok = await fetch(`${b2}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'senha-forte' }) });
    assert.equal(ok.status, 200);
    const cookie = ok.headers.get('set-cookie').split(';')[0];
    assert.match(ok.headers.get('set-cookie'), /HttpOnly/);
    assert.equal((await fetch(`${b2}/api/projects`, { headers: { cookie } })).status, 200);
    assert.equal((await fetch(`${b2}/api/projects`, { headers: { cookie: 'vs_session=999.invalido' } })).status, 401);
    assert.equal((await fetch(`${b2}/api/media/m_aaaaaaaaaaaa/file`)).status, 401, 'mídias também são protegidas');
  } finally { a2.server.close(); fs.rmSync(dir2, { recursive: true, force: true }); }
});
