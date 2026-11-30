import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarPrecos, escolherPreco } from './precos.js';

const CARTAS = {
  'base1-4': { id: 'base1-4', tcgplayer: { updatedAt: '2026/10/15', prices: { holofoil: { low: 499.99, mid: 587.98, high: 3499.1, market: 954.65, directLow: null } } },
    cardmarket: { updatedAt: '2026/07/01', prices: { avg30: 2427.79, lowPrice: 799 } } },
  'sv1-1': { id: 'sv1-1', tcgplayer: { updatedAt: '2026/10/15', prices: { reverseHolofoil: { market: 0.4 }, normal: { low: 0.05, mid: 0.2, high: 3, market: 0.12 } } } },
  'xy1-1': { id: 'xy1-1', cardmarket: { updatedAt: '2026/07/01', prices: { avg30: 0, trendPrice: 0.5, lowPrice: 0.02 } } },
  'sm1-1': { id: 'sm1-1' },
};

function falsoFetch({ cambioFalha = false, cartasFalha = false, buscaFalha = false, instavel = new Set() } = {}) {
  const chamadas = [];
  const f = async url => {
    chamadas.push(url);
    const ok = body => ({ ok: true, status: 200, json: async () => body });
    if (url.includes('awesomeapi')) return cambioFalha ? { ok: false, status: 429 } : ok({ USDBRL: { bid: '5.00' }, EURBRL: { bid: '6.00' } });
    if (url.includes('frankfurter')) return cambioFalha ? { ok: false, status: 500 } : ok({ date: '2026-11-30', rates: { USD: 0.2, EUR: 1 / 6 } });
    if (url.includes('pokemontcg')) {
      if (cartasFalha) return { ok: false, status: 504 };
      const um = new URL(url).pathname.match(/^\/v2\/cards\/(.+)$/);
      if (um && instavel.delete(decodeURIComponent(um[1]))) return { ok: false, status: 502 };
      if (um) { const c = CARTAS[decodeURIComponent(um[1])]; return c ? ok({ data: c }) : { ok: false, status: 404 }; }
      if (buscaFalha) return { ok: false, status: 500 };
      const q = decodeURIComponent(new URL(url).searchParams.get('q'));
      const ids = [...q.matchAll(/id:"([^"]+)"/g)].map(m => m[1]);
      return ok({ data: ids.map(id => CARTAS[id]).filter(Boolean) });
    }
    throw new Error('url inesperada ' + url);
  };
  return { f, chamadas };
}

test('escolhe a versão comum antes do reverse holo e usa o preço de mercado', () => {
  const p = escolherPreco(CARTAS['sv1-1']);
  assert.equal(p.variante, 'normal'); assert.equal(p.medio, 0.12); assert.equal(p.moeda, 'USD');
});
test('usa o Cardmarket quando o TCGplayer não tem a carta', () => {
  const p = escolherPreco(CARTAS['xy1-1']);
  assert.equal(p.fonte, 'cardmarket'); assert.equal(p.medio, 0.5, 'média 30 dias zerada cai para a tendência'); assert.equal(p.moeda, 'EUR');
});
test('carta sem dados de mercado fica sem preço', () => { assert.equal(escolherPreco(CARTAS['sm1-1']), null); assert.equal(escolherPreco(undefined), null); });

test('converte para reais e guarda em cache', async () => {
  const { f, chamadas } = falsoFetch();
  const m = criarPrecos({ fetch: f });
  const r = await m.precos(['base1-4', 'sv1-1', 'xy1-1', 'sm1-1', 'nao-existe']);
  assert.deepEqual(r.cartas['base1-4'], { medio: 4773.25, menor: 2499.95, maior: 17495.5, original: { moeda: 'USD', medio: 954.65 }, fonte: 'tcgplayer', variante: 'holofoil', em: '2026-10-15' });
  assert.equal(r.cartas['xy1-1'].medio, 3); // 0,50 € × 6
  assert.equal(r.cartas['sm1-1'], null); assert.equal(r.cartas['nao-existe'], null);
  assert.equal(r.cambio.fonte, 'Frankfurter (BCE)'); assert.deepEqual(r.faltaram, []);
  const n = chamadas.length;
  await m.precos(['sv1-1', 'base1-4']);
  assert.equal(chamadas.length, n, 'segunda consulta sai do cache');
});

test('quando a fonte de preços cai, avisa quais cartas faltaram', async () => {
  const m = criarPrecos({ fetch: falsoFetch({ cartasFalha: true, cambioFalha: true }).f });
  const r = await m.precos(['base1-4']);
  assert.deepEqual(r.faltaram, ['base1-4']); assert.equal(r.cartas['base1-4'], undefined); assert.equal(r.cambio.fonte, 'reserva');
});

test('divide pedidos grandes em lotes', async () => {
  const { f, chamadas } = falsoFetch();
  const ids = Array.from({ length: 90 }, (_, i) => `sv1-${i + 1}`);
  await criarPrecos({ fetch: f }).precos(ids);
  assert.equal(chamadas.filter(u => u.includes('pokemontcg')).length, 3);
});

test('se a busca em lote falha, busca carta por carta', async () => {
  const { f, chamadas } = falsoFetch({ buscaFalha: true });
  const r = await criarPrecos({ fetch: f }).precos(['base1-4', 'sv1-1', 'nao-existe']);
  assert.equal(r.cartas['base1-4'].medio, 4773.25); assert.equal(r.cartas['sv1-1'].variante, 'normal');
  assert.equal(r.cartas['nao-existe'], null, '404 vira carta sem preço'); assert.deepEqual(r.faltaram, []);
  assert.equal(chamadas.filter(u => /\/v2\/cards\//.test(u)).length, 3);
});

test('carta que falha uma vez é tentada de novo', async () => {
  const { f } = falsoFetch({ buscaFalha: true, instavel: new Set(['base1-4']) });
  const r = await criarPrecos({ fetch: f }).precos(['base1-4', 'sv1-1']);
  assert.equal(r.cartas['base1-4'].medio, 4773.25); assert.deepEqual(r.faltaram, []);
});
