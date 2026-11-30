// Acrescenta os textos oficiais em português (pt-BR) às cartas de web/data, a partir do TCGdex.
//
// Uso:
//   git clone --depth 1 https://github.com/tcgdex/cards-database.git /tmp/tcgdex
//   npm i --no-save json5@2.2.3
//   node scripts/traduzir-cartas.cjs /tmp/tcgdex/data
//
// O que muda (dá para rodar de novo: os campos "pt" são refeitos do zero):
//   data/catalogo.json  sets[i][7] = nome da coleção em pt (ou "" se não houver)
//                       cards[i][9] = nome da carta em pt, só quando é diferente do inglês
//   data/sets/<id>.json cada carta ganha pt = { n, a: [[nome, texto]...], b: [[nome, texto]...], e, f }
//                       a = ataques (mesma ordem de "attacks"), b = habilidades (mesma ordem de "abilities"),
//                       e = efeito de Treinador/Energia, f = texto de ambientação da carta.
// Coleções antigas (1999-2010) e os ataques de Black & White não têm texto em pt no TCGdex: nesses casos o nome do
// golpe e as frases que já aparecem traduzidas em outras cartas são reaproveitados; o resto fica em inglês (pt = null).
const fs = require('fs'), path = require('path'), JSON5 = require('json5');
const ROOT = process.argv[2], WEB = path.join(__dirname, '..', 'web');
if (!ROOT) { console.error('Uso: node scripts/traduzir-cartas.cjs <pasta data do tcgdex/cards-database>'); process.exit(1); }

// Os arquivos do TCGdex são TypeScript com um objeto literal; JSON5 lê o objeto depois de trocar as referências.
function literal(file, marker) {
  const src = fs.readFileSync(file, 'utf8'), m = src.match(marker); if (!m) return null;
  let body = src.slice(m.index + m[0].length - 1); body = body.slice(0, body.lastIndexOf('export default')).trim();
  body = body.replace(/:\s*(Set|serie|set)\s*,/g, ': null,').replace(/:\s*undefined\b/g, ': null').replace(/;\s*$/, '');
  try { return JSON5.parse(body); } catch { return null; }
}
const T = [];
for (const serie of fs.readdirSync(ROOT)) {
  const sp = path.join(ROOT, serie); if (!fs.statSync(sp).isDirectory()) continue;
  for (const setDir of fs.readdirSync(sp)) {
    const p = path.join(sp, setDir); if (!fs.statSync(p).isDirectory()) continue;
    const st = literal(p + '.ts', /const \w+: Set = \{/); if (!st) continue;
    const cards = {};
    for (const f of fs.readdirSync(p)) if (f.endsWith('.ts')) { const c = literal(path.join(p, f), /const \w+: Card = \{/); if (c) cards[f.slice(0, -3)] = c; }
    T.push({ id: st.id, name: st.name || {}, abbr: st.abbreviations || {}, date: st.releaseDate, cards });
  }
}

// Dicionários a partir das cartas que têm os dois idiomas: o mesmo golpe ou a mesma frase traduzidos oficialmente
// em outra carta servem para as cartas sem texto em pt. Números viram marcadores ("Flip 3 coins" = "Jogue 3 moedas").
const ws = s => String(s || '').replace(/\s+/g, ' ').trim();
const frases = (s, re) => ws(s).split(re).map(x => x.trim()).filter(Boolean);
const EN_SPLIT = /(?<=[.!?])\s+(?=[A-Z(])/, PT_SPLIT = /(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÂÊÔÀÇ(])/;
const molde = s => { const nums = []; const k = s.replace(/\d+/g, m => { nums.push(m); return '#'; }); return { k, nums }; };
const mais = m => [...m.entries()].map(([k, c]) => [k, [...c.entries()].sort((a, b) => b[1] - a[1])[0][0]]);
const conta = (m, k, v) => { if (!m.has(k)) m.set(k, new Map()); const c = m.get(k); c.set(v, (c.get(v) || 0) + 1); };
const NOMES = new Map(), FRASES = new Map(), CARTAS = new Map();
for (const st of T) for (const c of Object.values(st.cards)) {
  if (c.name && c.name.en && typeof c.name.pt === 'string' && c.name.pt.trim()) conta(CARTAS, c.name.en.toLowerCase(), c.name.pt.trim());
  for (const a of [...(c.attacks || []), ...(c.abilities || []), { effect: c.effect }]) {
    if (a.name && a.name.en && typeof a.name.pt === 'string' && a.name.pt.trim()) conta(NOMES, a.name.en.toLowerCase(), a.name.pt.trim());
    const e = a.effect || {}; if (!e.en || typeof e.pt !== 'string') continue;
    const A = frases(e.en, EN_SPLIT), B = frases(e.pt, PT_SPLIT); if (A.length !== B.length) continue;
    A.forEach((x, k) => { const a1 = molde(x), b1 = molde(B[k]); if (a1.nums.join() === b1.nums.join()) conta(FRASES, a1.k, b1.k); });
  }
}
const nomeDict = new Map(mais(NOMES)), fraseDict = new Map(mais(FRASES)), cartaDict = new Map(mais(CARTAS));
function traduzTexto(en) {
  if (!en) return '';
  const out = [];
  for (const x of frases(en, EN_SPLIT)) { const { k, nums } = molde(x), t = fraseDict.get(k); if (!t) return null; let j = 0; out.push(t.replace(/#/g, () => nums[j++])); }
  return out.join(' ');
}
let reuso = 0;
const nz = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
const days = (a, b) => Math.abs(new Date(a.replaceAll('/', '-')) - new Date(b)) / 864e5;
const pt = o => (o && typeof o.pt === 'string' && o.pt.trim()) ? o.pt.trim() : null;
const catFile = path.join(WEB, 'data', 'catalogo.json'), cat = JSON.parse(fs.readFileSync(catFile, 'utf8'));
let cartas = 0, comPt = 0;
const bySet = new Map(); cat.cards.forEach((c, i) => { if (!bySet.has(c[3])) bySet.set(c[3], []); bySet.get(c[3]).push(i); });
cat.sets.forEach((s, si) => {
  const [id, name, , , , date, code] = s;
  let cands = T.filter(t => nz(t.name.en) === nz(name)).sort((a, b) => days(date, a.date || '2000-01-01') - days(date, b.date || '2000-01-01'));
  if (!cands.length) cands = T.filter(t => t.date && days(date, t.date) < 20 && code && nz(t.abbr.official) === nz(code));
  if (!cands.length) cands = T.filter(t => nz(t.id) === nz(id));
  const t = cands[0];
  s.length = 7; s[7] = (t && pt(t.name)) || '';
  const detFile = path.join(WEB, 'data', 'sets', `${id}.json`), det = JSON.parse(fs.readFileSync(detFile, 'utf8'));
  for (const i of bySet.get(si) || []) {
    const c = cat.cards[i]; c.length = 9; cartas++;
    const d = det[c[0]]; if (!d) continue; delete d.pt;
    const key = t && Object.keys(t.cards).find(k => nz(k).replace(/^0+/, '') === nz(c[2]).replace(/^0+/, ''));
    const tc = key && t.cards[key];
    if (!tc || !pt(tc.name)) { reaproveita(c, d); continue; }
    comPt++;
    const o = {};
    if (nz(pt(tc.name)) !== nz(c[1])) { o.n = pt(tc.name); c[9] = o.n; }
    // ataques e habilidades: pelo nome em inglês; se não bater, pela posição quando as listas têm o mesmo tamanho
    const pair = (mine, theirs) => (mine || []).map((a, k) => {
      const x = (theirs || []).find(y => y.name && nz(y.name.en) === nz(a.name)) || ((theirs || []).length === mine.length ? theirs[k] : null);
      return x && pt(x.name) ? [pt(x.name), pt(x.effect) || ''] : null;
    });
    if (d.attacks) { const a = pair(d.attacks, tc.attacks); if (a.some(Boolean)) o.a = a; }
    if (d.abilities) { const b = pair(d.abilities, tc.abilities); if (b.some(Boolean)) o.b = b; }
    if (pt(tc.effect)) o.e = pt(tc.effect);
    if (pt(tc.description)) o.f = pt(tc.description);
    d.pt = o;
    completa(d);
  }
  fs.writeFileSync(detFile, JSON.stringify(det));
});
// Ataques/habilidades sem tradução na própria carta: usa o mesmo golpe (e as mesmas frases) de outra carta.
// Texto só entra quando TODAS as frases têm tradução; senão fica null e o app mostra o original em inglês.
function completa(d) {
  for (const [lista, k] of [[d.attacks, 'a'], [d.abilities, 'b']]) {
    if (!lista) continue;
    const arr = d.pt[k] || lista.map(() => null);
    lista.forEach((a, i) => { if (arr[i]) return; const n = nomeDict.get(String(a.name).toLowerCase()), tx = traduzTexto(a.text); if (!n && !tx) return; arr[i] = [n || null, a.text ? tx : '']; reuso++; });
    if (arr.some(Boolean)) d.pt[k] = arr;
  }
}
function reaproveita(c, d) {
  d.pt = {};
  if (c[4] !== 'P') { const n = cartaDict.get(String(c[1]).toLowerCase()); if (n && nz(n) !== nz(c[1])) { d.pt.n = n; c[9] = n; } }
  if (c[4] !== 'P' && d.rules) { const e = d.rules.map(traduzTexto); if (e.every(x => x != null)) d.pt.e = e.join('\n'); }
  completa(d);
  if (!Object.keys(d.pt).length) delete d.pt;
}
fs.writeFileSync(catFile, JSON.stringify(cat));
console.log(`${comPt} de ${cartas} cartas com texto oficial em português; ${reuso} ataques/habilidades traduzidos por reaproveitamento.`);
