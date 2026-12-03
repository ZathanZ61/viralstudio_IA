import { h, icon, clear, toast, btn, confirmBox, fmtBytes, fmtDate } from '../ui.js';
import { api } from '../api.js';

export async function mount(root, ctx) {
  const { state, refreshStatus } = ctx;
  let providers = []; let types = [];
  const provBox = h('div', {});
  const NAMES = { gemini: 'Gemini', claude: 'Claude', openai: 'OpenAI', ollama: 'Ollama', openai_compat: 'Outro compatível' };

  root.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Configurações'), h('p', {}, 'Inteligência artificial, dados do seu negócio e estado do sistema.'))));

  // ---------- IA ----------
  const addSel = h('select', { class: 'input', style: { width: 'auto' }, 'aria-label': 'Tipo de provedor' });
  root.append(h('section', { class: 'panel' }, h('div', { class: 'row between' }, h('h2', {}, 'Inteligência artificial'), h('div', { class: 'row' }, addSel, btn('Adicionar', { cls: 'sm', icon: 'plus', onClick: async () => { try { await api('/api/ai/providers', { method: 'POST', body: { type: addSel.value } }); await load(); } catch (e) { toast(e.message, 'bad'); } } }))),
    h('p', { class: 'muted', style: { margin: '8px 0 16px', maxWidth: '70ch' } }, 'Você não precisa de todos — nem de nenhum. Cadastre só os que quiser. A ordem abaixo é a prioridade: se um provedor falhar, o app tenta o próximo sozinho. Sem nenhum, o editor, a exportação e os agentes locais continuam funcionando.'),
    provBox));

  function provCard(p, i) {
    const keyInput = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: p.hasKey ? 'Chave salva — digite para trocar' : 'Cole a chave de API', 'aria-label': `Chave de API de ${p.name}` });
    const modelInput = h('input', { class: 'input', value: p.model, placeholder: p.suggestedModel || 'nome do modelo', list: `models-${p.id}`, 'aria-label': 'Modelo' });
    const dl = h('datalist', { id: `models-${p.id}` });
    const baseInput = h('input', { class: 'input', value: p.baseUrl, placeholder: p.baseEfetiva || 'https://…', 'aria-label': 'Endereço base' });
    const nameInput = p.type === 'openai_compat' ? h('input', { class: 'input', value: p.name, 'aria-label': 'Nome' }) : null;
    const resultBox = h('div', { class: 'small', 'aria-live': 'polite', style: { marginTop: '8px' } });
    const hl = p.health;
    const save = async (extra = {}) => {
      try {
        const body = { model: modelInput.value, baseUrl: baseInput.value, enabled: p.enabled, ...extra };
        if (nameInput) body.name = nameInput.value;
        if (keyInput.value.trim()) body.apiKey = keyInput.value.trim();
        await api(`/api/ai/providers/${p.id}`, { method: 'PUT', body });
        keyInput.value = ''; await load(); refreshStatus(); return true;
      } catch (e) { toast(e.message, 'bad'); return false; }
    };
    return h('div', { class: `prov ${p.enabled ? '' : 'off'}` },
      h('div', { class: 'head' }, h('h3', {}, p.name), p.ready ? h('span', { class: 'chip ok' }, 'Pronto') : p.enabled ? h('span', { class: 'chip warn' }, p.needsKey && !p.hasKey ? 'Falta a chave' : 'Incompleto') : h('span', { class: 'chip' }, 'Desligado'),
        hl.cooldownMs > 0 ? h('span', { class: 'chip bad' }, `Em pausa por falhas (${Math.ceil(hl.cooldownMs / 1000)} s)`) : null,
        h('span', { class: 'tiny muted' }, `Prioridade ${i + 1}`),
        h('button', { class: 'btn icon sm ghost', type: 'button', disabled: i === 0, 'aria-label': 'Subir prioridade', onClick: () => move(i, -1) }, icon('up')),
        h('button', { class: 'btn icon sm ghost', type: 'button', disabled: i === providers.length - 1, 'aria-label': 'Descer prioridade', onClick: () => move(i, 1) }, icon('down')),
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: p.enabled, 'aria-label': `Ativar ${p.name}`, onChange: (e) => save({ enabled: e.target.checked }) }), h('span', { class: 'track' }))),
      p.help ? h('p', { class: 'small muted', style: { marginBottom: '12px', maxWidth: '75ch' } }, p.help, p.keyUrl ? [' ', h('a', { href: p.keyUrl, target: '_blank', rel: 'noopener noreferrer' }, p.type === 'ollama' ? 'Baixar o Ollama' : 'Criar chave')] : null) : null,
      h('div', { class: 'grid2' },
        nameInput ? h('div', { class: 'field' }, h('label', {}, 'Nome'), nameInput) : null,
        p.needsKey || p.optionalKey ? h('div', { class: 'field' }, h('label', {}, `Chave de API${p.optionalKey ? ' (se o serviço pedir)' : ''}`), keyInput, h('span', { class: 'hint' }, p.hasKey ? `Salva (${p.keyMasked}). Fica criptografada neste computador e nunca é exibida de novo.` : 'Fica criptografada neste computador.')) : null,
        h('div', { class: 'field' }, h('label', {}, 'Modelo'), modelInput, dl, h('span', { class: 'hint' }, `Em branco usa ${p.suggestedModel || 'o padrão'}.`)),
        p.type === 'ollama' || p.type === 'openai_compat' ? h('div', { class: 'field' }, h('label', {}, 'Endereço base'), baseInput) : null),
      h('div', { class: 'row' },
        btn('Salvar', { cls: 'primary sm', onClick: () => save() }),
        btn('Testar conexão', { cls: 'sm', icon: 'bolt', onClick: async (e) => {
          const b = e.currentTarget; b.disabled = true; resultBox.textContent = 'Testando…';
          if (keyInput.value.trim() || modelInput.value !== p.model || baseInput.value !== p.baseUrl) if (!(await save())) { b.disabled = false; return; }
          try { const r = await api(`/api/ai/providers/${p.id}/test`, { method: 'POST' }); await load(); resultBox.textContent = ''; toast(r.ok ? `${p.name} respondeu em ${r.ms} ms.` : r.error, r.ok ? 'ok' : 'bad'); } catch (ex) { resultBox.textContent = ex.message; b.disabled = false; }
        } }),
        btn('Listar modelos', { cls: 'sm', onClick: async () => { try { const { models } = await api(`/api/ai/providers/${p.id}/models`); clear(dl).append(...models.map((m) => h('option', { value: m }))); toast(`${models.length} modelos disponíveis: clique no campo Modelo para escolher.`, 'ok'); modelInput.focus(); } catch (e) { toast(e.message, 'bad'); } } }),
        p.hasKey && p.keySource === 'app' ? btn('Remover chave', { cls: 'sm danger', onClick: async () => { if (await confirmBox('Remover chave', 'A chave salva será apagada deste computador.', { ok: 'Remover', danger: true })) { await api(`/api/ai/providers/${p.id}`, { method: 'PUT', body: { apiKey: null } }); await load(); refreshStatus(); } } }) : null,
        h('span', { class: 'grow', style: { flex: 1 } }),
        btn('Excluir provedor', { cls: 'sm ghost danger', onClick: async () => { if (await confirmBox('Excluir provedor', `Remover "${p.name}" da lista?`, { ok: 'Excluir', danger: true })) { await api(`/api/ai/providers/${p.id}`, { method: 'DELETE' }); await load(); refreshStatus(); } } })),
      resultBox,
      h('div', { class: 'health' }, h('span', { class: 'chip' }, `${hl.ok} sucesso${hl.ok === 1 ? '' : 's'}`), h('span', { class: `chip ${hl.fail ? 'warn' : ''}` }, `${hl.fail} falha${hl.fail === 1 ? '' : 's'}`), hl.avgMs ? h('span', { class: 'chip' }, `~${hl.avgMs} ms`) : null,
        hl.lastError ? h('span', { class: 'tiny', style: { color: 'var(--red)' } }, `Último erro (${fmtDate(hl.lastErrorAt)}): ${hl.lastError}`) : null,
        hl.fail ? btn('Zerar falhas', { cls: 'sm ghost', onClick: async () => { await api(`/api/ai/providers/${p.id}/reset`, { method: 'POST' }); await load(); } }) : null));
  }

  async function move(i, d) {
    const ids = providers.map((p) => p.id); const j = i + d; if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { await api('/api/ai/order', { method: 'POST', body: { ids } }); await load(); } catch (e) { toast(e.message, 'bad'); }
  }

  async function load() {
    const d = await api('/api/ai/providers'); providers = d.providers; types = d.types;
    clear(addSel).append(...types.map((t) => h('option', { value: t.id }, t.label)));
    clear(provBox);
    providers.forEach((p, i) => provBox.append(provCard(p, i)));
    if (!providers.length) provBox.append(h('div', { class: 'empty' }, 'Nenhum provedor cadastrado. Use "Adicionar" acima.'));
  }

  // ---------- Dados do negócio ----------
  const f = { ...state.settings };
  const sf = (k, l, ph) => h('div', { class: 'field' }, h('label', { for: `s-${k}` }, l), h('input', { class: 'input', id: `s-${k}`, value: f[k] || '', placeholder: ph, onInput: (e) => { f[k] = e.target.value; } }));
  root.append(h('section', { class: 'panel' }, h('h2', { style: { marginBottom: '6px' } }, 'Dados do seu negócio'), h('p', { class: 'muted small', style: { marginBottom: '14px' } }, 'Preenchem automaticamente os formulários de novo vídeo e dos agentes.'),
    h('div', { class: 'grid2' }, sf('negocio', 'Nome do negócio', 'Pizzaria do Zé'), sf('nicho', 'Tipo de negócio', 'pizzaria'), sf('cidade', 'Cidade', 'Brasília'), sf('contato', 'WhatsApp / contato', '(61) 99999-0000'), sf('chamada', 'Chamada final padrão', 'Peça agora pelo WhatsApp')),
    btn('Salvar dados', { cls: 'primary', onClick: async () => { try { state.settings = await api('/api/settings', { method: 'PUT', body: f }); toast('Dados salvos.', 'ok'); } catch (e) { toast(e.message, 'bad'); } } })));

  // ---------- Sistema ----------
  await refreshStatus(); const s = state.status;
  root.append(h('section', { class: 'panel' }, h('h2', { style: { marginBottom: '12px' } }, 'Sistema'),
    h('dl', { class: 'kv' },
      h('dt', {}, 'Versão'), h('dd', {}, `ViralStudio AI ${s.version} (Node ${s.node})`),
      h('dt', {}, 'FFmpeg'), h('dd', {}, s.ffmpeg.available ? h('span', { class: 'chip ok' }, `OK — ${s.ffmpeg.version}`) : h('span', { class: 'chip bad' }, 'Não encontrado')),
      h('dt', {}, 'Espaço usado'), h('dd', {}, `${fmtBytes(s.diskBytes)} (${s.projects} projetos, ${s.media} mídias)`),
      h('dt', {}, 'Acesso'), h('dd', {}, s.auth ? 'Protegido por senha' : 'Aberto neste computador'),
      h('dt', {}, 'Automação n8n'), h('dd', {}, s.n8n ? 'Aviso de exportação ativo' : 'Desligada (opcional: defina N8N_WEBHOOK_URL no .env)')),
    s.ffmpeg.issues.length ? h('div', { class: 'notice', style: { marginTop: '14px' } }, icon('alert'), h('div', {}, s.ffmpeg.issues.join(' '))) : null,
    h('p', { class: 'small muted', style: { marginTop: '12px' } }, `Seus projetos e mídias ficam na pasta "data" do ViralStudio. Faça cópia dela para guardar um backup.`)));

  await load();
}
