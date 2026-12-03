// Adaptadores de provedores de IA (só usam fetch; nenhuma dependência externa).
// A chave de API vai SEMPRE em cabeçalho — nunca na URL — e nunca aparece em mensagens de erro.

export const PROVIDER_TYPES = {
  gemini: {
    label: 'Google Gemini', needsKey: true, envKey: 'GEMINI_API_KEY',
    defaultBase: 'https://generativelanguage.googleapis.com', suggestedModel: 'gemini-2.5-flash',
    keyUrl: 'https://aistudio.google.com/apikey',
    help: 'Tem plano gratuito com limites. Crie a chave no Google AI Studio.',
  },
  claude: {
    label: 'Anthropic Claude', needsKey: true, envKey: 'ANTHROPIC_API_KEY',
    defaultBase: 'https://api.anthropic.com', suggestedModel: 'claude-sonnet-5-5',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    help: 'Pago por uso. Crie a chave no Console da Anthropic.',
  },
  openai: {
    label: 'OpenAI', needsKey: true, envKey: 'OPENAI_API_KEY',
    defaultBase: 'https://api.openai.com/v1', suggestedModel: 'gpt-4o-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
    help: 'Pago por uso. Crie a chave na plataforma da OpenAI.',
  },
  ollama: {
    label: 'Ollama (no seu computador)', needsKey: false, envBase: 'OLLAMA_BASE_URL',
    defaultBase: 'http://localhost:11434', suggestedModel: 'llama3.2',
    keyUrl: 'https://ollama.com/download',
    help: 'Gratuito e privado, mas exige instalar o Ollama e baixar um modelo (ex.: ollama pull llama3.2). Em PCs com 8 GB de RAM use modelos pequenos.',
  },
  openai_compat: {
    label: 'Outro compatível com OpenAI', needsKey: false, optionalKey: true,
    defaultBase: '', suggestedModel: '',
    keyUrl: '',
    help: 'Serve para OpenRouter, Groq, LM Studio, vLLM e similares. Informe o endereço base (ex.: https://api.groq.com/openai/v1).',
  },
};

export class ProviderError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind; // auth | model | rate_limit | server | network | timeout | bad_request | empty
    Object.assign(this, extra);
  }
}

const trimSlash = (s) => String(s).replace(/\/+$/, '');

function snippet(text) {
  return String(text ?? '').replace(/\s+/g, ' ').slice(0, 240);
}

function apiMessage(bodyText) {
  try {
    const j = JSON.parse(bodyText);
    return j?.error?.message || j?.error || j?.message || bodyText;
  } catch {
    return bodyText;
  }
}

function classify(status, bodyText, headers) {
  const msg = snippet(typeof apiMessage(bodyText) === 'string' ? apiMessage(bodyText) : JSON.stringify(apiMessage(bodyText)));
  if (status === 401 || status === 403) return new ProviderError('auth', `Chave de API recusada (${status}). Confira a chave. ${msg}`, { status });
  if (status === 404) return new ProviderError('model', `Modelo ou endereço não encontrado (404). Confira o nome do modelo. ${msg}`, { status });
  if (status === 429) {
    const ra = Number(headers?.get?.('retry-after'));
    return new ProviderError('rate_limit', `Limite de uso atingido (429). ${msg}`, { status, retryAfterMs: Number.isFinite(ra) && ra > 0 ? ra * 1000 : 30000 });
  }
  if (status === 408 || status >= 500) return new ProviderError('server', `O provedor está com problemas (${status}). ${msg}`, { status });
  return new ProviderError('bad_request', `Pedido recusado pelo provedor (${status}). ${msg}`, { status });
}

async function http(url, { method = 'POST', headers = {}, body, timeoutMs = 90000, signal }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
  const onAbort = () => ctrl.abort(signal.reason);
  if (signal) {
    if (signal.aborted) ctrl.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
    const text = await res.text();
    if (!res.ok) throw classify(res.status, text, res.headers);
    try { return JSON.parse(text); } catch { throw new ProviderError('bad_request', 'Resposta do provedor não é JSON válido.'); }
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if (signal?.aborted) throw Object.assign(new Error('Cancelado.'), { canceled: true });
    if (ctrl.signal.aborted) throw new ProviderError('timeout', 'O provedor demorou demais para responder.');
    const code = e?.cause?.code || '';
    const hint = code === 'ECONNREFUSED' ? ' (o serviço não está rodando nesse endereço)' : code === 'ENOTFOUND' ? ' (endereço não encontrado — verifique a internet)' : '';
    throw new ProviderError('network', `Falha de conexão${hint}.`);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

// ---------------------------------------------------------------------------
// Chamadas de chat. conn = { apiKey, baseUrl, model }
// req  = { system, messages:[{role:'user'|'assistant', content}], temperature, maxTokens, json }
// ---------------------------------------------------------------------------

const adapters = {
  async gemini(conn, req, opts) {
    const base = trimSlash(conn.baseUrl || PROVIDER_TYPES.gemini.defaultBase);
    const body = {
      contents: req.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { temperature: req.temperature ?? 0.7, maxOutputTokens: req.maxTokens ?? 4096 },
    };
    if (req.system) body.systemInstruction = { parts: [{ text: req.system }] };
    if (req.json) body.generationConfig.responseMimeType = 'application/json';
    const data = await http(`${base}/v1beta/models/${encodeURIComponent(conn.model)}:generateContent`, {
      headers: { 'x-goog-api-key': conn.apiKey }, body, ...opts,
    });
    const cand = data?.candidates?.[0];
    const text = (cand?.content?.parts || []).map((p) => p.text || '').join('');
    if (!text) throw new ProviderError('empty', `O Gemini não devolveu texto${cand?.finishReason ? ` (motivo: ${cand.finishReason})` : data?.promptFeedback?.blockReason ? ` (bloqueado: ${data.promptFeedback.blockReason})` : ''}.`);
    return { text, usage: data?.usageMetadata };
  },

  async claude(conn, req, opts) {
    const base = trimSlash(conn.baseUrl || PROVIDER_TYPES.claude.defaultBase);
    const body = {
      model: conn.model,
      max_tokens: req.maxTokens ?? 4096,
      messages: req.messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    };
    if (req.system) body.system = req.system;
    if (req.temperature !== undefined) body.temperature = req.temperature;
    const data = await http(`${base}/v1/messages`, {
      headers: { 'x-api-key': conn.apiKey, 'anthropic-version': '2023-06-01' }, body, ...opts,
    });
    const text = (data?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (!text) throw new ProviderError('empty', 'O Claude não devolveu texto.');
    return { text, usage: data?.usage };
  },

  async openai(conn, req, opts) {
    const base = trimSlash(conn.baseUrl || PROVIDER_TYPES.openai.defaultBase);
    const messages = [];
    if (req.system) messages.push({ role: 'system', content: req.system });
    messages.push(...req.messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })));
    // Não enviamos temperature/max_tokens: modelos novos recusam esses nomes de parâmetro.
    const headers = conn.apiKey ? { authorization: `Bearer ${conn.apiKey}` } : {};
    const data = await http(`${base}/chat/completions`, { headers, body: { model: conn.model, messages }, ...opts });
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new ProviderError('empty', 'O provedor não devolveu texto.');
    return { text, usage: data?.usage };
  },

  async ollama(conn, req, opts) {
    const base = trimSlash(conn.baseUrl || PROVIDER_TYPES.ollama.defaultBase);
    const messages = [];
    if (req.system) messages.push({ role: 'system', content: req.system });
    messages.push(...req.messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })));
    const body = { model: conn.model, messages, stream: false, options: { temperature: req.temperature ?? 0.7 } };
    if (req.json) body.format = 'json';
    const data = await http(`${base}/api/chat`, { body, timeoutMs: 180000, ...opts });
    const text = data?.message?.content;
    if (!text) throw new ProviderError('empty', 'O Ollama não devolveu texto.');
    return { text, usage: { eval_count: data.eval_count } };
  },
};
adapters.openai_compat = adapters.openai;

export async function callProvider(type, conn, req, opts = {}) {
  const fn = adapters[type];
  if (!fn) throw new ProviderError('bad_request', `Tipo de provedor desconhecido: ${type}`);
  if (!conn.model) throw new ProviderError('model', 'Nenhum modelo foi escolhido para este provedor.');
  return fn(conn, req, opts);
}

// Lista de modelos disponíveis (para o usuário escolher sem digitar).
export async function listProviderModels(type, conn, opts = {}) {
  if (type === 'gemini') {
    const base = trimSlash(conn.baseUrl || PROVIDER_TYPES.gemini.defaultBase);
    const data = await http(`${base}/v1beta/models?pageSize=200`, { method: 'GET', headers: { 'x-goog-api-key': conn.apiKey }, timeoutMs: 20000, ...opts });
    return (data.models || [])
      .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m.name).replace(/^models\//, ''));
  }
  if (type === 'claude') {
    const base = trimSlash(conn.baseUrl || PROVIDER_TYPES.claude.defaultBase);
    const data = await http(`${base}/v1/models?limit=100`, { method: 'GET', headers: { 'x-api-key': conn.apiKey, 'anthropic-version': '2023-06-01' }, timeoutMs: 20000, ...opts });
    return (data.data || []).map((m) => m.id);
  }
  if (type === 'ollama') {
    const base = trimSlash(conn.baseUrl || PROVIDER_TYPES.ollama.defaultBase);
    const data = await http(`${base}/api/tags`, { method: 'GET', timeoutMs: 10000, ...opts });
    return (data.models || []).map((m) => m.name);
  }
  // openai e compatíveis
  const base = trimSlash(conn.baseUrl || PROVIDER_TYPES.openai.defaultBase);
  const headers = conn.apiKey ? { authorization: `Bearer ${conn.apiKey}` } : {};
  const data = await http(`${base}/models`, { method: 'GET', headers, timeoutMs: 20000, ...opts });
  return (data.data || []).map((m) => m.id).sort();
}
