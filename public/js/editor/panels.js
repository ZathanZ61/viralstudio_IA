// Painéis laterais do editor e inspetor do item selecionado.
import { h, icon, clear, toast, btn, fmtTime } from '../ui.js';
import { api, uploadFile, thumbUrl } from '../api.js';
import { FILTER_LIST, TRANSITION_LIST, TEXT_POSITIONS, TEXT_COLORS } from '/shared/presets.js';
import { parseSrt, round3 } from '/shared/timeline.js';

// ---------- campos reutilizáveis ----------
const field = (label, control, hint) => h('div', { class: 'ifield' }, h('label', {}, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
function num(value, { min, max, step = 0.1, onInput }) {
  const i = h('input', { type: 'number', class: 'in', min, max, step, value: String(round3(value)) });
  i.addEventListener('input', () => { const v = parseFloat(i.value); if (Number.isFinite(v)) onInput(v); });
  return i;
}
function range(value, { min, max, step = 0.05, onInput, fmt = (v) => v }) {
  const out = h('output', {}, fmt(value));
  const i = h('input', { type: 'range', min, max, step, value: String(value), 'aria-label': 'Ajuste' });
  i.addEventListener('input', () => { const v = parseFloat(i.value); out.textContent = fmt(v); onInput(v); });
  return h('div', { class: 'rng' }, i, out);
}
function chips(options, current, onPick) {
  const wrap = h('div', { class: 'chips', role: 'group' });
  for (const o of options) wrap.append(h('button', { type: 'button', class: 'cp', 'aria-pressed': o.id === current ? 'true' : 'false', onClick: () => onPick(o.id) }, o.label));
  return wrap;
}
function swatches(current, onPick) {
  const w = h('div', { class: 'sw' });
  for (const c of TEXT_COLORS) w.append(h('button', { type: 'button', class: 'swatch', style: { background: c }, 'aria-label': `Cor ${c}`, 'aria-pressed': c.toLowerCase() === String(current).toLowerCase() ? 'true' : 'false', onClick: () => onPick(c) }));
  const pick = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(current) ? current : '#ffffff', 'aria-label': 'Escolher outra cor', onInput: (e) => onPick(e.target.value, true) });
  w.append(pick); return w;
}
function toggle(label, checked, onChange) {
  return h('label', { class: 'switch dark' }, h('input', { type: 'checkbox', checked, onChange: (e) => onChange(e.target.checked) }), h('span', { class: 'track' }), label);
}

export function createPanels(S, { leftHost, inspHost, preview }) {
  let tab = 'midias';
  const tabsBar = h('div', { class: 'ptabs', role: 'tablist' });
  const leftBody = h('div', { class: 'pbody' });
  leftHost.append(tabsBar, leftBody);
  const inspBody = h('div', { class: 'pbody' });
  inspHost.append(h('h3', { class: 'ptitle' }, 'Ajustes'), inspBody);
  let mediaList = Object.values(S.media).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const TABS = [['midias', 'Mídias', 'image'], ['textos', 'Textos', 'text'], ['legendas', 'Legendas', 'caption'], ['musica', 'Música', 'music']];
  function drawTabs() {
    clear(tabsBar);
    for (const [id, label, ic] of TABS) tabsBar.append(h('button', { class: 'ptab', role: 'tab', type: 'button', 'aria-selected': tab === id ? 'true' : 'false', onClick: () => { tab = id; drawTabs(); drawLeft(); } }, icon(ic), h('span', {}, label)));
  }

  async function refreshMedia() {
    try { const { media } = await api('/api/media'); mediaList = media; for (const m of media) S.media[m.id] = m; } catch (e) { toast(e.message, 'bad'); }
  }

  // ---------- aba Mídias ----------
  function drawMedia() {
    const input = h('input', { type: 'file', multiple: true, accept: 'image/*,video/*,audio/*,.mkv,.mov', class: 'sr-only', onChange: async (e) => {
      for (const f of [...e.target.files]) { const st = h('p', { class: 'small' }, `Enviando ${f.name}…`); leftBody.prepend(st); try { const m = await uploadFile(f, (p) => { st.textContent = `Enviando ${f.name}… ${Math.round(p * 100)}%`; }); S.media[m.id] = m; mediaList.unshift(m); } catch (ex) { toast(`${f.name}: ${ex.message}`, 'bad'); } st.remove(); }
      e.target.value = ''; drawLeft();
    } });
    leftBody.append(h('div', { class: 'row' }, btn('Importar', { cls: 'sm pd', icon: 'upload', onClick: () => input.click() }), btn('Cartão de texto', { cls: 'sm pd', icon: 'card', onClick: () => S.ops.addCard() })), input,
      h('p', { class: 'hint' }, 'Clique em uma mídia para colocá-la no fim da linha do tempo.'));
    const vis = mediaList.filter((m) => m.kind !== 'audio');
    if (!vis.length) leftBody.append(h('div', { class: 'pempty' }, 'Sua biblioteca está vazia. Importe fotos e vídeos, ou carregue a demonstração na tela Biblioteca.'));
    const grid = h('div', { class: 'mgrid' });
    for (const m of vis) grid.append(h('button', { type: 'button', class: 'mth', 'aria-label': `Adicionar ${m.name}`, onClick: () => S.ops.addMedia(m) }, m.hasThumb ? h('img', { src: thumbUrl(m.id), alt: '', loading: 'lazy' }) : null, h('span', { class: 'mi' }, m.kind === 'video' ? fmtTime(m.duration) : 'Foto'), h('span', { class: 'plus' }, icon('plus'))));
    leftBody.append(grid);
  }

  // ---------- aba Textos ----------
  function drawTexts() {
    leftBody.append(btn('Adicionar texto', { cls: 'sm pd', icon: 'plus', onClick: () => S.ops.addText() }),
      h('div', { class: 'row', style: { margin: '8px 0' } },
        ...[['Gancho', { text: 'VOCÊ PRECISA VER ISSO', size: 90, color: '#ffd23f', position: 'center' }], ['Oferta', { text: 'Leve 2 e pague 1', size: 80, color: '#ffffff', position: 'center', box: true }], ['Chamada', { text: 'Peça agora pelo WhatsApp', size: 60, color: '#ffffff', position: 'bottom', box: true }]]
          .map(([l, init]) => h('button', { type: 'button', class: 'cp', onClick: () => S.ops.addText({ ...init, anim: init.box ? 'none' : 'fade' }) }, l))));
    if (!S.tl.texts.length) leftBody.append(h('div', { class: 'pempty' }, 'Nenhum texto ainda. Textos aparecem sobre o vídeo no tempo que você escolher.'));
    for (const t of S.tl.texts) leftBody.append(h('button', { type: 'button', class: 'litem', 'aria-pressed': S.sel?.id === t.id ? 'true' : 'false', onClick: () => { S.select('text', t.id); S.seek(t.start); } }, h('strong', {}, t.text || '(vazio)'), h('span', { class: 'hint' }, `${fmtTime(t.start, true)} · ${t.duration.toFixed(1)} s`)));
  }

  // ---------- aba Legendas ----------
  function drawCaps() {
    const ta = h('textarea', { class: 'in', rows: 5, placeholder: 'Cole aqui a narração ou o texto do anúncio. Cada frase vira uma legenda, distribuída pela duração do vídeo.', 'aria-label': 'Texto das legendas' });
    const srt = h('input', { type: 'file', accept: '.srt', class: 'sr-only', onChange: async (e) => {
      const f = e.target.files[0]; if (!f) return; const caps = parseSrt(await f.text());
      if (!caps.length) toast('Não encontrei legendas válidas neste arquivo .srt.', 'bad'); else { S.commit((tl) => { tl.captions = caps; }); toast(`${caps.length} legendas importadas.`, 'ok'); }
      e.target.value = '';
    } });
    const cs = S.tl.captionStyle;
    leftBody.append(ta, h('div', { class: 'row', style: { margin: '8px 0' } },
      btn('Gerar legendas', { cls: 'sm pd primary', icon: 'magic', onClick: () => { if (S.tl.captions.length && !confirm('Isso substitui as legendas atuais. Continuar?')) return; if (S.ops.setCaptionsFromText(ta.value)) toast('Legendas geradas. Ajuste o tempo na linha do tempo.', 'ok'); } }),
      btn('Importar .srt', { cls: 'sm pd', icon: 'upload', onClick: () => srt.click() }), srt,
      S.tl.captions.length ? h('a', { class: 'btn sm pd', href: `/api/projects/${S.project.id}/srt` }, icon('download'), '.srt') : null),
      h('div', { class: 'ibox' }, h('h4', {}, 'Aparência'),
        field('Tamanho', range(cs.size, { min: 28, max: 100, step: 1, fmt: (v) => `${Math.round(v)}`, onInput: (v) => S.commit((tl) => { tl.captionStyle.size = v; }, { key: 'cs-size', quiet: true }) })),
        field('Posição', chips(Object.values(TEXT_POSITIONS), cs.position, (id) => S.commit((tl) => { tl.captionStyle.position = id; }))),
        field('Cor', swatches(cs.color, (c) => S.commit((tl) => { tl.captionStyle.color = c; }, { key: 'cs-color', quiet: true }))),
        toggle('Fundo escuro atrás do texto', cs.box, (v) => S.commit((tl) => { tl.captionStyle.box = v; }))));
    if (!S.tl.captions.length) leftBody.append(h('div', { class: 'pempty' }, 'Sem legendas. Muita gente assiste sem som: legendas ajudam a reter.'));
    for (const c of S.tl.captions) leftBody.append(h('button', { type: 'button', class: 'litem', 'aria-pressed': S.sel?.id === c.id ? 'true' : 'false', onClick: () => { S.select('caption', c.id); S.seek(c.start); } }, h('strong', {}, c.text), h('span', { class: 'hint' }, `${fmtTime(c.start, true)} – ${fmtTime(c.end, true)}`)));
  }

  // ---------- aba Música ----------
  function drawMusic() {
    const input = h('input', { type: 'file', accept: 'audio/*', class: 'sr-only', onChange: async (e) => { const f = e.target.files[0]; if (!f) return; try { const m = await uploadFile(f); S.media[m.id] = m; mediaList.unshift(m); S.ops.setMusic(m.id); } catch (ex) { toast(ex.message, 'bad'); } e.target.value = ''; } });
    leftBody.append(btn('Importar música', { cls: 'sm pd', icon: 'upload', onClick: () => input.click() }), input, h('p', { class: 'hint' }, 'Use apenas músicas que você tem direito de usar. Redes sociais bloqueiam vídeos com músicas protegidas.'));
    const aud = mediaList.filter((m) => m.kind === 'audio');
    if (!aud.length) leftBody.append(h('div', { class: 'pempty' }, 'Nenhuma música na biblioteca.'));
    for (const m of aud) leftBody.append(h('div', { class: 'litem row-between' }, h('div', { style: { minWidth: 0 } }, h('strong', {}, m.name), h('span', { class: 'hint' }, fmtTime(m.duration))), h('button', { class: 'btn sm pd', type: 'button', onClick: () => S.ops.setMusic(m.id) }, S.tl.music?.mediaId === m.id ? 'Em uso' : 'Usar')));
  }

  function drawLeft() { clear(leftBody); ({ midias: drawMedia, textos: drawTexts, legendas: drawCaps, musica: drawMusic })[tab](); }

  // ---------- Inspetor ----------
  function drawInspector() {
    clear(inspBody);
    const s = S.sel; const item = S.selected();
    if (!s || !item) {
      const P = S.preset();
      inspBody.append(h('div', { class: 'pempty' }, 'Selecione um clipe, texto, legenda ou a música na linha do tempo para ajustar.'),
        h('div', { class: 'ibox' }, h('h4', {}, 'Formato atual'), h('p', { class: 'hint' }, `${P.label} — ${P.w}×${P.h}`), h('p', { class: 'hint' }, P.tip)),
        h('div', { class: 'ibox' }, h('h4', {}, 'Atalhos'), h('p', { class: 'hint' }, 'Espaço: reproduzir · S: dividir · Delete: excluir · Ctrl+Z: desfazer · Ctrl+S: salvar · ← →: mover o marcador')));
      return;
    }
    const upd = (fn, key, quiet = true) => S.commit(fn, { key: key && `${key}-${s.id}`, quiet });
    const find = (tl) => (s.kind === 'clip' ? tl.clips : s.kind === 'text' ? tl.texts : tl.captions).find((x) => x.id === s.id);

    if (s.kind === 'clip') {
      const c = item; const m = S.media[c.mediaId]; const idx = S.tl.clips.findIndex((x) => x.id === c.id);
      inspBody.append(h('p', { class: 'ititle' }, c.type === 'card' ? 'Cartão de texto' : m?.name || 'Mídia removida'));
      if (c.type === 'media' && !m) inspBody.append(h('div', { class: 'iwarn' }, 'O arquivo desta mídia foi removido da biblioteca. Exclua este clipe ou importe o arquivo de novo.'));
      const max = c.type === 'media' && c.kind === 'video' && m?.duration ? m.duration - (c.in || 0) : 600;
      inspBody.append(field('Duração (segundos)', num(c.duration, { min: 0.3, max, onInput: (v) => upd((tl) => { find(tl).duration = v; }, 'dur') }), c.kind === 'video' ? `Este vídeo tem ${fmtTime(m?.duration || 0, true)}; começa em ${(c.in || 0).toFixed(1)} s.` : null));
      if (c.type === 'card') {
        inspBody.append(field('Título', h('textarea', { class: 'in', rows: 2, value: c.card.title, onInput: (e) => upd((tl) => { find(tl).card.title = e.target.value; }, 'ct') })),
          field('Subtítulo', h('input', { class: 'in', value: c.card.subtitle, onInput: (e) => upd((tl) => { find(tl).card.subtitle = e.target.value; }, 'cs') })),
          field('Cor 1 do fundo', swatches(c.card.c1, (v) => upd((tl) => { find(tl).card.c1 = v; }, 'c1'))), field('Cor 2 do fundo', swatches(c.card.c2, (v) => upd((tl) => { find(tl).card.c2 = v; }, 'c2'))),
          field('Cor do texto', swatches(c.card.color, (v) => upd((tl) => { find(tl).card.color = v; }, 'cc'))));
      } else {
        inspBody.append(field('Filtro de cor', chips(FILTER_LIST, c.filter, (id) => { upd((tl) => { find(tl).filter = id; }, 'flt', false); })),
          field('Enquadramento', chips([{ id: 'cover', label: 'Preencher' }, { id: 'contain', label: 'Inteiro (fundo desfocado)' }], c.fit, (id) => upd((tl) => { find(tl).fit = id; }, 'fit', false))));
        if (c.kind === 'image') inspBody.append(toggle('Movimento suave (zoom lento)', c.kenburns, (v) => upd((tl) => { find(tl).kenburns = v; }, 'kb', false)));
        if (c.kind === 'video') inspBody.append(toggle('Silenciar som original', c.muted, (v) => upd((tl) => { find(tl).muted = v; }, 'mu', false)), !c.muted ? field('Volume do vídeo', range(c.volume, { min: 0, max: 1.5, onInput: (v) => upd((tl) => { find(tl).volume = v; }, 'vol'), fmt: (v) => `${Math.round(v * 100)}%` })) : null);
      }
      if (idx > 0) inspBody.append(field('Transição de entrada', h('select', { class: 'in', 'aria-label': 'Transição', onChange: (e) => upd((tl) => { find(tl).transition = { ...find(tl).transition, type: e.target.value }; }, 'tr', false) }, TRANSITION_LIST.map((t) => h('option', { value: t.id, selected: t.id === c.transition.type }, t.label)))),
        c.transition.type !== 'none' ? field('Duração da transição', range(c.transition.duration, { min: 0.2, max: 1.5, step: 0.1, onInput: (v) => upd((tl) => { find(tl).transition.duration = v; }, 'trd'), fmt: (v) => `${v.toFixed(1)} s` })) : null,
        h('p', { class: 'hint' }, 'Na pré-visualização toda transição aparece como dissolver; o vídeo exportado usa o efeito escolhido.'));
      inspBody.append(h('div', { class: 'row', style: { marginTop: '10px' } }, btn('Dividir aqui', { cls: 'sm pd', icon: 'split', onClick: () => S.ops.split() }), btn('Duplicar', { cls: 'sm pd', icon: 'copy', onClick: () => S.ops.duplicateSelected() }), btn('Excluir', { cls: 'sm pd danger', icon: 'trash', onClick: () => S.ops.removeSelected() })));
    } else if (s.kind === 'text') {
      const t = item;
      inspBody.append(field('Texto', h('textarea', { class: 'in', rows: 3, value: t.text, onInput: (e) => upd((tl) => { find(tl).text = e.target.value; }, 'tx') }), 'Emojis não aparecem no vídeo exportado e são removidos.'),
        field('Aparece em (segundos)', num(t.start, { min: 0, max: 600, onInput: (v) => upd((tl) => { find(tl).start = v; }, 'st') })), field('Fica na tela (segundos)', num(t.duration, { min: 0.3, max: 600, onInput: (v) => upd((tl) => { find(tl).duration = v; }, 'du') }), `Leitura confortável: ${Math.max(1, t.text.length / 17).toFixed(1)} s`),
        field('Posição', chips(Object.values(TEXT_POSITIONS), t.position, (id) => upd((tl) => { find(tl).position = id; }, 'pos', false))),
        field('Tamanho', range(t.size, { min: 30, max: 160, step: 1, onInput: (v) => upd((tl) => { find(tl).size = v; }, 'sz'), fmt: (v) => Math.round(v) })),
        field('Cor', swatches(t.color, (c) => upd((tl) => { find(tl).color = c; }, 'col'))),
        toggle('Fundo escuro atrás do texto', t.box, (v) => upd((tl) => { find(tl).box = v; }, 'bx', false)),
        !t.box ? toggle('Aparecer e sumir suavemente', t.anim === 'fade', (v) => upd((tl) => { find(tl).anim = v ? 'fade' : 'none'; }, 'an', false)) : h('p', { class: 'hint' }, 'Textos com fundo aparecem sem efeito de fade.'),
        h('div', { class: 'row', style: { marginTop: '10px' } }, btn('Duplicar', { cls: 'sm pd', icon: 'copy', onClick: () => S.ops.duplicateSelected() }), btn('Excluir', { cls: 'sm pd danger', icon: 'trash', onClick: () => S.ops.removeSelected() })));
    } else if (s.kind === 'caption') {
      const c = item;
      inspBody.append(field('Legenda', h('textarea', { class: 'in', rows: 3, value: c.text, onInput: (e) => upd((tl) => { find(tl).text = e.target.value; }, 'ct') })),
        field('Início (segundos)', num(c.start, { min: 0, max: 600, onInput: (v) => upd((tl) => { const x = find(tl); const d = x.end - x.start; x.start = v; x.end = v + d; }, 'cst') })),
        field('Fim (segundos)', num(c.end, { min: 0.3, max: 600, onInput: (v) => upd((tl) => { find(tl).end = v; }, 'cen') })),
        h('div', { class: 'row', style: { marginTop: '10px' } }, btn('Excluir', { cls: 'sm pd danger', icon: 'trash', onClick: () => S.ops.removeSelected() })));
    } else if (s.kind === 'music') {
      const m = S.tl.music; const meta = S.media[m.mediaId];
      inspBody.append(h('p', { class: 'ititle' }, meta?.name || 'Música removida'),
        field('Volume', range(m.volume, { min: 0, max: 1, onInput: (v) => S.commit((tl) => { tl.music.volume = v; }, { key: 'mvol', quiet: true }), fmt: (v) => `${Math.round(v * 100)}%` }), 'Dica: 20–40% deixa a música ao fundo sem cobrir a fala.'),
        field('Começa em (segundos)', num(m.start, { min: 0, max: 600, onInput: (v) => S.commit((tl) => { tl.music.start = v; }, { key: 'mst', quiet: true }) })),
        toggle('Diminuir o volume no final', m.fadeOut, (v) => S.commit((tl) => { tl.music.fadeOut = v; }, { quiet: true })),
        h('p', { class: 'hint' }, 'A música repete sozinha se for mais curta que o vídeo.'),
        h('div', { class: 'row', style: { marginTop: '10px' } }, btn('Remover música', { cls: 'sm pd danger', icon: 'trash', onClick: () => S.ops.removeSelected() })));
    }
  }

  const off = S.on((ev) => {
    if (ev === 'timeline') { drawLeft(); drawInspector(); }
    else if (ev === 'selection') { drawInspector(); if (tab === 'textos' || tab === 'legendas') drawLeft(); }
  });
  drawTabs(); drawLeft(); drawInspector();
  return { destroy: off, setTab: (t) => { tab = t; drawTabs(); drawLeft(); }, refreshMedia: async () => { await refreshMedia(); drawLeft(); }, redrawInspector: drawInspector };
}
