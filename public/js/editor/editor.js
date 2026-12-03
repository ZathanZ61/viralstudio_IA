// Tela do editor: monta pré-visualização, painéis, inspetor e linha do tempo.
import { h, icon, clear, toast, btn, modal, confirmBox, fmtDate, fmtTime } from '../ui.js';
import { api } from '../api.js';
import { createState } from './state.js';
import { createPreview } from './preview.js';
import { createTimeline } from './timeline.js';
import { createPanels } from './panels.js';
import { openExport } from './export.js';

export async function mount(root, ctx, params) {
  const id = params[0];
  let project; let media;
  try {
    [{ project }, { media }] = await Promise.all([api(`/api/projects/${id}`), api('/api/media')]);
  } catch (e) {
    root.append(h('div', { class: 'notice bad', style: { margin: '24px' } }, icon('alert'), h('div', {}, h('strong', {}, 'Não consegui abrir este projeto'), e.message, h('div', {}, h('a', { href: '#/inicio' }, 'Voltar ao início')))));
    return;
  }
  const S = createState(project, media);

  const nameInput = h('input', { class: 'ed-name', value: project.name, maxlength: 120, 'aria-label': 'Nome do projeto', onInput: (e) => S.setName(e.target.value) });
  const presetSel = h('select', { class: 'ed-sel', 'aria-label': 'Formato do vídeo', onChange: (e) => S.setPreset(e.target.value) }, ctx.state.catalog.presets.map((p) => h('option', { value: p.id, selected: p.id === project.preset }, p.short)));
  const undoBtn = h('button', { class: 'tbtn', type: 'button', 'aria-label': 'Desfazer', onClick: () => S.doUndo() }, icon('undo'));
  const redoBtn = h('button', { class: 'tbtn', type: 'button', 'aria-label': 'Refazer', onClick: () => S.doRedo() }, icon('redo'));
  const saveChip = h('span', { class: 'save', role: 'status' });
  const moreBtn = h('button', { class: 'tbtn', type: 'button', 'aria-label': 'Mais opções', 'aria-haspopup': 'menu', onClick: (e) => moreMenu(e.currentTarget) }, icon('more'));
  const exportBtn = h('button', { class: 'btn hot sm', type: 'button', onClick: () => openExport(S, ctx).then(() => presetSel.value = S.project.preset) }, icon('film'), h('span', {}, 'Exportar'));

  const top = h('header', { class: 'ed-top' }, h('a', { class: 'tbtn', href: '#/inicio', 'aria-label': 'Voltar aos projetos', title: 'Voltar' }, icon('back')), nameInput, presetSel, h('span', { class: 'grow' }), saveChip, undoBtn, redoBtn, moreBtn, exportBtn);
  const left = h('aside', { class: 'ed-left', 'aria-label': 'Mídias e textos' });
  const insp = h('aside', { class: 'ed-insp', 'aria-label': 'Ajustes do item selecionado' });
  const stageHost = h('div', { class: 'ed-stagehost' });
  const safeToggle = h('label', { class: 'switch dark small' }, h('input', { type: 'checkbox', onChange: (e) => preview.toggleSafe(e.target.checked) }), h('span', { class: 'track' }), 'Áreas seguras das redes');
  const note = h('p', { class: 'ed-note' }, 'Pré-visualização aproximada: filtros, transições e movimento podem variar um pouco no arquivo exportado.');
  const stage = h('section', { class: 'ed-stage' }, stageHost, h('div', { class: 'ed-stagebar' }, safeToggle), note);
  const tlHost = h('section', { class: 'ed-tl', 'aria-label': 'Linha do tempo' });
  const mtabs = h('nav', { class: 'ed-mtabs', 'aria-label': 'Painéis' });
  const ed = h('div', { class: 'ed', dataset: { m: 'none' } }, top, h('div', { class: 'ed-main' }, left, stage, insp), tlHost, mtabs);
  root.append(ed);

  const preview = createPreview(S, stageHost);
  const timeline = createTimeline(S, tlHost, preview);
  const panels = createPanels(S, { leftHost: left, inspHost: insp, preview });

  for (const [id2, label, ic, tab] of [['midias', 'Mídias', 'image', 'midias'], ['textos', 'Textos', 'text', 'textos'], ['legendas', 'Legendas', 'caption', 'legendas'], ['musica', 'Música', 'music', 'musica'], ['ajustes', 'Ajustes', 'settings', null]]) {
    mtabs.append(h('button', { type: 'button', 'data-k': id2, onClick: () => {
      const same = ed.dataset.m === id2; ed.dataset.m = same ? 'none' : id2;
      if (!same && tab) panels.setTab(tab);
      [...mtabs.children].forEach((b) => b.setAttribute('aria-pressed', b.dataset.k === ed.dataset.m ? 'true' : 'false'));
    } }, icon(ic), h('span', {}, label)));
  }

  const off = S.on((ev) => {
    if (ev === 'saving') {
      const t = { saved: ['Salvo', 'ok'], saving: ['Salvando…', ''], dirty: ['Alterações não salvas', 'warn'], error: ['Erro ao salvar', 'bad'] }[S.saving];
      saveChip.textContent = t[0]; saveChip.className = `save ${t[1]}`;
    }
    if (ev === 'timeline' || ev === 'timeline-quiet' || ev === 'saving') { undoBtn.disabled = !S.undo.length; redoBtn.disabled = !S.redo.length; }
    if (ev === 'preset') presetSel.value = S.project.preset;
  });
  S.emit('saving'); undoBtn.disabled = true; redoBtn.disabled = true;

  function typing(e) { const t = e.target; return t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) && !(t.tagName === 'INPUT' && ['range', 'checkbox', 'color'].includes(t.type)) || t.isContentEditable); }
  function onKey(e) {
    if (document.querySelector('.modal-back')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); S.saveNow().then(() => toast('Projeto salvo.', 'ok')); return; }
    if (typing(e)) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? S.doRedo() : S.doUndo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); S.doRedo(); return; }
    if (e.key === ' ') { e.preventDefault(); preview.toggle(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (S.sel) { e.preventDefault(); S.ops.removeSelected(); } }
    else if (e.key.toLowerCase() === 's' && !mod) S.ops.split();
    else if (e.key === 'ArrowLeft') { preview.pause(); S.seek(S.t - (e.shiftKey ? 1 : 0.1)); }
    else if (e.key === 'ArrowRight') { preview.pause(); S.seek(S.t + (e.shiftKey ? 1 : 0.1)); }
    else if (e.key === 'Home') { preview.pause(); S.seek(0); }
  }
  document.addEventListener('keydown', onKey);
  const onUnload = (e) => { if (S.saving === 'dirty' || S.saving === 'saving') { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', onUnload);

  function moreMenu(anchor) {
    const m = h('div', { class: 'panel', role: 'menu', style: { position: 'fixed', zIndex: 120, padding: '8px', display: 'grid', gap: '2px', minWidth: '210px', boxShadow: '0 10px 30px rgba(0,0,0,.3)' } });
    const r = anchor.getBoundingClientRect(); m.style.top = `${r.bottom + 6}px`; m.style.left = `${Math.max(8, Math.min(r.right - 210, innerWidth - 220))}px`;
    const close = () => { m.remove(); document.removeEventListener('mousedown', away, true); };
    const away = (e) => { if (!m.contains(e.target) && e.target !== anchor) close(); };
    const item = (label, ic, fn, cls = '') => h('button', { class: `btn ghost sm ${cls}`, role: 'menuitem', style: { justifyContent: 'flex-start' }, onClick: async () => { close(); await fn(); } }, icon(ic), label);
    m.append(
      item('Versões anteriores', 'history', versions),
      item('Baixar backup do projeto', 'download', async () => { await S.saveNow(); location.href = `/api/projects/${S.project.id}/backup`; }),
      item('Duplicar projeto', 'copy', async () => { await S.saveNow(); const { project: p } = await api(`/api/projects/${S.project.id}/duplicate`, { method: 'POST' }); toast('Cópia criada.', 'ok'); ctx.navigate(`editor/${p.id}`); }),
      item('Excluir projeto', 'trash', async () => { if (await confirmBox('Excluir projeto', `"${S.project.name}" e seus vídeos exportados serão apagados.`, { ok: 'Excluir', danger: true })) { S.dispose(); await api(`/api/projects/${S.project.id}`, { method: 'DELETE' }); ctx.refreshStatus(); ctx.navigate('inicio'); } }, 'danger'));
    document.body.append(m); setTimeout(() => document.addEventListener('mousedown', away, true));
  }

  async function versions() {
    await S.saveNow();
    const { versions: list } = await api(`/api/projects/${S.project.id}/versions`);
    const body = list.length ? h('div', { class: 'list' }, list.map((v) => h('div', { class: 'li' }, h('div', { class: 'grow' }, h('strong', {}, fmtDate(v.savedAt)), h('div', { class: 'small muted' }, `${v.clipCount} clipes · ${fmtTime(v.duration)}`)),
      btn('Restaurar', { cls: 'sm', onClick: async () => { if (await confirmBox('Restaurar versão', 'O estado atual também fica guardado e pode ser restaurado depois.', { ok: 'Restaurar' })) { S.dispose(); await api(`/api/projects/${S.project.id}/restore`, { method: 'POST', body: { versionId: v.id } }); location.reload(); } } }))))
      : h('p', { class: 'muted' }, 'Ainda não há versões antigas. O app guarda uma cópia automática a cada poucos minutos de edição.');
    modal({ title: 'Versões anteriores', body, actions: [{ label: 'Fechar', cls: 'primary' }] });
  }

  return async () => {
    document.removeEventListener('keydown', onKey); window.removeEventListener('beforeunload', onUnload);
    preview.pause(); await S.saveNow().catch(() => {});
    off(); preview.destroy(); timeline.destroy(); panels.destroy(); S.dispose();
  };
}
