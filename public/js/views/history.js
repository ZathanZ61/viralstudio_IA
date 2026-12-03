import { h, icon, fmtDate, fmtBytes, fmtTime } from '../ui.js';
import { api } from '../api.js';

export async function mount(root) {
  const [{ history }, { projects }] = await Promise.all([api('/api/history'), api('/api/projects')]);
  const exists = new Set(projects.map((p) => p.id));
  root.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Histórico'), h('p', {}, 'Exportações e campanhas feitas neste computador, da mais recente para a mais antiga.'))));
  if (!history.length) { root.append(h('div', { class: 'empty' }, h('h3', {}, 'Nada por aqui ainda'), h('p', {}, 'Quando você exportar um vídeo ou rodar uma campanha, o registro aparece nesta lista.'), h('a', { class: 'btn primary', href: '#/novo' }, 'Criar o primeiro vídeo'))); return; }
  const tone = (s) => (s === 'concluído' ? 'ok' : s === 'erro' ? 'bad' : s === 'incompleto' || s === 'cancelado' ? 'warn' : '');
  root.append(h('div', { class: 'table-wrap' }, h('table', { class: 't' },
    h('thead', {}, h('tr', {}, ['Quando', 'Tipo', 'Projeto', 'Formato', 'Situação', ''].map((t) => h('th', {}, t)))),
    h('tbody', {}, history.map((j) => h('tr', {},
      h('td', {}, fmtDate(j.ts)), h('td', {}, j.tipo === 'campanha' ? 'Campanha' : 'Exportação'), h('td', {}, j.projeto || '—'),
      h('td', {}, j.formato || '—'),
      h('td', {}, h('span', { class: `chip ${tone(j.status)}` }, j.status), j.erro ? h('div', { class: 'tiny', style: { color: 'var(--red)', marginTop: '4px', maxWidth: '280px' } }, j.erro) : null, j.tamanho ? h('div', { class: 'tiny muted' }, `${fmtBytes(j.tamanho)} · ${fmtTime(j.duracao)}`) : null),
      h('td', {}, j.arquivo && j.projetoId && exists.has(j.projetoId) ? h('a', { class: 'btn sm', href: `/api/projects/${j.projetoId}/exports/${encodeURIComponent(j.arquivo)}?download=1` }, icon('download'), 'Baixar') : j.projetoId && exists.has(j.projetoId) ? h('a', { class: 'btn sm ghost', href: `#/editor/${j.projetoId}` }, 'Abrir') : null)))))));
}
