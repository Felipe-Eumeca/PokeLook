import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OAuth2Client } from 'google-auth-library';

process.env.GOOGLE_CLIENT_ID = 'teste.apps.googleusercontent.com';
process.env.SESSION_SECRET = 'segredo-de-teste';
process.env.NODE_ENV = 'test';
const CONTAS = { 'token-bom': '1234567890', 'token-misty': '222', 'token-brock': '333' };
OAuth2Client.prototype.verifyIdToken = async ({ idToken, audience }) => {
  if (!CONTAS[idToken] || audience !== process.env.GOOGLE_CLIENT_ID) throw new Error('inválido');
  return { getPayload: () => ({ sub: CONTAS[idToken], given_name: 'Ash', picture: 'https://x/y.png', email: 'ash@example.com' }) };
};
const { default: app, POLITICA_VERSAO } = await import('./server.js');
const srv = app.listen(0); const base = `http://127.0.0.1:${srv.address().port}`;
let cookie = '';
const H = { 'Content-Type': 'application/json', 'X-PokeLook': '1' };
const call = (m, p, body, extra = {}) => fetch(base + p, { method: m, headers: { ...H, Cookie: cookie, ...extra }, body: body && JSON.stringify(body) });

test('sem login não acessa coleção', async () => { assert.equal((await call('GET', '/api/colecao')).status, 401); });
test('login exige consentimento', async () => {
  const r = await call('POST', '/api/auth/google', { credential: 'token-bom', consentimento: { aceitouPolitica: true, versao: 'velha', idadeOk: true } });
  assert.equal(r.status, 400);
});
test('login exige cabeçalho anti-CSRF', async () => {
  const r = await fetch(base + '/api/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
});
test('token inválido', async () => {
  const r = await call('POST', '/api/auth/google', { credential: 'ruim', consentimento: { aceitouPolitica: true, versao: POLITICA_VERSAO, idadeOk: true } });
  assert.equal(r.status, 401);
});
test('fluxo completo', async () => {
  let r = await call('POST', '/api/auth/google', { credential: 'token-bom', consentimento: { aceitouPolitica: true, versao: POLITICA_VERSAO, idadeOk: true } });
  assert.equal(r.status, 200); const j = await r.json(); assert.equal(j.perfil.nome, 'Ash'); assert.equal(j.novo, true);
  cookie = r.headers.get('set-cookie').split(';')[0]; assert.match(cookie, /^pokelook_sessao=/);
  r = await call('PUT', '/api/colecao', { colecao: { colecao: [{ id: 'mep-22', ts: 1, img: 'data:image/jpeg;base64,AAAA', v: 'f' }, { id: 'sv1-1', ts: 2, v: 'x' }], binder: { name: 'Meu', color: '#112233', stickers: [{ k: 'chama', x: 10, y: 200 }], slots: [1, null] } } });
  assert.equal(r.status, 200);
  r = await call('GET', '/api/colecao'); const c = await r.json();
  assert.deepEqual(c.colecao.colecao, [{ id: 'mep-22', ts: 1, v: 'f' }, { id: 'sv1-1', ts: 2 }], 'foto não é guardada; v só aceita o/f');
  assert.equal(c.colecao.binder.stickers[0].y, 100);
  r = await call('GET', '/api/conta/exportar'); const e = await r.json();
  assert.ok(!JSON.stringify(e).includes('ash@example.com'), 'e-mail não é guardado');
  assert.ok(!JSON.stringify(e).includes('1234567890'), 'sub do Google não é guardado');
  assert.equal(e.consentimento.versao, POLITICA_VERSAO);
  r = await call('DELETE', '/api/conta'); assert.equal(r.status, 200);
  r = await call('GET', '/api/colecao'); assert.equal((await r.json()).colecao, null);
  r = await call('GET', '/api/me'); assert.equal(r.status, 401);
});
test('proxy de imagem recusa hosts de fora', async () => {
  assert.equal((await call('GET', '/api/img?u=' + encodeURIComponent('https://evil.example/a.png'))).status, 400);
  assert.equal((await call('GET', '/api/img?u=' + encodeURIComponent('http://images.pokemontcg.io/a.png'))).status, 400);
});

/* ---------------- Perfis e binders públicos ---------------- */
async function entrar(token) {
  const r = await fetch(base + '/api/auth/google', { method: 'POST', headers: H, body: JSON.stringify({ credential: token, consentimento: { aceitouPolitica: true, versao: POLITICA_VERSAO, idadeOk: true } }) });
  assert.equal(r.status, 200);
  const ck = r.headers.get('set-cookie').split(';')[0];
  return (m, p, body) => fetch(base + p, { method: m, headers: { ...H, Cookie: ck }, body: body && JSON.stringify(body) });
}
const COLECAO = { colecao: [{ id: 'base1-4', ts: 10 }, { id: 'sv1-1', ts: 20 }, { id: 'mep-22', ts: 30, v: 'f' }], binder: { name: 'Fogo', color: '#2f6fc4', stickers: [{ k: 'p25', x: 10, y: 20 }], slots: [30, 10] } };

test('perfil: validação, nome único e binder público', async () => {
  const misty = await entrar('token-misty'), brock = await entrar('token-brock');
  let r = await misty('GET', '/api/perfil'); assert.deepEqual((await r.json()).perfil, null);
  for (const ruim of ['ab', '1misty', 'misty!', 'a'.repeat(21), 'misty lima'])
    assert.equal((await misty('PUT', '/api/perfil', { usuario: ruim, publico: true })).status, 400, ruim);
  assert.equal((await misty('PUT', '/api/perfil', { usuario: 'admin', publico: true })).status, 409);
  assert.equal((await fetch(base + '/api/perfil', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 403, 'anti-CSRF');

  await misty('PUT', '/api/colecao', { colecao: COLECAO });
  r = await misty('PUT', '/api/perfil', { usuario: '@Misty_Cerulean', publico: false });
  assert.equal(r.status, 200); assert.deepEqual((await r.json()).perfil, { usuario: 'misty_cerulean', publico: false, publicoDesde: null });
  assert.equal((await brock('PUT', '/api/perfil', { usuario: 'MISTY_cerulean', publico: true })).status, 409, 'nome já usado (sem diferença de maiúsculas)');

  // Privado: não aparece na busca nem abre
  assert.deepEqual((await (await fetch(base + '/api/treinadores?q=misty')).json()).treinadores, []);
  assert.equal((await fetch(base + '/api/treinadores/misty_cerulean')).status, 404);

  // Público
  r = await misty('PUT', '/api/perfil', { usuario: 'misty_cerulean', publico: true }); const p1 = (await r.json()).perfil;
  assert.ok(p1.publicoDesde);
  r = await misty('PUT', '/api/perfil', { usuario: 'misty_cerulean', publico: true });
  assert.equal((await r.json()).perfil.publicoDesde, p1.publicoDesde, 'data do consentimento se mantém');
  await brock('PUT', '/api/perfil', { usuario: 'brock', publico: true });

  let j = await (await fetch(base + '/api/treinadores?q=CERU')).json();
  assert.deepEqual(j.treinadores, [{ usuario: 'misty_cerulean', binder: 'Fogo', cor: '#2f6fc4', cartas: 2 }]);
  j = await (await fetch(base + '/api/treinadores')).json();
  assert.deepEqual(j.treinadores.map(t => t.usuario), ['brock', 'misty_cerulean']);
  j = await (await fetch(base + '/api/treinadores?q=' + encodeURIComponent('.*'))).json();
  assert.equal(j.treinadores.length, 2, 'caracteres especiais são ignorados');

  r = await fetch(base + '/api/treinadores/Misty_Cerulean'); assert.equal(r.status, 200);
  const b = await r.json(), txt = JSON.stringify(b);
  assert.deepEqual(b.cartas, [{ id: 'mep-22' }, { id: 'base1-4' }], 'só as cartas do binder, na ordem das páginas');
  assert.equal(b.binder.name, 'Fogo'); assert.equal(b.binder.stickers[0].k, 'p25');
  assert.ok(!txt.includes('sv1-1') && !txt.includes('"ts"') && !txt.includes('consentimento') && !txt.includes('uid'), 'não expõe o resto');

  // Relogar não apaga o perfil
  const misty2 = await entrar('token-misty');
  assert.equal((await (await misty2('GET', '/api/perfil')).json()).perfil.usuario, 'misty_cerulean');
  // Exportar inclui o perfil
  assert.equal((await (await misty2('GET', '/api/conta/exportar')).json()).perfil.usuario, 'misty_cerulean');

  // Trocar de nome libera o antigo
  assert.equal((await misty('PUT', '/api/perfil', { usuario: 'misty', publico: true })).status, 200);
  assert.equal((await fetch(base + '/api/treinadores/misty_cerulean')).status, 404);
  assert.equal((await brock('PUT', '/api/perfil', { usuario: 'misty_cerulean', publico: true })).status, 200);

  // Excluir a conta tira o perfil do ar
  await misty('DELETE', '/api/conta');
  assert.equal((await fetch(base + '/api/treinadores/misty')).status, 404);
});
test.after(() => srv.close());

test('preços: recusa lista inválida', async () => {
  assert.equal((await call('GET', '/api/precos')).status, 400);
  assert.equal((await call('GET', '/api/precos?ids=../etc')).status, 400);
  assert.equal((await call('GET', '/api/precos?ids=' + Array.from({ length: 101 }, (_, i) => 'a' + i).join(','))).status, 400);
});
