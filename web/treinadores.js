/* PokeLook — aba Treinadores: nome de treinador, busca de outros usuários e binder público.
   Usa as funções do app (index.html): $, el, DB, cardObj, numLabel, cardFace, fillSticker, stickerName,
   ARROW_L, ARROW_R, BINDER_PAGES, PER_PAGE e showResult. Login e chamadas à API vêm de conta.js (window.PokeLookConta).
   Privacidade: o perfil público vem desligado; quem vê um binder recebe só a capa e os códigos das cartas.
   As fotos nunca saem do aparelho, então os outros sempre veem a imagem oficial de cada carta. */
(() => {
  'use strict';
  const API = (window.CARTASCAN_API || '') + '/api';
  const RE_USUARIO = /^[a-z][a-z0-9_]{2,19}$/;
  const ROTA = /^#treinador\/([A-Za-z0-9_]{1,20})$/;

  const css = `
  .tr-busca{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}
  .tr-busca input,.tr-form input[type=text]{min-width:0;font:15px var(--f-body);padding:10px 14px;border-radius:999px;border:var(--bw) solid var(--edge);background:#fffdf0;color:var(--ink);min-height:46px;box-sizing:border-box;caret-color:var(--scan);-webkit-appearance:none;appearance:none}
  .tr-busca input::placeholder,.tr-form input::placeholder{color:#5f6a52}
  .tr-lista{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
  .tr-item{display:flex;align-items:center;gap:12px;width:100%;text-align:left;padding:8px 12px 8px 8px;border:var(--bw) solid var(--edge);border-radius:12px;background:var(--surface-2);color:var(--ink);cursor:pointer;font:inherit;min-height:60px}
  .tr-item:hover{background:var(--surface)}
  .tr-item:active{transform:translateY(2px)}
  .tr-mini{--cover:#d8453a;width:38px;height:46px;flex:none;border-radius:4px 7px 7px 4px;border:2px solid var(--edge);background:linear-gradient(90deg,rgba(0,0,0,.22) 0 22%,transparent 22%),var(--cover);box-shadow:inset -3px -3px 0 rgba(0,0,0,.16)}
  .tr-item b{display:block;font:400 22px/1.05 var(--f-display);letter-spacing:.03em;color:var(--edge);overflow-wrap:anywhere}
  .tr-item span{font-size:13px;color:var(--muted)}
  .tr-item .seta{margin-left:auto;width:22px;height:22px;flex:none;color:var(--edge)}
  .tr-arroba{font:400 32px/1 var(--f-display);letter-spacing:.03em;color:var(--edge);overflow-wrap:anywhere}
  .tr-form{display:flex;flex-direction:column;gap:12px}
  .tr-check{display:flex;gap:10px;align-items:flex-start;font-size:14.5px;line-height:1.45;cursor:pointer}
  .tr-check input{width:22px;height:22px;margin:1px 0 0;flex:none;accent-color:var(--ok)}
  .tr-msg{font-size:14px;padding:8px 10px;border-radius:10px;border:2px solid var(--edge);background:var(--ok-bg)}
  .tr-msg.erro{background:var(--bad-bg)}
  .chip.pub{background:var(--accent);color:var(--accent-ink)}
  #tr-cover{width:min(100%,220px)}
  #tr-cover .cover-plate{font-size:21px;padding:6px 8px}
  .tr-topo{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .tr-topo .tr-arroba{flex:1;min-width:0}`;

  const ICONE_SETA = '<svg class="seta" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M5 2h2v2h-2zM7 4h2v2h-2zM9 6h2v4h-2zM7 10h2v2h-2zM5 12h2v2h-2z"/></svg>';
  const T = { perfil: undefined, editando: false, msg: '', erro: false, salvando: false, vendo: null, pagina: 0, sel: -1, empilhou: false, buscaSeq: 0 };
  const conta = () => window.PokeLookConta || { logado: false, loginDisponivel: false, abrir() {} };

  async function api(metodo, caminho, corpo) {
    if (conta().api) return conta().api(metodo, caminho, corpo);
    const r = await fetch(API + caminho, { method: metodo, credentials: 'same-origin', headers: { 'X-PokeLook': '1', ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.erro || `Erro ${r.status}`); e.status = r.status; throw e; }
    return j;
  }
  const linkDe = u => `${location.origin}${location.pathname}#treinador/${u}`;
  const visivel = () => !$('#view-trainers').hidden;
  function irParaAba() { const b = document.querySelector('nav.tabs [data-view="trainers"]'); if (b && b.getAttribute('aria-selected') !== 'true') b.click(); }

  /* ---------------- Busca ---------------- */
  async function buscar() {
    const q = $('#tr-q').value.trim().replace(/^@/, '').toLowerCase();
    const seq = ++T.buscaSeq, H = $('#tr-hint'), L = $('#tr-lista');
    H.textContent = 'Buscando…';
    try {
      const { treinadores } = await api('GET', '/treinadores?q=' + encodeURIComponent(q));
      if (seq !== T.buscaSeq) return;
      H.textContent = !treinadores.length ? (q ? `Nenhum perfil público com “${q}”.` : 'Ainda não há perfis públicos. Que tal criar o primeiro?')
        : q ? `${treinadores.length} perfil${treinadores.length > 1 ? 's' : ''} encontrado${treinadores.length > 1 ? 's' : ''}.` : 'Alguns perfis públicos:';
      L.replaceChildren(...treinadores.map(t => {
        const b = el('button', { class: 'tr-item', type: 'button' },
          el('span', { class: 'tr-mini', style: `--cover:${/^#[0-9a-f]{6}$/i.test(t.cor) ? t.cor : '#d8453a'}`, 'aria-hidden': 'true' }),
          el('div', { style: 'min-width:0' }, el('b', { text: '@' + t.usuario }), el('span', { text: `${t.binder || 'Binder'} · ${t.cartas} carta${t.cartas === 1 ? '' : 's'}` })));
        b.insertAdjacentHTML('beforeend', ICONE_SETA);
        b.setAttribute('aria-label', `Ver o binder de ${t.usuario}, ${t.cartas} cartas`);
        b.onclick = () => abrirTreinador(t.usuario);
        return el('li', {}, b);
      }));
    } catch (e) {
      if (seq !== T.buscaSeq) return;
      H.textContent = e.status ? e.message : 'Sem conexão com o servidor. A busca precisa de internet.';
      L.replaceChildren();
    }
  }

  /* ---------------- Meu perfil ---------------- */
  async function carregarPerfil() {
    if (!conta().logado) { T.perfil = undefined; return renderPerfil(); }
    try { T.perfil = (await api('GET', '/perfil')).perfil; } catch { T.perfil = undefined; }
    renderPerfil();
  }
  function renderPerfil() {
    const P = $('#tr-me'), c = conta();
    const msg = T.msg ? el('div', { class: `tr-msg${T.erro ? ' erro' : ''}`, role: 'status', text: T.msg }) : null;
    const h = el('h2', { id: 'h-tr-me', text: 'Seu perfil de treinador' });
    if (!c.loginDisponivel) { P.replaceChildren(h, el('p', { class: 'small muted', text: 'Criar um perfil precisa de conta, e o login não está disponível nesta versão do app. Você ainda pode ver os binders públicos.' })); return; }
    if (!c.logado) {
      const b = el('button', { class: 'btn primary', type: 'button', text: 'Entrar para criar meu perfil' }); b.onclick = () => conta().abrir();
      P.replaceChildren(h, el('p', { class: 'small', text: 'Escolha um nome de treinador e, se quiser, deixe seu binder público para outras pessoas acharem.' }), b);
      return;
    }
    if (T.perfil === undefined) { P.replaceChildren(h, el('p', { class: 'small muted', text: 'Carregando…' })); return; }
    const p = T.perfil;
    if (!p || T.editando) {
      const inp = el('input', { type: 'text', id: 'tr-nome', maxlength: '21', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'ex.: ash_ketchum', 'aria-describedby': 'tr-nome-dica' });
      inp.value = p?.usuario || '';
      inp.oninput = () => { const v = inp.value.toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, ''); if (v !== inp.value) inp.value = v; };
      const pub = el('input', { type: 'checkbox', id: 'tr-pub' }); pub.checked = !!p?.publico;
      const salvar = el('button', { class: 'btn primary', type: 'submit', text: T.salvando ? 'Salvando…' : 'Salvar perfil' }); salvar.disabled = T.salvando;
      const cancelar = p ? el('button', { class: 'btn', type: 'button', text: 'Cancelar' }) : null;
      if (cancelar) cancelar.onclick = () => { T.editando = false; T.msg = ''; renderPerfil(); };
      const f = el('form', { class: 'tr-form' },
        el('label', { class: 'fld', for: 'tr-nome' }, el('span', { text: 'Nome de treinador' })), inp,
        el('p', { class: 'small muted', id: 'tr-nome-dica', text: 'De 3 a 20 caracteres: letras sem acento, números ou _, começando por letra. Evite seu nome completo ou outros dados pessoais.' }),
        el('label', { class: 'tr-check' }, pub, el('span', {}, el('b', { text: 'Deixar meu binder público. ' }), document.createTextNode('Qualquer pessoa poderá achar seu nome de treinador e ver a capa e as cartas do seu binder. Suas fotos, as cartas fora do binder e os dados da sua conta Google continuam privados. Dá para desligar quando quiser.'))),
        el('p', { class: 'small muted', text: 'Menores de 18 anos: deixe o binder público só com autorização do pai, da mãe ou do responsável.' }),
        msg, el('div', { class: 'row' }, salvar, cancelar));
      f.onsubmit = e => { e.preventDefault(); salvarPerfil(inp.value, pub.checked); };
      P.replaceChildren(h, f);
      return;
    }
    const editar = el('button', { class: 'btn', type: 'button', text: 'Editar' }); editar.onclick = () => { T.editando = true; T.msg = ''; renderPerfil(); };
    const acoes = el('div', { class: 'row' });
    if (p.publico) {
      const ver = el('button', { class: 'btn', type: 'button', text: 'Ver como os outros veem' }); ver.onclick = () => abrirTreinador(p.usuario);
      const comp = el('button', { class: 'btn primary', type: 'button', text: 'Compartilhar meu binder' }); comp.onclick = () => compartilhar(p.usuario, comp);
      acoes.append(comp, ver);
    }
    acoes.append(editar);
    P.replaceChildren(h,
      el('div', { class: 'tr-topo' }, el('span', { class: 'tr-arroba', text: '@' + p.usuario }), el('span', { class: `chip${p.publico ? ' pub' : ''}`, text: p.publico ? 'Público' : 'Privado' })),
      el('p', { class: 'small muted', text: p.publico ? 'Outras pessoas podem achar você e ver seu binder como ele estava na última sincronização. As fotos que você tirou não aparecem: no lugar delas vai a imagem oficial da carta.' : 'Seu nome de treinador está reservado, mas ninguém consegue achar você nem ver seu binder. Toque em Editar para deixar público.' }),
      msg, acoes);
  }
  async function salvarPerfil(nome, publico) {
    const usuario = nome.trim().replace(/^@/, '').toLowerCase();
    if (!RE_USUARIO.test(usuario)) { T.msg = 'Use de 3 a 20 caracteres: letras sem acento, números ou _, começando por uma letra.'; T.erro = true; return renderPerfil(); }
    T.salvando = true; T.msg = ''; renderPerfil();
    try {
      T.perfil = (await api('PUT', '/perfil', { usuario, publico })).perfil;
      T.editando = false; T.erro = false;
      T.msg = publico ? 'Perfil salvo. Seu binder agora é público.' : 'Perfil salvo. Seu binder continua privado.';
      if (publico) buscar();
    } catch (e) {
      T.erro = true; T.msg = e.status === 401 ? 'Sua sessão terminou. Entre de novo.' : e.status ? e.message : 'Sem conexão com o servidor. Tente de novo.';
    } finally { T.salvando = false; renderPerfil(); }
  }
  async function compartilhar(u, botao) {
    const url = linkDe(u), texto = `Meu binder no PokeLook: @${u}`;
    try {
      if (navigator.share) { await navigator.share({ title: 'PokeLook', text: texto, url }); return; }
      await navigator.clipboard.writeText(url); botao.textContent = 'Link copiado ✓';
    } catch (e) { if (e?.name !== 'AbortError') { T.msg = 'Copie o link: ' + url; T.erro = false; renderPerfil(); } }
  }

  /* ---------------- Binder de outro treinador ---------------- */
  function abrirTreinador(u) {
    T.empilhou = true;
    if (location.hash !== '#treinador/' + u) location.hash = 'treinador/' + u; else rota();
  }
  function voltar() {
    if (T.empilhou && history.length > 1) { history.back(); return; }
    history.replaceState(null, '', location.pathname + location.search);
    rota();
  }
  async function carregarTreinador(u) {
    T.vendo = { usuario: u, carregando: true }; T.pagina = 0; T.sel = -1; renderVendo();
    try {
      const [d] = await Promise.all([api('GET', '/treinadores/' + encodeURIComponent(u)), DB.ready]);
      if (T.vendo?.usuario !== u) return;
      const idx = new Map(DB.cards.map((c, i) => [c[0], i]));
      d.itens = d.cartas.map((x, k) => idx.has(x.id) ? { ts: k, v: 'o', img: null, c: cardObj(idx.get(x.id)) } : null);
      T.vendo = d;
    } catch (e) {
      if (T.vendo?.usuario !== u) return;
      T.vendo = { usuario: u, erro: e.status ? e.message : 'Sem conexão com o servidor. Tente de novo.' };
    }
    renderVendo();
  }
  function renderVendo() {
    const V = T.vendo;
    $('#tr-home').hidden = !!V; $('#tr-view').hidden = !V;
    if (!V) return;
    $('#tr-nome-v').textContent = '@' + V.usuario;
    const ok = !V.carregando && !V.erro;
    $('#tr-status').hidden = ok;
    $('#tr-status').textContent = V.carregando ? 'Abrindo o binder…' : V.erro || '';
    $('#tr-cover-p').hidden = !ok; $('#tr-pages').hidden = !ok;
    $('#tr-share').hidden = !ok;
    if (!ok) return;
    const b = V.binder, cv = $('#tr-cover');
    cv.style.setProperty('--cover', /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : '#d8453a');
    cv.setAttribute('aria-label', `Capa do binder ${b.name || 'sem nome'} de ${V.usuario}`);
    $('#tr-plate').textContent = b.name || 'Binder';
    $('#tr-stickers').replaceChildren(...(b.stickers || []).filter(s => s && validSticker(s.k)).map(s => fillSticker(el('span', { class: 'sticker', style: `left:${+s.x || 0}%;top:${+s.y || 0}%`, title: stickerName(s.k) }), s.k)));
    $('#tr-count').textContent = `${V.cartas.length} de ${BINDER_PAGES * PER_PAGE} espaços usados`;
    renderPagina();
  }
  function renderPagina() {
    const V = T.vendo, itens = V.itens;
    T.pagina = Math.max(0, Math.min(BINDER_PAGES - 1, T.pagina));
    $('#tr-pglabel').textContent = `Página ${T.pagina + 1} de ${BINDER_PAGES}`;
    const G = $('#tr-grid'); G.replaceChildren();
    for (let k = 0; k < PER_PAGE; k++) {
      const gi = T.pagina * PER_PAGE + k;
      if (gi >= V.cartas.length) { G.append(el('div', { class: 'pocket empty', 'aria-label': `Espaço ${k + 1} vazio` })); continue; }
      const x = itens[gi];
      const p = el('button', { class: `pocket${T.sel === gi ? ' sel' : ''}`, type: 'button', 'aria-pressed': String(T.sel === gi), 'aria-label': x ? `${x.c.name}, ${numLabel(x.c.number, x.c.set)}` : 'Carta que esta versão do app não conhece' },
        x ? cardFace(x, 64) : el('span', { class: 'nm', text: '?' }));
      p.onclick = () => { T.sel = T.sel === gi ? -1 : gi; renderPagina(); };
      G.append(p);
    }
    const D = $('#tr-dots'); D.replaceChildren();
    for (let pg = 0; pg < BINDER_PAGES; pg++) {
      const has = V.cartas.length > pg * PER_PAGE;
      const d = el('button', { type: 'button', class: has ? 'has' : '', 'aria-label': `Ir para a página ${pg + 1}${has ? '' : ' (vazia)'}`, 'aria-current': String(pg === T.pagina) });
      d.onclick = () => irPagina(pg); D.append(d);
    }
    $('#tr-prev').disabled = T.pagina === 0; $('#tr-next').disabled = T.pagina === BINDER_PAGES - 1;
    const Dt = $('#tr-detail'); Dt.replaceChildren();
    const x = T.sel >= 0 ? itens[T.sel] : null;
    if (x) {
      const ver = el('button', { class: 'btn', type: 'button', text: 'Ver detalhes da carta' });
      ver.onclick = async () => {
        document.querySelector('nav.tabs [data-view="scan"]')?.click();
        await showResult({ list: [{ i: x.c.i, score: 1 }], ambiguous: false }, null);
        $('#result').scrollIntoView({ behavior: 'smooth' });
      };
      Dt.append(el('div', { class: 'who', text: x.c.name }), el('div', { class: 'small muted mono', text: `${numLabel(x.c.number, x.c.set)} · ${x.c.set.name}` }), el('div', { class: 'row' }, ver));
    } else if (!V.cartas.length) Dt.append(el('p', { class: 'small muted', text: 'Este binder ainda está vazio.' }));
  }
  function irPagina(pg) {
    if (pg < 0 || pg >= BINDER_PAGES || pg === T.pagina) return;
    const dx = pg > T.pagina ? '24px' : '-24px'; T.pagina = pg; T.sel = -1; renderPagina();
    const g = $('#tr-grid'); g.style.setProperty('--dx', dx); g.classList.remove('turn'); void g.offsetWidth; g.classList.add('turn');
  }

  /* ---------------- Rotas (#treinador/nome) ---------------- */
  function rota() {
    const m = location.hash.match(ROTA);
    if (m) {
      irParaAba();
      const u = m[1].toLowerCase();
      if (T.vendo?.usuario !== u || T.vendo.erro) carregarTreinador(u);
      else renderVendo();
      window.scrollTo(0, 0);
    } else if (T.vendo) { T.vendo = null; T.empilhou = false; renderVendo(); }
  }

  function iniciar() {
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    $('#tr-prev').innerHTML = ARROW_L; $('#tr-next').innerHTML = ARROW_R;
    $('#tr-prev').onclick = () => irPagina(T.pagina - 1); $('#tr-next').onclick = () => irPagina(T.pagina + 1);
    let sx = null; const pg = $('#tr-page');
    pg.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
    pg.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 60) irPagina(T.pagina + (dx < 0 ? 1 : -1)); });
    $('#tr-back').onclick = voltar;
    $('#tr-share').onclick = () => T.vendo && compartilhar(T.vendo.usuario, $('#tr-share'));
    $('#tr-form').onsubmit = e => { e.preventDefault(); buscar(); };
    let tq; $('#tr-q').oninput = () => { clearTimeout(tq); tq = setTimeout(buscar, 300); };
    let buscou = false;
    window.addEventListener('pokelook:view', e => {
      if (e.detail?.view !== 'trainers') return;
      if (!buscou) { buscou = true; buscar(); }
      if (T.perfil === undefined && conta().logado) carregarPerfil();
    });
    window.addEventListener('pokelook:conta', () => { T.editando = false; T.msg = ''; carregarPerfil(); });
    window.addEventListener('hashchange', rota);
    carregarPerfil();
    rota();
    if (visivel() && !buscou) { buscou = true; buscar(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
