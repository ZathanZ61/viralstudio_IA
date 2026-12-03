// Estilos visuais e modelos de anúncio. Cada modelo gera CENAS (texto na tela + narração)
// a partir de campos simples; o compositor (compose.js) transforma as cenas em timeline.

export const STYLES = {
  vibrante:  { id: 'vibrante',  nome: 'Vibrante',  c1: '#ff4d6d', c2: '#ff8a3d', accent: '#ffd23f', text: '#ffffff', filtro: 'vivid',  transicao: 'slideleft' },
  elegante:  { id: 'elegante',  nome: 'Elegante',  c1: '#111827', c2: '#4b5563', accent: '#f5c26b', text: '#ffffff', filtro: 'warm',   transicao: 'fade' },
  fresco:    { id: 'fresco',    nome: 'Fresco',    c1: '#0ea5a4', c2: '#2563eb', accent: '#fef08a', text: '#ffffff', filtro: 'bright', transicao: 'wipeleft' },
  impacto:   { id: 'impacto',   nome: 'Impacto',   c1: '#0b0b0f', c2: '#7c5cff', accent: '#ffd23f', text: '#ffffff', filtro: 'vivid',  transicao: 'zoomin' },
  acolhedor: { id: 'acolhedor', nome: 'Acolhedor', c1: '#f97316', c2: '#db2777', accent: '#fff7ed', text: '#ffffff', filtro: 'warm',   transicao: 'fade' },
};
export const STYLE_LIST = Object.values(STYLES);

// tom da comunicação → estilo sugerido (usado pela direção criativa em modo local)
export const TONE_TO_STYLE = {
  divertido: 'vibrante',
  profissional: 'fresco',
  urgente: 'impacto',
  elegante: 'elegante',
  acolhedor: 'acolhedor',
};

const val = (f, k, fallback = '') => String(f?.[k] ?? '').trim() || fallback;
const lines = (s) => String(s ?? '').split(/\n+/).map((x) => x.trim()).filter(Boolean);

export const TEMPLATES = [
  {
    id: 'oferta-relampago',
    nome: 'Oferta relâmpago',
    descricao: 'Urgência e preço: ideal para promoções de tempo limitado.',
    preset: 'reels', estilo: 'impacto',
    campos: [
      { id: 'negocio', label: 'Nome do negócio', exemplo: 'Pizzaria do Zé', obrigatorio: true },
      { id: 'produto', label: 'Produto ou serviço', exemplo: 'Pizza grande de calabresa', obrigatorio: true },
      { id: 'oferta', label: 'Oferta', exemplo: 'Leve 2 e pague 1' },
      { id: 'preco', label: 'Preço (opcional)', exemplo: 'R$ 39,90' },
      { id: 'prazo', label: 'Prazo', exemplo: 'Só até domingo' },
      { id: 'chamada', label: 'Chamada final', exemplo: 'Peça agora pelo WhatsApp', padrao: 'Peça agora pelo WhatsApp' },
      { id: 'contato', label: 'WhatsApp / contato', exemplo: '(61) 99999-0000' },
    ],
    cenas(f) {
      const prazo = val(f, 'prazo', 'Só por tempo limitado');
      const preco = val(f, 'preco');
      return [
        { papel: 'gancho', duracao: 2.5, texto_tela: prazo.toUpperCase(), narracao: `Atenção! ${prazo}.` },
        { papel: 'produto', duracao: 3, texto_tela: val(f, 'produto', 'Seu produto'), narracao: `${val(f, 'negocio', 'Nossa loja')} traz ${val(f, 'produto', 'seu produto').toLowerCase()} pra você.` },
        { papel: 'oferta', duracao: 3, texto_tela: val(f, 'oferta', 'Oferta imperdível'), narracao: `${val(f, 'oferta', 'Oferta imperdível')}.` },
        ...(preco ? [{ papel: 'oferta', duracao: 2.5, texto_tela: `por apenas ${preco}`, narracao: `Por apenas ${preco}.` }] : []),
        { papel: 'cta', duracao: 3, texto_tela: val(f, 'chamada', 'Peça agora pelo WhatsApp'), subtexto: val(f, 'contato'), narracao: `${val(f, 'chamada', 'Peça agora pelo WhatsApp')}.` },
      ];
    },
  },
  {
    id: 'lancamento',
    nome: 'Lançamento de produto',
    descricao: 'Apresente uma novidade com três benefícios claros.',
    preset: 'reels', estilo: 'vibrante',
    campos: [
      { id: 'negocio', label: 'Nome do negócio', exemplo: 'Studio Bella', obrigatorio: true },
      { id: 'produto', label: 'Nome do produto', exemplo: 'Hidratação Premium', obrigatorio: true },
      { id: 'beneficios', label: 'Benefícios (um por linha)', exemplo: 'Resultado em 1 sessão\nSem química agressiva\nCabelo macio por semanas', multilinha: true },
      { id: 'chamada', label: 'Chamada final', exemplo: 'Agende seu horário', padrao: 'Agende seu horário' },
      { id: 'contato', label: 'WhatsApp / contato', exemplo: '(61) 99999-0000' },
    ],
    cenas(f) {
      const bens = lines(f?.beneficios).slice(0, 3);
      const lista = bens.length ? bens : ['Qualidade que você sente', 'Feito com cuidado', 'Resultado desde o primeiro uso'];
      return [
        { papel: 'gancho', duracao: 2.5, texto_tela: 'NOVIDADE', narracao: 'Chegou a novidade que você esperava.' },
        { papel: 'produto', duracao: 3, texto_tela: val(f, 'produto', 'Seu produto'), narracao: `Conheça ${val(f, 'produto', 'nosso lançamento')}, da ${val(f, 'negocio', 'nossa marca')}.` },
        ...lista.map((b) => ({ papel: 'beneficio', duracao: 3, texto_tela: b, narracao: `${b}.` })),
        { papel: 'cta', duracao: 3, texto_tela: val(f, 'chamada', 'Agende seu horário'), subtexto: val(f, 'contato'), narracao: `${val(f, 'chamada', 'Agende seu horário')}.` },
      ];
    },
  },
  {
    id: 'vitrine',
    nome: 'Vitrine de produtos',
    descricao: 'Uma foto por produto, com nome e preço. Ótimo para catálogos.',
    preset: 'reels', estilo: 'vibrante',
    campos: [
      { id: 'negocio', label: 'Nome do negócio', exemplo: 'Moda Bela', obrigatorio: true },
      { id: 'itens', label: 'Um texto por foto (uma linha cada)', exemplo: 'Vestido floral — R$ 129\nBlusa linho — R$ 89\nSaia midi — R$ 99', multilinha: true },
      { id: 'chamada', label: 'Chamada final', exemplo: 'Chame no WhatsApp', padrao: 'Chame no WhatsApp' },
      { id: 'contato', label: 'WhatsApp / contato', exemplo: '(61) 99999-0000' },
    ],
    cenas(f) {
      const itens = lines(f?.itens);
      const lista = itens.length ? itens : ['Produto em destaque', 'Mais uma novidade', 'Escolha o seu'];
      return [
        { papel: 'gancho', duracao: 2.5, texto_tela: val(f, 'negocio', 'Nossa vitrine').toUpperCase(), narracao: `Olha o que chegou na ${val(f, 'negocio', 'nossa loja')}.` },
        ...lista.map((t) => ({ papel: 'produto', duracao: 3, texto_tela: t, narracao: `${t}.` })),
        { papel: 'cta', duracao: 3, texto_tela: val(f, 'chamada', 'Chame no WhatsApp'), subtexto: val(f, 'contato'), narracao: `${val(f, 'chamada', 'Chame no WhatsApp')}.` },
      ];
    },
  },
  {
    id: 'depoimento',
    nome: 'Depoimento de cliente',
    descricao: 'Prova social: uma frase de cliente satisfeito + chamada.',
    preset: 'reels', estilo: 'elegante',
    campos: [
      { id: 'negocio', label: 'Nome do negócio', exemplo: 'Clínica Sorriso', obrigatorio: true },
      { id: 'depoimento', label: 'Frase do cliente', exemplo: 'Atendimento incrível, saí de lá apaixonada pelo resultado!', obrigatorio: true, multilinha: true },
      { id: 'autor', label: 'Nome do cliente', exemplo: 'Maria S.' },
      { id: 'chamada', label: 'Chamada final', exemplo: 'Agende sua avaliação', padrao: 'Agende sua avaliação' },
      { id: 'contato', label: 'WhatsApp / contato', exemplo: '(61) 99999-0000' },
    ],
    cenas(f) {
      const autor = val(f, 'autor');
      return [
        { papel: 'gancho', duracao: 2.5, texto_tela: 'Quem usa, recomenda', narracao: 'Quem já foi atendido, recomenda.' },
        { papel: 'prova', duracao: 5, texto_tela: `"${val(f, 'depoimento', 'Experiência incrível!')}"`, narracao: val(f, 'depoimento', 'Experiência incrível!') },
        ...(autor ? [{ papel: 'prova', duracao: 2, texto_tela: `— ${autor}`, narracao: `Depoimento de ${autor}.` }] : []),
        { papel: 'cta', duracao: 3, texto_tela: val(f, 'chamada', 'Agende sua avaliação'), subtexto: val(f, 'contato') || val(f, 'negocio'), narracao: `${val(f, 'chamada', 'Agende sua avaliação')}.` },
      ];
    },
  },
  {
    id: 'dica-rapida',
    nome: 'Dica rápida',
    descricao: 'Conteúdo educativo em 3 passos para gerar autoridade e seguidores.',
    preset: 'reels', estilo: 'fresco',
    campos: [
      { id: 'negocio', label: 'Nome do negócio', exemplo: 'Fit Express', obrigatorio: true },
      { id: 'tema', label: 'Tema da dica', exemplo: '3 erros no treino de pernas', obrigatorio: true },
      { id: 'dicas', label: 'Dicas (uma por linha)', exemplo: 'Não pule o aquecimento\nControle a descida do agachamento\nDescanse 48h entre treinos', multilinha: true },
      { id: 'chamada', label: 'Chamada final', exemplo: 'Siga para mais dicas', padrao: 'Siga para mais dicas' },
    ],
    cenas(f) {
      const dicas = lines(f?.dicas).slice(0, 4);
      const lista = dicas.length ? dicas : ['Primeira dica importante', 'Segunda dica prática', 'Terceira dica para fechar'];
      return [
        { papel: 'gancho', duracao: 3, texto_tela: val(f, 'tema', 'Você sabia?'), narracao: `${val(f, 'tema', 'Você sabia?')}.` },
        ...lista.map((d, i) => ({ papel: 'beneficio', duracao: 3.2, texto_tela: `${i + 1}. ${d}`, narracao: `${i + 1}. ${d}.` })),
        { papel: 'cta', duracao: 3, texto_tela: val(f, 'chamada', 'Siga para mais dicas'), subtexto: val(f, 'negocio'), narracao: `${val(f, 'chamada', 'Siga para mais dicas')}.` },
      ];
    },
  },
  {
    id: 'antes-depois',
    nome: 'Antes e depois',
    descricao: 'Mostre a transformação. Use primeiro a foto do "antes" e depois a do "depois".',
    preset: 'reels', estilo: 'impacto',
    campos: [
      { id: 'negocio', label: 'Nome do negócio', exemplo: 'Oficina Brilho', obrigatorio: true },
      { id: 'servico', label: 'Serviço realizado', exemplo: 'Polimento completo', obrigatorio: true },
      { id: 'resultado', label: 'Resultado', exemplo: 'Como novo em 1 dia' },
      { id: 'chamada', label: 'Chamada final', exemplo: 'Peça seu orçamento', padrao: 'Peça seu orçamento' },
      { id: 'contato', label: 'WhatsApp / contato', exemplo: '(61) 99999-0000' },
    ],
    cenas(f) {
      return [
        { papel: 'gancho', duracao: 2.5, texto_tela: 'ANTES', narracao: 'Olha como estava antes.' },
        { papel: 'gancho', duracao: 2.5, texto_tela: 'DEPOIS', narracao: 'E agora, depois do nosso trabalho.' },
        { papel: 'produto', duracao: 3, texto_tela: val(f, 'servico', 'Transformação real'), narracao: `${val(f, 'servico', 'Transformação real')}, na ${val(f, 'negocio', 'nossa empresa')}.` },
        ...(val(f, 'resultado') ? [{ papel: 'oferta', duracao: 3, texto_tela: val(f, 'resultado'), narracao: `${val(f, 'resultado')}.` }] : []),
        { papel: 'cta', duracao: 3, texto_tela: val(f, 'chamada', 'Peça seu orçamento'), subtexto: val(f, 'contato'), narracao: `${val(f, 'chamada', 'Peça seu orçamento')}.` },
      ];
    },
  },
];

export function getTemplate(id) {
  return TEMPLATES.find((t) => t.id === id) || null;
}

// Versão pública (sem funções) para a interface.
export function publicTemplates() {
  return TEMPLATES.map(({ cenas, ...rest }) => rest);
}
