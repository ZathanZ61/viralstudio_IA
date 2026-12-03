// Central de tendências: calendário comercial brasileiro (calculado, funciona offline)
// + "em alta agora" via feed público de tendências do Google (precisa de internet).

// ---------------------------------------------------------------------------
// Datas móveis
// ---------------------------------------------------------------------------

export function easterSunday(year) {
  // Algoritmo de Meeus/Jones/Butcher (calendário gregoriano)
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const ymd = (d) => d.toISOString().slice(0, 10);

// n-ésimo dia da semana (0=domingo) de um mês (month: 1–12)
export function nthWeekday(year, month, weekday, n) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const shift = (weekday - first.getUTCDay() + 7) % 7;
  return new Date(Date.UTC(year, month - 1, 1 + shift + (n - 1) * 7));
}

const fixed = (year, m, d) => new Date(Date.UTC(year, m - 1, d));

export function eventsForYear(year) {
  const easter = easterSunday(year);
  const blackFriday = nthWeekday(year, 11, 5, 4);
  return [
    { nome: 'Ano Novo', date: fixed(year, 1, 1), categoria: 'comemorativa', ideia: 'Metas, novidades e promoções de início de ano: "ano novo, hábito novo".' },
    { nome: 'Carnaval', date: addDays(easter, -47), categoria: 'comemorativa', ideia: 'Fantasias, acessórios, bebidas geladas e horários especiais de funcionamento.' },
    { nome: 'Dia Internacional da Mulher', date: fixed(year, 3, 8), categoria: 'comemorativa', ideia: 'Homenagem sincera + oferta especial. Evite clichês; mostre histórias reais de clientes.' },
    { nome: 'Dia do Consumidor', date: fixed(year, 3, 15), categoria: 'varejo', ideia: 'Data forte de promoções online e em loja: ofertas relâmpago com prazo.' },
    { nome: 'Páscoa', date: easter, categoria: 'comemorativa', ideia: 'Ovos, kits e presentes; mostre o preparo ou o "abrir a caixa".' },
    { nome: 'Dia do Trabalhador', date: fixed(year, 5, 1), categoria: 'comemorativa', ideia: 'Conteúdo de bastidores da equipe e ofertas para quem trabalha.' },
    { nome: 'Dia das Mães', date: nthWeekday(year, 5, 0, 2), categoria: 'varejo', ideia: 'Uma das maiores datas do varejo: kits presente, depoimentos e prazo final de entrega.' },
    { nome: 'Dia dos Namorados', date: fixed(year, 6, 12), categoria: 'varejo', ideia: 'Presentes, jantares e experiências a dois; combos e frete rápido.' },
    { nome: 'São João / Festas Juninas', date: fixed(year, 6, 24), categoria: 'comemorativa', ideia: 'Comidas típicas, decoração e eventos; forte em várias regiões do Brasil.' },
    { nome: 'Dia dos Pais', date: nthWeekday(year, 8, 0, 2), categoria: 'varejo', ideia: 'Presentes práticos, churrasco e experiências; mostre o produto sendo usado.' },
    { nome: 'Dia do Cliente', date: fixed(year, 9, 15), categoria: 'varejo', ideia: 'Agradeça com benefício exclusivo e mostre depoimentos de clientes.' },
    { nome: 'Dia das Crianças', date: fixed(year, 10, 12), categoria: 'varejo', ideia: 'Brinquedos, lanches e passeios; vídeos curtos e coloridos funcionam bem.' },
    { nome: 'Dia dos Professores', date: fixed(year, 10, 15), categoria: 'comemorativa', ideia: 'Homenagem e descontos para educadores.' },
    { nome: 'Halloween', date: fixed(year, 10, 31), categoria: 'comemorativa', ideia: 'Decoração, fantasias e doces para festas temáticas.' },
    { nome: 'Black Friday', date: blackFriday, categoria: 'varejo', ideia: 'Contagem regressiva, ofertas por tempo limitado e estoque restrito. Comece a aquecer a base antes.' },
    { nome: 'Cyber Monday', date: addDays(blackFriday, 3), categoria: 'varejo', ideia: 'Segunda chance para quem perdeu a Black Friday; foco em online e frete.' },
    { nome: 'Natal', date: fixed(year, 12, 25), categoria: 'varejo', ideia: 'Kits presente, ceias e decoração; mostre prazo final de entrega e embalagem para presente.' },
    { nome: 'Réveillon', date: fixed(year, 12, 31), categoria: 'comemorativa', ideia: 'Looks, bebidas, festas e retrospectiva do ano da sua marca.' },
  ];
}

export function commercialCalendar(from = new Date(), days = 120) {
  const start = new Date(Date.UTC(from.getFullYear(), from.getMonth(), from.getDate()));
  const end = addDays(start, days);
  const out = [];
  for (const y of [start.getUTCFullYear(), start.getUTCFullYear() + 1]) {
    for (const ev of eventsForYear(y)) {
      if (ev.date >= start && ev.date <= end) {
        out.push({
          id: `${ev.nome.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${y}`,
          nome: ev.nome,
          data: ymd(ev.date),
          diasAte: Math.round((ev.date - start) / 86400000),
          categoria: ev.categoria,
          ideia: ev.ideia,
        });
      }
    }
  }
  return out.sort((a, b) => a.data.localeCompare(b.data));
}

// ---------------------------------------------------------------------------
// Tendências ao vivo (Google Trends RSS)
// ---------------------------------------------------------------------------

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" };
function decode(s) {
  return String(s ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(amp|lt|gt|quot|apos|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .trim();
}
function tag(block, name) {
  const m = new RegExp(`<(?:[a-z]+:)?${name}[^>]*>([\\s\\S]*?)</(?:[a-z]+:)?${name}>`, 'i').exec(block);
  return m ? decode(m[1]) : '';
}

export function parseTrendsRss(xml) {
  const items = [];
  const re = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = re.exec(String(xml)))) {
    const block = m[1];
    const titulo = tag(block, 'title');
    if (!titulo) continue;
    const noticias = [];
    const nre = /<(?:[a-z]+:)?news_item>([\s\S]*?)<\/(?:[a-z]+:)?news_item>/gi;
    let n;
    while ((n = nre.exec(block))) {
      noticias.push({ titulo: tag(n[1], 'news_item_title'), fonte: tag(n[1], 'news_item_source'), url: tag(n[1], 'news_item_url') });
    }
    items.push({ titulo, trafego: tag(block, 'approx_traffic'), publicadoEm: tag(block, 'pubDate'), noticias: noticias.slice(0, 2) });
  }
  return items;
}

const TRENDS_URLS = (geo) => [
  `https://trends.google.com/trending/rss?geo=${geo}`,
  `https://trends.google.com/trends/trendingsearches/daily/rss?geo=${geo}`,
];

export function createTrends({ fetchImpl = globalThis.fetch, ttlMs = 30 * 60 * 1000 } = {}) {
  let cache = null;
  return {
    async live({ geo = 'BR', force = false } = {}) {
      if (!force && cache && Date.now() - cache.at < ttlMs) return { ...cache.value, fromCache: true };
      let lastErr = null;
      for (const url of TRENDS_URLS(geo)) {
        try {
          const res = await fetchImpl(url, { signal: AbortSignal.timeout(12000), headers: { 'user-agent': 'ViralStudioAI/1.0 (+local app)' } });
          if (!res.ok) { lastErr = `HTTP ${res.status}`; continue; }
          const items = parseTrendsRss(await res.text());
          if (!items.length) { lastErr = 'feed sem itens'; continue; }
          const value = { ok: true, fonte: 'Google Trends (feed público)', geo, atualizadoEm: new Date().toISOString(), itens: items.slice(0, 25) };
          cache = { at: Date.now(), value };
          return value;
        } catch (e) {
          lastErr = e?.name === 'TimeoutError' ? 'tempo esgotado' : (e?.cause?.code || e?.message || 'erro de rede');
        }
      }
      if (cache) return { ...cache.value, fromCache: true, stale: true, aviso: `Não consegui atualizar (${lastErr}); mostrando a última leitura.` };
      return { ok: false, geo, itens: [], erro: `Não foi possível ler as tendências ao vivo agora (${lastErr}). Verifique a internet; o calendário comercial continua disponível.` };
    },
  };
}
