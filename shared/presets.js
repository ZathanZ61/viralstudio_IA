// Formatos de exportação, filtros e transições — compartilhado entre navegador e servidor.

export const PRESETS = {
  reels: {
    id: 'reels', label: 'Instagram Reels', short: 'Reels', w: 1080, h: 1920, fps: 30, crf: 23,
    aspect: '9:16', warnSeconds: 90, tip: 'Vertical 9:16. Mantenha texto longe da borda inferior.',
  },
  tiktok: {
    id: 'tiktok', label: 'TikTok', short: 'TikTok', w: 1080, h: 1920, fps: 30, crf: 23,
    aspect: '9:16', warnSeconds: 60, tip: 'Vertical 9:16. Os primeiros 2 segundos decidem se a pessoa continua assistindo.',
  },
  shorts: {
    id: 'shorts', label: 'YouTube Shorts', short: 'Shorts', w: 1080, h: 1920, fps: 30, crf: 23,
    aspect: '9:16', warnSeconds: 60, tip: 'Vertical 9:16, curto e direto.',
  },
  facebook: {
    id: 'facebook', label: 'Facebook (feed 4:5)', short: 'Facebook', w: 1080, h: 1350, fps: 30, crf: 23,
    aspect: '4:5', warnSeconds: 90, tip: 'Formato 4:5 ocupa mais espaço no feed do celular.',
  },
  whatsapp: {
    id: 'whatsapp', label: 'WhatsApp (leve)', short: 'WhatsApp', w: 720, h: 1280, fps: 30, crf: 27,
    aspect: '9:16', warnSeconds: 60, maxMB: 15, tip: 'Arquivo comprimido para ficar abaixo de ~16 MB.',
  },
  youtube: {
    id: 'youtube', label: 'YouTube / Site (16:9)', short: 'YouTube', w: 1920, h: 1080, fps: 30, crf: 22,
    aspect: '16:9', warnSeconds: 600, tip: 'Horizontal 16:9, para YouTube e sites.',
  },
};

export const PRESET_LIST = Object.values(PRESETS);
export const DEFAULT_PRESET = 'reels';

// Filtros de cor: `ff` é o trecho de filtro do FFmpeg, `css` é a aproximação usada na pré-visualização.
export const FILTERS = {
  none:   { id: 'none',   label: 'Original',  ff: '', css: '' },
  vivid:  { id: 'vivid',  label: 'Vibrante',  ff: 'eq=saturation=1.35:contrast=1.08', css: 'saturate(1.35) contrast(1.08)' },
  bright: { id: 'bright', label: 'Luminoso',  ff: 'eq=brightness=0.06:contrast=1.05:saturation=1.1', css: 'brightness(1.1) contrast(1.05) saturate(1.1)' },
  warm:   { id: 'warm',   label: 'Quente',    ff: 'colorchannelmixer=rr=1.08:gg=1.0:bb=0.88', css: 'sepia(0.22) saturate(1.2)' },
  cool:   { id: 'cool',   label: 'Frio',      ff: 'colorchannelmixer=rr=0.9:gg=1.0:bb=1.12', css: 'hue-rotate(8deg) saturate(1.1) brightness(1.02)' },
  bw:     { id: 'bw',     label: 'Preto e branco', ff: 'hue=s=0', css: 'grayscale(1)' },
  sepia:  { id: 'sepia',  label: 'Retrô',     ff: 'colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131:0', css: 'sepia(1)' },
};
export const FILTER_LIST = Object.values(FILTERS);

// Transições (nomes de `xfade` do FFmpeg).
export const TRANSITIONS = {
  none:       { id: 'none',       label: 'Corte seco' },
  fade:       { id: 'fade',       label: 'Dissolver' },
  fadeblack:  { id: 'fadeblack',  label: 'Fade no preto' },
  slideleft:  { id: 'slideleft',  label: 'Deslizar ←' },
  slideright: { id: 'slideright', label: 'Deslizar →' },
  wipeleft:   { id: 'wipeleft',   label: 'Cortina' },
  zoomin:     { id: 'zoomin',     label: 'Zoom' },
};
export const TRANSITION_LIST = Object.values(TRANSITIONS);

// Posição vertical (fração da altura onde fica o CENTRO do bloco de texto).
// "bottom" fica acima da faixa inferior onde Reels/TikTok colocam botões e legenda.
export const TEXT_POSITIONS = {
  top:    { id: 'top',    label: 'Topo',   y: 0.16 },
  center: { id: 'center', label: 'Centro', y: 0.5 },
  bottom: { id: 'bottom', label: 'Baixo',  y: 0.70 },
};

export const TEXT_COLORS = ['#ffffff', '#ffd23f', '#ff4d6d', '#ff8a3d', '#3ee0c0', '#7c5cff', '#111111'];
