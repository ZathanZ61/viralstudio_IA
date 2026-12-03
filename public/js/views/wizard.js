import { h, icon, clear, toast, btn, $ } from '../ui.js';
import { api } from '../api.js';
import { mediaPicker, runCampaign, agentProgress, renderStep } from '../components.js';

const OBJ_BY_TEMPLATE = { 'oferta-relampago': 'vender', lancamento: 'lancar', vitrine: 'divulgar', depoimento: 'confianca', 'dica-rapida': 'educar', 'antes-depois': 'confianca' };

export async function mount(root, ctx) {
  const { state, navigate } = ctx;
  const cat = state.catalog;
  const prefill = state.wizardPrefill; state.wizardPrefill = null;
  const S = {
    step: 1, tpl: null, fields: { ...(prefill?.fields || {}) }, more: { negocio: state.settings.negocio || '', cidade: state.settings.cidade || '', nicho: state.settings.nicho || '' },
    media: [], music: null, style: null, preset: 'reels', captions: true, useAI: state.status.ai.configured,
  };
  const stepsBar = h('div', { class: 'steps', 'aria-label': 'Etapas' });
  const body = h('div', {});
  root.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Novo vídeo'), h('p', {}, 'Três passos: escolher o modelo, contar sobre o negócio e escolher as mídias. Os agentes montam o resto.'))), stepsBar, body);

  function bar() {
    clear(stepsBar);
    ['Modelo', 'Seu negócio', 'Mídias e estilo'].forEach((t, i) => stepsBar.append(h('div', { class: `s ${S.step === i + 1 ? 'on' : S.step > i + 1 ? 'done' : ''}`, 'aria-current': S.step === i + 1 ? 'step' : null }, h('b', {}, S.step > i + 1 ? '✓' : i + 1), t)));
  }

  function step1() {
    clear(body); bar();
    const grid = h('div', { class: 'tpl-grid' });
    for (const t of cat.templates) {
      const st = cat.styles.find((s) => s.id === t.estilo);
      grid.append(h('button', { type: 'button', class: 'tpl', 'aria-pressed': S.tpl?.id === t.id ? 'true' : 'false', onClick: () => { S.tpl = t; S.style = t.estilo; S.preset = t.preset; step2(); } },
        h('div', { class: 'swatch', style: { background: `linear-gradient(90deg, ${st.c1}, ${st.c2})` } }), h('h3', {}, t.nome), h('p', { class: 'small muted' }, t.descricao), h('span', { class: 'chip' }, 'Vertical 9:16')));
    }
    grid.append(h('a', { class: 'tpl', href: '#/novo', onClick: async (e) => { e.preventDefault(); const { project } = await api('/api/projects', { method: 'POST', body: { name: 'Novo vídeo' } }); navigate(`editor/${project.id}`); }, style: { textDecoration: 'none', color: 'inherit' } },
      h('div', { class: 'swatch', style: { background: 'var(--line)' } }), h('h3', {}, 'Começar do zero'), h('p', { class: 'small muted' }, 'Abre o editor vazio para montar tudo manualmente.'), h('span', { class: 'chip' }, 'Editor')));
    body.append(grid);
    if (prefill) body.prepend(h('div', { class: 'notice info' }, icon('star'), h('div', {}, h('strong', {}, 'Ideia carregada'), 'Escolha um modelo e vamos usar essa ideia nos campos.')));
  }

  function field(f) {
    const common = { class: 'input', id: `f-${f.id}`, placeholder: f.exemplo, value: S.fields[f.id] ?? f.padrao ?? '', onInput: (e) => { S.fields[f.id] = e.target.value; } };
    const input = f.multilinha ? h('textarea', { ...common, rows: 3 }) : h('input', { ...common, type: 'text', maxlength: 160 });
    if (f.multilinha) input.value = common.value;
    return h('div', { class: 'field' }, h('label', { for: `f-${f.id}` }, f.label, f.obrigatorio ? ' *' : ''), input);
  }

  function step2() {
    clear(body); bar();
    const t = S.tpl;
    const left = h('div', { class: 'panel' }, h('h3', {}, t.nome), ...t.campos.map(field));
    const right = h('div', { class: 'panel' }, h('h3', {}, 'Sobre o negócio'),
      ...[['negocio', 'Nome do negócio', 'Pizzaria do Zé'], ['nicho', 'Tipo de negócio', 'pizzaria, salão de beleza, loja de roupas…'], ['cidade', 'Cidade', 'Brasília']].map(([k, l, ph]) => h('div', { class: 'field' }, h('label', { for: `m-${k}` }, l), h('input', { class: 'input', id: `m-${k}`, placeholder: ph, value: S.more[k], onInput: (e) => { S.more[k] = e.target.value; } }))),
      h('p', { class: 'small muted' }, 'Essas informações ajudam os agentes a sugerir público, horários e hashtags. Você pode salvá-las como padrão em Configurações.'));
    body.append(h('div', { class: 'grid2', style: { alignItems: 'start', gap: '16px' } }, left, right),
      h('div', { class: 'row between', style: { marginTop: '18px' } }, btn('Voltar', { onClick: step1 }), btn('Continuar', { cls: 'primary', onClick: () => {
        const missing = t.campos.find((f) => f.obrigatorio && !String(S.fields[f.id] ?? '').trim());
        if (missing) { toast(`Preencha: ${missing.label}`, 'bad'); $(`#f-${missing.id}`)?.focus(); return; }
        if (!(S.fields.negocio || S.more.negocio)) { /* campo negócio vem do modelo */ }
        step3();
      } })));
  }

  function step3() {
    clear(body); bar();
    const picker = mediaPicker({ kinds: ['image', 'video'], selected: S.media, onChange: (ids) => { S.media = ids; counter.textContent = ids.length ? `${ids.length} selecionada${ids.length > 1 ? 's' : ''} — a ordem dos números é a ordem no vídeo.` : 'Sem mídias: o vídeo usa cartões de texto coloridos.'; } });
    const counter = h('p', { class: 'small muted', style: { margin: '10px 0 0' } }, S.media.length ? `${S.media.length} selecionada(s).` : 'Sem mídias: o vídeo usa cartões de texto coloridos.');
    const musicPicker = mediaPicker({ kinds: ['audio'], selected: S.music ? [S.music] : [], single: true, onChange: (ids) => { S.music = ids[0] || null; } });
    const styleSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Estilo visual' }, cat.styles.map((s) => h('button', { type: 'button', 'aria-pressed': S.style === s.id ? 'true' : 'false', onClick: (e) => { S.style = s.id; [...styleSeg.children].forEach((b) => b.setAttribute('aria-pressed', 'false')); e.currentTarget.setAttribute('aria-pressed', 'true'); } }, s.nome)));
    const presetSel = h('select', { class: 'input', 'aria-label': 'Formato', onChange: (e) => { S.preset = e.target.value; } }, cat.presets.map((p) => h('option', { value: p.id, selected: p.id === S.preset }, `${p.label} (${p.w}×${p.h})`)));
    const ai = state.status.ai.configured;
    body.append(
      h('div', { class: 'panel' }, h('h3', {}, 'Suas fotos e vídeos'), picker.el, counter),
      h('div', { class: 'panel' }, h('h3', {}, 'Música (opcional)'), musicPicker.el),
      h('div', { class: 'panel' }, h('h3', {}, 'Estilo e formato'),
        h('div', { class: 'field' }, h('span', { class: 'lbl' }, 'Estilo visual'), styleSeg),
        h('div', { class: 'field' }, h('label', {}, 'Formato de saída'), presetSel),
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: S.captions, onChange: (e) => { S.captions = e.target.checked; } }), h('span', { class: 'track' }), 'Gerar legendas automaticamente'),
        h('div', { style: { height: '12px' } }),
        h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: S.useAI && ai, disabled: !ai, onChange: (e) => { S.useAI = e.target.checked; } }), h('span', { class: 'track' }), ai ? 'Usar inteligência artificial nos textos' : 'IA não configurada — usando o modo local'),
      ),
      h('div', { class: 'row between' }, btn('Voltar', { onClick: step2 }), btn('Criar vídeo', { cls: 'hot big', icon: 'magic', onClick: generate })));
  }

  async function generate() {
    clear(body); bar();
    const prog = agentProgress(cat);
    const status = h('p', { class: 'muted', 'aria-live': 'polite' }, 'Os agentes estão trabalhando…');
    body.append(h('div', { class: 'panel' }, h('h3', {}, 'Montando o seu vídeo'), status, prog.el));
    prog.update([], true);
    const t = S.tpl;
    const input = { ...S.fields, ...S.more, negocio: S.fields.negocio || S.more.negocio, templateId: t.id, objetivo: OBJ_BY_TEMPLATE[t.id] || 'vender', estilo: S.style, preset: S.preset, legendas: S.captions, midiaIds: S.media, musicaId: S.music };
    let job;
    try { job = await runCampaign(input, { useAI: S.useAI, onUpdate: (j) => prog.update(j.steps, j.status === 'running') }); } catch (e) { toast(e.message, 'bad'); return step3(); }
    if (job.status !== 'done' || !job.result?.timeline) {
      status.textContent = job.error || 'Não foi possível montar o vídeo.';
      body.append(h('div', { class: 'notice bad' }, icon('alert'), h('div', {}, h('strong', {}, 'O vídeo não foi montado'), job.steps?.find((s) => s.status === 'erro')?.erro || job.error || 'Tente de novo.')), btn('Voltar', { onClick: step3 }));
      return;
    }
    prog.update(job.steps, false);
    const r = job.result;
    let project;
    try { ({ project } = await api('/api/projects', { method: 'POST', body: { name: `${input.negocio || t.nome} — ${t.nome}`, preset: S.preset, timeline: r.timeline, campaign: { results: r.results, criadoEm: new Date().toISOString() } } })); } catch (e) { toast(e.message, 'bad'); return; }
    state.agentResults = r.results;
    status.textContent = 'Pronto! Seu vídeo foi montado e salvo.';
    const qa = r.results.revisao;
    const seo = r.results.seo;
    body.append(
      h('div', { class: 'panel' }, h('h3', {}, 'Resultado'),
        h('p', {}, `${r.timeline.clips.length} clipes, ${Math.round(r.results.producao.stats.duracao)} s. Nota de qualidade: `, h('strong', {}, `${qa?.score ?? '—'}/100`), qa?.avisos ? ` (${qa.avisos} sugestão${qa.avisos > 1 ? 'ões' : ''} de melhoria)` : ''),
        seo ? h('div', { style: { marginTop: '12px' } }, h('div', { class: 'lbl' }, 'Título sugerido'), h('p', {}, h('strong', {}, seo.titulos[0])), h('div', { class: 'lbl', style: { marginTop: '8px' } }, 'Hashtags'), h('p', { class: 'small' }, seo.hashtags.join(' '))) : null,
        h('div', { class: 'row', style: { marginTop: '16px' } }, btn('Abrir no editor', { cls: 'hot big', icon: 'film', onClick: () => navigate(`editor/${project.id}`) }), btn('Ver detalhes dos agentes', { onClick: () => navigate('agentes') }))));
  }

  step1();
}
