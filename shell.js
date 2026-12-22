// Prumo · logged-in app: sidebar, header, pages and their events.
// Reuses the rules engine from app.js, the pieces from ui.js, the catalog from catalog.js and the map from storemap.js.

const inShell = () => !!(sb && ACC.user && ACC.market);
const clone = o => JSON.parse(JSON.stringify(o));
const perLabel = p => { const [y, m] = p.split('-').map(Number); return `${MONTHS[m - 1]} de ${y}`; };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const initial = () => esc(((ACC.market?.name || ACC.user?.email || '?').trim()[0] || '?').toUpperCase());

async function loadRows() {
  const {data, error} = await sb.from('diagnoses').select('period,answers,data,summary,updated_at').eq('market_id', ACC.market.id).order('period', {ascending: false});
  if (error) throw error;
  SH.rows = {}; (data || []).forEach(r => { SH.rows[r.period] = r; });
  const latest = data && data[0];
  if (latest && Array.isArray(latest.answers)) S.a = R.questions.map((_, i) => latest.answers[i] ?? null);
}
function setData(src) { const d = {}; for (const f of R.fields) d[f.key] = src && src[f.key] ? clone(src[f.key]) : {on: false, v: []}; S.d = d; S.preset = ''; }
function selectPeriod(p) {
  SH.period = p; const row = SH.rows[p];
  if (row) { setData(row.data); SH.prefill = null; ACC.savedAt = row.updated_at; }
  else {
    const prev = Object.keys(SH.rows).sort().reverse().find(k => k < p) || Object.keys(SH.rows).sort().reverse()[0];
    if (prev) { setData(SH.rows[prev].data); SH.prefill = prev; } else { setData(null); SH.prefill = null; }
    ACC.savedAt = null;
  }
  ACC.dirty = false; ACC.err = '';
}
function scheduleSave() {
  ACC.dirty = true; clearTimeout(SH.saveT);
  SH.saveT = setTimeout(() => saveDiagnosis(), 900);
  refreshSaveBar();
}

function saveState() {
  if (ACC.saving) return '<span class="ss">Salvando…</span>';
  if (ACC.err) return `<span class="ss err">Não salvou · <button class="link" data-save>Tentar de novo</button></span>`;
  if (SH.prefill && !SH.rows[SH.period]) return '<span class="ss mut">Ainda não salvo</span>';
  if (ACC.dirty) return '<span class="ss mut">Alterações pendentes</span>';
  return '<span class="ss ok">✓ Salvo</span>';
}
function periodOptions() {
  const now = new Date(), opts = [];
  for (let k = 0; k < 12; k++) { const d = new Date(now.getFullYear(), now.getMonth() - k, 1); opts.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`); }
  Object.keys(SH.rows).forEach(p => { if (!opts.includes(p)) opts.push(p); });
  return opts.sort().reverse().map(p => `<option value="${p}" ${p === SH.period ? 'selected' : ''}>${cap(perLabel(p))}${SH.rows[p] ? '' : ' · vazio'}</option>`).join('');
}
function prefillNote() {
  if (!SH.prefill || SH.rows[SH.period]) return '';
  return `<div class="pnote"><div><b>${cap(perLabel(SH.period))} ainda não tem dados salvos.</b><span>Mostrando os números de ${perLabel(SH.prefill)} como ponto de partida.</span></div>${SH.tab.financas !== 'dados' || SH.page !== 'financas' ? '<button class="btn gh sm" data-page="financas/dados">Atualizar agora</button>' : ''}</div>`;
}
function card(title, link, body, cls = '') { return `<section class="card ${cls}"><div class="ch"><h3>${title}</h3>${link || ''}</div>${body}</section>`; }

function pDiag() {
  const {K, FI, ind} = analyze(), B = R.benchmark, m = B && ind[B.indicator] ? ind[B.indicator].value : null;
  const P = x => (x - B.axisMin) / (B.axisMax - B.axisMin) * 100;
  const bench = m !== null ? card('Você frente à sua região', '', `<p class="mut sm">Visão futura, exemplo ilustrativo: com muitos mercados usando, a comparação vem de dados anônimos reais. A faixa abaixo não é dado de mercado.</p><div class="bench" style="margin:0;padding:0;background:none"><div class="scale" role="img" aria-label="Sua margem de ${pct(m)} frente à faixa ilustrativa"><div class="band" style="left:${P(B.bandMin)}%;width:${P(B.bandMax) - P(B.bandMin)}%"></div><div class="mk" style="left:${Math.max(0, Math.min(100, P(m)))}%"></div></div><div class="ax"><span>${pct(B.axisMin, 0)}</span><span>faixa ilustrativa ${pct(B.bandMin, 0)} a ${pct(B.bandMax, 0)} · você ${pct(m)}</span><span>${pct(B.axisMax, 0)}</span></div></div>`) : '';
  return `${prefillNote()}${aStrip()}
 <p class="sec">Os quatro números que um consultor pede primeiro</p><div class="kgrid">${K.filter(k => k.I.core).map(kpiHTML).join('')}</div>
 <p class="sec">Saúde do negócio</p><div class="kgrid">${K.filter(k => !k.I.core).map(kpiHTML).join('')}</div>
 <p class="sec">O que está acontecendo</p><div class="finds" style="margin-top:0">${FI.map(f => `<div class="find"><span class="dot d-${f.sev}"></span><div><h3>${f.title}</h3><p>${f.text}</p></div></div>`).join('')}</div>
 <div style="margin-top:14px">${bench}</div>`;
}
function pPlano() {
  const {A} = analyze();
  return `${prefillNote()}<p class="lead" style="margin-top:0">Cada ação nasce de um ponto do diagnóstico. Comece pela coluna da esquerda: é o que resolve mais rápido.</p>
 <div class="pcols">${R.horizons.map((h, i) => { const it = A.filter(a => a.h === i); return `<div class="pcol"><h3>${esc(h)}<span>${it.length}</span></h3>${it.length ? it.map(a => `<div class="act"><span><b>${a.pre ? a.t : esc(a.t)}</b><small>${a.pre ? a.d : esc(a.d)}</small>${a.tag ? `<span class="why chip c-${a.tone}">${esc(a.tag)}</span>` : ''}</span></div>`).join('') : '<p class="empty">Nada para este prazo.</p>'}</div>`; }).join('')}</div>`;
}
function pLicoes() {
  const ord = recs(), dn = ord.filter(l => S.ls[l.id]).length, sm = R.abcSample, top = Math.max(...sm.categories.map(c => c[1]));
  return `<div class="pprog" style="margin-top:0"><div class="ab"><b style="width:${ord.length ? dn / ord.length * 100 : 0}%"></b></div><span class="num">${dn} de ${ord.length} concluídas</span></div>
 <div class="lgrid">${ord.map(l => { const d = !!S.ls[l.id]; return `<button class="les ${d ? 'done' : ''}" id="les-${esc(l.id)}" data-les="${esc(l.id)}"><span class="meta"><span>Nível ${l.level}</span><span>${l.minutes} min</span><span class="rec">${esc(l.why)}</span></span><b>${esc(l.title)}</b><span class="go">${d ? '<span class="okd">✓ Concluída</span> · Ler de novo' : 'Ler lição'}</span></button>`; }).join('')}</div>
 ${card('Curva ABC na prática', '<span class="mut sm">exemplo ilustrativo</span>', `<div class="abc" style="margin-top:4px"><div class="rows">${sm.categories.map(([n, p, c]) => `<div class="row"><span>${esc(n)}</span><span class="tr"><b class="k-${esc(c)}" style="width:${p / top * 100}%"></b></span><em>${p}%</em></div>`).join('')}</div><div class="tiles">${Object.entries(sm.curves).map(([k, [n, d]]) => `<div class="tile"><span class="L k-${esc(k)}">${esc(k)}</span><b>Curva ${esc(k)} · ${num(n)} itens</b><small>${esc(d)}</small></div>`).join('')}</div></div>`, 'mt')}`;
}
function pDados() {
  return `${prefillNote()}<p class="lead" style="margin-top:0">Mude o que precisar: o diagnóstico, o plano e as lições se atualizam na hora, e tudo é salvo sozinho em ${perLabel(SH.period)}.</p>
 <div class="dcols">${R.groups.map((g, i) => `<section class="card"><div class="ch"><h3>${esc(g.title)}</h3></div><p class="mut sm" style="margin:-4px 0 12px">${esc(g.text)}</p><div class="fields">${R.fields.filter(f => f.group === i).map(fieldHTML).join('')}</div></section>`).join('')}</div>`;
}
function pHistorico() {
  const ps = Object.keys(SH.rows).sort().reverse();
  if (!ps.length) return card('Nenhum mês salvo ainda', '', '<p class="mut">Assim que você salvar os dados de um mês, ele aparece aqui.</p>');
  const iv = (r, id) => r.summary?.indicators?.[id];
  const cell = (r, id, f) => { const x = iv(r, id); return x && x.value !== null && x.value !== undefined ? `<span class="hv"><i class="dot d-${x.sev || 'ok'}"></i>${f(x.value)}</span>` : '<span class="mut">—</span>'; };
  const sales = ps.map(p => iv(SH.rows[p], 'venda')?.value || 0), top = Math.max(1, ...sales);
  return `${card('Venda por mês', '', `<div class="hbars">${ps.slice().reverse().map(p => { const v = iv(SH.rows[p], 'venda')?.value; return `<div class="hb"><span class="hbv">${v ? brl(v) : '—'}</span><span class="hbt"><b style="height:${v ? v / top * 100 : 0}%"></b></span><span class="hbl">${MONTHS[+p.slice(5, 7) - 1].slice(0, 3)}/${p.slice(2, 4)}</span></div>`; }).join('')}</div>`)}
 ${card('Todos os meses', '', `<div class="scroll"><table class="htab stack"><thead><tr><th>Mês</th><th>Venda</th><th>Margem</th><th>Ticket</th><th>Resultado</th><th>Confiança</th></tr></thead><tbody>${ps.map(p => { const r = SH.rows[p]; return `<tr class="${p === SH.period ? 'cur' : ''}"><td><button class="link strong" data-period="${p}" aria-label="Abrir o diagnóstico de ${perLabel(p)}">${cap(perLabel(p))}</button></td><td>${cell(r, 'venda', brl)}</td><td>${cell(r, 'margem', v => pct(v))}</td><td>${cell(r, 'ticket', brl)}</td><td>${cell(r, 'resultado', v => pct(v) + ' da venda')}</td><td>${r.summary?.confidence ?? '—'}%</td></tr>`; }).join('')}</tbody></table></div>`, 'mt')}`;
}
function pConta() {
  const lv = levelIdx(), place = ACC.market;
  return `<div class="dcols">
 ${card('Seu mercado', '', `<form class="auth" id="f-market" data-own novalidate><div class="fm" style="margin-top:0"><label for="m-name">Nome do mercado<input id="m-name" value="${esc(place.name)}" maxlength="120" required></label><div class="two"><label for="m-city">Cidade<input id="m-city" value="${esc(place.city || '')}" maxlength="120" autocomplete="address-level2"></label><label for="m-uf">Estado<select id="m-uf"><option value="">—</option>${UF.map(u => `<option ${place.state === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label></div></div><p class="err" id="m-err" role="alert"></p><button class="btn pri sm" type="submit">Salvar</button></form>`)}
 ${card('Acesso', '', `<dl class="acc"><dt>E-mail</dt><dd>${esc(ACC.user.email)}</dd></dl><form class="auth" id="f-pass" data-own novalidate><div class="fm"><label for="p-new">Nova senha<span class="pw"><input id="p-new" type="password" minlength="8" autocomplete="new-password"><button type="button" class="link" data-pw="p-new">Mostrar</button></span></label></div><p class="err" id="p-err" role="alert"></p><button class="btn gh sm" type="submit">Trocar senha</button></form>`)}
 ${card('Seu perfil de empresário', '', `<p class="pfl"><b>${esc(R.levels[lv].name)}</b><span class="mut sm"> · ${score()} de ${R.questions.length * 2} pontos</span></p><p class="mut sm" style="margin:4px 0 12px">Mudou a forma de trabalhar? Atualize as respostas: as lições recomendadas mudam junto.</p><div class="fm qa">${R.questions.map((q, i) => `<label for="qa-${i}">${esc(q.text)}<select id="qa-${i}" data-qa="${i}"><option value="" ${S.a[i] === null ? 'selected' : ''}>—</option>${q.options.map((o, j) => `<option value="${j}" ${S.a[i] === j ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`).join('')}</div>`)}
 ${CAT.list.length || REG.list.length || (CAT.map && !isStdMap()) ? card('Produtos, caixas e planta', '', `<p class="mut sm" style="margin-bottom:12px">${CAT.list.length} produtos cadastrados, ${REG.list.length} fechamentos de caixa e a planta da loja. Carregou o exemplo e quer começar do zero com os seus?</p><button class="btn gh danger sm" data-wipe>Apagar produtos e planta</button>`) : ''}
 ${card('Sair', '', '<p class="mut sm" style="margin-bottom:12px">Seus dados continuam salvos. Entre de novo quando quiser, de qualquer aparelho.</p><button class="btn gh sm" data-signout>Sair da conta</button>')}
 </div>`;
}
async function saveMarketForm() {
  const name = (document.getElementById('m-name')?.value || '').trim(), err = document.getElementById('m-err');
  if (!name) { err.textContent = 'Informe o nome do mercado.'; return; }
  const {data, error} = await sb.from('markets').update({name, city: document.getElementById('m-city').value.trim() || null, state: document.getElementById('m-uf').value || null}).eq('id', ACC.market.id).select('id,name,city,state').single();
  if (error) { err.textContent = ptErr(error); return; }
  ACC.market = data; renderShell(); toast('Dados do mercado salvos.');
}
async function changePassword() {
  const p = document.getElementById('p-new')?.value || '', err = document.getElementById('p-err');
  if (p.length < 8) { err.textContent = 'A senha precisa ter pelo menos 8 caracteres.'; return; }
  const {error} = await sb.auth.updateUser({password: p});
  if (error) { err.textContent = ptErr(error); return; }
  document.getElementById('p-new').value = ''; err.textContent = ''; toast('Senha alterada.');
}


// ======================================================================
// Pages, layout and events of the logged-in app.
// ======================================================================
const SH = {page: 'inicio', tab: {produtos: 'estoque', financas: 'diagnostico'}, period: null, rows: {}, prefill: null, saveT: null,
  f: {q: '', cat: '', st: 'todos', sort: 'rev'}, sim: {A: 0, B: 0, C: 0}, simMode: 'rec'};
const PAGES = [
  {id: 'inicio', t: 'Início', i: 'home'},
  {id: 'produtos', t: 'Produtos', i: 'box'},
  {id: 'loja', t: 'Mapa da loja', s: 'Mapa', i: 'map'},
  {id: 'financas', t: 'Finanças', i: 'money'},
  {id: 'aprender', t: 'Aprender', i: 'book'}
];
const TABS = {
  produtos: [{id: 'estoque', t: 'Estoque'}, {id: 'categorias', t: 'Categorias'}, {id: 'precos', t: 'Preços e curva ABC'}],
  financas: [{id: 'diagnostico', t: 'Diagnóstico'}, {id: 'caixas', t: 'Caixas'}, {id: 'plano', t: 'Plano de ação'}, {id: 'historico', t: 'Histórico'}, {id: 'dados', t: 'Dados do mês'}]
};

// ---------- navigation ----------
function shellGo(to) {
  const [page, tab] = String(to).split('/');
  SH.page = page; if (tab && TABS[page]) SH.tab[page] = tab;
  if (page !== 'loja') { MAPUI.edit = false; MAPUI.sel = null; }
  renderShell(true);
}
function routeHash() {
  const [p, t] = location.hash.slice(1).split('/');
  if (!PG[p]) return;
  if (p !== SH.page || (t && TABS[p] && t !== SH.tab[p])) shellGo(t ? `${p}/${t}` : p);
}
async function openShell(page) {
  try { await Promise.all([loadRows(), loadCatalog(), loadRegisters()]); await ensureMap(); } catch (e) { toast(ptErr(e)); }
  selectPeriod(periodISO());
  const [p, t] = location.hash.slice(1).split('/');
  SH.page = page || (PG[p] ? p : 'inicio'); if (!page && t && TABS[p]) SH.tab[p] = t;
  if (page === 'diagnostico') { SH.page = 'financas'; SH.tab.financas = 'diagnostico'; }
  goLive(); renderShell(true);
}

// ---------- layout ----------
function sidebar() {
  const t = totals(), recN = CAT.list.length ? recommendations().length : 0, place = [ACC.market.city, ACC.market.state].filter(Boolean).join(' / ') || 'Seu mercado';
  const badge = {produtos: t.falta + t.baixo, financas: 0};
  return `<aside class="side" aria-label="Menu principal">
 <div class="sb-brand">${logo}<span>Prumo</span></div>
 <button class="sb-market" data-page="conta"><i>${initial()}</i><span><b>${esc(ACC.market.name)}</b><small>${esc(place)}</small></span></button>
 <nav class="sb-nav">${PAGES.map(p => `<button data-page="${p.id}" class="${SH.page === p.id ? 'on' : ''}" ${SH.page === p.id ? 'aria-current="page"' : ''}>${icon(p.i)}<span>${p.t}</span>${badge[p.id] ? `<em title="${badge[p.id]} para repor">${badge[p.id]}</em>` : ''}</button>`).join('')}</nav>
 ${recN ? `<button class="sb-tip" data-page="produtos/precos">${icon('sparkle')}<span><b>${recN} ${recN === 1 ? 'preço sugerido' : 'preços sugeridos'}</b><small>Ver o ganho possível</small></span></button>` : ''}
 <div class="sb-foot"><button data-page="conta" class="${SH.page === 'conta' ? 'on' : ''}">${icon('user')}<span>Minha conta</span></button><button data-signout>${icon('out')}<span>Sair</span></button></div>
</aside>`;
}
function bottomNav() {
  return `<nav class="bnav" aria-label="Menu principal">${PAGES.map(p => `<button data-page="${p.id}" class="${SH.page === p.id ? 'on' : ''}" ${SH.page === p.id ? 'aria-current="page"' : ''}>${icon(p.i)}<span>${p.s || p.t}</span></button>`).join('')}</nav>`;
}
function topbar() {
  const t = CAT.list.length;
  const T = {inicio: ['Início', `${ACC.market.name} · ${cap(perLabel(periodISO()))}`], produtos: ['Produtos', t ? `${t} ${t === 1 ? 'produto cadastrado' : 'produtos cadastrados'}` : 'Cadastre o que você vende'],
    loja: ['Mapa da loja', CAT.map ? `${fmtM(CAT.map.width_m * CAT.map.depth_m)} m² · ${holders().length} pontos de venda` : 'Desenhe a planta'], financas: ['Finanças', cap(perLabel(SH.period))],
    aprender: ['Aprender', 'Lições escolhidas pelo seu teste e pelo diagnóstico'], conta: ['Minha conta', ACC.user.email]}[SH.page];
  const tools = SH.page === 'financas' ? `<label class="per"><span class="vh">Mês</span><select id="period" aria-label="Mês">${periodOptions()}</select></label><span id="savestate">${saveState()}</span>`
    : SH.page === 'produtos' ? `${UI.btn('Importar planilha', 'data-import', 'gh', 'restock')}${UI.btn('Novo produto', 'data-newprod=""', 'pri', 'plus')}` : '';
  return `<header class="sh-top"><div class="tt"><h1>${esc(T[0])}</h1><span>${esc(T[1])}</span></div>
 <div class="tools">${tools}<span id="livedot" class="${CAT.live ? 'live on' : 'live'}" title="Atualiza sozinho quando outro aparelho muda algo"><i></i>Ao vivo</span><button class="av" data-page="conta" aria-label="Minha conta">${initial()}</button></div></header>`;
}
const PG = {inicio: pInicio, produtos: pProdutos, loja: pLoja, financas: pFinancas, aprender: pAprender, conta: pConta};
function renderShell(top) {
  if (!PG[SH.page]) SH.page = 'inicio';
  const sc = document.getElementById('main')?.scrollTop || 0, foc = document.activeElement?.id;
  app.className = 'shell';
  app.innerHTML = `${sidebar()}<div class="sh-main">${topbar()}<main id="main" class="sh-body"><div class="sh-in">${PG[SH.page]()}</div></main></div>${bottomNav()}`;
  const m = document.getElementById('main'); if (m) m.scrollTop = top ? 0 : sc;
  const h = SH.page + (TABS[SH.page] ? '/' + SH.tab[SH.page] : '');
  if (location.hash.slice(1) !== h) history.replaceState(null, '', location.pathname + '#' + h);
  if (top) { const t = app.querySelector('.sh-top h1'); if (t) { t.tabIndex = -1; t.focus({preventScroll: true}); } }
  else if (foc) document.getElementById(foc)?.focus({preventScroll: true});
  save();
}
const dec = v => (+v).toLocaleString('pt-BR', {maximumFractionDigits: 1});
const tabbed = (page, body) => `${UI.tabs(TABS[page].map(t => ({...t, n: page === 'produtos' && t.id === 'precos' && CAT.list.length ? recommendations().length : 0})), SH.tab[page], 'data-tab')}<div class="tabbody">${body}</div>`;

// ---------- Início ----------
// ---------- getting started: a checklist with progress (DEC-011) ----------
const todoKey = () => 'prumo-todo-' + (ACC.market?.id || '');
const todoFlags = () => { try { return JSON.parse(localStorage.getItem(todoKey()) || '{}'); } catch (e) { return {}; } };
function setTodo(k) { const f = todoFlags(); if (f[k]) return; f[k] = true; try { localStorage.setItem(todoKey(), JSON.stringify(f)); } catch (e) {} }
function todoItems() {
  const F = todoFlags(), diag = Object.keys(SH.rows || {}).length > 0, std = isStdMap(), nx = recs().find(l => !S.ls[l.id]);
  return [
    {t: 'Criar a conta', d: 'Conta criada com sucesso. Seus números ficam guardados só para você.', done: true},
    {t: 'Fazer o primeiro diagnóstico', d: diag ? 'Diagnóstico salvo. Volte todo mês para comparar.' : 'Informe a venda e as despesas do mês para ver a saúde do mercado.', done: diag,
      act: diag ? '' : UI.btn('Fazer agora', 'data-page="financas/dados"', 'pri')},
    {t: 'Conferir a planta da loja', d: !std ? 'Planta ajustada ao seu mercado.' : F.mapOk ? 'Usando a planta padrão. Ajuste quando quiser, aos poucos.' : 'Já vem uma planta pronta. Ajuste as medidas e o lugar das gôndolas, ou use como está e melhore com o tempo.', done: !std || !!F.mapOk,
      act: `${UI.btn('Ajustar a planta', 'data-mapadjust', 'pri')}${UI.btn('Usar como está', 'data-mapok', 'gh')}`},
    {t: 'Cadastrar os produtos', d: CAT.list.length ? `${num(CAT.list.length)} produtos cadastrados.` : 'Custo, preço, estoque e quanto vende. Dá para trazer tudo de uma planilha.', done: CAT.list.length > 0,
      act: `${UI.btn('Importar planilha', 'data-import', 'pri')}${UI.btn('Um por um', 'data-newprod=""', 'gh', 'plus')}`},
    {t: 'Registrar o primeiro fechamento de caixa', d: REG.list.length ? 'Fechamentos registrados. Veja qual caixa vende mais em Finanças › Caixas.' : 'No fim do dia, quanto cada caixa recebeu e quantas vendas passaram.', done: REG.list.length > 0,
      act: UI.btn('Registrar fechamento', 'data-closing=""', 'pri')},
    {t: 'Revisar os preços sugeridos', d: F.prices ? 'Preços revisados.' : CAT.list.length ? 'O sistema compara a margem com a meta e sugere preço por curva ABC.' : 'Fica disponível depois de cadastrar os produtos.', done: !!F.prices,
      act: CAT.list.length ? UI.btn('Ver preços', 'data-page="produtos/precos"', 'pri') : ''},
    {t: 'Ler a primeira lição', d: Object.keys(S.ls || {}).length ? 'Lição concluída. Tem mais em Aprender.' : 'Lições curtas, escolhidas pelo seu teste e pelo diagnóstico.', done: Object.keys(S.ls || {}).length > 0,
      act: nx ? UI.btn('Ler agora', `data-les="${esc(nx.id)}"`, 'pri') : ''}
  ];
}
function todoCard() {
  const it = todoItems(), n = it.filter(x => x.done).length, p = Math.round(n / it.length * 100), next = it.findIndex(x => !x.done);
  if (n === it.length) return '';
  const cheer = p < 35 ? 'Bom começo. Cada passo deixa os números do seu mercado mais certos.' : p < 70 ? 'Você está indo bem. Mais alguns passos e o Prumo passa a enxergar o mercado inteiro.' : 'Falta pouco. Termine para ver margem, curva ABC e caixas completos.';
  return UI.card({cls: 'todo', body: `<div class="todoh"><div><p class="eyebrow">${SH.welcome ? 'Conta criada com sucesso' : 'Primeiros passos'}</p><h2>${SH.welcome ? `Bem-vindo, ${esc(ACC.market.name)}` : 'Monte o retrato do seu mercado'}</h2><p class="lead">${cheer}</p></div>
   <div class="todop" role="img" aria-label="${p}% concluído"><b class="num">${p}%</b><span>concluído · ${n} de ${it.length}</span>${UI.meter(p, 100)}</div></div>
   <ul class="todol">${it.map((x, i) => `<li class="${x.done ? 'done' : ''}${i === next ? ' next' : ''}"><i aria-hidden="true">${x.done ? '✓' : ''}</i><div><b>${x.t}</b><span>${x.d}</span>${!x.done && i === next && x.act ? `<div class="row2">${x.act}</div>` : ''}</div>${x.done ? UI.chip('Concluído', 'ok') : i === next ? UI.chip('Próximo passo', 'warn') : x.act ? `<span class="tact">${x.act.replace(/btn pri/g, 'btn gh')}</span>` : ''}</li>`).join('')}</ul>
   ${CAT.list.length ? '' : `<p class="todox mut sm">Quer ver tudo funcionando antes? <button type="button" class="link" data-sample>Carregar um mercado de exemplo</button> (89 produtos e 60 dias de caixa; dá para apagar em Minha conta).</p>`}`});
}
function shopCard() {
  if (!CAT.map) return '';
  const std = isStdMap();
  return UI.card({title: 'Sua loja', sub: `${std ? 'Planta padrão · ' : ''}${fmtM(CAT.map.width_m * CAT.map.depth_m)} m² · ${checkouts().length} caixas`, actions: `<button class="link" data-page="loja">Abrir mapa</button>`,
    body: `<button class="minimap" data-page="loja" aria-label="Abrir o mapa da loja">${mapSVG({mini: true, labels: true})}</button>
     <div class="shopf"><p class="mut sm">${std ? 'Pode usar assim e ir ajustando com o tempo: medidas, gôndolas, caixas, entrada e saída.' : 'Clique para ver onde vende mais e o que precisa repor.'}</p>${UI.btn(std ? 'Ajustar a planta' : 'Editar planta', 'data-mapadjust', 'gh', 'edit')}</div>`});
}
function pInicio() {
  const {K} = analyze(), a = confidence();
  const diag = UI.card({title: `Diagnóstico de ${perLabel(SH.period)}`, actions: `<button class="link" data-page="financas/diagnostico">Abrir</button>`,
    body: `<div class="dmini"><div class="dconf"><b class="num">${a}%</b><span>de confiança</span>${UI.meter(a, 100)}</div><ul>${K.filter(k => k.I.core).map(k => `<li><span>${esc(k.I.label)}</span><b class="num">${k.c ? esc(k.c.show) : '—'}</b>${k.c && k.b?.chip ? UI.chip(esc(k.b.chip), k.b.sev || 'ok') : UI.chip('sem dado', 'lock')}</li>`).join('')}</ul></div>`});
  const ord = recs(), nx = ord.find(l => !S.ls[l.id]);
  const lesson = nx ? UI.card({title: 'Próxima lição', actions: `<button class="link" data-page="aprender">Todas</button>`, body: `<div class="nl"><div><span class="mut sm">Nível ${nx.level} · ${nx.minutes} min · ${esc(nx.why)}</span><b>${esc(nx.title)}</b></div>${UI.btn('Ler agora', `data-les="${esc(nx.id)}"`, 'gh')}</div>`}) : '';
  if (!CAT.list.length) return `${todoCard()}<div class="cols2">${shopCard()}${diag}</div>${lesson}`;
  const t = totals(), sim = simulate('rec'), rc = recommendations(), gain = sim.prof1 - sim.prof0;
  const att = [
    ['falta', t.falta, 'Em falta', 'Não tem na prateleira', 'bad'], ['repor', t.baixo, 'Estoque baixo', 'Acaba em menos de uma semana', 'bad'],
    ['margem', t.loss + t.lowm, 'Margem abaixo da meta', t.loss ? `${t.loss} vendendo abaixo do custo` : 'Preço não cobre a meta da categoria', 'warn'],
    ['excesso', t.excesso, 'Estoque em excesso', `${brl(t.excessCost)} parados a mais que ${CR().stock.highCoverDays} dias`, 'warn'], ['parado', t.parado, 'Sem venda', `${brl(t.paradoCost)} em produto que não gira`, 'lock']
  ].filter(x => x[1]);
  return `${todoCard()}${UI.stats([
    {label: 'Venda estimada/mês', value: brl(t.rev), sub: 'pelo cadastro de produtos'},
    {label: 'Lucro bruto/mês', value: brl(t.profit), sub: `margem de ${pct(t.margin)}`},
    {label: 'Estoque a preço de custo', value: brl(t.stockCost), sub: `${t.n} produtos`},
    {label: 'Para repor agora', value: t.falta + t.baixo, sub: t.falta ? `${t.falta} em falta` : 'estoque baixo', tone: t.falta + t.baixo ? 'bad' : ''}])}
  <div class="cols2">
  ${UI.card({title: 'Precisa de atenção', body: att.length ? `<ul class="lst">${att.map(([f, n, tt, d, tone]) => `<li><button class="lrow" data-golist="${f}"><span class="lt"><b>${tt}</b><small>${d}</small></span>${UI.chip(n, tone)}${icon('arrow', 'ar')}</button></li>`).join('')}</ul>` : '<p class="mut">Nada urgente. Estoque e margens em dia.</p>'})}
  ${UI.card({title: 'Mapa da loja', sub: 'Onde vende mais', actions: `<button class="link" data-page="loja">Abrir mapa</button>`, body: CAT.map ? `<button class="minimap" data-page="loja" aria-label="Abrir o mapa da loja">${mapSVG({mini: true})}</button>` : UI.empty({art: 'map', title: 'Planta ainda não desenhada', action: UI.btn('Desenhar', 'data-page="loja"', 'gh')})})}
  </div>
  ${regHome()}
  ${rc.length ? UI.card({title: 'Ganho possível com os preços sugeridos', cls: 'gain', actions: UI.btn('Ver sugestões', 'data-page="produtos/precos"', 'pri'),
    body: `<div class="gainb"><div><b class="big num ${gain >= 0 ? 'up' : 'down'}">${brlS(gain)}</b><span class="mut sm">por mês de lucro bruto, em ${rc.length} ${rc.length === 1 ? 'produto' : 'produtos'}</span></div><ul class="mini2">${rc.slice(0, 3).map(({p, s}) => `<li><span>${esc(p.name)}</span><span class="num">${brl2(p.price)} → <b>${brl2(s.price)}</b></span></li>`).join('')}</ul></div>`}) : ''}
  <div class="cols2">${diag}${lesson}</div>`;
}

function regHome() {
  const S = regSummary(rangeOf('30')); if (!S.tot) return '';
  const top = S.cks[0];
  return UI.card({title: 'Caixas · últimos 30 dias', cls: 'mt', actions: `<button class="link" data-page="financas/caixas">Ver caixas</button>`,
    body: `<div class="cols2 tight"><div>${UI.stats([{label: 'Venda', value: brl(S.tot), sub: S.delta === null ? '' : `${signed(S.delta * 100, x => dec(x) + '%')} vs. 30 dias antes`}, {label: 'Ticket médio', value: brl2(S.ticket), sub: `${num(S.rec)} vendas`}, {label: 'Mais vendeu', value: esc(top.name), sub: `${pct(top.share, 0)} da venda`}])}</div><div>${ckRank(S, 6)}</div></div>`});
}

// ---------- Produtos ----------
const ST_FILTERS = [{id: 'todos', t: 'Todos'}, {id: 'repor', t: 'Repor'}, {id: 'excesso', t: 'Excesso'}, {id: 'parado', t: 'Sem venda'}, {id: 'margem', t: 'Margem baixa'}, {id: 'semlugar', t: 'Sem lugar'}];
function matchSt(p, f, m, st) {
  if (f === 'todos') return true;
  if (f === 'repor') return st.id === 'falta' || st.id === 'baixo';
  if (f === 'falta') return st.id === 'falta';
  if (f === 'margem') return +p.price <= +p.cost || lowMargin(p, m);
  if (f === 'semlugar') return !p.spot || !holders().some(e => e.id === p.spot);
  return st.id === f;
}
function filtered() {
  const {byId} = abc(), F = SH.f, q = F.q.trim().toLowerCase();
  let rows = CAT.list.map(p => { const m = metrics(p); return {p, m, st: stockStatus(p, m), c: byId.get(p.id)}; })
    .filter(r => (!q || r.p.name.toLowerCase().includes(q) || (r.p.barcode || '').includes(q)) && (!F.cat || r.p.category === F.cat) && matchSt(r.p, F.st, r.m, r.st));
  const S2 = {rev: (a, b) => b.m.rev - a.m.rev, name: (a, b) => a.p.name.localeCompare(b.p.name, 'pt-BR'), margin: (a, b) => (a.m.margin ?? 9) - (b.m.margin ?? 9), cover: (a, b) => a.m.cover - b.m.cover, status: (a, b) => a.st.rank - b.st.rank || b.m.rev - a.m.rev};
  return rows.sort(S2[F.sort] || S2.rev);
}
function marginChip(p, m) {
  if (m.margin === null) return UI.chip('sem preço', 'lock');
  const tone = +p.price <= +p.cost ? 'bad' : lowMargin(p, m) ? 'warn' : 'ok';
  return `<span class="chip c-${tone}" data-tip="${esc(`Meta de ${p.category}: ${pct(catTarget(p.category))}`)}">${pct(m.margin)}</span>`;
}
function prodTable() {
  const rows = filtered();
  if (!rows.length) return UI.empty({art: 'search', title: 'Nenhum produto com esse filtro', text: 'Mude a busca ou escolha outro filtro.'});
  return `<div class="ptab" role="table" aria-label="Produtos"><div class="ph" role="row"><span role="columnheader">Produto</span><span role="columnheader">Lugar</span><span role="columnheader" class="r">Custo</span><span role="columnheader" class="r">Preço</span><span role="columnheader" class="r">Margem</span><span role="columnheader" class="r">Estoque</span><span role="columnheader" class="r">Venda/mês</span><span role="columnheader">Curva</span><span role="columnheader">Situação</span></div>
  ${rows.map(({p, m, st, c}) => `<button class="pr" role="row" data-prod="${p.id}"><span class="pn" role="cell"><b>${esc(p.name)}</b><small>${esc(p.category)}</small></span><span class="pl" role="cell">${esc(spotName(p.spot) || '—')}</span><span class="r num" role="cell" data-l="Custo">${brl2(p.cost)}</span><span class="r num" role="cell" data-l="Preço"><b>${brl2(p.price)}</b></span><span class="r" role="cell" data-l="Margem">${marginChip(p, m)}</span><span class="r num" role="cell" data-l="Estoque">${qty(p.stock, p.unit)}<small>${coverText(m.cover)}</small></span><span class="r num" role="cell" data-l="Venda/mês">${brl(m.rev)}<small>${qty(p.sales_month, p.unit)}</small></span><span role="cell">${UI.curve(c)}</span><span role="cell">${UI.chip(st.t, st.tone)}</span></button>`).join('')}</div>
  <p class="mut sm tfoot">${rows.length} de ${CAT.list.length} produtos</p>`;
}
function tabEstoque() {
  const t = totals(), all = CAT.list.map(p => { const m = metrics(p); return {p, m, st: stockStatus(p, m)}; });
  const cnt = f => all.filter(r => matchSt(r.p, f, r.m, r.st)).length;
  return `${UI.stats([{label: 'Produtos', value: t.n, sub: `${allCategories().filter(c => CAT.list.some(p => p.category === c)).length} categorias`}, {label: 'Estoque a custo', value: brl(t.stockCost), sub: `${brl(t.excessCost + t.paradoCost)} em excesso ou parado`},
    {label: 'Margem média', value: pct(t.margin), sub: 'ponderada pela venda'}, {label: 'Para repor', value: t.falta + t.baixo, tone: t.falta + t.baixo ? 'bad' : '', sub: `${t.falta} em falta`}])}
  ${UI.card({body: `<div class="ptools"><label class="srch">${icon('search')}<span class="vh">Buscar</span><input id="psearch" type="search" placeholder="Buscar por nome ou código" value="${esc(SH.f.q)}" autocomplete="off"></label>
   <select id="pcat" aria-label="Categoria"><option value="">Todas as categorias</option>${allCategories().map(c => `<option ${SH.f.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
   ${UI.btn('Exportar', 'data-export', 'gh')}<select id="psort" aria-label="Ordenar"><option value="rev" ${SH.f.sort === 'rev' ? 'selected' : ''}>Mais vendidos</option><option value="status" ${SH.f.sort === 'status' ? 'selected' : ''}>Situação do estoque</option><option value="cover" ${SH.f.sort === 'cover' ? 'selected' : ''}>Acaba primeiro</option><option value="margin" ${SH.f.sort === 'margin' ? 'selected' : ''}>Menor margem</option><option value="name" ${SH.f.sort === 'name' ? 'selected' : ''}>Nome (A–Z)</option></select></div>
   ${UI.seg('pst', ST_FILTERS.map(f => ({...f, n: f.id === 'todos' ? undefined : cnt(f.id)})), SH.f.st, 'Filtrar por situação')}
   <div id="ptable">${prodTable()}</div>`})}`;
}
function tabCategorias() {
  const cs = categories(), {byId} = abc(), tot = cs.reduce((s, c) => s + c.rev, 0) || 1;
  return `<div class="cols2">${UI.card({title: 'Venda por categoria', sub: 'por mês', body: CH.hbars(cs.map(c => ({label: c.id, value: c.rev, right: pct(c.rev / tot, 0), tip: `${c.id}\n${brl(c.rev)}/mês · ${pct(c.rev / tot)} da venda`})))})}
  ${UI.card({title: 'Margem por categoria', sub: 'o traço é a meta da categoria', body: CH.hbars(cs.map(c => ({label: c.id, value: c.margin, target: c.target, right: pct(c.margin), cls: c.margin < c.target - CR().lowMarginGap ? 'bwarn' : '', tip: `${c.id}\nMargem ${pct(c.margin)} · meta ${pct(c.target)}`})), {fmt: v => pct(v), max: Math.max(0.5, ...cs.map(c => c.margin))})})}</div>
  <div class="exps">${cs.map(c => UI.exp({id: 'cat-' + c.id, title: `${esc(c.id)}`, meta: `${c.items.length} itens · ${brl(c.rev)}/mês · margem ${pct(c.margin)}${c.low ? ` · <span class="tbad">${c.low} para repor</span>` : ''}`,
    body: `${UI.stats([{label: 'Venda/mês', value: brl(c.rev)}, {label: 'Lucro bruto', value: brl(c.profit)}, {label: 'Estoque a custo', value: brl(c.stockCost)}, {label: 'Itens curva A', value: c.A}])}
    <div class="mtab">${c.items.map(p => ({p, m: metrics(p)})).sort((a, b) => b.m.rev - a.m.rev).map(({p, m}) => `<button class="mrow" data-prod="${p.id}"><span>${UI.curve(byId.get(p.id))} ${esc(p.name)}</span><span class="num">${brl2(p.price)}</span>${marginChip(p, m)}<span class="num">${brl(m.rev)}</span>${UI.chip(stockStatus(p, m).t, stockStatus(p, m).tone)}</button>`).join('')}</div>`})).join('')}</div>`;
}
function simOut() {
  const t = simulate(SH.simMode === 'rec' ? 'rec' : SH.sim);
  return CH.compare([{label: 'Venda por mês', a: t.rev0, b: t.rev1}, {label: 'Lucro bruto por mês', a: t.prof0, b: t.prof1}, {label: 'Margem', a: t.m0, b: t.m1, fmt: v => pct(v), dfmt: d => signed(d * 100, x => x.toLocaleString('pt-BR', {maximumFractionDigits: 1}) + ' p.p.')}], {la: 'Hoje', lb: SH.simMode === 'rec' ? 'Com as sugestões' : 'Com o seu ajuste'});
}
function tabPrecos() {
  const {rows, tot} = abc(), A = CR().abc, cur = CR().curves, rc = recommendations();
  const per = ['A', 'B', 'C'].map(c => { const r = rows.filter(x => x.curve === c); return {c, n: r.length, share: r.reduce((s, x) => s + x.rev, 0) / (tot || 1)}; });
  const sim = CR().simulator;
  return `${UI.card({title: 'Curva ABC dos seus produtos', sub: `${rows.length} produtos, do que mais vende para o que menos vende`, body: `${CH.pareto(rows.slice(0, 60).map(r => ({name: r.p.name, rev: r.rev, cum: r.cum, curve: r.curve})), A)}${rows.length > 60 ? `<p class="mut sm">Mostrando os 60 que mais vendem.</p>` : ''}
   <div class="abct">${per.map(x => `<div class="abcc">${UI.curve(x.c)}<div><b>${x.n} ${x.n === 1 ? 'produto' : 'produtos'} · ${pct(x.share, 0)} da venda</b><small>${esc(cur[x.c].strategy)}</small></div></div>`).join('')}</div>`})}
  ${UI.card({title: 'Simulador de preços', sub: 'O que acontece com a venda e o lucro se você mudar os preços', cls: 'mt', body: `${UI.seg('sim', [{id: 'rec', t: 'Sugestões do sistema'}, {id: 'man', t: 'Ajuste por curva'}], SH.simMode, 'Tipo de simulação')}
   ${SH.simMode === 'man' ? `<div class="sliders">${['A', 'B', 'C'].map(c => `<label class="sld">${UI.curve(c)}<span>Curva ${c}</span><input type="range" min="${sim.min}" max="${sim.max}" step="1" value="${SH.sim[c]}" data-sim="${c}" aria-label="Mudança de preço na curva ${c}"><output id="so-${c}" class="num">${signed(SH.sim[c], x => x + '%')}</output></label>`).join('')}</div>` : ''}
   <div id="simout">${simOut()}</div>
   ${UI.exp({id: 'how', title: 'Como o sistema calcula', body: `<p class="sm">O preço sugerido parte da <b>meta de margem da categoria</b> e muda conforme a curva: curva A fica ${pct(-cur.A.marginShift, 0)} abaixo da meta (preço que atrai cliente), curva C fica ${pct(cur.C.marginShift, 0)} acima (o cliente compara pouco). A mudança de cada vez é limitada a ${pct(cur.A.maxChange, 0)} na A, ${pct(cur.B.maxChange, 0)} na B e ${pct(cur.C.maxChange, 0)} na C, e o preço termina em 9.</p>
   <p class="sm" style="margin-top:8px">Na projeção, cada 1% de aumento reduz a quantidade vendida em ${dec(-cur.A.elasticity)}% na curva A, ${dec(-cur.B.elasticity)}% na B e ${dec(-cur.C.elasticity)}% na C. É uma estimativa: confira as vendas no mês seguinte.</p>`})}`})}
  ${UI.card({title: `Preços sugeridos`, sub: rc.length ? `${rc.length} ${rc.length === 1 ? 'produto' : 'produtos'}, do maior ganho para o menor` : '', cls: 'mt', actions: rc.length ? UI.btn(`Aplicar todos (${rc.length})`, 'data-applyall', 'pri') : '',
    body: rc.length ? `<div class="recs">${rc.map(({p, s}) => { const g = s.prof1 - s.prof0; return `<div class="rec"><div class="rh"><button class="link strong" data-prod="${p.id}">${esc(p.name)}</button>${UI.curve(s.curve)}${s.loss ? UI.chip('abaixo do custo', 'bad') : ''}</div>
      <div class="rp"><span class="num"><s>${brl2(p.price)}</s> → <b>${brl2(s.price)}</b> <em class="${s.dp > 0 ? 'up' : 'down'}">${pctS(s.dp)}</em></span><span class="mut sm">margem ${pct(s.m0)} → ${pct(s.m1)}</span></div>
      <p class="rw sm">${esc(s.why)}</p><div class="rg"><span class="num ${g >= 0 ? 'up' : 'down'}" data-tip="${esc(`Venda: ${brl(s.rev0)} → ${brl(s.rev1)}/mês\nQuantidade: ${num(s.q0)} → ${num(s.q1)}/mês`)}">${brlS(g)}/mês de lucro</span>${UI.btn('Aplicar', `data-apply="${p.id}"`, 'gh')}</div></div>`; }).join('')}</div>`
      : '<p class="mut">Todos os preços estão dentro da meta. Volte aqui quando o custo mudar.</p>'})}`;
}
function pProdutos() {
  if (!CAT.list.length) return UI.card({body: UI.empty({art: 'box', title: 'Cadastre os produtos do mercado', text: 'Custo, preço, estoque e quanto vende por mês. Com isso o Prumo calcula margem, curva ABC, sugere preços e mostra no mapa onde falta mercadoria.',
    action: `<div class="row2">${UI.btn('Importar planilha', 'data-import', 'pri')}${UI.btn('Um por um', 'data-newprod=""', 'gh', 'plus')}</div>`})});
  if (SH.tab.produtos === 'precos') setTodo('prices');
  const T = {estoque: tabEstoque, categorias: tabCategorias, precos: tabPrecos};
  return tabbed('produtos', (T[SH.tab.produtos] || tabEstoque)());
}

// ---------- Finanças / Aprender ----------
function catFill() {
  if (!CAT.list.length) return '';
  const t = totals(), cmv = CAT.list.reduce((s, p) => s + (+p.cost || 0) * (+p.sales_month || 0), 0);
  return UI.card({title: 'Usar os números do cadastro de produtos', cls: 'mt', sub: 'Estimativas a partir do que você cadastrou. Use se não tiver o número do sistema do caixa.',
    body: `<div class="row2 wrap2">${UI.stat({label: 'Venda do mês', value: brl(t.rev)})}${UI.stat({label: 'Custo do que vendeu', value: brl(cmv)})}${UI.stat({label: 'Estoque a custo', value: brl(t.stockCost)})}</div>${UI.btn('Preencher com estes valores', 'data-usecat', 'gh')}`});
}
function regFill() {
  const m = SH.period; if (!m) return '';
  const to = isoDay(new Date(+m.slice(0, 4), +m.slice(5, 7), 0)), rows = regIn(m, to); if (!rows.length) return '';
  const tot = rows.reduce((s, r) => s + r.total, 0), rec = rows.reduce((s, r) => s + r.receipts, 0), days = new Set(rows.map(r => r.day)).size;
  return UI.card({title: 'Usar os fechamentos de caixa', cls: 'mt', sub: `${days} ${days === 1 ? 'dia' : 'dias'} com fechamento em ${perLabel(m)}. É o número mais confiável de venda e de número de vendas.`,
    body: `<div class="row2 wrap2">${UI.stat({label: 'Venda do mês', value: brl(tot)})}${UI.stat({label: 'Número de vendas', value: num(rec)})}${UI.stat({label: 'Ticket médio', value: rec ? brl2(tot / rec) : '—'})}</div>${UI.btn('Preencher venda e número de vendas', `data-usereg="${Math.round(tot)}|${rec}"`, 'pri')}`});
}
function pFinancas() {
  const T = {diagnostico: pDiag, caixas: pCaixas, plano: pPlano, historico: pHistorico, dados: () => pDados() + regFill() + catFill()};
  return tabbed('financas', (T[SH.tab.financas] || pDiag)());
}
function pAprender() { return pLicoes(); }

// ---------- product sheet ----------
function openSheet(html) { dlg.className = 'sheet'; dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); }
dlg.addEventListener('close', () => { dlg.className = ''; if (CAT.pending) liveRefresh(); });
function openProduct(id, spot) {
  const p = id ? CAT.list.find(x => x.id === id) : {name: '', category: SH.f.cat || '', unit: 'un', cost: '', price: '', stock: '', min_stock: '', sales_month: '', spot: spot || '', barcode: ''};
  if (!p) return;
  const spots = [{id: '', t: 'Sem lugar no mapa'}, ...holders().map(e => ({id: e.id, t: e.name}))];
  openSheet(`<form class="auth psheet" id="f-prod" data-own novalidate data-id="${p.id || ''}">
  <div class="shh"><div><p class="eyebrow">${p.id ? 'Editar produto' : 'Novo produto'}</p><h2>${p.id ? esc(p.name) : 'Cadastrar produto'}</h2></div><button type="button" class="iconbtn" data-close aria-label="Fechar">${icon('x')}</button></div>
  <div class="shb"><div class="fm">
   ${UI.field({id: 'p-name', label: 'Nome', value: p.name, attrs: 'required maxlength="120" autocomplete="off"'})}
   <div class="two2"><label for="p-cat">Categoria<input id="p-cat" list="p-cats" value="${esc(p.category)}" required maxlength="60" autocomplete="off"><datalist id="p-cats">${allCategories().map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
   ${UI.select({id: 'p-unit', label: 'Vendido por', value: p.unit, options: CR().units.map(u => ({id: u.id, t: u.label}))})}</div>
   <div class="two2">${UI.field({id: 'p-cost', label: 'Custo', value: numIn(p.cost), attrs: 'inputmode="decimal" required', prefix: 'R$'})}${UI.field({id: 'p-price', label: 'Preço de venda', value: numIn(p.price), attrs: 'inputmode="decimal" required', prefix: 'R$'})}</div>
   <div id="p-calc" class="pcalc" aria-live="polite"></div>
   <div class="two2">${UI.field({id: 'p-stock', label: 'Estoque agora', value: numIn(p.stock), attrs: 'inputmode="decimal"'})}${UI.field({id: 'p-min', label: 'Estoque mínimo', value: numIn(p.min_stock), attrs: 'inputmode="decimal"', hint: 'Abaixo disso, avisa para repor'})}</div>
   ${p.id ? `<div class="restock"><span>Chegou mercadoria?</span><input id="p-add" inputmode="decimal" placeholder="Quantidade" aria-label="Quantidade que chegou"><button type="button" class="btn gh sm" data-addstock>${icon('restock')}Somar ao estoque</button></div>` : ''}
   ${UI.field({id: 'p-sales', label: 'Vende por mês', value: numIn(p.sales_month), attrs: 'inputmode="decimal"', hint: 'Quantidade média. Define a curva ABC e quantos dias o estoque dura.'})}
   <div class="two2">${UI.select({id: 'p-spot', label: 'Onde fica na loja', value: p.spot || '', options: spots})}${UI.field({id: 'p-code', label: 'Código de barras', value: p.barcode || '', attrs: 'inputmode="numeric" maxlength="32" autocomplete="off"'})}</div>
  </div><p class="err" id="p-err" role="alert"></p></div>
  <div class="shf">${p.id ? `<button type="button" class="btn gh danger sm" data-delprod>${icon('trash')}Excluir</button>` : ''}<span class="sp"></span><button type="button" class="btn gh" data-close>Cancelar</button><button type="submit" class="btn pri" id="p-save">Salvar</button></div></form>`);
  calcPreview(); (p.id ? null : document.getElementById('p-name'))?.focus();
}
function calcPreview() {
  const el = document.getElementById('p-calc'); if (!el) return;
  const cost = parseNum(document.getElementById('p-cost').value), price = parseNum(document.getElementById('p-price').value), cat = document.getElementById('p-cat').value.trim();
  if (!(cost > 0) || !(price > 0)) { el.innerHTML = '<span class="mut sm">Informe custo e preço para ver a margem.</span>'; return; }
  const m = (price - cost) / price, mk = (price - cost) / cost, tg = catTarget(cat), id = document.getElementById('f-prod').dataset.id;
  const curve = id ? abc().byId.get(id) : 'C', s = suggest({cost, price, category: cat || 'Outros', sales_month: parseNum(document.getElementById('p-sales').value) || 0}, curve);
  const tone = price <= cost ? 'bad' : m < tg - CR().lowMarginGap ? 'warn' : 'ok';
  el.innerHTML = `<div class="pc1"><span>Margem</span><b class="num">${pct(m)}</b>${UI.chip(price <= cost ? 'prejuízo' : m < tg - CR().lowMarginGap ? 'abaixo da meta' : 'dentro da meta', tone)}</div>
   <div class="pc1"><span>Markup</span><b class="num">${pct(mk)}</b><span class="mut sm">lucro de ${brl2(price - cost)} por ${CR().units.find(u => u.id === document.getElementById('p-unit').value)?.label || 'unidade'}</span></div>
   <div class="pc1"><span>Meta</span><b class="num">${pct(tg)}</b>${s ? `<button type="button" class="link" data-useprice="${s.price}">Usar preço sugerido ${brl2(s.price)}${curve ? ` (curva ${curve})` : ''}</button>` : '<span class="mut sm">preço em linha com a meta</span>'}</div>`;
}
async function submitProduct(f) {
  const v = id => document.getElementById(id).value.trim(), n = id => parseNum(v(id));
  const err = document.getElementById('p-err'), p = {id: f.dataset.id || null, name: v('p-name'), category: v('p-cat'), unit: v('p-unit'), cost: n('p-cost'), price: n('p-price'), stock: n('p-stock') ?? 0, min_stock: n('p-min') ?? 0, sales_month: n('p-sales') ?? 0, spot: v('p-spot'), barcode: v('p-code')};
  if (!p.name) return err.textContent = 'Informe o nome do produto.';
  if (!p.category) return err.textContent = 'Escolha ou digite uma categoria.';
  if (p.cost === null || p.cost < 0) return err.textContent = 'Informe o custo (pode ser 0).';
  if (p.price === null || p.price < 0) return err.textContent = 'Informe o preço de venda.';
  if (p.min_stock < 0 || p.sales_month < 0) return err.textContent = 'Estoque mínimo e venda por mês não podem ser negativos.';
  const b = document.getElementById('p-save'); b.disabled = true; b.textContent = 'Salvando…';
  try { await saveProduct(p); dlg.close(); toast(p.id ? 'Produto atualizado.' : 'Produto cadastrado.'); renderShell(false); }
  catch (e) { err.textContent = ptErr(e); b.disabled = false; b.textContent = 'Salvar'; }
}
function askConfirm(title, text, ok = 'Confirmar', danger = false) {
  return new Promise(res => {
    openSheet(`<div class="dlg cfm"><h2>${title}</h2><p>${text}</p><div class="acts" style="gap:10px"><button class="btn gh" data-cfm="0">Cancelar</button><button class="btn ${danger ? 'dangerpri' : 'pri'}" data-cfm="1">${ok}</button></div></div>`);
    dlg.className = 'small';
    const h = e => { const b = e.target.closest('[data-cfm]'); if (!b && e.target !== dlg) return; dlg.removeEventListener('click', h); dlg.close(); res(b?.dataset.cfm === '1'); };
    dlg.addEventListener('click', h);
    dlg.addEventListener('close', () => { dlg.removeEventListener('click', h); res(false); }, {once: true});
  });
}

// ---------- events ----------
app.addEventListener('click', async e => {
  if (!inShell()) return;
  const b = e.target.closest('button, [data-el]'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.page) { SH.welcome = false; return shellGo(d.page); }
  if (d.tab) { SH.tab[SH.page] = d.tab; return renderShell(false); }
  if (d.seg === 'pst') { SH.f.st = d.v; return renderShell(false); }
  if (d.seg === 'heat') { MAPUI.mode = d.v; return renderShell(false); }
  if (d.seg === 'sim') { SH.simMode = d.v; return renderShell(false); }
  if (d.seg === 'regrange') { REGUI.range = d.v; return renderShell(false); }
  if (d.closing !== undefined) { const [ck, day] = d.closing.split('|'); return openClosing(ck || (MAPUI.open && checkouts().some(e => e.id === MAPUI.open) ? MAPUI.open : ''), day); }
  if (d.ckopen) { MAPUI.open = d.ckopen; MAPUI.mode = 'caixas'; return shellGo('loja'); }
  if (b.hasAttribute('data-mapok')) { setTodo('mapOk'); toast('Combinado: a planta padrão fica. Dá para ajustar quando quiser.'); return renderShell(false); }
  if (b.hasAttribute('data-mapadjust')) { MAPUI.edit = true; MAPUI.sel = null; return shellGo('loja'); }
  if (b.hasAttribute('data-mapexport')) return exportMap();
  if (b.hasAttribute('data-mapimport')) return document.getElementById('map-file')?.click();
  if (d.usereg) { const [t, c] = d.usereg.split('|').map(Number); S.d.fat = {on: true, v: [t]}; S.d.cup = {on: true, v: [c]}; scheduleSave(); renderShell(false); return toast('Venda e número de vendas preenchidos pelos fechamentos de caixa.'); }
  if (b.hasAttribute('data-regsample')) { b.disabled = true; try { const n = await sampleClosings(); toast(`${n} fechamentos de exemplo criados. Dá para apagar em Minha conta.`); } catch (er) { toast(ptErr(er)); } return renderShell(false); }
  if (d.golist) { SH.f = {...SH.f, q: '', cat: '', st: d.golist, sort: d.golist === 'repor' || d.golist === 'falta' ? 'cover' : 'rev'}; return shellGo('produtos/estoque'); }
  if (b.hasAttribute('data-import')) return openImport();
  if (b.hasAttribute('data-export')) return exportProducts();
  if (d.prod) return openProduct(d.prod);
  if (d.newprod !== undefined) return openProduct(null, d.newprod);
  if (d.period) { selectPeriod(d.period); SH.tab.financas = 'diagnostico'; return renderShell(true); }
  if (d.go !== undefined) return shellGo('financas/dados');
  if (b.hasAttribute('data-signout')) return signOut();
  if (b.hasAttribute('data-save')) return saveDiagnosis();
  if (d.les) return openLesson(d.les);
  if (d.pw) { const i = document.getElementById(d.pw); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.textContent = show ? 'Ocultar' : 'Mostrar'; return; }
  if (d.tg) { const x = S.d[d.tg]; x.on = !x.on; S.preset = ''; markDirty(); return render(b.id); }
  if (b.hasAttribute('data-usecat')) {
    const t = totals(), cmv = CAT.list.reduce((s, p) => s + (+p.cost || 0) * (+p.sales_month || 0), 0);
    S.d.fat = {on: true, v: [Math.round(t.rev)]}; S.d.cmv = {on: true, v: [Math.round(cmv)]}; S.d.est = {on: true, v: [Math.round(t.stockCost)]};
    scheduleSave(); renderShell(false); return toast('Venda, custo e estoque preenchidos pelo cadastro.');
  }
  if (b.hasAttribute('data-sample')) {
    b.disabled = true; b.textContent = 'Carregando…';
    try { await loadSample(); toast('Exemplo carregado: 89 produtos, a planta da loja e 60 dias de caixa.'); } catch (er) { toast(ptErr(er)); }
    return renderShell(false);
  }
  if (d.apply) {
    const p = CAT.list.find(x => x.id === d.apply), s = suggest(p, abc().byId.get(p.id)); if (!s) return;
    b.disabled = true;
    try { await patchProducts([{id: p.id, price: s.price}]); toast(`${p.name}: novo preço ${brl2(s.price)}.`); } catch (er) { toast(ptErr(er)); }
    return renderShell(false);
  }
  if (b.hasAttribute('data-applyall')) {
    const rc = recommendations(), sim = simulate('rec');
    if (!await askConfirm(`Aplicar ${rc.length} preços sugeridos?`, `A projeção é de ${brlS(sim.prof1 - sim.prof0)} por mês de lucro bruto. Você pode mudar qualquer preço depois, produto a produto.`, 'Aplicar preços')) return;
    try { await patchProducts(rc.map(({p, s}) => ({id: p.id, price: s.price}))); toast(`${rc.length} preços atualizados.`); } catch (er) { toast(ptErr(er)); }
    return renderShell(false);
  }
  // store map
  if (b.hasAttribute('data-mapnew')) { CAT.map = {width_m: 20, depth_m: 15, elements: []}; CAT.map.elements = genPlan(20, 15, 5, 3); MAPUI.edit = true; MAPUI.sel = null; saveMapSoon(); return renderShell(false); }
  if (b.hasAttribute('data-mapedit')) { MAPUI.edit = !MAPUI.edit; MAPUI.sel = null; if (!MAPUI.edit) { await saveMapNow(); toast('Planta salva.'); } return renderShell(false); }
  if (d.addel) return addEl(d.addel);
  if (d.spot !== undefined) { MAPUI.open = d.spot || null; return renderShell(false); }
  if (d.el && !MAPUI.edit) { MAPUI.open = MAPUI.open === d.el ? null : d.el; return renderShell(false); }
  const se = MAPUI.edit && selEl();
  if (se && b.hasAttribute('data-elrot')) { [se.w, se.h] = [se.h, se.w]; clampEl(se); saveMapSoon(); return renderShell(false); }
  if (se && b.hasAttribute('data-eldup')) { const c = {...se, id: newId(), name: se.name + ' (cópia)', x: se.x + 0.6, y: se.y + 0.6}; clampEl(c); CAT.map.elements.push(c); MAPUI.sel = c.id; saveMapSoon(); return renderShell(false); }
  if (se && b.hasAttribute('data-eldel')) {
    const n = CAT.list.filter(p => p.spot === se.id);
    if (n.length && !await askConfirm(`Excluir ${esc(se.name)}?`, `${n.length} ${n.length === 1 ? 'produto fica' : 'produtos ficam'} sem lugar no mapa. Você pode posicioná-los de novo depois.`, 'Excluir', true)) return;
    CAT.map.elements = CAT.map.elements.filter(x => x.id !== se.id); MAPUI.sel = null; await saveMapNow();
    if (n.length) await patchProducts(n.map(p => ({id: p.id, spot: null}))).catch(er => toast(ptErr(er)));
    return renderShell(false);
  }
  if (b.hasAttribute('data-wipe')) {
    if (!await askConfirm('Apagar produtos, caixas e planta?', `Isso apaga ${CAT.list.length} produtos, ${REG.list.length} fechamentos de caixa e as mudanças na planta desta conta (ela volta à planta padrão). Não dá para desfazer. O diagnóstico e o histórico continuam.`, 'Apagar tudo', true)) return;
    const r1 = await sb.from('products').delete().eq('market_id', ACC.market.id), r2 = await sb.from('store_maps').delete().eq('market_id', ACC.market.id), r3 = await sb.from('register_closings').delete().eq('market_id', ACC.market.id);
    if (r1.error || r2.error || r3.error) return toast(ptErr(r1.error || r2.error || r3.error));
    CAT.list = []; CAT.map = null; REG.list = []; await ensureMap(); toast('Produtos, fechamentos e planta apagados. A planta voltou ao padrão.'); return renderShell(false);
  }
});
app.addEventListener('input', e => {
  if (!inShell()) return;
  const t = e.target;
  if (t.id === 'psearch') { SH.f.q = t.value; const box = document.getElementById('ptable'); if (box) box.innerHTML = prodTable(); return; }
  if (t.dataset.sim) { SH.sim[t.dataset.sim] = +t.value; document.getElementById('so-' + t.dataset.sim).textContent = signed(+t.value, x => x + '%'); document.getElementById('simout').innerHTML = simOut(); }
});
app.addEventListener('change', async e => {
  if (!inShell()) return;
  const t = e.target;
  if (t.id === 'period') { if (SH.saveT && ACC.dirty) { clearTimeout(SH.saveT); await saveDiagnosis(); } selectPeriod(t.value); return renderShell(false); }
  if (t.id === 'pcat') { SH.f.cat = t.value; return renderShell(false); }
  if (t.id === 'psort') { SH.f.sort = t.value; return renderShell(false); }
  if (t.dataset.qa !== undefined) { S.a[+t.dataset.qa] = t.value === '' ? null : +t.value; scheduleSave(); renderShell(false); return; }
  const se = selEl && MAPUI.edit && CAT.map && selEl();
  if (se && t.id && t.id.startsWith('me-')) {
    if (t.id === 'me-name') se.name = t.value.trim().slice(0, 40) || se.name;
    else if (t.id === 'me-kind') se.kind = t.value;
    else { const v = parseNum(t.value); if (v !== null) se[{'me-x': 'x', 'me-y': 'y', 'me-w': 'w', 'me-h': 'h'}[t.id]] = v; }
    clampEl(se); saveMapSoon(); renderShell(false);
  }
});
app.addEventListener('submit', async e => {
  if (!inShell() || !e.target.dataset.own) return;
  e.preventDefault();
  const id = e.target.id;
  if (id === 'f-market') return saveMarketForm();
  if (id === 'f-pass') return changePassword();
  if (id === 'f-el') { e.target.querySelector('input:focus')?.blur(); return; }
  if (id === 'f-store') {
    const w = parseNum(document.getElementById('ms-w').value), dd = parseNum(document.getElementById('ms-d').value);
    if (!(w >= 4 && w <= 200 && dd >= 4 && dd <= 200)) return toast('Use medidas entre 4 e 200 metros.');
    CAT.map.width_m = w; CAT.map.depth_m = dd; CAT.map.elements.forEach(clampEl); saveMapSoon(); return renderShell(false);
  }
  if (id === 'f-gen') {
    if (CAT.map.elements.length && !await askConfirm('Montar a planta de novo?', 'A planta atual é trocada por uma nova. Os produtos ficam sem lugar até você posicioná-los de novo.', 'Montar de novo', true)) return;
    const na = parseNum(document.getElementById('mg-a').value) || 0, nc = parseNum(document.getElementById('mg-c').value) || 0;
    CAT.map.elements = genPlan(CAT.map.width_m, CAT.map.depth_m, na, nc); MAPUI.sel = null; await saveMapNow(); return renderShell(false);
  }
});
dlg.addEventListener('input', e => { if (e.target.closest('#f-prod') && /^p-(cost|price|cat|unit|sales)$/.test(e.target.id)) calcPreview(); });
dlg.addEventListener('change', e => { if (e.target.id === 'p-unit') calcPreview(); });
dlg.addEventListener('submit', e => { if (e.target.id === 'f-prod') { e.preventDefault(); submitProduct(e.target); } });
dlg.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || !dlg.querySelector('#f-prod')) return;
  if (b.dataset.useprice) { document.getElementById('p-price').value = numIn(+b.dataset.useprice); calcPreview(); return; }
  if (b.hasAttribute('data-addstock')) {
    const add = parseNum(document.getElementById('p-add').value); if (!add) return;
    const st = document.getElementById('p-stock'); st.value = numIn((parseNum(st.value) || 0) + add); document.getElementById('p-add').value = '';
    toast(`Estoque somado. Clique em Salvar para guardar.`); return;
  }
  if (b.hasAttribute('data-delprod')) {
    const f = document.getElementById('f-prod'), id = f.dataset.id, p = CAT.list.find(x => x.id === id);
    if (b.dataset.sure) { try { await deleteProduct(id); dlg.close(); toast(`${p.name} excluído.`); renderShell(false); } catch (er) { document.getElementById('p-err').textContent = ptErr(er); } return; }
    b.dataset.sure = '1'; b.innerHTML = `${icon('trash')}Confirmar exclusão`; b.classList.add('armed'); return;
  }
});

// ---------- boot (last script) ----------
window.claude?.hot?.snapshot?.(() => ({S}));
window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data ?? {});
