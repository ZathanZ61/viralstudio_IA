// Servidor HTTP do ViralStudio AI (sem frameworks: só Node).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { buildConfig, isLoopbackHost } from './lib/config.js';
import { createStore, StoreError, isValidId, newId } from './lib/store.js';
import { createSecrets } from './lib/secrets.js';
import { createFfmpeg, kindFromName, MediaError } from './lib/ffmpeg.js';
import { renderProject, RenderError } from './lib/render.js';
import { validateProject } from './lib/qa.js';
import { generateDemoAssets } from './lib/demo.js';
import { commercialCalendar, createTrends } from './lib/trends.js';
import { publicTemplates, STYLE_LIST } from './lib/templates.js';
import { createAI, AIError } from './ai/manager.js';
import { createCoordinator, AGENT_INFO, PIPELINE, OBJECTIVES } from './ai/agents.js';
import { createChat } from './ai/chat.js';
import { PRESETS, PRESET_LIST } from '../shared/presets.js';
import { normalizeTimeline, totalDuration, toSrt, parseSrt } from '../shared/timeline.js';

const VERSION = '1.0.0';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska', '.m4v': 'video/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
  '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac', '.txt': 'text/plain; charset=utf-8',
};

class HttpError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}

export function createApp(overrides = {}) {
  const cfg = buildConfig(process.env, overrides);
  const store = createStore(cfg.dataDir);
  const secrets = createSecrets(cfg.dataDir, cfg.secretKey);
  const ffmpeg = createFfmpeg({ ffmpegPath: cfg.ffmpegPath, ffprobePath: cfg.ffprobePath, rootDir: cfg.rootDir });
  const ai = createAI({ store, secrets, env: cfg.env });
  const trends = createTrends(overrides.trendsOptions || {});
  const coordinator = createCoordinator({ ai, trends, store });
  const chat = createChat({ ai });
  const fontFile = cfg.fontFile && fs.existsSync(cfg.fontFile) ? cfg.fontFile : path.join(cfg.publicDir, 'fonts', 'Poppins-Bold.ttf');

  // ------------------------------------------------------------------ jobs
  const jobs = new Map();
  const JOB_TTL = 6 * 3600 * 1000;
  function newJob(kind, extra = {}) {
    const job = { id: newId('j'), kind, status: 'queued', progress: 0, createdAt: Date.now(), ...extra, _abort: new AbortController() };
    jobs.set(job.id, job);
    for (const [id, j] of jobs) if (Date.now() - j.createdAt > JOB_TTL && !['queued', 'running'].includes(j.status)) jobs.delete(id);
    return job;
  }
  const publicJob = (j) => { const { _abort, ...rest } = j; return rest; };

  // Exportações usam muita CPU/RAM: uma por vez.
  let renderChain = Promise.resolve();
  function enqueueRender(job, fn) {
    renderChain = renderChain.then(async () => {
      if (job._abort.signal.aborted) { job.status = 'canceled'; return; }
      job.status = 'running'; job.startedAt = Date.now();
      try { await fn(); } catch (e) {
        if (e.canceled) { job.status = 'canceled'; } else { job.status = 'error'; job.error = friendlyError(e); }
      }
      job.finishedAt = Date.now();
    });
  }
  function friendlyError(e) {
    if (e instanceof RenderError || e instanceof MediaError || e instanceof StoreError) return e.message;
    const tail = String(e.tail || '').split('\n').filter((l) => l.trim()).slice(-3).join(' | ');
    return `${e.message}${tail ? ` — ${tail.slice(0, 300)}` : ''}`;
  }

  // ------------------------------------------------------------------ auth
  const authKey = cfg.appPassword ? crypto.createHash('sha256').update(`viralstudio|${cfg.appPassword}`).digest() : null;
  const SESSION_MS = 7 * 24 * 3600 * 1000;
  const sign = (payload) => crypto.createHmac('sha256', authKey).update(payload).digest('base64url');
  function makeSession() {
    const exp = String(Date.now() + SESSION_MS);
    return `${exp}.${sign(exp)}`;
  }
  function sessionValid(token) {
    if (!authKey || !token) return !authKey;
    const [exp, sig] = String(token).split('.');
    if (!exp || !sig || Number(exp) < Date.now()) return false;
    const a = Buffer.from(sig); const b = Buffer.from(sign(exp));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  function getCookie(req, name) {
    const raw = req.headers.cookie || '';
    for (const part of raw.split(';')) {
      const i = part.indexOf('=');
      if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
    }
    return '';
  }
  const loginAttempts = new Map();
  function clientIp(req) {
    const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return xf || req.socket.remoteAddress || 'unknown';
  }
  function loginAllowed(ip) {
    const now = Date.now();
    const arr = (loginAttempts.get(ip) || []).filter((t) => now - t < 60000);
    loginAttempts.set(ip, arr);
    return arr.length < 8;
  }

  // ------------------------------------------------------------------ helpers
  function hostAllowed(req) {
    const hostHeader = String(req.headers.host || '').toLowerCase();
    const hostname = hostHeader.startsWith('[') ? hostHeader.slice(0, hostHeader.indexOf(']') + 1) : hostHeader.split(':')[0];
    if (isLoopbackHost(hostname)) return true;
    if (cfg.allowedHosts.includes(hostname)) return true;
    // publicado na web: só aceita qualquer host se HOST não for local e não houver lista explícita
    return !isLoopbackHost(cfg.host) && cfg.allowedHosts.length === 0;
  }
  function sameOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true; // chamadas não-navegador (curl, testes)
    try { return new URL(origin).host.toLowerCase() === String(req.headers.host || '').toLowerCase(); } catch { return false; }
  }
  function sendJson(res, status, obj, headers = {}) {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body), ...headers });
    res.end(body);
  }
  async function readBody(req, limit = 5 * 1024 * 1024) {
    const chunks = []; let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > limit) throw new HttpError(413, 'Conteúdo grande demais.');
      chunks.push(c);
    }
    if (!size) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'JSON inválido.'); }
  }
  function serveFile(req, res, file, { download, cache = 'no-cache', name } = {}) {
    let st;
    try { st = fs.statSync(file); } catch { throw new HttpError(404, 'Arquivo não encontrado.'); }
    if (!st.isFile()) throw new HttpError(404, 'Arquivo não encontrado.');
    const ext = path.extname(file).toLowerCase();
    const headers = { 'content-type': MIME[ext] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': cache, 'x-content-type-options': 'nosniff' };
    if (download) headers['content-disposition'] = `attachment; filename="${encodeURIComponent(name || path.basename(file))}"; filename*=UTF-8''${encodeURIComponent(name || path.basename(file))}`;
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
      let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
      end = Math.min(end, st.size - 1);
      if (start > end || start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
      return;
    }
    res.writeHead(200, { ...headers, 'content-length': st.size });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }
  function serveStatic(req, res, baseDir, rel) {
    let decoded;
    try { decoded = decodeURIComponent(rel); } catch { throw new HttpError(400, 'Caminho inválido.'); }
    if (decoded.includes('\0')) throw new HttpError(400, 'Caminho inválido.');
    const file = path.resolve(baseDir, '.' + path.sep + decoded);
    if (file !== baseDir && !file.startsWith(baseDir + path.sep)) throw new HttpError(403, 'Acesso negado.');
    return serveFile(req, res, file, { cache: 'no-cache' });
  }
  const mediaPublic = (m) => ({
    id: m.id, name: m.name, kind: m.kind, duration: m.duration, width: m.width, height: m.height, fps: m.fps,
    hasAudio: m.hasAudio, size: m.size, createdAt: m.createdAt, hasThumb: !!m.thumb, demo: !!m.demo,
  });
  function requireProject(id) {
    const p = store.projects.get(id);
    if (!p) throw new HttpError(404, 'Projeto não encontrado.');
    return p;
  }

  async function importFromPath(srcPath, name, { demo = false, move = false } = {}) {
    const kind = kindFromName(name);
    if (!kind) throw new MediaError('Formato não suportado. Use JPG, PNG, WEBP, MP4, MOV, MKV, WEBM, MP3, WAV ou M4A.');
    const { id, dir } = store.media.begin();
    try {
      const file = `original${path.extname(name).toLowerCase()}`;
      const dest = path.join(dir, file);
      if (move) fs.renameSync(srcPath, dest); else fs.copyFileSync(srcPath, dest);
      const meta = await ffmpeg.analyzeMedia(dest, name, dir);
      return store.media.finalize({ id, name: path.basename(name).slice(0, 120), file, createdAt: new Date().toISOString(), size: fs.statSync(dest).size, demo, ...meta });
    } catch (e) {
      store.media.abort(id);
      throw e;
    }
  }

  async function ensureDemo() {
    const existing = store.media.list().filter((m) => m.demo);
    if (existing.length >= 5) return existing;
    const assets = await generateDemoAssets({ ffmpeg, outDir: store.dirs.demo, fontDir: path.join(cfg.publicDir, 'fonts') });
    const have = new Set(existing.map((m) => m.name));
    for (const a of assets) if (!have.has(a.name)) await importFromPath(a.path, a.name, { demo: true });
    return store.media.list().filter((m) => m.demo);
  }

  // ------------------------------------------------------------------ rotas
  const routes = [];
  const route = (method, pattern, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    routes.push({ method, re, keys, handler, ...opts });
  };

  route('GET', '/api/health', async () => ({ ok: true, version: VERSION }), { public: true });
  route('GET', '/api/session', async (ctx) => ({ authRequired: !!authKey, authenticated: sessionValid(getCookie(ctx.req, 'vs_session')), version: VERSION }), { public: true });
  route('POST', '/api/login', async (ctx) => {
    if (!authKey) return { ok: true };
    const ip = clientIp(ctx.req);
    if (!loginAllowed(ip)) throw new HttpError(429, 'Muitas tentativas. Aguarde um minuto.');
    const body = await readBody(ctx.req, 4096);
    const a = crypto.createHash('sha256').update(String(body.password ?? '')).digest();
    const b = crypto.createHash('sha256').update(cfg.appPassword).digest();
    if (!crypto.timingSafeEqual(a, b)) { loginAttempts.get(ip).push(Date.now()); throw new HttpError(401, 'Senha incorreta.'); }
    const secure = String(ctx.req.headers['x-forwarded-proto'] || '') === 'https' ? '; Secure' : '';
    ctx.headers['set-cookie'] = `vs_session=${encodeURIComponent(makeSession())}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`;
    return { ok: true };
  }, { public: true });
  route('POST', '/api/logout', async (ctx) => { ctx.headers['set-cookie'] = 'vs_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'; return { ok: true }; }, { public: true });

  route('GET', '/api/status', async () => {
    const f = ffmpeg.info();
    return {
      version: VERSION, node: process.version, platform: process.platform,
      ffmpeg: { available: f.available, version: f.version, issues: f.issues },
      ai: { configured: ai.isConfigured(), providers: ai.list().filter((p) => p.ready).length },
      diskBytes: store.diskUsage(), projects: store.projects.list().length, media: store.media.list().length,
      auth: !!authKey, maxUploadMB: cfg.maxUploadMB, n8n: !!cfg.n8nWebhookUrl,
    };
  });

  route('GET', '/api/catalog', async () => ({
    presets: PRESET_LIST, templates: publicTemplates(), styles: STYLE_LIST, agents: AGENT_INFO, pipeline: PIPELINE,
    objetivos: Object.entries(OBJECTIVES).map(([id, o]) => ({ id, nome: o.nome, funil: o.funil })),
  }));

  // Configurações do usuário (dados do negócio para pré-preencher formulários)
  route('GET', '/api/settings', async () => store.settings.get());
  route('PUT', '/api/settings', async (ctx) => {
    const b = await readBody(ctx.req, 20000);
    const allowed = ['negocio', 'cidade', 'nicho', 'contato', 'chamada'];
    const patch = {};
    for (const k of allowed) if (typeof b[k] === 'string') patch[k] = b[k].slice(0, 200);
    return store.settings.set(patch);
  });

  // ------------- Projetos
  route('GET', '/api/projects', async () => ({ projects: store.projects.list() }));
  route('POST', '/api/projects', async (ctx) => {
    const b = await readBody(ctx.req, 8 * 1024 * 1024);
    return { project: store.projects.create(b) };
  });
  route('POST', '/api/projects/import', async (ctx) => {
    const b = await readBody(ctx.req, 8 * 1024 * 1024);
    return { project: store.projects.importJson(b) };
  });
  route('GET', '/api/projects/:id', async ({ params }) => ({ project: requireProject(params.id), exports: store.projects.listExports(params.id) }));
  route('PUT', '/api/projects/:id', async (ctx) => {
    const b = await readBody(ctx.req, 8 * 1024 * 1024);
    return { project: store.projects.save(ctx.params.id, b) };
  });
  route('DELETE', '/api/projects/:id', async ({ params }) => { requireProject(params.id); store.projects.remove(params.id); return { ok: true }; });
  route('POST', '/api/projects/:id/duplicate', async ({ params }) => ({ project: store.projects.duplicate(params.id) }));
  route('GET', '/api/projects/:id/versions', async ({ params }) => ({ versions: store.projects.versions(params.id) }));
  route('POST', '/api/projects/:id/restore', async (ctx) => {
    const b = await readBody(ctx.req, 2000);
    return { project: store.projects.restoreVersion(ctx.params.id, b.versionId) };
  });
  route('GET', '/api/projects/:id/backup', async (ctx) => {
    const data = store.projects.exportJson(ctx.params.id);
    ctx.raw = { type: 'json-download', data, name: `${data.project.name.replace(/[^\w\-]+/g, '_')}.vsproj.json` };
  });
  route('GET', '/api/projects/:id/qa', async ({ params, url }) => {
    const p = requireProject(params.id);
    return validateProject({ project: p, mediaMap: store.media.map(), presetId: url.searchParams.get('preset') || p.preset });
  });
  route('GET', '/api/projects/:id/srt', async (ctx) => {
    const p = requireProject(ctx.params.id);
    ctx.raw = { type: 'text-download', data: toSrt(p.timeline.captions), name: `${p.name.replace(/[^\w\-]+/g, '_')}.srt` };
  });
  route('POST', '/api/srt/parse', async (ctx) => {
    const b = await readBody(ctx.req, 2 * 1024 * 1024);
    const captions = parseSrt(String(b.content ?? ''));
    if (!captions.length) throw new HttpError(400, 'Não encontrei legendas válidas neste arquivo .srt.');
    return { captions };
  });

  // ------------- Mídias
  route('GET', '/api/media', async () => ({ media: store.media.list().map(mediaPublic) }));
  route('POST', '/api/media/upload', async (ctx) => {
    const { req } = ctx;
    const rawName = (() => { try { return decodeURIComponent(String(req.headers['x-filename'] || '')); } catch { return ''; } })();
    const name = path.basename(rawName.replace(/\\/g, '/')) || 'arquivo';
    if (!kindFromName(name)) throw new HttpError(400, 'Formato não suportado. Use JPG, PNG, WEBP, MP4, MOV, MKV, WEBM, MP3, WAV ou M4A. (Fotos HEIC do iPhone: converta para JPG.)');
    const declared = Number(req.headers['content-length'] || 0);
    const limit = cfg.maxUploadMB * 1024 * 1024;
    if (declared > limit) throw new HttpError(413, `Arquivo maior que o limite de ${cfg.maxUploadMB} MB.`);
    const tmp = path.join(store.dirs.tmp, `up-${crypto.randomBytes(6).toString('hex')}`);
    let received = 0;
    try {
      const out = fs.createWriteStream(tmp);
      req.on('data', (c) => { received += c.length; if (received > limit) req.destroy(new HttpError(413, `Arquivo maior que o limite de ${cfg.maxUploadMB} MB.`)); });
      await pipeline(req, out);
      if (!received) throw new HttpError(400, 'Arquivo vazio.');
      const meta = await importFromPath(tmp, name, { move: true });
      return { media: mediaPublic(meta) };
    } catch (e) {
      try { fs.rmSync(tmp, { force: true }); } catch {}
      if (e instanceof HttpError || e instanceof MediaError) throw e;
      if (e?.code === 'ERR_STREAM_PREMATURE_CLOSE' || e?.code === 'ECONNRESET') throw new HttpError(400, 'Envio interrompido.');
      throw e;
    }
  });
  route('POST', '/api/demo', async () => {
    const media = await ensureDemo();
    return { media: media.map(mediaPublic) };
  });
  route('GET', '/api/media/:id/file', async (ctx) => {
    const p = store.media.filePath(ctx.params.id);
    if (!p) throw new HttpError(404, 'Mídia não encontrada.');
    ctx.raw = { type: 'file', file: p, cache: 'private, max-age=3600' };
  });
  route('GET', '/api/media/:id/thumb', async (ctx) => {
    const p = store.media.thumbPath(ctx.params.id);
    if (!p) throw new HttpError(404, 'Sem miniatura.');
    ctx.raw = { type: 'file', file: p, cache: 'private, max-age=86400' };
  });
  route('PATCH', '/api/media/:id', async (ctx) => {
    const b = await readBody(ctx.req, 2000);
    return { media: mediaPublic(store.media.rename(ctx.params.id, b.name)) };
  });
  route('DELETE', '/api/media/:id', async ({ params, url }) => {
    if (!store.media.get(params.id)) throw new HttpError(404, 'Mídia não encontrada.');
    const used = store.media.usedBy(params.id);
    if (used.length && url.searchParams.get('force') !== '1') {
      throw new HttpError(409, `Esta mídia é usada em: ${used.map((p) => p.name).join(', ')}.`, { usedBy: used.map((p) => ({ id: p.id, name: p.name })) });
    }
    store.media.remove(params.id);
    return { ok: true };
  });

  // ------------- Exportação
  route('POST', '/api/projects/:id/export', async (ctx) => {
    const b = await readBody(ctx.req, 2000);
    const project = requireProject(ctx.params.id);
    const preset = PRESETS[b.preset] || PRESETS[project.preset];
    ffmpeg.need();
    const qa = validateProject({ project, mediaMap: store.media.map(), presetId: preset.id });
    if (!qa.podeExportar) throw new HttpError(400, qa.checks.find((c) => c.status === 'erro')?.detalhe || 'O projeto tem erros que impedem a exportação.');
    const job = newJob('export', { projectId: project.id, preset: preset.id });
    const safe = project.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 50) || 'video';
    const fileName = `${safe}_${preset.id}_${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.mp4`;
    const histId = store.history.add({ tipo: 'exportacao', projeto: project.name, projetoId: project.id, formato: preset.label, status: 'na fila' }).id;
    enqueueRender(job, async () => {
      store.history.update(histId, { status: 'processando' });
      try {
        const outFile = path.join(store.projects.exportsDir(project.id), fileName);
        const r = await renderProject({
          ffmpeg, project: store.projects.get(project.id), mediaMap: store.media.map(), mediaPath: (id) => store.media.filePath(id),
          preset, outFile, tmpRoot: store.dirs.tmp, fontFile, signal: job._abort.signal,
          onProgress: (p) => { job.progress = Math.round(p * 100) / 100; },
        });
        job.status = 'done'; job.progress = 1; job.file = fileName; job.size = r.size; job.duration = r.duration;
        store.history.update(histId, { status: 'concluído', arquivo: fileName, tamanho: r.size, duracao: r.duration });
        if (cfg.n8nWebhookUrl) {
          fetch(cfg.n8nWebhookUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000),
            body: JSON.stringify({ evento: 'exportacao_concluida', projeto: project.name, formato: preset.id, arquivo: fileName, tamanhoBytes: r.size, duracaoSegundos: r.duration }) }).catch(() => {});
        }
      } catch (e) {
        store.history.update(histId, { status: e.canceled ? 'cancelado' : 'erro', erro: e.canceled ? undefined : friendlyError(e) });
        throw e;
      }
    });
    return { job: publicJob(job) };
  });
  route('GET', '/api/jobs/:id', async ({ params }) => {
    const j = jobs.get(params.id);
    if (!j) throw new HttpError(404, 'Tarefa não encontrada (talvez o servidor tenha reiniciado).');
    return { job: publicJob(j) };
  });
  route('POST', '/api/jobs/:id/cancel', async ({ params }) => {
    const j = jobs.get(params.id);
    if (!j) throw new HttpError(404, 'Tarefa não encontrada.');
    j._abort.abort();
    if (j.status === 'queued') j.status = 'canceled';
    return { job: publicJob(j) };
  });
  route('GET', '/api/projects/:id/exports/:file', async (ctx) => {
    requireProject(ctx.params.id);
    const f = path.basename(ctx.params.file);
    if (!/^[\w\-.]+\.mp4$/.test(f)) throw new HttpError(400, 'Nome de arquivo inválido.');
    ctx.raw = { type: 'file', file: path.join(store.projects.exportsDir(ctx.params.id), f), download: ctx.url.searchParams.get('download') === '1', name: f };
  });
  route('DELETE', '/api/projects/:id/exports/:file', async ({ params }) => {
    requireProject(params.id);
    const f = path.basename(params.file);
    if (!/^[\w\-.]+\.mp4$/.test(f)) throw new HttpError(400, 'Nome de arquivo inválido.');
    fs.rmSync(path.join(store.projects.exportsDir(params.id), f), { force: true });
    return { ok: true };
  });

  // ------------- Histórico, tendências
  route('GET', '/api/history', async () => ({ history: store.history.list(100) }));
  route('GET', '/api/trends/calendar', async ({ url }) => ({ eventos: commercialCalendar(new Date(), Math.min(365, Number(url.searchParams.get('dias')) || 150)) }));
  route('GET', '/api/trends/live', async ({ url }) => trends.live({ geo: /^[A-Z]{2}$/.test(url.searchParams.get('geo') || '') ? url.searchParams.get('geo') : 'BR', force: url.searchParams.get('force') === '1' }));

  // ------------- IA (provedores)
  route('GET', '/api/ai/providers', async () => ({ providers: ai.list(), types: ai.types() }));
  route('POST', '/api/ai/providers', async (ctx) => ({ provider: ai.upsert(await readBody(ctx.req, 10000)) }));
  route('PUT', '/api/ai/providers/:id', async (ctx) => ({ provider: ai.upsert({ ...(await readBody(ctx.req, 10000)), id: ctx.params.id }) }));
  route('DELETE', '/api/ai/providers/:id', async ({ params }) => { ai.remove(params.id); return { ok: true }; });
  route('POST', '/api/ai/order', async (ctx) => { const b = await readBody(ctx.req, 4000); ai.reorder(Array.isArray(b.ids) ? b.ids : []); return { providers: ai.list() }; });
  route('POST', '/api/ai/providers/:id/test', async ({ params }) => ai.test(params.id));
  route('POST', '/api/ai/providers/:id/reset', async ({ params }) => { ai.resetHealth(params.id); return { providers: ai.list() }; });
  route('GET', '/api/ai/providers/:id/models', async ({ params }) => ({ models: await ai.models(params.id) }));

  // ------------- Chat e agentes
  route('POST', '/api/chat', async (ctx) => {
    const b = await readBody(ctx.req, 100000);
    const ac = new AbortController();
    ctx.res.on('close', () => { if (!ctx.res.writableEnded) ac.abort(); });
    return chat.reply({ messages: b.messages, signal: ac.signal });
  });
  route('POST', '/api/agents/:id/run', async (ctx) => {
    const b = await readBody(ctx.req, 200000);
    const mediaMap = store.media.map();
    const input = { ...b.input };
    const ids = Array.isArray(input.midiaIds) ? input.midiaIds : [];
    input.midias = ids.map((id) => mediaMap[id]).filter(Boolean);
    const step = await coordinator.runAgent(ctx.params.id, input, { useAI: b.useAI !== false, mediaMap });
    return { step };
  });
  route('POST', '/api/campaign/run', async (ctx) => {
    const b = await readBody(ctx.req, 200000);
    const input = b.input && typeof b.input === 'object' ? b.input : {};
    if (!String(input.negocio || '').trim() && !String(input.produto || '').trim()) throw new HttpError(400, 'Informe pelo menos o nome do negócio ou o produto.');
    const job = newJob('campaign', { steps: [], total: PIPELINE.length });
    job.status = 'running'; job.startedAt = Date.now();
    coordinator.runCampaign(input, {
      useAI: b.useAI !== false, signal: job._abort.signal,
      onStep: (step, steps) => { job.steps = steps.map(({ resultado, ...rest }) => rest); job.progress = steps.length / PIPELINE.length; },
    }).then((r) => {
      job.result = r; job.steps = r.steps.map(({ resultado, ...rest }) => rest); job.status = 'done'; job.progress = 1;
      store.history.add({ tipo: 'campanha', projeto: input.negocio || input.produto, status: r.timeline ? 'concluído' : 'incompleto', agentes: r.steps.filter((s) => s.status === 'ok').length });
    }).catch((e) => { job.status = e.canceled ? 'canceled' : 'error'; job.error = e.message; }).finally(() => { job.finishedAt = Date.now(); });
    return { job: publicJob(job) };
  });

  // ------------------------------------------------------------------ servidor
  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

    try {
      if (!hostAllowed(req)) throw new HttpError(403, 'Endereço (Host) não permitido. Ajuste ALLOWED_HOSTS no .env.');
      const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      if (mutating && !sameOrigin(req)) throw new HttpError(403, 'Origem não permitida.');

      if (pathname.startsWith('/api/')) {
        const r = routes.find((x) => x.method === req.method && x.re.test(pathname));
        if (!r) {
          if (routes.some((x) => x.re.test(pathname))) throw new HttpError(405, 'Método não permitido.');
          throw new HttpError(404, 'Rota não encontrada.');
        }
        if (!r.public && !sessionValid(getCookie(req, 'vs_session'))) throw new HttpError(401, 'Faça login para continuar.', { login: true });
        const m = r.re.exec(pathname);
        const params = {};
        r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        if (params.id && !isValidId(params.id)) throw new HttpError(400, 'Identificador inválido.');
        const ctx = { req, res, url, params, headers: {}, raw: null };
        const out = await r.handler(ctx);
        if (ctx.raw) {
          if (ctx.raw.type === 'file') return serveFile(req, res, ctx.raw.file, ctx.raw);
          if (ctx.raw.type === 'json-download') {
            const body = JSON.stringify(ctx.raw.data, null, 2);
            res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(ctx.raw.name)}` });
            return res.end(body);
          }
          if (ctx.raw.type === 'text-download') {
            res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(ctx.raw.name)}` });
            return res.end(ctx.raw.data);
          }
        }
        return sendJson(res, 200, out ?? { ok: true }, ctx.headers);
      }

      if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Método não permitido.');
      if (pathname.startsWith('/shared/')) return serveStatic(req, res, cfg.sharedDir, pathname.slice('/shared/'.length));
      return serveStatic(req, res, cfg.publicDir, pathname === '/' ? 'index.html' : pathname.slice(1));
    } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      let status = e.status || 500;
      let message = e.message;
      if (e instanceof AIError) status = { NO_PROVIDER: 400, NOT_FOUND: 404, BAD_REQUEST: 400, CANCELED: 499 }[e.code] || 502;
      if (e instanceof MediaError && !e.status) status = 400;
      if (status >= 500 && !(e instanceof HttpError) && !(e instanceof MediaError) && !(e instanceof AIError) && !(e instanceof StoreError)) {
        console.error('[erro]', e);
        message = 'Erro interno do servidor.';
      }
      if (req.method !== 'GET' && !res.writableEnded) req.resume();
      if (pathname.startsWith('/api/')) return sendJson(res, status, { error: message, ...(e.usedBy ? { usedBy: e.usedBy } : {}), ...(e.login ? { login: true } : {}) });
      res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(status === 404 ? 'Página não encontrada.' : message);
    }
  }

  const server = http.createServer((req, res) => { handle(req, res); });
  server.requestTimeout = 0; // uploads grandes
  server.headersTimeout = 30000;
  server.keepAliveTimeout = 5000;

  return { server, cfg, store, ai, ffmpeg, coordinator, secrets, jobs, ensureDemo, importFromPath };
}
