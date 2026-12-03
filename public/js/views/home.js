import { h, icon, clear, toast, fmtTime, fmtDate, fmtDay, confirmBox, promptBox, btn } from '../ui.js';
import { api, thumbUrl } from '../api.js';

export async function mount(root, ctx) {
  const { state, navigate, refreshStatus } = ctx;
  const [{ projects }, { eventos }, { history }] = await Promise.all([api('/api/projects'), api('/api/trends/calendar?dias=75'), api('/api/history')]);
  const media = (await api('/api/media')).media;

  const demoBtn = btn('Testar com a demonstração', { icon: 'magic', onClick: async (e) => {
    e.currentTarget.disabled = true;
    try { await api('/api/demo', { method: 'POST' }); toast('Fotos, vídeo e música de exemplo adicionados à biblioteca.', 'ok'); navigate('novo'); } catch (ex) { toast(ex.message, 'bad'); e.currentTarget.disabled = false; }
  } });

  root.append(
    !state.status.ffmpeg.available ? h('div', { class: 'notice bad' }, icon('alert'), h('div', {}, h('strong', {}, 'O FFmpeg não foi encontrado'), 'Você consegue montar vídeos, mas a exportação não vai funcionar. No Windows, abra o PowerShell e rode: winget install Gyan.FFmpeg — depois feche e abra o ViralStudio de novo.')) : null,
    h('section', { class: 'hero' },
      h('div', {},
        h('h1', {}, 'Transforme suas fotos em vídeos que vendem'),
        h('p', {}, 'Escolha um modelo, conte sobre o seu negócio e receba um vídeo pronto para Reels, TikTok, Shorts, Facebook ou WhatsApp. Depois ajuste tudo no editor.'),
        h('div', { class: 'actions' }, h('a', { class: 'btn hot big', href: '#/novo' }, icon('plus'), 'Novo vídeo'), media.length === 0 ? demoBtn : h('a', { class: 'btn big', href: '#/biblioteca' }, icon('library'), 'Abrir biblioteca'))),
      h('div', { class: 'hero-frames', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))),
    h('div', { class: 'page-head' }, h('h2', {}, 'Projetos recentes')),
  );

  const strip = h('div', { class: 'strip', role: 'list' });
  strip.append(h('a', { class: 'frame add', href: '#/novo', role: 'listitem' }, h('div', { class: 'shot' }, h('div', {}, icon('plus'), h('div', {}, 'Novo vídeo')))));
  for (const p of projects.slice(0, 14)) {
    const shot = h('div', { class: 'shot' });
    if (p.thumbMediaId) shot.style.backgroundImage = `url(${thumbUrl(p.thumbMediaId)})`;
    else if (p.thumbColors) shot.style.background = `linear-gradient(160deg, ${p.thumbColors[0]}, ${p.thumbColors[1]})`;
    shot.append(h('div', { class: 'tc' }, h('b', {}, p.name), h('span', {}, `${fmtTime(p.duration)} · ${p.clipCount} clipe${p.clipCount === 1 ? '' : 's'}`)));
    const menu = h('div', { class: 'menu' }, h('button', { class: 'btn icon sm', type: 'button', 'aria-label': `Opções de ${p.name}`, onClick: (e) => { e.preventDefault(); e.stopPropagation(); projectMenu(p, e.currentTarget); } }, icon('more')));
    strip.append(h('div', { class: 'frame', role: 'listitem' }, h('a', { href: `#/editor/${p.id}`, 'aria-label': `Abrir ${p.name}`, style: { color: 'inherit', textDecoration: 'none', display: 'block' } }, shot), menu));
  }
  root.append(strip);
  if (!projects.length) root.append(h('p', { class: 'muted small' }, 'Seus vídeos aparecem aqui como quadros verticais. Comece pelo botão "Novo vídeo".'));

  function projectMenu(p, anchor) {
    const m = h('div', { class: 'panel', style: { position: 'fixed', zIndex: 120, padding: '8px', display: 'grid', gap: '2px', minWidth: '190px', boxShadow: '0 10px 30px rgba(0,0,0,.2)' } });
    const r = anchor.getBoundingClientRect();
    m.style.top = `${Math.min(r.bottom + 4, innerHeight - 200)}px`; m.style.left = `${Math.max(8, Math.min(r.right - 190, innerWidth - 200))}px`;
    const off = () => { m.remove(); document.removeEventListener('mousedown', away, true); };
    const away = (e) => { if (!m.contains(e.target)) off(); };
    const item = (label, ic, fn, cls = '') => h('button', { class: `btn ghost sm ${cls}`, style: { justifyContent: 'flex-start' }, onClick: async () => { off(); await fn(); } }, icon(ic), label);
    m.append(
      item('Renomear', 'text', async () => { const n = await promptBox('Renomear projeto', 'Nome', p.name); if (n) { await api(`/api/projects/${p.id}`, { method: 'PUT', body: { name: n } }); navigate('inicio'); location.reload(); } }),
      item('Duplicar', 'copy', async () => { await api(`/api/projects/${p.id}/duplicate`, { method: 'POST' }); toast('Projeto duplicado.', 'ok'); location.reload(); }),
      item('Baixar backup (.json)', 'download', async () => { location.href = `/api/projects/${p.id}/backup`; }),
      item('Excluir', 'trash', async () => { if (await confirmBox('Excluir projeto', `"${p.name}" e seus vídeos exportados serão apagados. As fotos e vídeos da biblioteca continuam.`, { ok: 'Excluir', danger: true })) { await api(`/api/projects/${p.id}`, { method: 'DELETE' }); toast('Projeto excluído.'); refreshStatus(); location.reload(); } }, 'danger'),
    );
    document.body.append(m);
    setTimeout(() => document.addEventListener('mousedown', away, true));
  }

  // Importar backup
  const imp = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', onChange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const data = JSON.parse(await f.text()); const { project } = await api('/api/projects/import', { method: 'POST', body: data }); toast('Projeto importado.', 'ok'); navigate(`editor/${project.id}`); }
    catch (ex) { toast(ex.message || 'Arquivo inválido.', 'bad'); }
  } });
  root.append(h('div', { class: 'row', style: { margin: '14px 0 22px' } }, h('button', { class: 'btn sm', type: 'button', onClick: () => imp.click() }, icon('upload'), 'Importar projeto salvo'), imp));

  const nextDates = eventos.slice(0, 4);
  const recent = history.slice(0, 6);
  root.append(h('div', { class: 'cols' },
    h('section', { class: 'panel' }, h('h3', {}, 'Próximas datas para vender'),
      nextDates.length ? h('div', { class: 'list' }, nextDates.map((e) => { const d = fmtDay(e.data); return h('div', { class: 'li' }, h('div', { class: 'date-badge' }, h('b', {}, d.day), h('span', {}, d.mon)), h('div', { class: 'grow' }, h('strong', {}, e.nome), h('div', { class: 'small muted' }, e.diasAte === 0 ? 'É hoje' : `em ${e.diasAte} dia${e.diasAte === 1 ? '' : 's'}`)), h('button', { class: 'btn sm', type: 'button', onClick: () => { state.wizardPrefill = { fields: { oferta: `Especial de ${e.nome}`, tema: e.ideia } }; navigate('novo'); } }, 'Criar vídeo')); })) : h('p', { class: 'muted' }, 'Nenhuma data comercial nos próximos dias.'),
      h('p', { style: { marginTop: '10px' } }, h('a', { href: '#/tendencias' }, 'Ver todas as tendências'))),
    h('section', { class: 'panel' }, h('h3', {}, 'Últimos trabalhos'),
      recent.length ? h('div', { class: 'list' }, recent.map((j) => h('div', { class: 'li' }, h('span', { class: 'chip violet' }, j.tipo === 'campanha' ? 'Campanha' : 'Exportação'), h('div', { class: 'grow' }, h('strong', {}, j.projeto || '—'), h('div', { class: 'small muted' }, `${j.formato ? `${j.formato} · ` : ''}${j.status} · ${fmtDate(j.ts)}`))))) : h('p', { class: 'muted' }, 'Ainda não há trabalhos. Exportações e campanhas aparecem aqui.'),
      h('p', { style: { marginTop: '10px' } }, h('a', { href: '#/historico' }, 'Ver histórico completo'))),
  ));
}
