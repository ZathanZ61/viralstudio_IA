// Gerenciador de IA: cadastro de provedores, chaves seguras, saúde/falhas e fallback automático.
import path from 'node:path';
import { PROVIDER_TYPES, callProvider, listProviderModels, ProviderError } from './providers.js';
import { newId } from '../lib/store.js';

export class AIError extends Error {
  constructor(code, message, attempts = []) {
    super(message);
    this.name = 'AIError';
    this.code = code; // NO_PROVIDER | ALL_FAILED | BAD_JSON | CANCELED
    this.attempts = attempts;
  }
}

// Extrai JSON de uma resposta de modelo (aceita cercas ```json e texto em volta).
export function extractJson(text) {
  let s = String(text ?? '').trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  if (fence) s = fence[1].trim();
  try { return JSON.parse(s); } catch { /* tenta recortar */ }
  const first = Math.min(...['{', '['].map((c) => { const i = s.indexOf(c); return i < 0 ? Infinity : i; }));
  const last = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
  if (Number.isFinite(first) && last > first) {
    try { return JSON.parse(s.slice(first, last + 1)); } catch { /* falha abaixo */ }
  }
  throw new Error('JSON inválido');
}

const CONFIG_ERRORS = new Set(['auth', 'model', 'bad_request']);

export function createAI({ store, secrets, env = {} }) {
  const configFile = path.join(store.dataDir, 'ai-config.json');
  const statsFile = path.join(store.dataDir, 'ai-stats.json');

  let config = store.readJson(configFile, null);
  let stats = store.readJson(statsFile, {}) || {};

  function seed() {
    const mk = (type, enabled) => ({
      id: newId('r'), type, name: PROVIDER_TYPES[type].label, enabled,
      model: '', baseUrl: type === 'ollama' ? (env.OLLAMA_BASE_URL || '') : '',
    });
    return {
      providers: [
        mk('gemini', !!env.GEMINI_API_KEY),
        mk('claude', !!env.ANTHROPIC_API_KEY),
        mk('openai', !!env.OPENAI_API_KEY),
        mk('ollama', !!env.OLLAMA_BASE_URL),
      ],
    };
  }
  if (!config || !Array.isArray(config.providers)) {
    config = seed();
    store.writeJsonAtomic(configFile, config);
  }

  const saveConfig = () => store.writeJsonAtomic(configFile, config);
  const saveStats = () => store.writeJsonAtomic(statsFile, stats);
  const secretName = (id) => `ai:${id}`;

  function keyFor(p) {
    const own = secrets.get(secretName(p.id));
    if (own) return { key: own, source: 'app' };
    const envName = PROVIDER_TYPES[p.type]?.envKey;
    if (envName && env[envName]) return { key: env[envName], source: 'env' };
    return { key: '', source: null };
  }
  function baseFor(p) {
    return p.baseUrl || (p.type === 'ollama' && env.OLLAMA_BASE_URL) || PROVIDER_TYPES[p.type]?.defaultBase || '';
  }
  function modelFor(p) {
    return p.model || PROVIDER_TYPES[p.type]?.suggestedModel || '';
  }
  function isReady(p) {
    const t = PROVIDER_TYPES[p.type];
    if (!t || !p.enabled) return false;
    if (!modelFor(p)) return false;
    if (t.needsKey && !keyFor(p).key) return false;
    if (p.type === 'openai_compat' && !p.baseUrl) return false;
    return true;
  }
  const st = (id) => (stats[id] ||= { calls: 0, ok: 0, fail: 0, consecutiveFails: 0, totalMs: 0, lastError: null, lastErrorKind: null, lastErrorAt: null, lastOkAt: null, cooldownUntil: 0 });

  function recordOk(id, ms) {
    const s = st(id);
    s.calls++; s.ok++; s.consecutiveFails = 0; s.totalMs += ms; s.lastOkAt = new Date().toISOString(); s.cooldownUntil = 0;
    saveStats();
  }
  function recordFail(id, err, ms) {
    const s = st(id);
    s.calls++; s.fail++; s.consecutiveFails++; s.totalMs += ms;
    s.lastError = String(err.message || err).slice(0, 300);
    s.lastErrorKind = err.kind || 'unknown';
    s.lastErrorAt = new Date().toISOString();
    // disjuntor: evita insistir em provedor que está falhando
    let cool = 0;
    if (CONFIG_ERRORS.has(err.kind)) cool = 10 * 60 * 1000;
    else if (err.kind === 'rate_limit') cool = err.retryAfterMs || 30000;
    else if (s.consecutiveFails >= 2) cool = 60 * 1000;
    s.cooldownUntil = cool ? Date.now() + cool : 0;
    saveStats();
  }

  function publicProvider(p, i) {
    const t = PROVIDER_TYPES[p.type] || {};
    const k = keyFor(p);
    const s = st(p.id);
    return {
      id: p.id, type: p.type, name: p.name, enabled: !!p.enabled,
      model: p.model, modelEfetivo: modelFor(p), suggestedModel: t.suggestedModel || '',
      baseUrl: p.baseUrl || '', baseEfetiva: baseFor(p),
      needsKey: !!t.needsKey, optionalKey: !!t.optionalKey,
      hasKey: !!k.key, keyMasked: k.source === 'app' ? secrets.mask(secretName(p.id)) : k.source === 'env' ? 'definida no .env' : '',
      keySource: k.source,
      keyUnreadable: !secrets.isReadable(secretName(p.id)),
      keyUrl: t.keyUrl || '', help: t.help || '',
      ready: isReady(p), order: i,
      health: {
        calls: s.calls, ok: s.ok, fail: s.fail, consecutiveFails: s.consecutiveFails,
        avgMs: s.ok ? Math.round(s.totalMs / Math.max(1, s.calls)) : null,
        lastError: s.lastError, lastErrorKind: s.lastErrorKind, lastErrorAt: s.lastErrorAt, lastOkAt: s.lastOkAt,
        cooldownMs: Math.max(0, s.cooldownUntil - Date.now()),
      },
    };
  }

  const find = (id) => config.providers.find((p) => p.id === id);

  const api = {
    types: () => Object.entries(PROVIDER_TYPES).map(([id, t]) => ({ id, label: t.label, needsKey: !!t.needsKey, suggestedModel: t.suggestedModel, help: t.help, keyUrl: t.keyUrl, defaultBase: t.defaultBase })),

    list: () => config.providers.map(publicProvider),

    isConfigured: () => config.providers.some(isReady),

    upsert({ id, type, name, model, baseUrl, enabled, apiKey }) {
      let p = id ? find(id) : null;
      if (id && !p) throw new AIError('NOT_FOUND', 'Provedor não encontrado.');
      if (!p) {
        if (!PROVIDER_TYPES[type]) throw new AIError('BAD_REQUEST', 'Tipo de provedor inválido.');
        p = { id: newId('r'), type, name: String(name || PROVIDER_TYPES[type].label).slice(0, 60), enabled: false, model: '', baseUrl: '' };
        config.providers.push(p);
      }
      if (name !== undefined) p.name = String(name).slice(0, 60) || p.name;
      if (model !== undefined) p.model = String(model).trim().slice(0, 120);
      if (baseUrl !== undefined) {
        const b = String(baseUrl).trim();
        if (b && !/^https?:\/\//i.test(b)) throw new AIError('BAD_REQUEST', 'O endereço deve começar com http:// ou https://');
        p.baseUrl = b.slice(0, 300);
      }
      if (enabled !== undefined) p.enabled = !!enabled;
      if (apiKey === null) secrets.delete(secretName(p.id));
      else if (typeof apiKey === 'string' && apiKey.trim()) secrets.set(secretName(p.id), apiKey.trim());
      // mudou a configuração → limpa o disjuntor
      const s = st(p.id); s.cooldownUntil = 0; s.consecutiveFails = 0;
      saveConfig(); saveStats();
      return publicProvider(p, config.providers.indexOf(p));
    },

    remove(id) {
      const p = find(id);
      if (!p) throw new AIError('NOT_FOUND', 'Provedor não encontrado.');
      secrets.delete(secretName(id));
      config.providers = config.providers.filter((x) => x.id !== id);
      delete stats[id];
      saveConfig(); saveStats();
    },

    reorder(ids) {
      const byId = new Map(config.providers.map((p) => [p.id, p]));
      const next = [];
      for (const id of ids) if (byId.has(id)) { next.push(byId.get(id)); byId.delete(id); }
      next.push(...byId.values());
      config.providers = next;
      saveConfig();
    },

    resetHealth(id) {
      const s = st(id); s.cooldownUntil = 0; s.consecutiveFails = 0; saveStats();
    },

    async test(id, { signal } = {}) {
      const p = find(id);
      if (!p) throw new AIError('NOT_FOUND', 'Provedor não encontrado.');
      const k = keyFor(p);
      if (PROVIDER_TYPES[p.type].needsKey && !k.key) return { ok: false, error: 'Falta a chave de API.' };
      const t0 = Date.now();
      try {
        const r = await callProvider(p.type, { apiKey: k.key, baseUrl: baseFor(p), model: modelFor(p) },
          { system: 'Responda apenas com a palavra OK.', messages: [{ role: 'user', content: 'Teste de conexão.' }], temperature: 0, maxTokens: 20 }, { signal, timeoutMs: 45000 });
        const ms = Date.now() - t0;
        recordOk(p.id, ms);
        return { ok: true, ms, resposta: r.text.slice(0, 80) };
      } catch (e) {
        recordFail(p.id, e, Date.now() - t0);
        return { ok: false, error: e.message, kind: e.kind };
      }
    },

    async models(id) {
      const p = find(id);
      if (!p) throw new AIError('NOT_FOUND', 'Provedor não encontrado.');
      const k = keyFor(p);
      if (PROVIDER_TYPES[p.type].needsKey && !k.key) throw new AIError('BAD_REQUEST', 'Salve a chave de API primeiro para listar os modelos.');
      try {
        return await listProviderModels(p.type, { apiKey: k.key, baseUrl: baseFor(p) });
      } catch (e) {
        throw new AIError('PROVIDER', e.message);
      }
    },

    /**
     * Envia a conversa ao primeiro provedor disponível; se falhar, tenta o próximo.
     * @returns {{text, provider:{id,name,model,type}, attempts:[{provider,ok,error?,ms}]}}
     */
    async chat({ system, messages, json = false, temperature, maxTokens, signal } = {}) {
      const ready = config.providers.filter(isReady);
      if (!ready.length) {
        throw new AIError('NO_PROVIDER', 'Nenhuma IA configurada. Cadastre uma chave em Configurações > Inteligência Artificial (ou use o modo local).');
      }
      const now = Date.now();
      let order = ready.filter((p) => st(p.id).cooldownUntil <= now);
      if (!order.length) order = ready; // todos em pausa: tenta mesmo assim, melhor que ficar sem IA
      const attempts = [];
      for (const p of order) {
        const k = keyFor(p);
        const t0 = Date.now();
        try {
          const r = await callProvider(p.type, { apiKey: k.key, baseUrl: baseFor(p), model: modelFor(p) },
            { system, messages, temperature, maxTokens, json }, { signal });
          const ms = Date.now() - t0;
          recordOk(p.id, ms);
          attempts.push({ provider: p.name, ok: true, ms });
          return { text: r.text, provider: { id: p.id, name: p.name, model: modelFor(p), type: p.type }, attempts, usage: r.usage };
        } catch (e) {
          if (e.canceled) throw new AIError('CANCELED', 'Cancelado.', attempts);
          const ms = Date.now() - t0;
          recordFail(p.id, e, ms);
          attempts.push({ provider: p.name, ok: false, error: e.message, kind: e.kind, ms });
        }
      }
      throw new AIError('ALL_FAILED', `Nenhum provedor respondeu. Último erro: ${attempts[attempts.length - 1]?.error || 'desconhecido'}`, attempts);
    },

    /** Pede JSON; valida; se vier quebrado, pede uma correção uma vez. */
    async chatJson({ system, messages, validate, temperature = 0.6, maxTokens = 4096, signal }) {
      const jsonSystem = `${system}\n\nResponda SOMENTE com um objeto JSON válido, sem texto antes ou depois e sem cercas de código.`;
      const first = await api.chat({ system: jsonSystem, messages, json: true, temperature, maxTokens, signal });
      const attempts = [...first.attempts];
      const tryParse = (text) => {
        const data = extractJson(text);
        const problems = validate ? validate(data) : [];
        if (problems && problems.length) throw new Error(problems.join('; '));
        return data;
      };
      try {
        return { data: tryParse(first.text), provider: first.provider, attempts };
      } catch (e1) {
        const second = await api.chat({
          system: jsonSystem,
          messages: [...messages, { role: 'assistant', content: first.text.slice(0, 6000) }, { role: 'user', content: `Sua resposta anterior não serviu (${e1.message}). Responda de novo SOMENTE com o JSON corrigido.` }],
          json: true, temperature: 0.2, maxTokens, signal,
        });
        attempts.push(...second.attempts);
        try {
          return { data: tryParse(second.text), provider: second.provider, attempts };
        } catch (e2) {
          throw new AIError('BAD_JSON', `A IA não devolveu um JSON utilizável (${e2.message}).`, attempts);
        }
      }
    },
  };
  return api;
}
