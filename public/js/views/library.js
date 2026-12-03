import { h, icon, clear, toast, btn, fmtBytes, fmtTime, modal, confirmBox, promptBox } from '../ui.js';
import { api, uploadFile, thumbUrl, mediaUrl } from '../api.js';

export async function mount(root, ctx) {
  let items = []; let filter = 'all'; let busy = 0;
  const msg = h('p', { class: 'small muted', 'aria-live': 'polite', style: { minHeight: '20px' } });
  const grid = h('div', { class: 'lib-grid' });
  const segWrap = h('div', { class: 'seg', role: 'group', 'aria-label': 'Filtrar por tipo' });
  const input = h('input', { type: 'file', multiple: true, accept: 'image/*,video/*,audio/*,.mkv,.mov', class: 'sr-only', onChange: (e) => { upload([...e.target.files]); e.target.value = ''; } });

  const drop = h('div', { class: 'drop', onDragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, onDragleave: () => drop.classList.remove('over'), onDrop: (e) => { e.preventDefault(); drop.classList.remove('over'); upload([...e.dataTransfer.files]); } },
    icon('upload'), h('p', { style: { margin: '8px 0' } }, 'Arraste fotos, vídeos e músicas para cá'), btn('Escolher arquivos', { cls: 'primary', icon: 'upload', onClick: () => input.click() }), input,
    h('p', { class: 'tiny muted', style: { marginTop: '8px' } }, 'JPG, PNG, WEBP · MP4, MOV, MKV, WEBM · MP3, WAV, M4A. Fotos HEIC do iPhone: converta para JPG antes.'));

  root.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Biblioteca'), h('p', {}, 'Tudo o que você importou fica guardado aqui e pode ser usado em qualquer projeto.')),
    btn('Carregar demonstração', { icon: 'magic', onClick: async (e) => { e.currentTarget.disabled = true; try { await api('/api/demo', { method: 'POST' }); toast('Mídias de demonstração adicionadas.', 'ok'); await load(); } catch (ex) { toast(ex.message, 'bad'); } e.currentTarget.disabled = false; } })),
    drop, msg, h('div', { style: { margin: '10px 0 16px' } }, segWrap), grid);

  async function upload(files) {
    for (const f of files) {
      busy++; msg.textContent = `Enviando ${f.name}…`;
      try { await uploadFile(f, (p) => { msg.textContent = `Enviando ${f.name}… ${Math.round(p * 100)}%`; }); toast(`${f.name} adicionado.`, 'ok'); }
      catch (e) { toast(`${f.name}: ${e.message}`, 'bad'); }
      busy--;
    }
    msg.textContent = ''; await load();
  }

  function preview(m) {
    const el = m.kind === 'image' ? h('img', { src: mediaUrl(m.id), alt: m.name, style: { maxWidth: '100%', maxHeight: '70vh', display: 'block', margin: '0 auto', borderRadius: '12px' } })
      : m.kind === 'video' ? h('video', { src: mediaUrl(m.id), controls: true, playsinline: true, style: { maxWidth: '100%', maxHeight: '70vh', display: 'block', margin: '0 auto', borderRadius: '12px', background: '#000' } })
      : h('audio', { src: mediaUrl(m.id), controls: true, style: { width: '100%' } });
    modal({ title: m.name, wide: true, body: el, actions: [{ label: 'Fechar', cls: 'primary' }] });
  }

  async function remove(m) {
    try { await api(`/api/media/${m.id}`, { method: 'DELETE' }); toast('Mídia removida.'); await load(); }
    catch (e) {
      if (e.status === 409) { if (await confirmBox('Mídia em uso', `${e.message} Se remover, esses projetos perdem o arquivo e não poderão ser exportados até você trocar o clipe. Remover mesmo assim?`, { ok: 'Remover mesmo assim', danger: true })) { await api(`/api/media/${m.id}?force=1`, { method: 'DELETE' }); toast('Mídia removida.'); await load(); } }
      else toast(e.message, 'bad');
    }
  }

  function draw() {
    clear(segWrap);
    [['all', 'Tudo'], ['image', 'Fotos'], ['video', 'Vídeos'], ['audio', 'Áudios']].forEach(([k, l]) => segWrap.append(h('button', { type: 'button', 'aria-pressed': filter === k ? 'true' : 'false', onClick: () => { filter = k; draw(); } }, l)));
    clear(grid);
    const list = items.filter((m) => filter === 'all' || m.kind === filter);
    if (!list.length) { grid.style.display = 'block'; grid.append(h('div', { class: 'empty' }, h('h3', {}, items.length ? 'Nada neste filtro' : 'Sua biblioteca está vazia'), h('p', {}, items.length ? 'Troque o filtro acima.' : 'Envie suas fotos e vídeos, ou carregue a demonstração para testar o app.'))); return; }
    grid.style.display = '';
    for (const m of list) {
      const th = h('button', { class: 'th', type: 'button', 'aria-label': `Ver ${m.name}`, onClick: () => preview(m) },
        m.kind === 'audio' ? h('div', { style: { display: 'grid', placeItems: 'center', width: '100%', height: '100%', background: 'linear-gradient(135deg,#5B3DF5,#E84A0E)' } }, icon('music')) : m.hasThumb ? h('img', { src: thumbUrl(m.id), alt: '', loading: 'lazy' }) : icon('image'));
      grid.append(h('div', { class: 'lib-item' }, th,
        h('div', { class: 'info' }, h('div', { class: 'nm', title: m.name }, m.name), h('div', { class: 'tiny muted' }, [m.kind === 'image' ? 'Foto' : m.kind === 'video' ? 'Vídeo' : 'Áudio', m.duration ? fmtTime(m.duration) : null, m.width ? `${m.width}×${m.height}` : null, fmtBytes(m.size)].filter(Boolean).join(' · '))),
        h('div', { class: 'acts' },
          h('button', { class: 'btn ghost sm', type: 'button', onClick: async () => { const n = await promptBox('Renomear mídia', 'Nome', m.name); if (n) { await api(`/api/media/${m.id}`, { method: 'PATCH', body: { name: n } }); await load(); } } }, 'Renomear'),
          h('button', { class: 'btn ghost sm danger', type: 'button', 'aria-label': `Remover ${m.name}`, onClick: () => remove(m) }, icon('trash')))));
    }
  }
  async function load() { try { items = (await api('/api/media')).media; draw(); ctx.refreshStatus(); } catch (e) { toast(e.message, 'bad'); } }
  await load();
}
