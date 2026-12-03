// Componentes compartilhados: seletor de mídias, executor de campanha e resultados de agentes.
import { h, icon, clear, toast, fmtTime } from './ui.js';
import { api, uploadFile, pollJob, thumbUrl } from './api.js';

/** Seletor de mídias com ordem numerada, envio por arrastar/clicar e miniaturas. */
export function mediaPicker({ kinds = ['image', 'video'], selected = [], onChange, single = false, allowUpload = true } = {}) {
  const root = h('div', {});
  let items = [];
  const sel = [...selected];
  const grid = h('div', { class: 'media-grid' });
  const msg = h('p', { class: 'small muted', style: { margin: '8px 0 0' }, 'aria-live': 'polite' });

  function draw() {
    clear(grid);
    const list = items.filter((m) => kinds.includes(m.kind));
    if (!list.length) grid.append(h('div', { class: 'empty', style: { gridColumn: '1 / -1' } }, h('p', {}, 'Nenhuma mídia ainda. Envie fotos ou vídeos acima, ou use a demonstração na Biblioteca.')));
    for (const m of list) {
      const idx = sel.indexOf(m.id);
      const b = h('button', { type: 'button', class: 'mcard', 'aria-pressed': idx >= 0 ? 'true' : 'false', 'aria-label': `${m.name}${idx >= 0 ? ` (posição ${idx + 1})` : ''}`,
        onClick: () => {
          const i = sel.indexOf(m.id);
          if (i >= 0) sel.splice(i, 1); else if (single) sel.splice(0, sel.length, m.id); else sel.push(m.id);
          onChange?.([...sel]); draw();
        } },
        m.kind === 'audio' ? h('div', { class: 'aud' }, icon('music')) : m.hasThumb ? h('img', { src: thumbUrl(m.id), alt: '', loading: 'lazy' }) : null,
        h('span', { class: 'nm' }, m.name),
        idx >= 0 ? h('span', { class: 'badge' }, single ? '✓' : idx + 1) : null,
        h('span', { class: 'meta' }, h('span', {}, m.kind === 'image' ? 'Foto' : m.kind === 'video' ? 'Vídeo' : 'Áudio'), m.duration ? h('span', {}, fmtTime(m.duration)) : null));
      grid.append(b);
    }
  }
  async function load() {
    try { items = (await api('/api/media')).media; } catch (e) { toast(e.message, 'bad'); }
    for (let i = sel.length - 1; i >= 0; i--) if (!items.find((m) => m.id === sel[i])) sel.splice(i, 1);
    draw();
  }
  async function handleFiles(files) {
    for (const f of files) {
      msg.textContent = `Enviando ${f.name}…`;
      try {
        const m = await uploadFile(f, (p) => { msg.textContent = `Enviando ${f.name}… ${Math.round(p * 100)}%`; });
        items.unshift(m);
        if (kinds.includes(m.kind)) { if (single) sel.splice(0, sel.length); sel.push(m.id); }
      } catch (e) { toast(`${f.name}: ${e.message}`, 'bad'); }
    }
    msg.textContent = '';
    onChange?.([...sel]); draw();
  }
  if (allowUpload) {
    const input = h('input', { type: 'file', multiple: !single, accept: kinds.map((k) => ({ image: 'image/*', video: 'video/*', audio: 'audio/*' }[k])).join(','), class: 'sr-only', onChange: (e) => { handleFiles([...e.target.files]); e.target.value = ''; } });
    const drop = h('div', { class: 'drop', onDragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, onDragleave: () => drop.classList.remove('over'),
      onDrop: (e) => { e.preventDefault(); drop.classList.remove('over'); handleFiles([...e.dataTransfer.files]); } },
      icon('upload'), ' Arraste arquivos aqui ou ', h('button', { type: 'button', class: 'btn sm', onClick: () => input.click() }, 'escolher no computador'), input);
    root.append(drop, msg);
  }
  root.append(h('div', { style: { height: '12px' } }), grid);
  load();
  return { el: root, getSelected: () => [...sel], reload: load };
}

/** Executa a campanha completa e atualiza o progresso. Devolve o job concluído. */
export async function runCampaign(input, { useAI, onUpdate }) {
  const { job } = await api('/api/campaign/run', { method: 'POST', body: { input, useAI } });
  return pollJob(job.id, onUpdate, { intervalMs: 600 });
}

export function agentName(catalog, id) { return catalog.agents.find((a) => a.id === id)?.nome || id; }

/** Lista visual do andamento dos agentes. */
export function agentProgress(catalog) {
  const root = h('div', {});
  function update(steps = [], running = true) {
    clear(root);
    const done = new Map(steps.map((s) => [s.agente, s]));
    let currentMarked = false;
    for (const id of catalog.pipeline) {
      const s = done.get(id);
      const isRun = !s && running && !currentMarked; if (isRun) currentMarked = true;
      const cls = s ? (s.status === 'ok' ? 'ok' : 'erro') : isRun ? 'run' : '';
      root.append(h('div', { class: `agent-row ${cls}` },
        h('span', { class: 'st' }, s ? icon(s.status === 'ok' ? 'check' : 'x') : isRun ? h('span', { class: 'spinner' }) : ''),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('strong', {}, agentName(catalog, id)), h('div', { class: 'small muted' }, s ? s.resumo : isRun ? 'Trabalhando…' : 'Aguardando')),
        s ? h('span', { class: `chip ${s.modo?.startsWith('IA') ? 'violet' : ''}` }, s.modo || '') : null));
    }
  }
  update([], false);
  return { el: root, update };
}

/** Mostra o resultado de um agente de forma legível. */
export function renderStep(step) {
  const body = h('div', {});
  const r = step.resultado;
  if (step.verificacao?.length) {
    body.append(h('ul', { class: 'checks', 'aria-label': 'Verificações' }, step.verificacao.map((c) => h('li', {}, h('span', { class: c.ok ? 'y' : 'n' }, icon(c.ok ? 'check' : 'x')), h('span', {}, c.label, c.detalhe ? h('span', { class: 'muted' }, ` — ${c.detalhe}`) : null)))));
  }
  if (step.avisos?.length) body.append(h('p', { class: 'small', style: { color: 'var(--amber)', marginTop: '8px' } }, step.avisos.join(' ')));
  if (step.status === 'erro') body.append(h('p', { class: 'small', style: { color: 'var(--red)', marginTop: '8px' } }, step.erro));
  if (r) body.append(h('div', { style: { marginTop: '12px' } }, renderResult(step.agente, r)));
  return body;
}

function list(arr) { return h('ul', { style: { margin: '4px 0', paddingLeft: '18px' } }, arr.map((x) => h('li', {}, typeof x === 'string' ? x : JSON.stringify(x)))); }
function kv(pairs) { const dl = h('dl', { class: 'kv' }); for (const [k, v] of pairs) if (v !== undefined && v !== null && v !== '') dl.append(h('dt', {}, k), h('dd', {}, Array.isArray(v) ? list(v) : String(v))); return dl; }

function renderResult(id, r) {
  switch (id) {
    case 'roteiro': return h('div', {}, r.cenas.map((c) => h('div', { class: 'scene' }, h('div', {}, h('span', { class: 'chip' }, c.papel), h('div', { class: 'tiny muted' }, `${c.duracao.toFixed(1)} s`)), h('div', {}, h('strong', {}, c.texto_tela), c.subtexto ? h('div', {}, c.subtexto) : null, c.narracao ? h('div', { class: 'muted small' }, `Narração: ${c.narracao}`) : null))));
    case 'seo': return kv([['Títulos', r.titulos], ['Descrição', r.descricao], ['Hashtags', r.hashtags.join(' ')], ['Melhores horários', r.melhoresHorarios], ...Object.entries(r.plataformas).map(([k, v]) => [k, `${v.legenda} — ${v.dica}`])]);
    case 'publico': return kv([['Segmento', r.segmento], ['Perfil', r.perfil], ['Dores', r.dores], ['Desejos', r.desejos], ['Canais', r.canais], ['Horários', r.melhoresHorarios]]);
    case 'estrategia': return kv([['Objetivo', `${r.objetivo} (${r.funil})`], ['Mensagem', r.mensagemPrincipal], ['Oferta', r.oferta], ['Canais', r.canais], ['Frequência', r.frequencia], ['Métricas', r.metricas], ['Próxima data', r.proximaDataComercial], ['Passos', r.passos]]);
    case 'direcao': return kv([['Estilo', r.nomeEstilo], ['Tom', r.tom], ['Ritmo', r.ritmo], ['Cores', r.cores.join('  ')], ['Orientações', r.orientacoes]]);
    case 'tendencias': return kv([['Fonte', r.fonte], ['Datas', r.calendario.map((e) => `${e.nome} — ${e.data} (em ${e.diasAte} dias)`)], ['Em alta', r.emAlta.map((t) => t.titulo + (t.trafego ? ` (${t.trafego})` : ''))], ['Ligadas ao seu nicho', r.relacionadas.map((t) => t.titulo)]]);
    case 'producao': return kv([['Clipes', r.stats.clipes], ['Com suas mídias', r.stats.comMidia], ['Cartões de texto', r.stats.cartoes], ['Duração', `${r.stats.duracao.toFixed(1)} s`], ['Textos', r.stats.textos], ['Legendas', r.stats.legendas]]);
    case 'edicao': return kv([['Ajustes', r.ajustes.length ? r.ajustes : 'Nenhum ajuste necessário']]);
    case 'revisao': return kv([['Nota', `${r.score}/100`], ['Duração', `${r.duracao} s`], ['Pode exportar', r.podeExportar ? 'Sim' : 'Não']]);
    default: return h('pre', { class: 'small' }, JSON.stringify(r, null, 2).slice(0, 1500));
  }
}
