import { h, icon, clear, toast, btn, safeStorage } from '../ui.js';
import { api } from '../api.js';

const STARTERS = ['Me dê 3 ideias de vídeo para uma pizzaria', 'Escreva um roteiro de 20 segundos para uma promoção', 'Como exportar para o WhatsApp?', 'Sugira hashtags para um salão de beleza'];

export async function mount(root, ctx) {
  const store = safeStorage();
  let messages = store.get('vs-chat', []).filter((m) => m && typeof m.content === 'string').slice(-30);
  let busy = false;
  const configured = ctx.state.status.ai.configured;
  const list = h('div', { class: 'msgs', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversa' });
  const input = h('textarea', { class: 'input', rows: 1, placeholder: 'Escreva sua pergunta…', 'aria-label': 'Mensagem', onKeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } } });
  const sendBtn = h('button', { class: 'btn primary', type: 'button', onClick: () => send(), 'aria-label': 'Enviar' }, icon('send'), h('span', {}, 'Enviar'));

  root.append(h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Chat com agentes'), h('p', {}, configured ? 'Converse com a IA configurada. Se um provedor falhar, o próximo assume automaticamente.' : 'Sem IA configurada, o assistente local responde dúvidas sobre o app e indica o agente certo. Para conversar livremente, cadastre uma IA em Configurações.')),
    messages.length ? btn('Limpar conversa', { cls: 'sm', onClick: () => { messages = []; store.set('vs-chat', []); draw(); } }) : null),
    h('div', { class: 'chat-wrap' }, list, h('div', { class: 'composer' }, input, sendBtn)));

  function draw() {
    clear(list);
    if (!messages.length) {
      list.append(h('div', { class: 'msg bot' }, 'Olá! Sou o assistente do ViralStudio. Posso ajudar com ideias de vídeo, roteiros, legendas, hashtags e com o uso do editor. Por onde começamos?'),
        h('div', { class: 'row' }, STARTERS.map((s) => h('button', { class: 'btn sm', type: 'button', onClick: () => { input.value = s; send(); } }, s))));
    }
    for (const m of messages) {
      list.append(h('div', { class: `msg ${m.role === 'user' ? 'user' : 'bot'}` }, m.content,
        m.via ? h('span', { class: 'via' }, m.via) : null,
        m.sugestoes?.length ? h('span', { class: 'via' }, 'Agentes que ajudam: ', m.sugestoes.map((s) => h('a', { href: '#/agentes' }, s.nome)).flatMap((a, i) => (i ? [', ', a] : [a]))) : null));
    }
    if (busy) list.append(h('div', { class: 'msg bot' }, h('span', { class: 'spinner' }), ' Pensando…'));
    list.scrollTop = list.scrollHeight;
  }

  async function send() {
    const text = input.value.trim();
    if (!text || busy) return;
    messages.push({ role: 'user', content: text }); input.value = ''; busy = true; sendBtn.disabled = true; draw();
    try {
      const r = await api('/api/chat', { method: 'POST', body: { messages: messages.map(({ role, content }) => ({ role, content })) } });
      const via = r.modo === 'ia' ? `via ${r.provedor}${r.fallback ? ' (o primeiro provedor falhou; usei o próximo)' : ''}` : 'assistente local';
      messages.push({ role: 'assistant', content: r.text, via, sugestoes: r.sugestoes });
    } catch (e) { messages.push({ role: 'assistant', content: `Não consegui responder: ${e.message}`, via: 'erro' }); }
    busy = false; sendBtn.disabled = false; store.set('vs-chat', messages.slice(-30)); draw(); input.focus();
  }
  draw();
}
