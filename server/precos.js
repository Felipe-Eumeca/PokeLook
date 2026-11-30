// PokeLook — preço médio de referência das cartas, em reais.
//
// A Liga Pokémon não tem API pública, então o valor vem dos dados de mercado que a pokemontcg.io
// publica para cada carta (mesmos ids da nossa base):
//   1º TCGplayer (EUA, dólar): "market" = média das vendas recentes; menor e maior anúncio.
//   2º Cardmarket (Europa, euro): média de 30 dias (ou tendência), se o TCGplayer não tiver a carta.
// O valor é convertido para real pela cotação do dia (Frankfurter, taxa de referência do BCE; AwesomeAPI como reserva).
// É uma referência internacional: o preço de venda no Brasil pode ser diferente.

const H = 3600_000;
const TTL_PRECO = 12 * H, TTL_SEM_PRECO = 6 * H, TTL_CAMBIO = 6 * H;
const MAX_CACHE = 20_000, LOTE = 40;
const PRAZO_MS = 11_000; // a função da Vercel tem 15 s
// Cotação de reserva (só se as duas fontes de câmbio falharem); a resposta avisa quando ela é usada.
const CAMBIO_RESERVA = { USD: 5.4, EUR: 6.2 };
// Ordem das versões do TCGplayer: a comum primeiro; reverse holo só se for a única.
const VARIANTES = ['normal', 'holofoil', 'unlimitedHolofoil', 'unlimited', '1stEditionHolofoil', '1stEditionNormal', '1stEdition', 'reverseHolofoil'];
export const ID_VALIDO = /^[a-z0-9][a-z0-9.-]{0,39}$/i;

const num = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const dataISO = s => (typeof s === 'string' && /^\d{4}\/\d{2}\/\d{2}$/.test(s) ? s.replaceAll('/', '-') : null);

// Escolhe o preço de uma carta (objeto da pokemontcg.io) na moeda de origem.
export function escolherPreco(carta) {
  const tp = carta?.tcgplayer?.prices;
  if (tp && typeof tp === 'object') {
    const nomes = [...VARIANTES, ...Object.keys(tp).filter(k => !VARIANTES.includes(k))];
    for (const v of nomes) {
      const p = tp[v]; if (!p) continue;
      const medio = num(p.market) ?? num(p.mid);
      if (medio) return { fonte: 'tcgplayer', moeda: 'USD', variante: v, medio, menor: num(p.low), maior: num(p.high), em: dataISO(carta.tcgplayer.updatedAt) };
    }
  }
  const cm = carta?.cardmarket?.prices;
  if (cm && typeof cm === 'object') {
    const medio = num(cm.avg30) ?? num(cm.trendPrice) ?? num(cm.averageSellPrice) ?? num(cm.avg7);
    if (medio) return { fonte: 'cardmarket', moeda: 'EUR', variante: null, medio, menor: num(cm.lowPrice), maior: null, em: dataISO(carta.cardmarket.updatedAt) };
  }
  return null;
}

const r2 = v => (v == null ? null : Math.round(v * 100) / 100);
export function emReais(p, cambio) {
  if (!p) return null;
  const k = cambio[p.moeda]; if (!k) return null;
  return { medio: r2(p.medio * k), menor: r2(p.menor && p.menor * k), maior: r2(p.maior && p.maior * k),
    original: { moeda: p.moeda, medio: p.medio }, fonte: p.fonte, variante: p.variante, em: p.em };
}

export function criarPrecos({ fetch: f = globalThis.fetch, apiKey = '' } = {}) {
  const cache = new Map(); // id -> { t, p (preço na moeda de origem) | null }
  let cambio = null, cambioPromessa = null;

  async function json(url, headers = {}, ms = 9_000) {
    const r = await f(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(ms) });
    if (!r.ok) { const e = new Error(`${new URL(url).hostname} ${r.status}`); e.status = r.status; throw e; }
    return r.json();
  }

  async function buscarCambio() {
    try {
      const j = await json('https://api.frankfurter.app/latest?from=BRL&to=USD,EUR');
      const USD = 1 / +j?.rates?.USD, EUR = 1 / +j?.rates?.EUR;
      if (USD > 0 && EUR > 0 && Number.isFinite(USD) && Number.isFinite(EUR)) return { USD: Math.round(USD * 1e4) / 1e4, EUR: Math.round(EUR * 1e4) / 1e4, fonte: 'Frankfurter (BCE)', em: j.date || null };
    } catch (e) { console.warn('[precos] câmbio Frankfurter:', e.message); }
    try {
      const j = await json('https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL');
      const USD = +j?.USDBRL?.bid, EUR = +j?.EURBRL?.bid;
      if (USD > 0 && EUR > 0) return { USD, EUR, fonte: 'AwesomeAPI', em: new Date().toISOString().slice(0, 10) };
    } catch (e) { console.warn('[precos] câmbio AwesomeAPI:', e.message); }
    return null;
  }

  async function obterCambio() {
    if (cambio && Date.now() - cambio.t < TTL_CAMBIO) return cambio.v;
    cambioPromessa ||= buscarCambio().finally(() => { cambioPromessa = null; });
    const v = await cambioPromessa;
    if (v) { cambio = { t: Date.now(), v }; return v; }
    if (cambio) return cambio.v; // a última cotação boa, mesmo vencida
    return { ...CAMBIO_RESERVA, fonte: 'reserva', em: null };
  }

  const guardar = (id, carta) => {
    cache.set(id, { t: Date.now(), p: escolherPreco(carta) });
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  };
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const cab = () => (apiKey ? { 'X-Api-Key': apiKey } : {});

  // 1º tenta a busca em lote; se a busca da pokemontcg.io falhar (ela às vezes responde 500/502 enquanto
  // a consulta carta a carta funciona), busca uma por uma, 6 por vez, com uma segunda tentativa, até o prazo. Devolve os ids que ficaram sem resposta.
  async function buscarLote(ids, prazo) {
    try {
      const q = ids.map(id => `id:"${id}"`).join(' OR ');
      const j = await json(`https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(q)}&select=id,tcgplayer,cardmarket&pageSize=${LOTE}`, cab(), 6_000);
      const achadas = new Map((j?.data || []).map(c => [c.id, c]));
      for (const id of ids) guardar(id, achadas.get(id));
      return [];
    } catch (e) { console.warn('[precos] busca em lote:', e.message); }
    const fila = [...ids], faltaram = [], tentou = new Set();
    const trabalhador = async () => {
      for (let id; (id = fila.shift()) !== undefined;) {
        const resta = prazo - Date.now();
        if (resta < 1_500) { faltaram.push(id); continue; }
        try { guardar(id, (await json(`https://api.pokemontcg.io/v2/cards/${encodeURIComponent(id)}`, cab(), Math.min(5_000, resta)))?.data); }
        catch (e) {
          if (e.status === 404) guardar(id, null);
          else if (!tentou.has(id) && (!e.status || e.status >= 500 || e.status === 429)) { tentou.add(id); fila.push(id); await espera(300); } // uma segunda tentativa no fim da fila
          else { faltaram.push(id); console.warn('[precos] carta', id, e.message); }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, ids.length) }, trabalhador));
    return faltaram;
  }

  const valido = e => e && Date.now() - e.t < (e.p ? TTL_PRECO : TTL_SEM_PRECO);

  // Devolve { cambio, cartas: { id: preço em reais | null }, faltaram: [ids que a fonte não respondeu] }
  async function precos(ids) {
    const unicos = [...new Set(ids)].filter(id => ID_VALIDO.test(id));
    const buscar = unicos.filter(id => !valido(cache.get(id)));
    const lotes = []; for (let i = 0; i < buscar.length; i += LOTE) lotes.push(buscar.slice(i, i + LOTE));
    const prazo = Date.now() + PRAZO_MS;
    const [cb, ...res] = await Promise.all([obterCambio(), ...lotes.map(l => buscarLote(l, prazo))]);
    const faltaram = res.flat();
    const cartas = {};
    for (const id of unicos) { const e = cache.get(id); if (e) cartas[id] = emReais(e.p, cb); }
    return { cambio: { USD: cb.USD, EUR: cb.EUR, fonte: cb.fonte, em: cb.em }, cartas, faltaram };
  }

  return { precos, obterCambio, _cache: cache };
}
