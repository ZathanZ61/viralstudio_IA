import { h, icon, clear, toast, btn, fmtDay } from '../ui.js';
import { api } from '../api.js';

export async function mount(root, ctx) {
  const { state, navigate } = ctx;
  let tab = 'datas';
  const body = h('div', {});
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Tipo de tendência' });
  root.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Central de tendências'), h('p', {}, 'Saiba quando e sobre o que fazer vídeos. As datas comerciais funcionam sem internet; os assuntos em alta vêm do Google Trends.'))), h('div', { style: { marginBottom: '18px' } }, seg), body);

  const make = (fields) => { state.wizardPrefill = { fields }; navigate('novo'); };

  async function datas() {
    clear(body).append(h('span', { class: 'spinner' }));
    const { eventos } = await api('/api/trends/calendar?dias=200');
    clear(body);
    const grid = h('div', { class: 'trend-grid' });
    for (const e of eventos) {
      const d = fmtDay(e.data);
      grid.append(h('article', { class: 'trend-card' },
        h('div', { class: 'row between' }, h('span', { class: `chip ${e.categoria === 'varejo' ? 'violet' : ''}` }, e.categoria === 'varejo' ? 'Data de vendas' : 'Data comemorativa'), h('span', { class: 'small muted' }, `${d.day} ${d.mon}`)),
        h('div', { class: 'countdown' }, e.diasAte === 0 ? 'Hoje' : e.diasAte, e.diasAte > 0 ? h('small', {}, ` dia${e.diasAte === 1 ? '' : 's'}`) : null),
        h('h3', {}, e.nome), h('p', { class: 'small', style: { color: 'var(--ink-2)' } }, e.ideia),
        btn('Criar vídeo com esta ideia', { cls: 'sm', icon: 'magic', onClick: () => make({ oferta: `Especial de ${e.nome}`, tema: e.ideia, prazo: `Até ${d.day}/${e.data.slice(5, 7)}` }) })));
    }
    body.append(grid);
  }

  async function agora(force = false) {
    clear(body).append(h('span', { class: 'spinner' }), ' Buscando o que está em alta no Brasil…');
    let data;
    try { data = await api(`/api/trends/live${force ? '?force=1' : ''}`); } catch (e) { clear(body).append(h('div', { class: 'notice bad' }, icon('alert'), h('div', {}, e.message))); return; }
    clear(body);
    body.append(h('div', { class: 'row between', style: { marginBottom: '14px' } },
      h('p', { class: 'small muted' }, data.ok ? `Fonte: ${data.fonte}${data.fromCache ? ' (leitura recente)' : ''}. Esses são assuntos populares em geral; use só os que combinam com o seu negócio.` : ''),
      btn('Atualizar', { cls: 'sm', icon: 'refresh', onClick: () => agora(true) })));
    if (data.aviso) body.append(h('div', { class: 'notice' }, icon('alert'), h('div', {}, data.aviso)));
    if (!data.ok) { body.append(h('div', { class: 'empty' }, h('h3', {}, 'Não foi possível carregar agora'), h('p', {}, data.erro), btn('Tentar de novo', { icon: 'refresh', onClick: () => agora(true) }))); return; }
    const grid = h('div', { class: 'trend-grid' });
    for (const t of data.itens) {
      grid.append(h('article', { class: 'trend-card' },
        h('div', { class: 'row between' }, t.trafego ? h('span', { class: 'chip warn' }, `${t.trafego} buscas`) : h('span'), ),
        h('h3', {}, t.titulo),
        ...(t.noticias || []).map((n) => h('p', { class: 'small', style: { color: 'var(--ink-2)' } }, n.titulo, n.fonte ? h('span', { class: 'muted' }, ` — ${n.fonte}`) : null)),
        btn('Criar vídeo sobre isso', { cls: 'sm', icon: 'magic', onClick: () => make({ tema: t.titulo, oferta: t.titulo }) })));
    }
    body.append(grid);
  }

  function drawTabs() {
    clear(seg);
    [['datas', 'Datas para vender'], ['agora', 'Em alta agora']].forEach(([k, l]) => seg.append(h('button', { type: 'button', 'aria-pressed': tab === k ? 'true' : 'false', onClick: () => { tab = k; drawTabs(); (k === 'datas' ? datas : agora)(); } }, l)));
  }
  drawTabs(); await datas();
}
