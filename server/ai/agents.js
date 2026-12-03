// Agentes: um coordenador + 9 especialistas. Cada agente tem função, ferramentas declaradas,
// modo local (determinístico, sem IA) e modo IA (com fallback automático para o local).
// Todo resultado traz "verificacao": checagens objetivas feitas pelo código, não pela IA.
import { STYLES, STYLE_LIST, TONE_TO_STYLE, TEMPLATES, getTemplate } from '../lib/templates.js';
import { composeTimeline, autoFixTimeline } from '../lib/compose.js';
import { validateProject } from '../lib/qa.js';
import { commercialCalendar } from '../lib/trends.js';
import { sanitizeForVideo, totalDuration } from '../../shared/timeline.js';
import { PRESETS } from '../../shared/presets.js';

const str = (v, d = '') => (typeof v === 'string' && v.trim() ? v.trim() : d);
const arr = (v) => (Array.isArray(v) ? v : []);
const check = (label, ok, detalhe = '') => ({ label, ok: !!ok, detalhe });

export const AGENT_INFO = [
  { id: 'tendencias', nome: 'Pesquisa de Tendências', funcao: 'Encontra datas comerciais e assuntos em alta que combinam com o seu negócio.', ferramentas: ['Calendário comercial BR', 'Google Trends (internet)'] },
  { id: 'publico', nome: 'Análise de Público', funcao: 'Define quem é o cliente ideal, dores, desejos e onde ele está.', ferramentas: ['Perfis por segmento', 'IA (opcional)'] },
  { id: 'estrategia', nome: 'Estratégia de Marketing', funcao: 'Escolhe objetivo, oferta, canais, frequência e métricas da campanha.', ferramentas: ['Funil de vendas', 'IA (opcional)'] },
  { id: 'roteiro', nome: 'Criação de Roteiros', funcao: 'Escreve o roteiro cena a cena (texto na tela + narração) com gancho e chamada final.', ferramentas: ['Modelos de anúncio', 'IA (opcional)'] },
  { id: 'direcao', nome: 'Direção Criativa', funcao: 'Escolhe estilo visual, cores, ritmo e transições coerentes com o tom.', ferramentas: ['Estilos visuais'] },
  { id: 'producao', nome: 'Produção Audiovisual', funcao: 'Monta o vídeo com suas fotos e vídeos, textos, legendas e música.', ferramentas: ['Compositor de timeline', 'Biblioteca de mídias'] },
  { id: 'edicao', nome: 'Edição', funcao: 'Corrige tempos de leitura, legendas sobrepostas e textos problemáticos.', ferramentas: ['Correção automática'] },
  { id: 'seo', nome: 'SEO e Distribuição', funcao: 'Gera títulos, descrições, hashtags e horários sugeridos por rede.', ferramentas: ['Regras por plataforma', 'IA (opcional)'] },
  { id: 'revisao', nome: 'Revisão e Qualidade', funcao: 'Confere gancho, chamada para ação, duração, legibilidade e mídias.', ferramentas: ['Verificador de qualidade'] },
];

// ---------------------------------------------------------------------------
// Dados locais
// ---------------------------------------------------------------------------

const SEGMENTS = [
  { re: /(pizza|lanche|hamb|restaurante|comida|doce|bolo|confeit|padaria|a[çc]a[ií]|marmit|churrasc)/i, nome: 'Alimentação', publico: 'Moradores e trabalhadores da região, famílias, jovens que pedem por aplicativo.', dores: ['Pouco tempo para cozinhar', 'Medo de pedir e vir frio/atrasado', 'Quer variedade com bom preço'], desejos: ['Praticidade', 'Sabor caseiro', 'Promoção para a família'], canais: ['Instagram Reels', 'WhatsApp', 'Stories'], horarios: ['11h–13h', '18h–20h'] },
  { re: /(sal[ãa]o|cabel|barbear|barbearia|est[ée]tica|unha|maquiag|beleza|cl[ií]nica|depila)/i, nome: 'Beleza e estética', publico: 'Mulheres e homens de 20 a 50 anos que valorizam aparência e autocuidado.', dores: ['Insegurança com resultado', 'Agenda cheia', 'Preço opaco'], desejos: ['Autoestima', 'Antes e depois visível', 'Horário flexível'], canais: ['Instagram Reels', 'TikTok', 'WhatsApp'], horarios: ['12h–14h', '19h–21h'] },
  { re: /(academia|treino|fit|personal|pilates|yoga|crossfit|nutri)/i, nome: 'Saúde e fitness', publico: 'Pessoas de 18 a 45 anos que querem emagrecer, ganhar massa ou ter mais disposição.', dores: ['Falta de tempo', 'Falta de motivação', 'Medo de lesão'], desejos: ['Resultado visível', 'Rotina simples', 'Comunidade'], canais: ['TikTok', 'Instagram Reels', 'YouTube Shorts'], horarios: ['6h–8h', '17h–19h'] },
  { re: /(roupa|moda|loja|boutique|cal[çc]ado|acess[óo]rio|joia|bijou|vestido)/i, nome: 'Moda e varejo', publico: 'Consumidores de 18 a 55 anos que compram por impulso e por indicação.', dores: ['Dificuldade de ver caimento', 'Medo de trocar/devolver', 'Preço'], desejos: ['Novidade', 'Estilo', 'Parcelamento'], canais: ['Instagram Reels', 'Stories', 'WhatsApp'], horarios: ['12h–14h', '20h–22h'] },
  { re: /(carro|auto|oficina|mec[âa]nic|moto|pneu|lava.?jato|polimento)/i, nome: 'Automotivo', publico: 'Donos de veículos que buscam confiança, prazo e preço justo.', dores: ['Medo de ser enganado', 'Veículo parado', 'Orçamento surpresa'], desejos: ['Transparência', 'Rapidez', 'Garantia'], canais: ['Facebook', 'WhatsApp', 'Instagram Reels'], horarios: ['7h–9h', '12h–13h'] },
  { re: /(im[óo]vel|imobili|corretor|casa|apartamento|aluguel)/i, nome: 'Imobiliário', publico: 'Famílias e investidores que pesquisam por semanas antes de decidir.', dores: ['Insegurança financeira', 'Burocracia', 'Medo de errar na escolha'], desejos: ['Segurança', 'Bom local', 'Condição de pagamento'], canais: ['Instagram Reels', 'YouTube', 'Facebook'], horarios: ['12h–14h', '19h–22h'] },
  { re: /(curso|aula|escola|ensino|mentoria|treinamento|idioma|ingl[êe]s|faculdade)/i, nome: 'Educação', publico: 'Estudantes e profissionais que querem subir de carreira ou aprender algo novo.', dores: ['Falta de tempo', 'Dúvida se vale o investimento', 'Já desistiu antes'], desejos: ['Resultado/certificado', 'Flexibilidade', 'Suporte'], canais: ['YouTube Shorts', 'TikTok', 'Instagram Reels'], horarios: ['7h–9h', '20h–22h'] },
];
const GENERIC_SEGMENT = { nome: 'Negócio local', publico: 'Pessoas da sua região e clientes que já conhecem a sua marca.', dores: ['Não saber qual fornecedor escolher', 'Medo de pagar caro', 'Falta de confiança'], desejos: ['Bom atendimento', 'Preço justo', 'Resolver rápido'], canais: ['Instagram Reels', 'WhatsApp', 'Facebook'], horarios: ['12h–14h', '19h–21h'] };

function segmentFor(...texts) {
  const joined = texts.filter(Boolean).join(' ');
  return SEGMENTS.find((s) => s.re.test(joined)) || GENERIC_SEGMENT;
}

const OBJECTIVES = {
  vender: { nome: 'Vender agora', funil: 'Fundo de funil', cta: 'Peça agora pelo WhatsApp', template: 'oferta-relampago', metricas: ['Mensagens no WhatsApp', 'Pedidos', 'Custo por venda'] },
  divulgar: { nome: 'Divulgar a marca', funil: 'Topo de funil', cta: 'Siga para ver mais', template: 'vitrine', metricas: ['Alcance', 'Visualizações', 'Novos seguidores'] },
  lancar: { nome: 'Lançar um produto', funil: 'Topo e meio de funil', cta: 'Chame para saber mais', template: 'lancamento', metricas: ['Visualizações', 'Salvamentos', 'Cliques no link'] },
  confianca: { nome: 'Gerar confiança', funil: 'Meio de funil', cta: 'Agende sua avaliação', template: 'depoimento', metricas: ['Comentários', 'Compartilhamentos', 'Agendamentos'] },
  educar: { nome: 'Educar e atrair', funil: 'Topo de funil', cta: 'Siga para mais dicas', template: 'dica-rapida', metricas: ['Retenção do vídeo', 'Salvamentos', 'Seguidores'] },
};

function toKeywords(...texts) {
  const stop = new Set(['de', 'da', 'do', 'das', 'dos', 'a', 'o', 'e', 'em', 'para', 'por', 'com', 'um', 'uma', 'na', 'no', 'as', 'os', 'que', 'se', 'ao', 'seu', 'sua']);
  const seen = new Set();
  const out = [];
  for (const w of texts.join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/)) {
    if (w.length < 3 || stop.has(w) || seen.has(w)) continue;
    seen.add(w); out.push(w);
  }
  return out.slice(0, 12);
}

// ---------------------------------------------------------------------------
// Agentes
// ---------------------------------------------------------------------------

function makeAgents({ ai, trends, getTrends }) {
  const useAI = (ctx) => ctx.useAI !== false && ai?.isConfigured();

  async function tryAI(ctx, args, validate) {
    if (!useAI(ctx)) return null;
    try {
      const r = await ai.chatJson({ ...args, validate, signal: ctx.signal });
      return { data: r.data, provider: r.provider };
    } catch (e) {
      if (e.code === 'CANCELED') throw e;
      ctx.warn?.(`IA indisponível (${e.message}); usei o modo local.`);
      return null;
    }
  }

  return {
    // ----------------------------------------------------------------- 1
    async tendencias(input, ctx) {
      const nicho = str(input.nicho) || str(input.negocio);
      const calendario = commercialCalendar(new Date(), 90).slice(0, 6);
      let live = { ok: false, itens: [] };
      try { live = await getTrends({ force: false }); } catch { /* offline */ }
      const kws = toKeywords(nicho, input.produto);
      const relacionadas = (live.itens || []).filter((t) => kws.some((k) => t.titulo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(k))).slice(0, 5);
      const emAlta = (live.itens || []).slice(0, 8);
      const resultado = { calendario, emAlta, relacionadas, aoVivo: !!live.ok, fonte: live.ok ? live.fonte : 'Calendário comercial (offline)' };
      return {
        resultado,
        resumo: `${calendario.length} data(s) comercial(is) nos próximos 90 dias${live.ok ? `, ${emAlta.length} assunto(s) em alta` : ' (tendências ao vivo indisponíveis)'}.`,
        verificacao: [
          check('Calendário calculado para as próximas semanas', calendario.length > 0, `${calendario.length} datas`),
          check('Tendências ao vivo lidas da internet', live.ok, live.ok ? live.fonte : live.erro || 'offline'),
        ],
        modo: live.ok ? 'dados externos' : 'local',
      };
    },

    // ----------------------------------------------------------------- 2
    async publico(input, ctx) {
      const seg = segmentFor(input.nicho, input.negocio, input.produto);
      const local = { segmento: seg.nome, perfil: seg.publico, dores: seg.dores, desejos: seg.desejos, canais: seg.canais, melhoresHorarios: seg.horarios };
      const ia = await tryAI(ctx, {
        system: 'Você é analista de público para pequenos negócios brasileiros. Seja concreto e realista, em português do Brasil.',
        messages: [{ role: 'user', content: `Negócio: ${input.negocio || '-'}\nProduto/serviço: ${input.produto || '-'}\nCidade/região: ${input.cidade || '-'}\nNicho: ${input.nicho || '-'}\n\nRetorne JSON: {"segmento":string,"perfil":string,"dores":[3 strings],"desejos":[3 strings],"canais":[2-3 strings],"melhoresHorarios":[2 strings]}` }],
      }, (d) => [!str(d?.perfil) && 'perfil ausente', arr(d?.dores).length < 2 && 'dores insuficientes', arr(d?.canais).length < 1 && 'canais ausentes'].filter(Boolean));
      const r = ia ? { ...local, ...ia.data } : local;
      return {
        resultado: r, resumo: `Público: ${r.perfil}`,
        verificacao: [check('Perfil definido', !!str(r.perfil)), check('Pelo menos 2 dores e 2 desejos', arr(r.dores).length >= 2 && arr(r.desejos).length >= 2), check('Canais indicados', arr(r.canais).length > 0)],
        modo: ia ? `IA (${ia.provider.name})` : 'local',
      };
    },

    // ----------------------------------------------------------------- 3
    async estrategia(input, ctx) {
      const obj = OBJECTIVES[input.objetivo] || OBJECTIVES.vender;
      const seg = segmentFor(input.nicho, input.negocio, input.produto);
      const proxima = commercialCalendar(new Date(), 45).find((e) => e.categoria === 'varejo');
      const local = {
        objetivo: obj.nome, funil: obj.funil,
        oferta: str(input.oferta) || 'Uma oferta clara, com prazo e benefício fácil de entender.',
        mensagemPrincipal: `${str(input.produto, 'Nosso produto')} — ${seg.desejos[0].toLowerCase()} sem complicação.`,
        canais: seg.canais, frequencia: '3 vídeos por semana por 4 semanas (teste e ajuste)',
        metricas: obj.metricas,
        proximaDataComercial: proxima ? `${proxima.nome} (${proxima.data})` : null,
        passos: ['Publicar o vídeo no melhor horário', 'Responder todos os comentários e mensagens em até 1 hora', 'Reaproveitar o vídeo nos Stories e no WhatsApp Status', 'Após 7 dias, manter o formato que teve mais retenção'],
      };
      const ia = await tryAI(ctx, {
        system: 'Você é estrategista de marketing digital para pequenos negócios no Brasil. Seja prático e específico.',
        messages: [{ role: 'user', content: `Negócio: ${input.negocio || '-'}\nProduto: ${input.produto || '-'}\nObjetivo: ${obj.nome}\nOferta: ${input.oferta || '-'}\nPúblico: ${input.publico?.perfil || seg.publico}\n\nRetorne JSON: {"mensagemPrincipal":string,"oferta":string,"frequencia":string,"metricas":[3 strings],"passos":[4 strings]}` }],
      }, (d) => [!str(d?.mensagemPrincipal) && 'mensagem ausente', arr(d?.passos).length < 2 && 'passos insuficientes'].filter(Boolean));
      const r = ia ? { ...local, ...ia.data } : local;
      return {
        resultado: r, resumo: `${r.objetivo}: ${r.mensagemPrincipal}`,
        verificacao: [check('Objetivo e funil definidos', !!r.objetivo && !!r.funil), check('Métricas de sucesso listadas', arr(r.metricas).length >= 2), check('Plano de ação com passos', arr(r.passos).length >= 3)],
        modo: ia ? `IA (${ia.provider.name})` : 'local',
      };
    },

    // ----------------------------------------------------------------- 4
    async roteiro(input, ctx) {
      const obj = OBJECTIVES[input.objetivo] || OBJECTIVES.vender;
      const tpl = getTemplate(input.templateId) || getTemplate(obj.template);
      const campos = {
        negocio: str(input.negocio, 'Nossa empresa'), produto: str(input.produto, 'Nosso produto'), oferta: str(input.oferta),
        preco: str(input.preco), prazo: str(input.prazo), chamada: str(input.chamada, obj.cta), contato: str(input.contato),
        beneficios: str(input.beneficios), itens: str(input.itens), depoimento: str(input.depoimento), autor: str(input.autor),
        tema: str(input.tema, str(input.produto)), dicas: str(input.dicas), servico: str(input.servico, str(input.produto)), resultado: str(input.resultado),
      };
      const local = tpl.cenas(campos);
      const ia = await tryAI(ctx, {
        system: 'Você escreve roteiros de vídeos curtos de publicidade (Reels/TikTok) em português do Brasil: gancho forte nos 2 primeiros segundos, frases curtas, benefício claro e chamada para ação final. Sem emojis. Texto na tela com no máximo 8 palavras.',
        messages: [{ role: 'user', content: `Negócio: ${campos.negocio}\nProduto: ${campos.produto}\nOferta: ${campos.oferta || '-'}\nPúblico: ${input.publico?.perfil || '-'}\nMensagem: ${input.estrategia?.mensagemPrincipal || '-'}\nChamada final: ${campos.chamada}\nContato: ${campos.contato || '-'}\nDuração alvo: 15 a 25 segundos.\n\nRetorne JSON: {"cenas":[{"papel":"gancho|produto|beneficio|oferta|prova|cta","duracao":número 2-5,"texto_tela":string,"subtexto":string opcional,"narracao":string}]}. A primeira cena deve ser "gancho" e a última "cta".` }],
      }, (d) => {
        const c = arr(d?.cenas);
        const p = [];
        if (c.length < 3 || c.length > 10) p.push('número de cenas fora de 3–10');
        if (c.some((x) => !str(x?.texto_tela))) p.push('cena sem texto na tela');
        if (c[0]?.papel !== 'gancho') p.push('primeira cena deve ser gancho');
        if (c[c.length - 1]?.papel !== 'cta') p.push('última cena deve ser cta');
        return p;
      });
      const cenas = (ia ? ia.data.cenas : local).map((c) => ({
        papel: ['gancho', 'produto', 'beneficio', 'oferta', 'prova', 'cta'].includes(c.papel) ? c.papel : 'produto',
        duracao: Math.min(6, Math.max(1.5, Number(c.duracao) || 3)),
        texto_tela: sanitizeForVideo(String(c.texto_tela || '')).slice(0, 90),
        subtexto: sanitizeForVideo(String(c.subtexto || '')).slice(0, 60),
        narracao: sanitizeForVideo(String(c.narracao || '')).slice(0, 200),
      }));
      const total = cenas.reduce((s, c) => s + c.duracao, 0);
      return {
        resultado: { template: tpl.id, cenas, duracaoTotal: Math.round(total * 10) / 10 },
        resumo: `${cenas.length} cenas, ~${Math.round(total)} s. Gancho: "${cenas[0]?.texto_tela}".`,
        verificacao: [check('Começa com gancho', cenas[0]?.papel === 'gancho'), check('Termina com chamada para ação', cenas.at(-1)?.papel === 'cta'), check('Duração entre 10 e 45 s', total >= 10 && total <= 45, `${total.toFixed(1)} s`), check('Todas as cenas têm texto na tela', cenas.every((c) => c.texto_tela))],
        modo: ia ? `IA (${ia.provider.name})` : 'local',
      };
    },

    // ----------------------------------------------------------------- 5
    async direcao(input) {
      const tom = input.tom && TONE_TO_STYLE[input.tom] ? input.tom : (OBJECTIVES[input.objetivo]?.nome === 'Vender agora' ? 'urgente' : 'profissional');
      const estiloId = STYLES[input.estilo] ? input.estilo : TONE_TO_STYLE[tom];
      const e = STYLES[estiloId];
      const resultado = {
        estilo: e.id, nomeEstilo: e.nome, tom, cores: [e.c1, e.c2, e.accent], filtro: e.filtro, transicao: e.transicao,
        ritmo: tom === 'urgente' || tom === 'divertido' ? 'rápido (cortes de 2–3 s)' : 'calmo (cenas de 3–4 s)',
        orientacoes: ['Use fotos/vídeos verticais, bem iluminados e de perto', 'Mantenha o produto no centro do quadro', 'Evite mais de 8 palavras por texto na tela', 'Deixe a parte inferior livre para botões do app'],
      };
      return {
        resultado, resumo: `Estilo ${e.nome}, ritmo ${resultado.ritmo}.`,
        verificacao: [check('Estilo existe e tem paleta', !!e && resultado.cores.length === 3), check('Transição válida', !!e.transicao)],
        modo: 'local',
      };
    },

    // ----------------------------------------------------------------- 6
    async producao(input, ctx) {
      const style = STYLES[input.direcao?.estilo || input.estilo] || STYLES.vibrante;
      const cenas = arr(input.roteiro?.cenas);
      if (!cenas.length) throw Object.assign(new Error('Sem roteiro: rode o agente de roteiro antes.'), { code: 'MISSING_INPUT' });
      const media = arr(input.midias);
      const { timeline, stats } = composeTimeline({ scenes: cenas, media, style, captions: input.legendas !== false, musicId: input.musicaId || null });
      return {
        resultado: { timeline, stats },
        resumo: `Vídeo montado: ${stats.clipes} clipes (${stats.comMidia} com mídia, ${stats.cartoes} cartões), ${stats.duracao.toFixed(1)} s.`,
        verificacao: [
          check('Timeline válida e com clipes', timeline.clips.length > 0),
          check('Usou suas mídias', media.length === 0 || stats.comMidia > 0, media.length ? `${stats.comMidia} clipe(s)` : 'sem mídias: usei cartões de texto'),
          check('Textos e legendas gerados', stats.textos + stats.legendas > 0, `${stats.textos} textos, ${stats.legendas} legendas`),
        ],
        modo: 'local',
      };
    },

    // ----------------------------------------------------------------- 7
    async edicao(input, ctx) {
      const base = input.producao?.timeline || input.timeline;
      if (!base) throw Object.assign(new Error('Sem timeline: rode o agente de produção antes.'), { code: 'MISSING_INPUT' });
      const { timeline, changes } = autoFixTimeline(base, ctx.mediaMap || {});
      return {
        resultado: { timeline, ajustes: changes },
        resumo: changes.length ? `${changes.length} ajuste(s) aplicado(s).` : 'Nenhum ajuste necessário.',
        verificacao: [check('Timeline revalidada após ajustes', timeline.clips.length > 0), check('Nenhuma legenda passa do fim', timeline.captions.every((c) => c.end <= totalDuration(timeline) + 0.01))],
        modo: 'local',
      };
    },

    // ----------------------------------------------------------------- 8
    async seo(input, ctx) {
      const negocio = str(input.negocio, 'Nossa empresa');
      const produto = str(input.produto, 'nosso produto');
      const seg = segmentFor(input.nicho, input.negocio, input.produto);
      const base = toKeywords(produto, input.nicho, input.cidade).slice(0, 5);
      const tagify = (w) => `#${w}`;
      const cidade = toKeywords(input.cidade)[0];
      const tags = [...new Set([...base.map(tagify), cidade ? tagify(cidade) : null, '#promocao', '#dicasdodia'].filter(Boolean))].slice(0, 10);
      const chamada = str(input.chamada, 'Chame no WhatsApp');
      const local = {
        titulos: [`${produto} com condição especial`, `Você conhece ${produto}?`, `${negocio}: ${produto} que vale a pena`].map((t) => t.slice(0, 70)),
        descricao: `${produto} na ${negocio}. ${str(input.oferta)} ${chamada}.`.replace(/\s+/g, ' ').trim(),
        hashtags: tags,
        plataformas: {
          reels: { legenda: `${produto} — ${chamada}`, dica: 'Poste entre ' + seg.horarios.join(' ou ') },
          tiktok: { legenda: `${produto} #fyp ${tags.slice(0, 3).join(' ')}`, dica: 'Use 3–5 hashtags e um gancho falado nos 2 primeiros segundos' },
          shorts: { legenda: `${produto} #shorts`, dica: 'Título com palavra-chave principal nos primeiros 40 caracteres' },
          facebook: { legenda: `${produto}. ${chamada}.`, dica: 'Publique também em grupos locais da sua cidade' },
          whatsapp: { legenda: `${produto} — veja o vídeo e responda aqui para pedir.`, dica: 'Envie para a lista de transmissão e poste no Status' },
        },
        melhoresHorarios: seg.horarios,
      };
      const ia = await tryAI(ctx, {
        system: 'Você é especialista em SEO e distribuição de vídeos curtos no Brasil. Português do Brasil, sem exageros.',
        messages: [{ role: 'user', content: `Negócio: ${negocio}\nProduto: ${produto}\nCidade: ${input.cidade || '-'}\nOferta: ${input.oferta || '-'}\nChamada: ${chamada}\n\nRetorne JSON: {"titulos":[3 strings até 70 caracteres],"descricao":string,"hashtags":[8-10 strings iniciadas por #]}` }],
      }, (d) => [arr(d?.titulos).length < 2 && 'poucos títulos', !str(d?.descricao) && 'descrição ausente', arr(d?.hashtags).length < 3 && 'poucas hashtags'].filter(Boolean));
      const r = ia ? { ...local, titulos: ia.data.titulos.map((t) => String(t).slice(0, 70)), descricao: String(ia.data.descricao).slice(0, 600), hashtags: ia.data.hashtags.map((h) => (String(h).startsWith('#') ? String(h) : `#${h}`).replace(/\s+/g, '')).slice(0, 12) } : local;
      return {
        resultado: r, resumo: `${r.titulos.length} títulos, ${r.hashtags.length} hashtags, texto para ${Object.keys(r.plataformas).length} redes.`,
        verificacao: [check('Títulos até 70 caracteres', r.titulos.every((t) => t.length <= 70)), check('Hashtags válidas', r.hashtags.every((h) => /^#\S+$/.test(h))), check('Texto para cada plataforma', Object.keys(r.plataformas).length >= 4)],
        modo: ia ? `IA (${ia.provider.name})` : 'local',
      };
    },

    // ----------------------------------------------------------------- 9
    async revisao(input, ctx) {
      const tl = input.edicao?.timeline || input.producao?.timeline || input.timeline;
      if (!tl) throw Object.assign(new Error('Sem timeline para revisar.'), { code: 'MISSING_INPUT' });
      const presetId = PRESETS[input.preset] ? input.preset : 'reels';
      const rep = validateProject({ project: { timeline: tl, preset: presetId }, mediaMap: ctx.mediaMap || {}, presetId });
      return {
        resultado: rep,
        resumo: `Nota de qualidade ${rep.score}/100: ${rep.erros} erro(s), ${rep.avisos} aviso(s).`,
        verificacao: rep.checks.map((c) => check(c.label, c.status === 'ok', c.detalhe)),
        modo: 'local',
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Coordenador
// ---------------------------------------------------------------------------

export const PIPELINE = ['tendencias', 'publico', 'estrategia', 'roteiro', 'direcao', 'producao', 'edicao', 'seo', 'revisao'];

export function createCoordinator({ ai, trends, store }) {
  const getTrends = (o) => trends.live(o);
  const agents = makeAgents({ ai, trends, getTrends });

  async function runAgent(id, input, ctx) {
    const fn = agents[id];
    if (!fn) throw Object.assign(new Error(`Agente desconhecido: ${id}`), { code: 'UNKNOWN_AGENT' });
    const t0 = Date.now();
    const warnings = [];
    const ctx2 = { ...ctx, warn: (m) => warnings.push(m) };
    try {
      const r = await fn(input, ctx2);
      return { agente: id, status: 'ok', ms: Date.now() - t0, avisos: warnings, ...r };
    } catch (e) {
      if (e.code === 'CANCELED' || ctx.signal?.aborted) throw Object.assign(new Error('Cancelado.'), { canceled: true });
      return { agente: id, status: 'erro', ms: Date.now() - t0, erro: e.message, avisos: warnings, resumo: e.message, verificacao: [check('Concluiu sem erro', false, e.message)] };
    }
  }

  /** Executa a campanha completa. onStep é chamado a cada agente concluído. */
  async function runCampaign(input, { useAI = true, signal, onStep } = {}) {
    const mediaMap = store.media.map();
    const ids = arr(input.midiaIds).filter((id) => mediaMap[id]);
    const midias = ids.map((id) => mediaMap[id]).filter((m) => m.kind === 'image' || m.kind === 'video');
    const musicaId = input.musicaId && mediaMap[input.musicaId]?.kind === 'audio' ? input.musicaId : null;
    const ctx = { useAI, signal, mediaMap };
    const acc = { ...input, midias, musicaId };
    const steps = [];
    for (const id of PIPELINE) {
      const step = await runAgent(id, acc, ctx);
      steps.push(step);
      if (onStep) onStep(step, steps);
      if (step.status === 'ok') acc[id] = step.resultado;
      // sem roteiro/produção não há como continuar a montagem
      if (step.status === 'erro' && ['roteiro', 'producao'].includes(id)) break;
    }
    const final = (acc.edicao || acc.producao)?.timeline || null;
    return { steps, timeline: final, results: Object.fromEntries(steps.filter((s) => s.status === 'ok').map((s) => [s.agente, s.resultado])) };
  }

  return { agents: AGENT_INFO, runAgent, runCampaign, rawAgents: agents };
}

export { OBJECTIVES, STYLE_LIST, TEMPLATES };
