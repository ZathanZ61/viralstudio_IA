import { h, icon, clear, toast, btn } from '../ui.js';
import { api } from '../api.js';
import { mediaPicker, runCampaign, agentProgress, renderStep, agentName } from '../components.js';

const ICONS = { tendencias: 'trend', publico: 'agents', estrategia: 'star', roteiro: 'text', direcao: 'film', producao: 'video', edicao: 'scissors', seo: 'bolt', revisao: 'check' };

export async function mount(root, ctx) {
  const { state, navigate } = ctx;
  const cat = state.catalog;
  let selected = 'roteiro';
  const form = { negocio: state.settings.negocio || '', produto: '', nicho: state.settings.nicho || '', cidade: state.settings.cidade || '', objetivo: 'vender', oferta: '', contato: state.settings.contato || '', chamada: state.settings.chamada || '' };
  let mediaIds = []; let useAI = state.status.ai.configured;
  const results = state.agentResults;   // memória compartilhada com o assistente "Novo vídeo"
  const steps = {};

  const listBox = h('div', {}); const detail = h('div', {});
  root.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Painel de agentes'), h('p', {}, 'Cada agente tem uma função, ferramentas próprias e verificações objetivas. Rode um por vez ou a campanha completa.'))),
    !state.status.ai.configured ? h('div', { class: 'notice info' }, icon('bolt'), h('div', {}, h('strong', {}, 'Funcionando em modo local'), 'Os agentes usam modelos prontos e regras do código. Cadastre uma IA em Configurações para respostas mais criativas; se ela falhar, o modo local assume sozinho.')) : null,
    h('div', { class: 'agents-layout' }, h('div', {}, listBox), detail));

  const fld = (k, l, ph, ml) => h('div', { class: 'field' }, h('label', { for: `a-${k}` }, l), (ml ? h('textarea', { class: 'input', id: `a-${k}`, rows: 2, placeholder: ph, value: form[k], onInput: (e) => { form[k] = e.target.value; } }) : h('input', { class: 'input', id: `a-${k}`, placeholder: ph, value: form[k], onInput: (e) => { form[k] = e.target.value; } })));
  const formPanel = h('div', { class: 'panel' }, h('h3', {}, 'Dados do negócio'), h('div', { class: 'grid2' },
    fld('negocio', 'Nome do negócio', 'Pizzaria do Zé'), fld('produto', 'Produto ou serviço', 'Pizza grande de calabresa'), fld('nicho', 'Tipo de negócio', 'pizzaria'), fld('cidade', 'Cidade', 'Brasília'),
    h('div', { class: 'field' }, h('label', { for: 'a-obj' }, 'Objetivo'), h('select', { class: 'input', id: 'a-obj', onChange: (e) => { form.objetivo = e.target.value; } }, cat.objetivos.map((o) => h('option', { value: o.id, selected: o.id === form.objetivo }, `${o.nome} (${o.funil})`)))),
    fld('oferta', 'Oferta (opcional)', 'Leve 2 e pague 1'), fld('contato', 'WhatsApp / contato', '(61) 99999-0000'), fld('chamada', 'Chamada final', 'Peça agora pelo WhatsApp')),
    h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: useAI, disabled: !state.status.ai.configured, onChange: (e) => { useAI = e.target.checked; } }), h('span', { class: 'track' }), state.status.ai.configured ? 'Usar IA quando disponível' : 'IA não configurada'));
  const picker = mediaPicker({ kinds: ['image', 'video'], onChange: (ids) => { mediaIds = ids; } });
  const mediaPanel = h('details', { class: 'panel' }, h('summary', { style: { cursor: 'pointer', fontWeight: 700 } }, 'Mídias para o agente de produção (opcional)'), h('div', { style: { marginTop: '12px' } }, picker.el));

  function input() { return { ...form, ...results, midiaIds: mediaIds }; }

  function drawList() {
    clear(listBox);
    listBox.append(btn('Executar campanha completa', { cls: 'hot', icon: 'magic', onClick: campaign }), h('div', { style: { height: '14px' } }));
    for (const a of cat.agents) {
      const s = steps[a.id]; const has = results[a.id];
      listBox.append(h('button', { type: 'button', class: 'agent-card', 'aria-pressed': selected === a.id ? 'true' : 'false', onClick: () => { selected = a.id; drawList(); drawDetail(); } },
        h('span', { class: 'ico' }, icon(ICONS[a.id] || 'bolt')), h('span', { style: { flex: 1, minWidth: 0 } }, h('strong', { style: { display: 'block' } }, a.nome), h('span', { class: 'small muted' }, a.funcao)),
        has ? h('span', { class: `chip ${s?.status === 'erro' ? 'bad' : 'ok'}` }, '✓') : s?.status === 'erro' ? h('span', { class: 'chip bad' }, 'erro') : null));
    }
  }

  function drawDetail() {
    clear(detail);
    const a = cat.agents.find((x) => x.id === selected);
    const needs = { producao: 'roteiro', edicao: 'producao', revisao: 'producao' }[a.id];
    detail.append(h('div', { class: 'panel' }, h('h2', {}, a.nome), h('p', { class: 'muted', style: { margin: '6px 0 12px' } }, a.funcao), h('div', { class: 'row' }, a.ferramentas.map((t) => h('span', { class: 'chip' }, t))),
      needs && !results[needs] ? h('p', { class: 'small', style: { color: 'var(--amber)', marginTop: '10px' } }, `Este agente usa o resultado de "${agentName(cat, needs)}". Rode-o antes (ou use a campanha completa).`) : null,
      h('div', { class: 'row', style: { marginTop: '14px' } }, btn('Executar este agente', { cls: 'primary', icon: 'play', onClick: (e) => runOne(a.id, e.currentTarget) }),
        a.id === 'producao' && results.producao?.timeline ? btn('Abrir como projeto', { icon: 'film', onClick: () => openProject() }) : null)));
    detail.append(formPanel, mediaPanel);
    if (steps[a.id]) detail.append(h('div', { class: 'panel' }, h('div', { class: 'row between' }, h('h3', {}, 'Resultado'), h('span', { class: 'chip' }, steps[a.id].modo || '')), h('p', { class: 'small muted', style: { marginBottom: '8px' } }, `${steps[a.id].resumo} (${(steps[a.id].ms / 1000).toFixed(1)} s)`), renderStep(steps[a.id])));
  }

  async function runOne(id, b) {
    b.disabled = true; const old = b.lastChild.textContent; b.lastChild.textContent = 'Executando…';
    try {
      const { step } = await api(`/api/agents/${id}/run`, { method: 'POST', body: { input: input(), useAI } });
      steps[id] = step;
      if (step.status === 'ok') { results[id] = step.resultado; toast(`${agentName(cat, id)} concluiu.`, 'ok'); } else toast(step.erro, 'bad');
    } catch (e) { toast(e.message, 'bad'); }
    drawList(); drawDetail();
  }

  async function campaign() {
    if (!form.negocio.trim() && !form.produto.trim()) { toast('Preencha o nome do negócio ou o produto.', 'bad'); document.getElementById('a-negocio')?.focus(); return; }
    clear(detail);
    const prog = agentProgress(cat);
    detail.append(h('div', { class: 'panel' }, h('h3', {}, 'Campanha completa em andamento'), prog.el));
    prog.update([], true);
    const inp = { ...form, midiaIds: mediaIds };
    try {
      const job = await runCampaign(inp, { useAI, onUpdate: (j) => prog.update(j.steps, j.status === 'running') });
      if (job.status !== 'done') throw new Error(job.error || 'Não concluiu.');
      for (const k of Object.keys(results)) delete results[k];
      Object.assign(results, job.result.results);
      for (const s of job.steps) steps[s.agente] = { ...s, resultado: job.result.results[s.agente] };
      toast('Campanha concluída.', 'ok');
    } catch (e) { toast(e.message, 'bad'); }
    selected = 'roteiro'; drawList(); drawDetail();
    detail.prepend(h('div', { class: 'row', style: { marginBottom: '14px' } }, results.producao?.timeline ? btn('Abrir como projeto no editor', { cls: 'hot', icon: 'film', onClick: openProject }) : null));
  }

  async function openProject() {
    const tl = (results.edicao || results.producao)?.timeline;
    if (!tl) return toast('Rode o agente de produção primeiro.', 'bad');
    try {
      const { project } = await api('/api/projects', { method: 'POST', body: { name: `${form.negocio || form.produto || 'Campanha'} — agentes`, preset: 'reels', timeline: tl, campaign: { results } } });
      navigate(`editor/${project.id}`);
    } catch (e) { toast(e.message, 'bad'); }
  }

  drawList(); drawDetail();
}
