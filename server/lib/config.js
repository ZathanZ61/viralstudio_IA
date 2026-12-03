// Configuração do servidor: variáveis de ambiente + arquivo .env (sem dependências externas).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function parseDotEnv(text) {
  const out = {};
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    } else {
      const hash = val.search(/\s#/);
      if (hash >= 0) val = val.slice(0, hash).trim();
    }
    out[key] = val;
  }
  return out;
}

export function loadDotEnvFile(file = path.join(ROOT, '.env'), env = process.env) {
  try {
    const parsed = parseDotEnv(fs.readFileSync(file, 'utf8'));
    for (const [k, v] of Object.entries(parsed)) {
      if (env[k] === undefined || env[k] === '') env[k] = v;
    }
  } catch {
    /* .env é opcional */
  }
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function isLoopbackHost(host) {
  return LOCAL_HOSTS.has(String(host || '').toLowerCase());
}

export function buildConfig(env = process.env, overrides = {}) {
  const dataDirRaw = env.DATA_DIR || './data';
  const cfg = {
    port: Number(env.PORT ?? 3000),
    host: env.HOST || '127.0.0.1',
    dataDir: path.resolve(ROOT, dataDirRaw),
    maxUploadMB: Number(env.MAX_UPLOAD_MB || 2048),
    appPassword: env.APP_PASSWORD || '',
    secretKey: env.VIRALSTUDIO_SECRET_KEY || '',
    allowedHosts: String(env.ALLOWED_HOSTS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    ffmpegPath: env.FFMPEG_PATH || '',
    ffprobePath: env.FFPROBE_PATH || '',
    fontFile: env.FONT_FILE || '',
    n8nWebhookUrl: env.N8N_WEBHOOK_URL || '',
    env: {
      GEMINI_API_KEY: env.GEMINI_API_KEY || '',
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY || '',
      OPENAI_API_KEY: env.OPENAI_API_KEY || '',
      OLLAMA_BASE_URL: env.OLLAMA_BASE_URL || '',
    },
    publicDir: path.join(ROOT, 'public'),
    sharedDir: path.join(ROOT, 'shared'),
    rootDir: ROOT,
    ...overrides,
  };
  if (!Number.isFinite(cfg.port) || cfg.port < 0) cfg.port = 3000;
  return cfg;
}

// Ao expor o servidor fora do próprio computador, exigimos senha (evita publicar um estúdio aberto
// que consome as chaves de IA de quem hospeda).
export function assertSafeToListen(cfg, env = process.env) {
  if (!isLoopbackHost(cfg.host) && !cfg.appPassword && env.ALLOW_OPEN !== '1') {
    throw new Error(
      `HOST=${cfg.host} expõe o app fora deste computador. Defina APP_PASSWORD no .env (ou ALLOW_OPEN=1 se tiver certeza).`
    );
  }
}
