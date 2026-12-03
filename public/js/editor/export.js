// Janela de exportação: escolher formato, revisar qualidade, exportar, assistir e baixar.
import { h, icon, clear, toast, modal, btn, fmtBytes, fmtTime } from '../ui.js';
import { api, pollJob } from '../api.js';

export async function openExport(S, ctx) {
  const cat = ctx.state.catalog;
  let preset = S.project.preset; let running = null;
  const body = h('div', {});
  const dlg = modal({ title: 'Exportar vídeo', wide: true, body, onClose: () => { if (running) running.abort(); }, actions: [] });
  body.append(h('p', { class: 'muted' }, h('span', { class: 'spinner' }), ' Salvando e verificando o projeto…'));
  try { await S.saveNow(); } catch { /* o aviso já foi mostrado */ }

  const qaBox = h('div', {}); const presets = h('div', { class: 'tpl-grid', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' } });
  const actions = h('div', { class: 'actions' }); const out = h('div', {});
  let qa = null;

  async function loadQa() {
    clear(qaBox).append(h('span', { class: 'spinner' }));
    try { qa = await api(`/api/projects/${S.project.id}/qa?preset=${preset}`); } catch (e) { clear(qaBox).append(h('div', { class: 'notice bad' }, e.message)); return; }
    clear(qaBox);
    const tone = qa.score >= 85 ? 'ok' : qa.score >= 60 ? 'warn' : 'bad';
    qaBox.append(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: `chip ${tone}` }, `Qualidade ${qa.score}/100`), h('span', { class: 'small muted' }, qa.erros ? `${qa.erros} problema(s) impedem a exportação` : qa.avisos ? `${qa.avisos} sugestão(ões) de melhoria` : 'Tudo certo')));
    const issues = qa.checks.filter((c) => c.status !== 'ok');
    if (issues.length) qaBox.append(h('ul', { class: 'checks' }, issues.map((c) => h('li', {}, h('span', { class: c.status === 'erro' ? 'n' : '', style: c.status === 'aviso' ? { color: 'var(--amber)' } : null }, icon(c.status === 'erro' ? 'x' : 'alert')), h('span', {}, h('strong', {}, c.label), c.detalhe ? ` — ${c.detalhe}` : '')))));
    exportBtn.disabled = !qa.podeExportar;
  }

  function drawPresets() {
    clear(presets);
    for (const p of cat.presets) presets.append(h('button', { type: 'button', class: 'tpl', 'aria-pressed': p.id === preset ? 'true' : 'false', style: { padding: '12px' }, onClick: () => { preset = p.id; drawPresets(); loadQa(); } },
      h('strong', {}, p.short), h('span', { class: 'tiny muted' }, `${p.w}×${p.h} · ${p.aspect}`), p.maxMB ? h('span', { class: 'tiny muted' }, `até ~${p.maxMB} MB`) : null));
  }

  const exportBtn = btn('Exportar MP4', { cls: 'hot big', icon: 'film', onClick: start });
  const closeBtn = btn('Fechar', { onClick: () => dlg.close() });

  async function start() {
    exportBtn.disabled = true; clear(out);
    const bar = h('div', { class: 'bar hot' }, h('i', { style: { width: '2%' } })); const label = h('p', { class: 'small', 'aria-live': 'polite' }, 'Na fila…');
    const cancel = btn('Cancelar', { cls: 'sm', onClick: async () => { try { await api(`/api/jobs/${jobId}/cancel`, { method: 'POST' }); } catch { /* */ } } });
    out.append(h('div', { class: 'panel' }, h('h3', {}, 'Exportando…'), bar, label, h('div', { style: { height: '10px' } }), cancel));
    let jobId;
    try {
      const { job } = await api(`/api/projects/${S.project.id}/export`, { method: 'POST', body: { preset } }); jobId = job.id;
      running = new AbortController();
      const fin = await pollJob(job.id, (j) => { bar.firstChild.style.width = `${Math.max(2, Math.round(j.progress * 100))}%`; label.textContent = j.status === 'queued' ? 'Na fila (outra exportação está em andamento)…' : `Processando… ${Math.round(j.progress * 100)}%`; }, { signal: running.signal, intervalMs: 500 });
      running = null;
      if (fin.status === 'done') return showDone(fin);
      clear(out).append(h('div', { class: fin.status === 'canceled' ? 'notice' : 'notice bad' }, icon('alert'), h('div', {}, h('strong', {}, fin.status === 'canceled' ? 'Exportação cancelada' : 'Não foi possível exportar'), fin.error || '')));
    } catch (e) { running = null; if (e.name !== 'AbortError') clear(out).append(h('div', { class: 'notice bad' }, icon('alert'), h('div', {}, h('strong', {}, 'Não foi possível exportar'), e.message))); }
    exportBtn.disabled = false;
  }

  function showDone(job) {
    const url = `/api/projects/${S.project.id}/exports/${encodeURIComponent(job.file)}`;
    const seo = S.project.campaign?.results?.seo;
    clear(out).append(h('div', { class: 'panel' }, h('h3', {}, 'Vídeo pronto'),
      h('video', { src: url, controls: true, playsinline: true, style: { maxWidth: '100%', maxHeight: '48vh', borderRadius: '12px', background: '#000', display: 'block', margin: '0 auto 12px' } }),
      h('p', { class: 'small muted', style: { textAlign: 'center' } }, `${fmtTime(job.duration)} · ${fmtBytes(job.size)} · ${cat.presets.find((p) => p.id === job.preset)?.label}`),
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '10px' } }, h('a', { class: 'btn primary big', href: `${url}?download=1` }, icon('download'), 'Baixar MP4')),
      seo ? h('div', { style: { marginTop: '16px' } }, h('div', { class: 'lbl' }, 'Para a legenda do post'), h('p', { class: 'small' }, seo.descricao), h('p', { class: 'small muted' }, seo.hashtags.join(' ')), btn('Copiar texto', { cls: 'sm', icon: 'copy', onClick: async () => { try { await navigator.clipboard.writeText(`${seo.descricao}\n\n${seo.hashtags.join(' ')}`); toast('Texto copiado.', 'ok'); } catch { toast('Não consegui copiar. Selecione o texto manualmente.', 'bad'); } } })) : null));
    exportBtn.disabled = false; exportBtn.lastChild.textContent = 'Exportar de novo';
  }

  actions.append(closeBtn, exportBtn);
  clear(body).append(h('h3', { style: { marginBottom: '8px' } }, 'Onde você vai publicar?'), presets, h('div', { style: { height: '14px' } }), qaBox, out, actions);
  S.setPreset(preset); drawPresets(); await loadQa();
}
