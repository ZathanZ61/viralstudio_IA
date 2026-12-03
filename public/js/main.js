// Casca do aplicativo: login, menu lateral e roteamento por hash.
import { h, icon, clear, toast, $ } from './ui.js';
import { api } from './api.js';

export const state = { catalog: null, status: null, settings: {}, agentResults: {}, wizardPrefill: null };

const NAV = [
  { path: 'inicio', label: 'Início', short: 'Início', ic: 'home' },
  { path: 'biblioteca', label: 'Biblioteca', short: 'Mídias', ic: 'library' },
  { path: 'tendencias', label: 'Tendências', short: 'Em alta', ic: 'trend' },
  { path: 'agentes', label: 'Agentes', short: 'Agentes', ic: 'agents' },
  { path: 'chat', label: 'Chat', short: 'Chat', ic: 'chat' },
  { path: 'historico', label: 'Histórico', short: 'Histórico', ic: 'history', hideMobile: true },
  { path: 'ia', label: 'Configurações', short: 'Ajustes', ic: 'settings' },
];

const VIEWS = {
  inicio: () => import('./views/home.js'),
  novo: () => import('./views/wizard.js'),
  editor: () => import('./editor/editor.js'),
  biblioteca: () => import('./views/library.js'),
  tendencias: () => import('./views/trends.js'),
  agentes: () => import('./views/agents.js'),
  chat: () => import('./views/chat.js'),
  historico: () => import('./views/history.js'),
  ia: () => import('./views/settings.js'),
};

let cleanup = null;
let navToken = 0;

export function navigate(path) { location.hash = `#/${path}`; }
export async function refreshStatus() {
  try { state.status = await api('/api/status'); } catch { /* mantém o anterior */ }
  renderStatus();
}

function renderStatus() {
  const box = $('#nav-status');
  if (!box || !state.status) return;
  const s = state.status;
  clear(box).append(
    h('div', {}, h('span', { class: `dot ${s.ffmpeg.available ? 'ok' : 'bad'}` }), s.ffmpeg.available ? 'Exportação pronta' : 'FFmpeg não encontrado'),
    h('div', {}, h('span', { class: `dot ${s.ai.configured ? 'ok' : 'warn'}` }), s.ai.configured ? `IA ativa (${s.ai.providers})` : 'Modo local (sem IA)'),
  );
}

function buildShell() {
  const app = $('#app');
  clear(app);
  const nav = h('nav', { class: 'nav', 'aria-label': 'Menu principal' },
    h('a', { class: 'brand', href: '#/inicio' }, h('span', { class: 'brand-mark' }), 'ViralStudio'),
    h('a', { class: 'item new', href: '#/novo' }, icon('plus'), h('span', { class: 'long' }, 'Novo vídeo'), h('span', { class: 'short' }, 'Novo')),
    ...NAV.map((n) => h('a', { class: `item${n.hideMobile ? ' more-d' : ''}`, href: `#/${n.path}`, dataset: { path: n.path } }, icon(n.ic), h('span', { class: 'long' }, n.label), h('span', { class: 'short' }, n.short))),
    h('div', { class: 'grow' }),
    h('div', { class: 'status', id: 'nav-status', 'aria-live': 'polite' }),
  );
  app.append(nav, h('main', { id: 'view', tabindex: '-1' }));
  renderStatus();
}

async function route() {
  const token = ++navToken;
  const parts = (location.hash.replace(/^#\/?/, '') || 'inicio').split('/');
  const name = VIEWS[parts[0]] ? parts[0] : 'inicio';
  const params = parts.slice(1).map(decodeURIComponent);
  if (cleanup) { try { await cleanup(); } catch { /* */ } cleanup = null; }
  if (token !== navToken) return;
  const app = $('#app'); const main = $('#view');
  const editing = name === 'editor';
  app.classList.toggle('editing', editing);
  main.classList.toggle('full', editing);
  document.querySelectorAll('.nav a.item').forEach((a) => {
    const on = a.dataset.path === name || (name === 'novo' && a.classList.contains('new'));
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  clear(main).append(h('div', { class: 'muted' }, h('span', { class: 'spinner' }), ' Carregando…'));
  try {
    const mod = await VIEWS[name]();
    if (token !== navToken) return;
    clear(main);
    const result = await mod.mount(main, { state, navigate, refreshStatus, toast }, params);
    if (token === navToken) { cleanup = typeof result === 'function' ? result : null; if (!editing) window.scrollTo(0, 0); }
    else if (typeof result === 'function') result();
  } catch (e) {
    console.error(e);
    clear(main).append(h('div', { class: 'notice bad' }, icon('alert'), h('div', {}, h('strong', {}, 'Algo deu errado ao abrir esta tela'), e.message || String(e))));
  }
}

function showLogin(onOk) {
  const app = $('#app');
  clear(app);
  app.style.display = 'block';
  const pass = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', 'aria-label': 'Senha' });
  const err = h('p', { class: 'small', style: { color: 'var(--red)', minHeight: '20px' }, role: 'alert' });
  const form = h('form', { class: 'login-box', onSubmit: async (e) => {
    e.preventDefault();
    try { await api('/api/login', { method: 'POST', body: { password: pass.value } }); app.style.display = ''; onOk(); }
    catch (ex) { err.textContent = ex.message; pass.select(); }
  } },
    h('div', { class: 'brand', style: { color: 'var(--ink)', paddingLeft: 0 } }, h('span', { class: 'brand-mark', style: { borderColor: 'var(--ink)' } }), 'ViralStudio'),
    h('h2', { style: { margin: '10px 0 16px' } }, 'Entrar'),
    h('div', { class: 'field' }, h('label', {}, 'Senha de acesso'), pass),
    err,
    h('button', { class: 'btn primary', type: 'submit', style: { width: '100%' } }, 'Entrar'),
  );
  app.append(form);
  pass.focus();
}

async function boot() {
  let session;
  try { session = await api('/api/session'); } catch (e) {
    $('#app').append(h('div', { class: 'notice bad', style: { margin: '40px auto', maxWidth: '560px' } }, icon('alert'), h('div', {}, h('strong', {}, 'Servidor não encontrado'), e.message)));
    return;
  }
  if (session.authRequired && !session.authenticated) return showLogin(boot);
  try {
    [state.catalog, state.status, state.settings] = await Promise.all([api('/api/catalog'), api('/api/status'), api('/api/settings')]);
  } catch (e) { toast(e.message, 'bad'); return; }
  buildShell();
  window.addEventListener('hashchange', route);
  window.addEventListener('vs:login-required', () => location.reload());
  route();
}
boot();
