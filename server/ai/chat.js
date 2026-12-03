// Chatbot central: conversa com IA (com fallback entre provedores) e, sem IA, um assistente local
// que responde dúvidas do app e aciona agentes por palavras-chave.
import { AGENT_INFO } from './agents.js';

const SYSTEM = `Você é o assistente do ViralStudio AI, um estúdio de vídeo para pequenos negócios brasileiros.
Ajude com roteiros, ideias de anúncio, legendas, hashtags, estratégia e uso do editor.
Responda em português do Brasil, de forma direta e prática, em poucos parágrafos curtos.
Você NÃO consegue editar o vídeo sozinho dentro desta conversa: quando o usuário quiser montar um vídeo, oriente-o a usar "Novo vídeo" (assistente) ou o "Painel de agentes".
Não invente dados de mercado, preços ou números; se não souber, diga.`;

const FAQ = [
  { re: /(export|salvar v[ií]deo|baixar|renderiz)/i, r: 'Para exportar: abra o projeto no Editor, clique em "Exportar", escolha o formato (Reels, TikTok, Shorts, Facebook, WhatsApp ou YouTube) e aguarde a barra de progresso. Depois use o botão de download.' },
  { re: /(import|upload|enviar|adicionar (foto|v[ií]deo|m[úu]sica))/i, r: 'Vá em "Biblioteca" e arraste fotos, vídeos ou músicas para a área de envio (ou clique em "Importar"). Depois, no Editor, clique na mídia para colocá-la na linha do tempo.' },
  { re: /(legenda|caption)/i, r: 'No Editor, aba "Legendas": cole o texto da narração e clique em "Gerar legendas" — elas são distribuídas pela duração do vídeo. Você também pode importar um arquivo .srt e ajustar cada legenda.' },
  { re: /(chave|api|gemini|openai|claude|ollama|provedor)/i, r: 'Em "Configurações > Inteligência Artificial" você cadastra a chave de cada provedor (Gemini, Claude, OpenAI, Ollama ou compatível). Pode cadastrar vários: se um falhar, o app tenta o próximo sozinho. Sem nenhuma chave, tudo funciona em modo local.' },
  { re: /(tend[êe]ncia|trend|em alta|data comemorativa|black friday|dia das)/i, r: 'A "Central de Tendências" mostra o calendário comercial dos próximos meses (funciona offline) e os assuntos em alta no Brasil (precisa de internet). Cada item tem um botão para criar um vídeo com a ideia.' },
  { re: /(whatsapp|tiktok|reels|shorts|facebook|formato|propor[çc][ãa]o)/i, r: 'Reels, TikTok e Shorts usam vídeo vertical 9:16 (1080×1920). Facebook usa 4:5, WhatsApp usa um arquivo menor (720×1280) e YouTube usa 16:9. Troque o formato no topo do Editor.' },
];

const AGENT_HINTS = [
  { id: 'roteiro', re: /(roteiro|script|cenas)/i },
  { id: 'seo', re: /(hashtag|t[ií]tulo|descri[çc][ãa]o|seo|legenda do post)/i },
  { id: 'publico', re: /(p[úu]blico|cliente ideal|persona)/i },
  { id: 'estrategia', re: /(estrat[ée]gia|campanha|plano de marketing)/i },
  { id: 'tendencias', re: /(tend[êe]ncia|em alta|datas? comercia)/i },
];

export function createChat({ ai }) {
  return {
    async reply({ messages, signal }) {
      const clean = (Array.isArray(messages) ? messages : [])
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
        .slice(-14).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
      if (!clean.length || clean[clean.length - 1].role !== 'user') {
        return { ok: false, error: 'Mensagem vazia.' };
      }
      const last = clean[clean.length - 1].content;

      if (ai.isConfigured()) {
        try {
          const r = await ai.chat({ system: SYSTEM, messages: clean, temperature: 0.6, maxTokens: 1200, signal });
          const fallbackUsed = r.attempts.filter((a) => !a.ok).length > 0;
          return { ok: true, text: r.text, modo: 'ia', provedor: `${r.provider.name} (${r.provider.model})`, tentativas: r.attempts, fallback: fallbackUsed };
        } catch (e) {
          if (e.code === 'CANCELED') throw e;
          const local = localReply(last);
          return { ok: true, text: `${local.text}\n\n(Não consegui falar com a IA agora: ${e.message})`, modo: 'local', sugestoes: local.sugestoes, tentativas: e.attempts || [] };
        }
      }
      const local = localReply(last);
      return { ok: true, ...local, modo: 'local' };
    },
  };
}

export function localReply(text) {
  const faq = FAQ.find((f) => f.re.test(text));
  const sugestoes = AGENT_HINTS.filter((h) => h.re.test(text)).map((h) => AGENT_INFO.find((a) => a.id === h.id)).filter(Boolean).map((a) => ({ agente: a.id, nome: a.nome }));
  if (faq) return { text: faq.r, sugestoes };
  if (sugestoes.length) {
    return {
      text: `Sem uma IA configurada eu não escrevo textos livres, mas o agente "${sugestoes[0].nome}" funciona em modo local e gera um resultado agora. Abra o Painel de agentes, preencha os dados do seu negócio e execute.`,
      sugestoes,
    };
  }
  return {
    text: 'Estou em modo local (sem IA configurada). Posso explicar como importar, editar, exportar, usar legendas e configurar IAs. Para gerar roteiros, campanhas e hashtags, use o Painel de agentes (funciona sem chave). Para conversar livremente, cadastre uma chave em Configurações > Inteligência Artificial.',
    sugestoes: [],
  };
}
