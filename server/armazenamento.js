// Armazenamento dos dados de cada usuário.
// - Produção: banco Parse do Back4app (classe "Usuario"), acessado pela REST API com a Master Key.
// - Sem chaves configuradas: memória (só para testes locais; perde tudo ao reiniciar).
//
// Perfil público (opcional): além dos dados do usuário, cada objeto tem três campos de índice no topo,
// calculados aqui a cada gravação, para a busca não precisar ler a coleção inteira de cada um:
//   usuario (nome de treinador, minúsculo, único), publico (true só se a pessoa ativou) e resumo (capa do binder).

// Resumo mostrado na lista de busca: nome e cor da capa e quantas cartas há no binder.
export function resumir(colecao) {
  const b = colecao?.binder;
  return { binder: b?.name || '', cor: b?.color || '#d8453a', cartas: Array.isArray(b?.slots) ? b.slots.filter(v => v != null).length : 0 };
}
const indice = d => ({ usuario: d.perfil?.usuario || null, publico: !!(d.perfil?.usuario && d.perfil?.publico), resumo: resumir(d.colecao) });
const casa = (u, q) => !q || u.includes(q);
// Quem começa com o termo vem antes de quem só contém o termo; depois, ordem alfabética.
const ordenar = q => (a, b) => (q ? (b.usuario.startsWith(q) - a.usuario.startsWith(q)) : 0) || a.usuario.localeCompare(b.usuario);

export function criarArmazenamento(env) {
  const { PARSE_APP_ID, PARSE_MASTER_KEY, PARSE_SERVER_URL = 'https://parseapi.back4app.com' } = env;
  if (PARSE_APP_ID && PARSE_MASTER_KEY) return parse(PARSE_SERVER_URL.replace(/\/$/, ''), PARSE_APP_ID, PARSE_MASTER_KEY);
  console.warn('[aviso] PARSE_APP_ID/PARSE_MASTER_KEY ausentes: dados ficam só na memória.');
  return memoria();
}

function memoria() {
  const m = new Map();
  return {
    tipo: 'memoria',
    async testar() { return true; },
    async obter(uid) { return m.has(uid) ? structuredClone(m.get(uid)) : null; },
    async salvar(uid, dados) { m.set(uid, structuredClone(dados)); },
    async excluir(uid) { m.delete(uid); },
    async uidDoUsuario(usuario) { for (const [uid, d] of m) if (d.perfil?.usuario === usuario) return uid; return null; },
    async buscarPublicos(q, limite) {
      return [...m.values()].map(indice).filter(i => i.publico && casa(i.usuario, q))
        .sort(ordenar(q)).slice(0, limite).map(({ usuario, resumo }) => ({ usuario, ...resumo }));
    },
  };
}

function parse(base, appId, masterKey) {
  const CLASSE = 'Usuario';
  const ids = new Map(); // uid -> objectId
  const cab = { 'X-Parse-Application-Id': appId, 'X-Parse-Master-Key': masterKey, 'Content-Type': 'application/json' };
  async function req(metodo, caminho, corpo) {
    const r = await fetch(base + caminho, { method: metodo, headers: cab, body: corpo ? JSON.stringify(corpo) : undefined, signal: AbortSignal.timeout(10_000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Parse ${metodo} ${caminho.split('?')[0]}: ${r.status} ${j.error || ''}`);
    return j;
  }
  async function buscar(uid) {
    const q = encodeURIComponent(JSON.stringify({ uid }));
    const j = await req('GET', `/classes/${CLASSE}?where=${q}&limit=1`);
    const o = j.results?.[0] || null;
    if (o) ids.set(uid, o.objectId); else ids.delete(uid);
    return o;
  }
  const paraDados = o => o && {
    criadoEm: o.criadoEm, consentimento: o.consentimento ?? null,
    colecao: o.colecao ?? null, colecaoAtualizadaEm: o.colecaoAtualizadaEm ?? null, perfil: o.perfil ?? null,
  };
  return {
    tipo: 'parse',
    async testar() { await req('GET', `/classes/${CLASSE}?limit=0&count=1`); return true; },
    async obter(uid) { return paraDados(await buscar(uid)); },
    async salvar(uid, dados) {
      const corpo = { uid, criadoEm: dados.criadoEm, consentimento: dados.consentimento, colecao: dados.colecao, colecaoAtualizadaEm: dados.colecaoAtualizadaEm,
        perfil: dados.perfil ?? null, ...indice(dados) };
      let id = ids.get(uid);
      if (!id) id = (await buscar(uid))?.objectId;
      if (id) await req('PUT', `/classes/${CLASSE}/${id}`, corpo);
      else { const j = await req('POST', `/classes/${CLASSE}`, { ...corpo, ACL: {} }); ids.set(uid, j.objectId); }
    },
    async excluir(uid) {
      const id = ids.get(uid) || (await buscar(uid))?.objectId;
      if (id) await req('DELETE', `/classes/${CLASSE}/${id}`);
      ids.delete(uid);
    },
    async uidDoUsuario(usuario) {
      const q = encodeURIComponent(JSON.stringify({ usuario }));
      const j = await req('GET', `/classes/${CLASSE}?where=${q}&keys=uid&limit=1`);
      return j.results?.[0]?.uid || null;
    },
    // q já vem validado ([a-z0-9_]), então pode ir direto na expressão regular.
    async buscarPublicos(q, limite) {
      const where = { publico: true, ...(q ? { usuario: { $regex: q } } : {}) };
      const j = await req('GET', `/classes/${CLASSE}?where=${encodeURIComponent(JSON.stringify(where))}&keys=usuario,resumo&order=usuario&limit=200`);
      return (j.results || []).filter(o => o.usuario).sort(ordenar(q)).slice(0, limite)
        .map(o => ({ usuario: o.usuario, ...resumir(null), ...(o.resumo || {}) }));
    },
  };
}
