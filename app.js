// Prumo — app. All business rules come from the active rule set (Supabase `rule_sets`,
// fallback: rules.json). Formulas live in CALC below; everything else is data.
{
const CFG = window.PRUMO_CONFIG || {};
const app = document.getElementById('app'), dlg = document.getElementById('dlg');
const brl = v => new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL', maximumFractionDigits: 0}).format(v);
const num = v => new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 0}).format(v);
const pct = (v, d = 1) => (v * 100).toLocaleString('pt-BR', {minimumFractionDigits: d, maximumFractionDigits: d}) + '%';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const tpl = (s, vars) => esc(String(s ?? '').replace(/\{(\w+)\}/g, (m, k) => vars && vars[k] !== undefined ? vars[k] : m));
const logo = '<svg viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="12" fill="#e6f5c8"/><path d="M13 5v10" stroke="#00463c" stroke-width="2.4" stroke-linecap="round"/><path d="M9 15h8l-4 6z" fill="#ff6f59"/></svg>';
const UF = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
const MONTHS = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const LOCKED = ['diagnostico', 'plano', 'aprender'];   // steps that open only with an account
const G = [{id: 'perfil', t: 'Perfil'}, {id: 'dados', t: 'Seus dados'}, {id: 'diagnostico', t: 'Diagnóstico'}, {id: 'plano', t: 'Plano'}, {id: 'aprender', t: 'Aprender'}];

let R = null, RS = {id: null, version: null};   // rules + rule set row
let ST = [];                                       // steps, built from rules
let S = null;                                      // app state (local)
let sb = null;                                     // supabase client
const ACC = {user: null, market: null, savedAt: null, saving: false, err: '', dirty: true, intent: ''};

// ---------- formulas (code) ----------
// Each returns {v: value used by the rule bands, show: big number, vars: template values}
const CALC = {
  venda: x => x.fat === null ? null : {v: x.fat, show: brl(x.fat), vars: {venda: brl(x.fat)}},
  margem: x => !x.fat || x.cmv === null ? null : (m => ({v: m, show: pct(m), vars: {margem: pct(m), sobra100: Math.round(m * 100)}}))((x.fat - x.cmv) / x.fat),
  ticket: x => !x.fat || !x.cup ? null : (t => ({v: t, show: brl(t), vars: {ticket: brl(t), cupons: num(x.cup)}}))(x.fat / x.cup),
  compra_venda: x => x.com === null || !x.cmv ? null : (cv => ({v: cv, show: pct(cv), vars: {cv: pct(cv), compras: brl(x.com), cmv: brl(x.cmv), diferenca: brl(Math.abs(x.com - x.cmv)), direcao: x.com >= x.cmv ? 'cresceu' : 'diminuiu'}}))(x.com / x.cmv),
  resultado: x => !x.fat || x.cmv === null || x.fix === null ? null : (r => ({v: r / x.fat, show: brl(r), vars: {resultado: brl(r), resultado_pct: pct(r / x.fat), prejuizo: brl(-r)}}))(x.fat - x.cmv - x.fix),
  equilibrio: x => { if (!x.fat || x.cmv === null || x.fix === null) return null; const m = (x.fat - x.cmv) / x.fat; if (m <= 0) return null; const pe = x.fix / m; return {v: x.fat / pe - 1, show: brl(pe), vars: {equilibrio: brl(pe), folga: pct(x.fat / pe - 1, 0), falta: brl(pe - x.fat)}}; },
  estoque_dias: x => x.est === null || !x.cmv ? null : (d => ({v: d, show: `${Math.round(d)} dias`, vars: {dias: Math.round(d), estoque: brl(x.est)}}))(x.est / (x.cmv / 30)),
  caixa_30d: x => { if (x.pag === null || !x.fat) return null; const gap = x.pag - x.rec, gd = gap / (x.fat / 30); return {v: gd, show: (gap > 0 ? '−' : '+') + brl(Math.abs(gap)), vars: {pagar: brl(x.pag), receber: brl(x.rec), diferenca: brl(Math.abs(gap)), dias_venda: num(Math.max(0, gd))}}; }
};

// ---------- rules helpers ----------
const fieldOf = k => R.fields.find(f => f.key === k);
const nIn = f => f.inputs ? f.inputs.length : 0;
function has(k) {
  const f = fieldOf(k), d = S.d[k];
  if (!f || !d || !d.on) return false;
  for (let i = 0; i < nIn(f); i++) { const x = d.v[i]; if (x === null || x === undefined || x === '' || !(x >= 0)) return false; }
  return true;
}
const val = (k, i = 0) => has(k) ? Number(S.d[k].v[i]) : null;
const confidence = () => R.fields.reduce((a, f) => a + (has(f.key) ? f.weight : 0), 0);
const missing = () => R.fields.filter(f => !has(f.key)).sort((a, b) => b.weight - a.weight);
const imp = f => R.importance.find(i => f.weight >= i.minWeight) || R.importance[R.importance.length - 1];
const confLabel = a => (R.confidence.slice().sort((x, y) => y.min - x.min).find(c => a >= c.min) || {}).label || '';
const score = () => S.a.reduce((a, v) => a + (v || 0), 0);
const levelIdx = () => { const s = score(); const i = R.levels.findIndex(l => s <= l.maxScore); return i < 0 ? R.levels.length - 1 : i; };
const matches = (c, v) => !c || ((c.lt === undefined || v < c.lt) && (c.lte === undefined || v <= c.lte) && (c.gt === undefined || v > c.gt) && (c.gte === undefined || v >= c.gte));
const lessonById = id => R.lessons.find(l => l.id === id);

function analyze() {
  const x = {fat: val('fat'), cup: val('cup'), cmv: val('cmv'), fix: val('fix'), com: val('com'), est: val('est'), pag: val('cx', 0), rec: val('cx', 1)};
  const K = [], FI = [], A = [], seen = new Set(), LS = new Set(), ind = {};
  const addAct = (id, tag, tone) => { const a = R.actions[id]; if (!a || seen.has(id)) return; seen.add(id); A.push({id, h: a.horizon, t: a.title, d: a.text, tag: a.tag || tag || '', tone: a.tone || tone}); };
  for (const I of R.indicators) {
    const miss = (I.needs || []).filter(k => !has(k));
    const c = !miss.length && CALC[I.id] ? CALC[I.id](x) : null;
    if (!c) { K.push({I, miss: miss.length ? miss : I.needs || []}); continue; }
    const b = I.bands.find(b => matches(b.if, c.v)) || {};
    ind[I.id] = {value: c.v, sev: b.sev || null};
    K.push({I, c, b, miss: []});
    if (b.finding) FI.push({sev: b.sev, title: tpl(b.finding.title, c.vars), text: tpl(b.finding.text, c.vars)});
    (b.actions || []).forEach(id => addAct(id, b.tag, b.sev === 'ok' ? 'ok' : 'warn'));
    (b.lessons || []).forEach(id => LS.add(id));
  }
  for (const [k, m] of Object.entries(R.missing || {})) {
    if (has(k)) continue;
    if (m.finding) FI.push({sev: m.sev || 'bad', title: esc(m.finding.title), text: esc(m.finding.text)});
    (m.actions || []).forEach(id => addAct(id, m.tag, 'warn'));
    (m.lessons || []).forEach(id => LS.add(id));
  }
  const md = R.missingDataActions;
  if (md) missing().filter(f => !(md.skip || []).includes(f.key)).slice(0, md.count).forEach(f => {
    const id = 'falta-' + f.key; if (seen.has(id)) return; seen.add(id);
    A.push({id, h: md.horizon, t: tpl(md.title, {campo: f.title.toLowerCase()}), d: tpl(md.text, {peso: f.weight}), tag: md.tag, tone: 'lock', pre: true});
  });
  (R.alwaysActions || []).forEach(id => addAct(id, '', 'ok'));
  const order = {bad: 0, warn: 1, ok: 2};
  FI.sort((a, b) => order[a.sev] - order[b.sev]);
  return {K, FI, A, LS, ind};
}

function recs(quizOnly) {
  const ans = {}; R.questions.forEach((q, i) => { if (S.a[i] !== null && S.a[i] !== undefined) ans[q.lesson] = S.a[i]; });
  const D = quizOnly ? new Set() : analyze().LS;
  let out = R.lessons.map((l, i) => {
    const q = l.id in ans && ans[l.id] < R.weakAnswerBelow, d = D.has(l.id);
    return {...l, i, why: q && d ? 'Pelo seu teste e diagnóstico' : q ? 'Pelo seu teste' : d ? 'Pelo seu diagnóstico' : '', sc: (l.id in ans ? ans[l.id] : 1) * 10 + l.level};
  }).filter(l => l.why);
  if (!out.length) out = (R.extraLessons || []).map(id => lessonById(id)).filter(Boolean).map((l, i) => ({...l, i, why: 'Para ir além', sc: l.level}));
  return out.sort((a, b) => a.sc - b.sc || a.i - b.i);
}

// ---------- state ----------
function presetValues(id) { const p = R.presets.find(p => p.id === id); return p ? p.values : {}; }
function applyPreset(id) {
  const vals = presetValues(id), d = {};
  for (const f of R.fields) d[f.key] = {on: f.key in vals, v: (vals[f.key] || []).slice()};
  S.d = d; S.preset = id;
}
function fresh() { S = {s: 0, a: R.questions.map(() => null), d: {}, preset: '', ls: {}, seen: 0}; applyPreset('full'); return S; }
function normalize(d) {
  fresh();
  if (!d || !d.d || !Array.isArray(d.a)) return;
  Object.assign(S, d);
  S.a = R.questions.map((_, i) => d.a[i] ?? null);
  for (const f of R.fields) if (!S.d[f.key]) S.d[f.key] = {on: false, v: []};
  S.ls = S.ls || {};
  S.s = Math.min(S.s || 0, ST.length - 1);
}
function save() { try { localStorage.setItem('prumo-v1', JSON.stringify(S)); } catch (e) {} }
const markDirty = () => { ACC.dirty = true; if (inShell()) scheduleSave(); };

// ---------- steps ----------
function buildSteps() {
  ST = [{id: 'inicio'}, ...R.questions.map((_, i) => ({id: 'q' + i, g: 'perfil', q: i})), {id: 'resultado', g: 'perfil'},
    ...R.groups.map((_, i) => ({id: 'd' + i, g: 'dados', d: i})), {id: 'conta', g: 'diagnostico'}, {id: 'diag', g: 'diagnostico'}, {id: 'achados', g: 'diagnostico'},
    {id: 'plano', g: 'plano'}, {id: 'abc', g: 'aprender'}, {id: 'licoes', g: 'aprender'}];
}
const firstOf = g => ST.findIndex(s => s.g === g);
const gateIdx = () => ST.findIndex(s => s.id === 'conta');
const diagIdx = () => ST.findIndex(s => s.id === 'diag');
const gated = () => !!sb && !(ACC.user && ACC.market);   // without Supabase the gate is skipped, never a dead end
function routeTo(i) { const ci = gateIdx(); if (gated() && i > ci) return ci; if (!gated() && i === ci) return S.s < ci ? ci + 1 : ci - 1; return i; }
const reached = g => S.seen >= firstOf(g);

// ---------- views ----------
function acctBtn() {
  if (!sb) return '';
  if (ACC.user) return `<button class="acct" data-auth="account" aria-label="Minha conta"><i>${esc((ACC.market?.name || ACC.user.email || '?').trim()[0].toUpperCase())}</i><span>${esc(ACC.market?.name || 'Minha conta')}</span></button>`;
  return `<button class="acct out" data-auth="login">Entrar</button>`;
}
function header() {
  const st = ST[S.s], gi = G.findIndex(g => g.id === st.g);
  const lockSvg = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  const locked = g => gated() && LOCKED.includes(g.id);
  const nav = G.map((g, i) => { const lk = locked(g); return `<button data-go="${firstOf(g.id)}" class="${i === gi ? 'cur' : i < gi ? 'done' : ''}${lk ? ' lock' : ''}" ${reached(g.id) || i <= gi ? '' : 'disabled'} ${i === gi ? 'aria-current="step"' : ''} ${lk ? `title="Libera depois de criar a conta" aria-label="${g.t}, bloqueado até criar a conta"` : ''}><i>${lk ? lockSvg : i < gi ? '✓' : i + 1}</i>${g.t}</button>`; }).join('');
  const p = S.s / (ST.length - 1) * 100;
  return `<div class="top"><header><button class="brand" data-go="0" aria-label="Voltar ao início">${logo}Prumo <small>diagnóstico para mercados</small></button>${st.g ? `<nav aria-label="Etapas">${nav}</nav><span class="mob">${gi + 1} de ${G.length} · ${G[gi].t}${locked(G[gi]) ? ' ' + lockSvg : ''}</span>` : '<span class="sp"></span>'}${acctBtn()}</header>${st.g ? `<div id="hbar"><b style="width:${p}%"></b></div>` : ''}</div>`;
}

function vInicio() {
  return `<section class="heroband"><div class="heroin"><div>
 <span class="tag">Para mercados e mercearias</span>
 <h1 style="margin-top:18px">Descubra onde o seu mercado perde dinheiro</h1>
 <p class="lead">Você informa os números que tem, o sistema mostra margem, ticket, estoque e caixa, aponta o problema e entrega um plano. Quanto menos dados, menor a certeza, e ele diz isso com todas as letras.</p>
 <div class="choices">
  <button class="choice main" data-go="1"><b>Já tenho um mercado</b><span>Diagnóstico em 5 minutos</span></button>
  <button class="choice" disabled aria-disabled="true"><b>Quero abrir o meu</b><span>Em breve: plano de abertura</span></button>
 </div>
 <div class="howrow">${['Teste de perfil', 'Seus dados', 'Diagnóstico', 'Plano e lições'].map((t, i) => `<span><i>${i + 1}</i>${t}</span>`).join('')}</div>
 </div>
 <div class="receipt" aria-label="Exemplo de diagnóstico em formato de cupom">
  <h3>DIAGNÓSTICO DO MÊS</h3><p class="sub">Mercado exemplo · dados fictícios</p><hr>
  <div class="rl"><span>Venda do mês</span><b>R$ 85.000</b></div>
  <div class="rl"><span>Margem bruta</span><b class="o">32,0%</b></div>
  <div class="rl"><span>Ticket médio</span><b class="w">R$ 25</b></div>
  <div class="rl"><span>Estoque no mês</span><b class="w">+R$ 4.200</b></div>
  <div class="rl"><span>Caixa 30 dias</span><b class="w">−R$ 18.000</b></div><hr>
  <div class="rl tot"><span>Resultado</span><b>R$ 8.500</b></div>
  <div class="rl"><span>Confiança</span><b>100%</b></div>
  <p class="foot">3 ações para esta semana</p>
 </div></div></section>`;
}

function vQ(i) {
  const q = R.questions[i], a = S.a[i], n = R.questions.length;
  return `<div class="wrap"><div class="qwrap">
 <div class="dots" aria-hidden="true">${R.questions.map((_, j) => `<i class="${j <= i ? 'on' : ''}"></i>`).join('')}</div>
 <p class="eyebrow">Teste de perfil · pergunta ${i + 1} de ${n}</p>
 <h2>${esc(q.text)}</h2>
 <div class="opts" role="radiogroup" aria-label="${esc(q.text)}">${q.options.map((o, j) => `<button class="opt" role="radio" id="q${i}o${j}" aria-checked="${a === j}" data-ans="${i}:${j}"><i></i>${esc(o)}</button>`).join('')}</div>
 <p class="small">Não existe resposta certa. O resultado só muda a linguagem do sistema e a ordem do que ele vai te ensinar.</p>
 </div></div>`;
}

function vRes() {
  const lv = levelIdx(), max = R.questions.length * 2;
  const nx = [['Seus dados', 'Você informa os números do mês: venda, custos, estoque e contas. Só o que tiver. Leva uns 3 minutos.'], ['Diagnóstico', 'Mostramos como o seu mercado está e o que pede atenção, sem chutar o que faltar.'], ['Plano de ação', 'O que fazer esta semana, em 30 e em 90 dias, a partir do que o diagnóstico encontrou.'], ['Lições para você', 'Leituras curtas, escolhidas pelas suas respostas e pelo seu diagnóstico.']];
  return `<div class="wrap"><div class="res"><div>
 <p class="eyebrow">Seu perfil · ${score()} de ${max} pontos</p>
 <h2>${esc(R.levels[lv].name)}</h2>
 <p class="lead">${esc(R.levels[lv].text)}</p>
 <div class="lvl">${R.levels.map((l, i) => `<div class="${i === lv ? 'on' : ''}"><b>${esc(l.name)}</b><span>${esc(l.range)}</span></div>`).join('')}</div>
 </div>
 <div class="first"><h3>O que vem agora</h3>
 <ol>${nx.map(([t, d]) => `<li><div>${t}<small>${d}</small></div></li>`).join('')}</ol></div>
 </div></div>`;
}

function fieldHTML(f) {
  const d = S.d[f.key], im = imp(f);
  let body = '';
  if (d.on) {
    if (f.inputs) body = `<div class="ins">${f.inputs.map((inp, i) => `<label for="in-${f.key}-${i}">${esc(inp.label)}<span class="inp">${inp.unit ? '' : '<span>R$</span>'}<input id="in-${f.key}-${i}" inputmode="numeric" autocomplete="off" data-f="${f.key}" data-i="${i}" value="${d.v[i] != null && d.v[i] !== '' ? num(d.v[i]) : ''}" placeholder="0">${inp.unit ? `<span>${esc(inp.unit)}</span>` : ''}</span></label>`).join('')}</div>`;
    else if (f.file) body = `<div class="file"><b>${esc(f.file.name)}</b> · ${esc(f.file.detail)}</div>`;
  }
  return `<div class="field ${d.on ? '' : 'off'}"><div class="fh"><div><h3>${esc(f.title)}<span class="wt w${im.tone}">${esc(im.label)}</span></h3><p>${esc(f.text)}</p>${d.on ? '' : '<p class="offmsg">Tudo bem. No diagnóstico, a gente mostra o que esse dado mudaria.</p>'}</div>
 <button class="sw" role="switch" id="sw-${f.key}" aria-checked="${d.on}" data-tg="${f.key}" aria-label="Tenho o dado ${esc(f.title)}"><span>${d.on ? 'Tenho' : 'Não tenho'}</span><i></i></button></div>${body}</div>`;
}

function vDados(g) {
  const gr = R.groups[g];
  return `<div class="wrap">
 <p class="eyebrow">Seus dados · ${g + 1} de ${R.groups.length}</p>
 <h2>${esc(gr.title)}</h2><p class="lead">${esc(gr.text)} Cada dado que você informa deixa o diagnóstico mais confiável. Não tem algum? Pode pular: a gente avisa o que ficou de fora.</p>
 ${g === 0 ? `<div class="tryrow"><span>Para testar, preencha com:</span>${R.presets.map(p => `<button data-preset="${esc(p.id)}" class="${S.preset === p.id ? 'on' : ''}">${esc(p.label)}</button>`).join('')}</div>` : ''}
 <div class="dgrid"><div class="fields">${R.fields.filter(f => f.group === g).map(fieldHTML).join('')}
 <p class="small">No produto, estes dados viriam de planilha, foto da nota ou integração com o sistema do caixa. Os valores de exemplo são fictícios.</p></div></div></div>`;
}

const dataStepOf = k => firstOf('dados') + (fieldOf(k)?.group || 0);
function kpiHTML(k) {
  if (!k.c && !k.miss.some(n => !has(n))) return `<div class="kpi lk"><span class="kl">${esc(k.I.label)}</span><span class="kv">Não se aplica</span><span class="chip c-lock">sem como calcular com estes números</span></div>`;
  if (!k.c) {
    const miss = k.miss.filter(n => !has(n)), list = (miss.length ? miss : k.miss).map(n => fieldOf(n)?.title.toLowerCase()).join(' e ');
    return `<div class="kpi lk"><span class="kl">${esc(k.I.label)}</span><span class="kv">Sem dado</span><span class="chip c-lock">falta ${esc(list)}</span><button class="link" data-go="${dataStepOf((miss[0] || k.miss[0]))}" style="align-self:flex-start">Adicionar dado</button></div>`;
  }
  return `<div class="kpi ${k.I.core ? 'core' : ''}"><span class="kl">${esc(k.I.label)}</span><span class="kv">${esc(k.c.show)}</span><span class="chip c-${k.b.sev || 'ok'}">${esc(k.b.chip || '')}</span><p>${tpl(k.b.text || k.I.text, k.c.vars)}</p></div>`;
}
function aStrip() {
  const a = confidence(), ms = missing();
  return `<div class="astrip"><strong>${a}%</strong><span>de confiança · ${esc(confLabel(a))}</span><div class="ab"><b style="width:${a}%"></b></div>${ms.length ? `<button class="btn gh sm" data-go="${dataStepOf(ms[0].key)}">Adicionar ${esc(ms[0].title.toLowerCase())} (+${ms[0].weight}%)</button>` : ''}</div>`;
}
const periodLabel = () => { const d = new Date(); return `${MONTHS[d.getMonth()]} de ${d.getFullYear()}`; };
function saveBar() {
  if (!sb) return '';
  if (!ACC.user) return '';
  if (!ACC.market) return `<div class="savebar"><div><b>Falta só o nome do seu mercado</b><span>Para salvar o diagnóstico na sua conta.</span></div><div class="sbtn"><button class="btn pri sm" data-auth="market" data-intent="gate">Informar mercado</button></div></div>`;
  if (ACC.saving) return `<div class="savebar ok"><div><b>Salvando…</b></div></div>`;
  if (ACC.err) return `<div class="savebar err"><div><b>Não deu para salvar agora</b><span>${esc(ACC.err)}</span></div><div class="sbtn"><button class="btn gh sm" data-save>Tentar de novo</button></div></div>`;
  return `<div class="savebar ok"><div><b>✓ Salvo na sua conta</b><span>${esc(ACC.market.name)} · diagnóstico de ${periodLabel()}. Mudou algum número? Ele é salvo de novo sozinho.</span></div></div>`;
}

function gateForm() {
  const pass = (ac) => `<label for="a-pass">Senha<span class="pw"><input id="a-pass" name="a-pass" type="password" minlength="8" required autocomplete="${ac}"><button type="button" class="link" data-pw="a-pass">Mostrar</button></span></label>`;
  const email = `<label for="a-email">E-mail<input id="a-email" name="a-email" type="email" required autocomplete="email"></label>`;
  const M = {
    signup: ['Crie sua conta grátis', 'Leva 30 segundos. Seus números ficam visíveis só para você.',
      `<label for="a-market">Nome do mercado<input id="a-market" name="a-market" type="text" required maxlength="120" autocomplete="organization"></label>${email}${pass('new-password')}<p class="hint">Pelo menos 8 caracteres.</p>`,
      'Ver meu diagnóstico', `Já tem conta? <button type="button" class="link" data-auth="login">Entrar</button>`],
    login: ['Entrar na sua conta', 'Entre para ver e salvar este diagnóstico.',
      `${email}${pass('current-password')}<p class="hint"><button type="button" class="link" data-auth="forgot">Esqueci minha senha</button></p>`,
      'Entrar e ver diagnóstico', `Ainda não tem conta? <button type="button" class="link" data-auth="signup">Criar conta</button>`],
    forgot: ['Recuperar senha', 'Informe o e-mail da conta. Se ele estiver cadastrado, enviamos um link para criar uma senha nova.',
      email, 'Enviar link', `<button type="button" class="link" data-auth="login">Voltar para entrar</button>`]
  };
  const [t, sub, body, cta, alt] = M[gateMode] || M.signup;
  return `<form class="auth gatecard" id="authform" novalidate><h3>${t}</h3><p class="gsub">${sub}</p><div class="fm">${body}</div><p class="err" id="a-err" role="alert"></p>
 <button class="btn pri wide" type="submit" id="a-submit">${cta}</button><p class="alt2">${alt}</p></form>`;
}
function vConta() {
  const {K, FI, A} = analyze(), bad = FI.filter(f => f.sev !== 'ok').length, n = recs().length, a = confidence();
  const items = [[`${a}%`, 'de confiança nos números'], [bad, bad === 1 ? 'ponto pede atenção' : 'pontos pedem atenção'], [A.length, A.length === 1 ? 'ação no seu plano' : 'ações no seu plano'], [n, n === 1 ? 'lição escolhida para você' : 'lições escolhidas para você']];
  return `<div class="wrap"><div class="gate"><div>
 <p class="eyebrow">Diagnóstico pronto</p>
 <h2>Seu diagnóstico está pronto</h2>
 <p class="lead">Crie sua conta para ver os números, o plano e as lições. Fica tudo guardado para você comparar no mês que vem.</p>
 <ul class="gl">${items.map(([v, t]) => `<li><b>${esc(v)}</b><span>${t}</span></li>`).join('')}</ul>
 <div class="peek" aria-hidden="true" inert><div class="kgrid">${K.filter(k => k.I.core).map(kpiHTML).join('')}</div></div>
 </div>${gateForm()}</div></div>`;
}

function vDiag() {
  const {K} = analyze();
  return `<div class="wrap"><p class="eyebrow">Diagnóstico · os números</p>
 <h2>Como o seu mercado está este mês</h2>${aStrip()}<p class="ahelp">A confiança mostra quanto dos dados necessários você informou. Indicador sem dado aparece como "Sem dado": o sistema não chuta.</p>
 <div id="savebar">${saveBar()}</div>
 <p class="sec">Os quatro números que um consultor pede primeiro</p>
 <div class="kgrid">${K.filter(k => k.I.core).map(kpiHTML).join('')}</div>
 <p class="sec">Saúde do negócio</p>
 <div class="kgrid">${K.filter(k => !k.I.core).map(kpiHTML).join('')}</div></div>`;
}

function vAchados() {
  const {FI, ind} = analyze(), bad = FI.filter(f => f.sev !== 'ok').length, B = R.benchmark;
  const m = B && ind[B.indicator] ? ind[B.indicator].value : null;
  const P = x => (x - B.axisMin) / (B.axisMax - B.axisMin) * 100;
  const bench = m !== null ? `<div class="bench"><h3>Você frente à sua região</h3><p class="small" style="margin-top:4px">Visão futura, exemplo ilustrativo: com muitos mercados usando, a comparação vem de dados anônimos reais. A faixa abaixo não é dado de mercado.</p>
 <div class="scale" role="img" aria-label="Sua margem de ${pct(m)} frente à faixa ilustrativa de ${pct(B.bandMin, 0)} a ${pct(B.bandMax, 0)}"><div class="band" style="left:${P(B.bandMin)}%;width:${P(B.bandMax) - P(B.bandMin)}%"></div><div class="mk" style="left:${Math.max(0, Math.min(100, P(m)))}%"></div></div>
 <div class="ax"><span>${pct(B.axisMin, 0)}</span><span>faixa ilustrativa ${pct(B.bandMin, 0)} a ${pct(B.bandMax, 0)} · você ${pct(m)}</span><span>${pct(B.axisMax, 0)}</span></div></div>` : '';
  return `<div class="wrap"><p class="eyebrow">Diagnóstico · o que está acontecendo</p>
 <h2>${bad ? `${bad} ${bad > 1 ? 'pontos pedem' : 'ponto pede'} atenção` : 'Nenhum ponto crítico este mês'}</h2>
 <p class="lead">Do mais urgente para o que já está bem. Cada ponto vira uma ação no plano.</p>
 <div class="finds">${FI.map(f => `<div class="find"><span class="dot d-${f.sev}"></span><div><h3>${f.title}</h3><p>${f.text}</p></div></div>`).join('')}</div>${bench}</div>`;
}

function vPlano() {
  const {A} = analyze();
  return `<div class="wrap"><p class="eyebrow">Plano de execução</p>
 <h2>O que fazer, e quando</h2>
 <p class="lead">Cada ação nasce de um ponto do diagnóstico. Comece pela coluna da esquerda: é o que resolve mais rápido.</p>
 <div class="pcols">${R.horizons.map((h, i) => { const it = A.filter(a => a.h === i); return `<div class="pcol"><h3>${esc(h)}<span>${it.length}</span></h3>${it.length ? it.map(a => `<div class="act"><span><b>${a.pre ? a.t : esc(a.t)}</b><small>${a.pre ? a.d : esc(a.d)}</small>${a.tag ? `<span class="why chip c-${a.tone}">${esc(a.tag)}</span>` : ''}</span></div>`).join('') : '<p class="empty">Nada para este prazo.</p>'}</div>`; }).join('')}</div></div>`;
}

function vAbc() {
  const sm = R.abcSample, top = Math.max(...sm.categories.map(c => c[1]));
  const est = val('est'), cmv = val('cmv');
  return `<div class="wrap"><p class="eyebrow">Aprender · curva ABC</p>
 <h2>Poucos itens pagam a conta</h2>
 <p class="lead">Os itens da curva A fazem cerca de 80% da venda: neles, preço e falta na prateleira mandam. Os da curva C vendem pouco, aceitam margem maior e são onde o estoque encalha.</p>
 <div class="abc"><div><div class="rows">${sm.categories.map(([n, p, c]) => `<div class="row"><span>${esc(n)}</span><span class="tr"><b class="k-${esc(c)}" style="width:${p / top * 100}%"></b></span><em>${p}%</em></div>`).join('')}</div>
 <p class="note">Participação na venda por categoria · exemplo ilustrativo de um mercado${has('abc') ? ', a partir do arquivo de exemplo' : ''}.</p></div>
 <div class="tiles">${Object.entries(sm.curves).map(([k, [n, d]]) => `<div class="tile"><span class="L k-${esc(k)}">${esc(k)}</span><b>Curva ${esc(k)} · ${num(n)} itens</b><small>${esc(d)}</small></div>`).join('')}
 <div class="honest">${est !== null && cmv ? `Seu estoque de <b>${brl(est)}</b> cobre <b>${Math.round(est / (cmv / 30))} dias</b> de venda. ` : ''}Para dizer <b>quanto</b> está parado na curva C, o sistema precisa do estoque por produto. Ele não estima esse valor com proporções de outro mercado.</div></div></div></div>`;
}

function vLicoes() {
  const ord = recs(), dn = ord.filter(l => S.ls[l.id]).length;
  return `<div class="wrap"><p class="eyebrow">Aprender · lições</p>
 <h2>${ord.length} ${ord.length === 1 ? 'lição escolhida' : 'lições escolhidas'} para você</h2>
 <p class="lead">Escolhidas a partir das suas respostas no teste e do que o diagnóstico encontrou. Comece pela primeira.</p>
 <div class="pprog"><div class="ab"><b style="width:${ord.length ? dn / ord.length * 100 : 0}%"></b></div><span class="num">${dn} de ${ord.length} concluídas</span></div>
 <div class="lgrid">${ord.map(l => { const d = !!S.ls[l.id]; return `<button class="les ${d ? 'done' : ''}" id="les-${esc(l.id)}" data-les="${esc(l.id)}"><span class="meta"><span>Nível ${l.level}</span><span>${l.minutes} min</span><span class="rec">${esc(l.why)}</span></span><b>${esc(l.title)}</b><span class="go">${d ? '<span class="okd">✓ Concluída</span> · Ler de novo' : 'Ler lição'}</span></button>`; }).join('')}</div></div>`;
}

function footer() {
  const st = ST[S.s];
  if (S.s === 0) return '';
  const lbl = {resultado: 'Informar meus dados', diag: 'O que está acontecendo', achados: 'Montar o plano', plano: 'Aprender', abc: 'Ver lições', licoes: 'Voltar ao diagnóstico'}[st.id] || (st.g === 'dados' && st.d === R.groups.length - 1 ? 'Ver diagnóstico' : 'Próximo');
  const dis = st.q !== undefined && S.a[st.q] === null;
  const gi = G.findIndex(g => g.id === st.g), gs = ST.filter(s => s.g === st.g && s.id !== 'conta'), pos = gs.indexOf(st);
  const mid = st.id === 'conta' ? 'Falta só a sua conta' : `${G[gi].t}${gs.length > 1 ? ` · ${pos + 1} de ${gs.length}` : ''}`;
  return `<footer><button class="btn gh" data-back>Voltar</button><span class="mid">${mid}</span>${st.id === 'conta' ? '<span class="nx-sp"></span>' : `<button class="btn pri" id="next" data-next ${dis ? 'disabled' : ''}>${lbl}</button>`}</footer>`;
}

const V = {inicio: vInicio, resultado: vRes, conta: vConta, diag: vDiag, achados: vAchados, plano: vPlano, abc: vAbc, licoes: vLicoes};
function render(focusId) {
  if (inShell()) { renderShell(false); if (focusId) { const e = document.getElementById(focusId); if (e) e.focus({preventScroll: true}); } return; }
  const st = ST[S.s];
  const body = st.q !== undefined ? vQ(st.q) : st.d !== undefined ? vDados(st.d) : V[st.id]();
  app.className = S.s === 0 ? 'hero' : '';
  app.innerHTML = header() + (S.s === 0 ? body : `<main id="main">${body}</main>`) + footer();
  if (focusId) { const e = document.getElementById(focusId); if (e) e.focus({preventScroll: true}); }
  const h = st.g || 'inicio';
  if (location.hash.slice(1) !== h) history.replaceState(null, '', location.pathname + '#' + h);
  save();
}
function go(i, focusFirst) {
  S.s = routeTo(Math.max(0, Math.min(ST.length - 1, i))); S.seen = Math.max(S.seen, S.s); render();
  const m = document.getElementById('main'); if (m) m.scrollTop = 0;
  if (focusFirst) { const t = app.querySelector('h1,h2'); if (t) { t.tabIndex = -1; t.focus({preventScroll: true}); } }
  if (S.s >= diagIdx()) autoSave();
}
const refreshSaveBar = () => { const e = document.getElementById('savebar'); if (e) e.innerHTML = saveBar(); const t = document.getElementById('savestate'); if (t) t.innerHTML = saveState(); };

// ---------- logged-in app (sidebar + header + pages) ----------
const SH = {page: 'painel', period: null, rows: {}, prefill: null, menu: false, saveT: null};
const PAGES = [
  {id: 'painel', t: 'Painel', i: '<path d="M4 4h6v7H4zM14 4h6v4h-6zM14 12h6v8h-6zM4 15h6v5H4z"/>'},
  {id: 'diagnostico', t: 'Diagnóstico', i: '<path d="M3 12h4l3-7 4 14 3-7h4"/>'},
  {id: 'plano', t: 'Plano de ação', i: '<path d="M10 6h10M10 12h10M10 18h10M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17"/>'},
  {id: 'licoes', t: 'Lições', i: '<path d="M4 19V6a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13"/>'},
  {id: 'dados', t: 'Dados do mês', i: '<path d="M4 4h16v16H4zM4 9h16M9 9v11"/>'},
  {id: 'historico', t: 'Histórico', i: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>'}
];
const ICON = {
  conta: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  sair: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>'
};
const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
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
async function openShell(page) {
  try { await loadRows(); } catch (e) { toast(ptErr(e)); }
  selectPeriod(periodISO());
  SH.page = page || (location.hash.slice(1) && PAGES.concat([{id: 'conta'}]).some(p => p.id === location.hash.slice(1)) ? location.hash.slice(1) : 'painel');
  renderShell(true);
}
function shellGo(page) { SH.page = page; SH.menu = false; renderShell(true); }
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
function sidebar() {
  const {A} = analyze(), week = A.filter(a => a.h === 0).length, ord = recs(), left = ord.filter(l => !S.ls[l.id]).length;
  const badge = {plano: week, licoes: left};
  const place = [ACC.market.city, ACC.market.state].filter(Boolean).join(' / ') || 'Seu mercado';
  return `<aside class="side" aria-label="Menu principal">
 <div class="sb-brand">${logo}<span>Prumo</span></div>
 <div class="sb-market"><i>${initial()}</i><div><b>${esc(ACC.market.name)}</b><span>${esc(place)}</span></div></div>
 <nav class="sb-nav">${PAGES.map(p => `<button data-page="${p.id}" class="${SH.page === p.id ? 'on' : ''}" ${SH.page === p.id ? 'aria-current="page"' : ''}>${svg(p.i)}<span>${p.t}</span>${badge[p.id] ? `<em>${badge[p.id]}</em>` : ''}</button>`).join('')}</nav>
 <div class="sb-foot"><button data-page="conta" class="${SH.page === 'conta' ? 'on' : ''}">${svg(ICON.conta)}<span>Minha conta</span></button><button data-signout>${svg(ICON.sair)}<span>Sair</span></button></div>
</aside>`;
}
function topbar() {
  const T = {painel: ['Painel', `${ACC.market.name} · ${perLabel(SH.period)}`], diagnostico: ['Diagnóstico', cap(perLabel(SH.period))], plano: ['Plano de ação', cap(perLabel(SH.period))],
    licoes: ['Lições', 'Escolhidas pelo seu teste e pelo diagnóstico'], dados: ['Dados do mês', cap(perLabel(SH.period))], historico: ['Histórico', 'Seus diagnósticos mês a mês'], conta: ['Minha conta', ACC.user.email]}[SH.page];
  const showPer = !['licoes', 'historico', 'conta'].includes(SH.page);
  return `<header class="sh-top"><button class="hamb" data-menu aria-label="Abrir menu" aria-expanded="${SH.menu}">${svg(ICON.menu)}</button>
 <div class="tt"><h1>${esc(T[0])}</h1><span>${esc(T[1])}</span></div>
 <div class="tools">${showPer ? `<label class="per"><span class="vh">Mês</span><select id="period" aria-label="Mês do diagnóstico">${periodOptions()}</select></label><span id="savestate">${saveState()}</span>` : ''}
 ${SH.page !== 'dados' && showPer && !(SH.prefill && !SH.rows[SH.period]) ? '<button class="btn pri sm upd" data-page="dados">Atualizar dados</button>' : ''}<button class="av" data-page="conta" aria-label="Minha conta">${initial()}</button></div></header>`;
}
function prefillNote() {
  if (!SH.prefill || SH.rows[SH.period]) return '';
  return `<div class="pnote"><div><b>${cap(perLabel(SH.period))} ainda não tem dados salvos.</b><span>Mostrando os números de ${perLabel(SH.prefill)} como ponto de partida.</span></div>${SH.page !== 'dados' ? '<button class="btn gh sm" data-page="dados">Atualizar agora</button>' : ''}</div>`;
}
function card(title, link, body, cls = '') { return `<section class="card ${cls}"><div class="ch"><h3>${title}</h3>${link || ''}</div>${body}</section>`; }

function pPainel() {
  const {K, FI, A} = analyze(), a = confidence(), ms = missing();
  const att = FI.filter(f => f.sev !== 'ok').slice(0, 3), week = A.filter(x => x.h === 0).slice(0, 3);
  const ord = recs(), nx = ord.find(l => !S.ls[l.id]);
  const conf = `<section class="card conf"><div class="cv"><span class="kl">Confiança do diagnóstico</span><span class="cvr"><b class="big">${a}%</b><span class="chip c-${a >= 70 ? 'ok' : a >= 40 ? 'warn' : 'bad'}">${esc(confLabel(a))}</span></span></div><div class="cb"><div class="ab"><b style="width:${a}%"></b></div>${ms.length ? `<button class="link" data-page="dados">Adicionar ${esc(ms[0].title.toLowerCase())} (+${ms[0].weight}%)</button>` : '<span class="mut sm">Todos os dados informados.</span>'}</div></section>`;
  return `${prefillNote()}${conf}<div class="kgrid k4">${K.filter(k => k.I.core).map(kpiHTML).join('')}</div>
 <div class="cols2">${card('Pontos de atenção', '<button class="link" data-page="diagnostico">Ver diagnóstico</button>', att.length ? `<ul class="mini">${att.map(f => `<li><span class="dot d-${f.sev}"></span><div><b>${f.title}</b><small>${f.text}</small></div></li>`).join('')}</ul>` : '<p class="mut">Nenhum ponto crítico neste mês.</p>')}
 ${card('Para esta semana', '<button class="link" data-page="plano">Ver plano completo</button>', week.length ? `<ul class="mini">${week.map(x => `<li><span class="dot d-warn"></span><div><b>${x.pre ? x.t : esc(x.t)}</b><small>${x.pre ? x.d : esc(x.d)}</small></div></li>`).join('')}</ul>` : '<p class="mut">Nada urgente para esta semana.</p>')}</div>
 ${nx ? card('Próxima lição', '<button class="link" data-page="licoes">Todas as lições</button>', `<div class="nl"><div><span class="mut sm">Nível ${nx.level} · ${nx.minutes} min · ${esc(nx.why)}</span><b>${esc(nx.title)}</b></div><button class="btn pri sm" data-les="${esc(nx.id)}">Ler agora</button></div>`) : card('Lições', '', '<p class="mut">✓ Você concluiu todas as lições recomendadas.</p>')}`;
}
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
 ${card('Seu mercado', '', `<form class="auth" id="f-market" novalidate><div class="fm" style="margin-top:0"><label for="m-name">Nome do mercado<input id="m-name" value="${esc(place.name)}" maxlength="120" required></label><div class="two"><label for="m-city">Cidade<input id="m-city" value="${esc(place.city || '')}" maxlength="120" autocomplete="address-level2"></label><label for="m-uf">Estado<select id="m-uf"><option value="">—</option>${UF.map(u => `<option ${place.state === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label></div></div><p class="err" id="m-err" role="alert"></p><button class="btn pri sm" type="submit">Salvar</button></form>`)}
 ${card('Acesso', '', `<dl class="acc"><dt>E-mail</dt><dd>${esc(ACC.user.email)}</dd></dl><form class="auth" id="f-pass" novalidate><div class="fm"><label for="p-new">Nova senha<span class="pw"><input id="p-new" type="password" minlength="8" autocomplete="new-password"><button type="button" class="link" data-pw="p-new">Mostrar</button></span></label></div><p class="err" id="p-err" role="alert"></p><button class="btn gh sm" type="submit">Trocar senha</button></form>`)}
 ${card('Seu perfil de empresário', '', `<p class="pfl"><b>${esc(R.levels[lv].name)}</b><span class="mut sm"> · ${score()} de ${R.questions.length * 2} pontos</span></p><p class="mut sm" style="margin:4px 0 12px">Mudou a forma de trabalhar? Atualize as respostas: as lições recomendadas mudam junto.</p><div class="fm qa">${R.questions.map((q, i) => `<label for="qa-${i}">${esc(q.text)}<select id="qa-${i}" data-qa="${i}"><option value="" ${S.a[i] === null ? 'selected' : ''}>—</option>${q.options.map((o, j) => `<option value="${j}" ${S.a[i] === j ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`).join('')}</div>`)}
 ${card('Sair', '', '<p class="mut sm" style="margin-bottom:12px">Seus dados continuam salvos. Entre de novo quando quiser, de qualquer aparelho.</p><button class="btn gh sm" data-signout>Sair da conta</button>')}
 </div>`;
}
const PG = {painel: pPainel, diagnostico: pDiag, plano: pPlano, licoes: pLicoes, dados: pDados, historico: pHistorico, conta: pConta};
function renderShell(top) {
  if (!PG[SH.page]) SH.page = 'painel';
  const sc = document.getElementById('main')?.scrollTop || 0;
  app.className = 'shell' + (SH.menu ? ' menu-open' : '');
  app.innerHTML = `${sidebar()}<div class="sh-main">${topbar()}<main id="main" class="sh-body"><div class="sh-in">${PG[SH.page]()}</div></main></div>${SH.menu ? '<div class="scrim" data-menu></div>' : ''}`;
  const m = document.getElementById('main'); if (m) m.scrollTop = top ? 0 : sc;
  if (location.hash.slice(1) !== SH.page) history.replaceState(null, '', location.pathname + '#' + SH.page);
  if (top) { const h = app.querySelector('.sh-top h1'); if (h) { h.tabIndex = -1; h.focus({preventScroll: true}); } }
  save();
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

// ---------- toast ----------
let toastT;
function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.className = 'show'; clearTimeout(toastT); toastT = setTimeout(() => t.className = '', 3200);
}

// ---------- account (Supabase) ----------
const periodISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
const ptErr = e => {
  const m = (e && (e.message || e.error_description || e.code)) || '';
  if (/already registered|already been registered|user_already_exists/i.test(m)) return 'Esse e-mail já tem conta. Entre com a sua senha.';
  if (/invalid login credentials/i.test(m)) return 'E-mail ou senha não conferem.';
  if (/password.*(at least|characters)|weak_password/i.test(m)) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (/rate limit|too many|over_email_send_rate_limit/i.test(m)) return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.';
  if (/invalid.*email|email_address_invalid/i.test(m)) return 'Confira o e-mail digitado.';
  if (/fetch|network|failed to/i.test(m)) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  return 'Algo deu errado. Tente de novo em instantes.';
};
function summary() {
  const {ind, FI} = analyze();
  return {score: score(), level: R.levels[levelIdx()].name, confidence: confidence(), indicators: ind, findings: FI.map(f => f.sev)};
}
async function loadMarket() {
  const {data, error} = await sb.from('markets').select('id,name,city,state').order('created_at').limit(1);
  if (error) throw error;
  ACC.market = data[0] || null;
}
async function loadLessons() {
  const {data} = await sb.from('lesson_progress').select('lesson_id');
  (data || []).forEach(r => { S.ls[r.lesson_id] = true; });
  const mine = Object.keys(S.ls).filter(k => S.ls[k]);
  if (mine.length) await sb.from('lesson_progress').upsert(mine.map(lesson_id => ({lesson_id})), {onConflict: 'owner_id,lesson_id', ignoreDuplicates: true});
}
async function saveDiagnosis() {
  if (!sb || !ACC.user || !ACC.market) return;
  if (!RS.id) { ACC.err = 'As regras não carregaram do servidor. Recarregue a página.'; refreshSaveBar(); return; }
  ACC.saving = true; ACC.err = ''; refreshSaveBar();
  const row = {market_id: ACC.market.id, period: SH.period || periodISO(), rule_set_id: RS.id, answers: S.a, data: clone(S.d), summary: summary()};
  const {error} = await sb.from('diagnoses').upsert(row, {onConflict: 'market_id,period'});
  ACC.saving = false;
  if (error) ACC.err = ptErr(error);
  else {
    ACC.dirty = false; ACC.savedAt = new Date().toISOString();
    const isNew = !SH.rows[row.period]; SH.rows[row.period] = {...row, updated_at: ACC.savedAt};
    if (isNew && inShell()) { SH.prefill = null; renderShell(false); }
  }
  refreshSaveBar();
}
function autoSave() { if (ACC.user && ACC.market && ACC.dirty && !ACC.saving) saveDiagnosis(); }
async function afterSignIn(intent) {
  await loadMarket();
  await loadLessons();
  if (!ACC.market) { openAuth('market', intent); return; }
  if (intent === 'gate') { await enterDiagnosis(); toast('Pronto. Seu diagnóstico está salvo na sua conta.'); return; }
  await openShell('painel'); toast(`Bem-vindo de volta, ${ACC.market.name}.`);
}
async function enterDiagnosis() { SH.period = periodISO(); ACC.dirty = true; await saveDiagnosis(); await openShell('diagnostico'); }

// ---------- auth dialog ----------
let authMode = '', authIntent = '', authRoot = dlg, gateMode = 'signup';
function field(id, label, type, extra = '') { return `<label for="${id}">${label}<input id="${id}" name="${id}" type="${type}" ${extra}></label>`; }
function authHTML(mode) {
  const ufs = `<label for="a-uf">Estado<select id="a-uf" name="a-uf"><option value="">—</option>${UF.map(u => `<option ${ACC.market?.state === u ? 'selected' : ''}>${u}</option>`).join('')}</select></label>`;
  const marketFields = `${field('a-market', 'Nome do mercado', 'text', 'required maxlength="120" autocomplete="organization"')}<div class="two">${field('a-city', 'Cidade', 'text', 'maxlength="120" autocomplete="address-level2"')}${ufs}</div>`;
  const pass = (id, ac) => `<label for="${id}">Senha<span class="pw"><input id="${id}" name="${id}" type="password" minlength="8" required autocomplete="${ac}"><button type="button" class="link" data-pw="${id}">Mostrar</button></span></label>`;
  const M = {
    signup: ['Crie sua conta', 'Para salvar o diagnóstico e acompanhar o seu mercado mês a mês. Seus números ficam visíveis só para você.',
      `${field('a-market', 'Nome do mercado', 'text', 'required maxlength="120" autocomplete="organization"')}${field('a-email', 'E-mail', 'email', 'required autocomplete="email"')}${pass('a-pass', 'new-password')}<p class="hint">Pelo menos 8 caracteres.</p>`,
      'Criar conta e salvar', `Já tem conta? <button type="button" class="link" data-auth="login">Entrar</button>`],
    login: ['Entrar', authIntent === 'save' ? 'Entre para salvar este diagnóstico na sua conta.' : 'Entre para ver o último diagnóstico do seu mercado.',
      `${field('a-email', 'E-mail', 'email', 'required autocomplete="email"')}${pass('a-pass', 'current-password')}<p class="hint"><button type="button" class="link" data-auth="forgot">Esqueci minha senha</button></p>`,
      'Entrar', `Ainda não tem conta? <button type="button" class="link" data-auth="signup">Criar conta</button>`],
    forgot: ['Recuperar senha', 'Informe o e-mail da conta. Se ele estiver cadastrado, enviamos um link para criar uma senha nova.',
      field('a-email', 'E-mail', 'email', 'required autocomplete="email"'), 'Enviar link', `<button type="button" class="link" data-auth="login">Voltar para entrar</button>`],
    newpass: ['Crie uma senha nova', 'Escolha uma senha com pelo menos 8 caracteres.', pass('a-pass', 'new-password'), 'Salvar senha', ''],
    market: ['Qual é o seu mercado?', 'Usamos o nome para identificar seus diagnósticos. Cidade e estado vão servir para comparar com a sua região no futuro.', marketFields, 'Salvar', ''],
    account: ['Minha conta', '', `<dl class="acc"><dt>E-mail</dt><dd>${esc(ACC.user?.email)}</dd><dt>Mercado</dt><dd>${esc(ACC.market ? [ACC.market.name, [ACC.market.city, ACC.market.state].filter(Boolean).join(' / ')].filter(Boolean).join(' · ') : '—')}</dd><dt>Último diagnóstico salvo</dt><dd>${ACC.savedAt ? new Date(ACC.savedAt).toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}) : 'ainda não salvo'}</dd></dl><p class="hint" style="margin-top:12px"><button type="button" class="link" data-auth="market">Editar dados do mercado</button></p>`, '', `<button type="button" class="btn gh" data-signout>Sair da conta</button>`]
  };
  const [t, sub, body, cta, alt] = M[mode];
  return `<form class="dlg auth" id="authform" novalidate><h2>${t}</h2>${sub ? `<p class="lead" style="margin-top:8px">${sub}</p>` : ''}<div class="fm">${body}</div><p class="err" id="a-err" role="alert"></p>
 <div class="acts">${alt ? `<span class="alt">${alt}</span>` : ''}${cta ? `<button class="btn pri" type="submit" id="a-submit">${cta}</button>` : ''}<button type="button" class="btn gh" data-close>${mode === 'account' ? 'Fechar' : 'Agora não'}</button></div></form>`;
}
function openAuth(mode, intent) {
  if (!sb) { toast('Login indisponível agora. Recarregue a página.'); return; }
  authMode = mode; authRoot = dlg; if (intent !== undefined) authIntent = intent;
  dlg.innerHTML = authHTML(mode);
  if (mode === 'market' && ACC.market) { document.getElementById('a-market').value = ACC.market.name; document.getElementById('a-city').value = ACC.market.city || ''; }
  if (!dlg.open) dlg.showModal();
  const first = dlg.querySelector('input,select,button[type=submit]'); if (first) first.focus();
}
const fv = id => (authRoot.querySelector('#' + id)?.value || '').trim();
const setErr = m => { const e = authRoot.querySelector('#a-err'); if (e) e.textContent = m; };
async function submitAuth() {
  const btn = authRoot.querySelector('#a-submit'); setErr('');
  const busy = on => { if (btn) { btn.disabled = on; btn.textContent = on ? 'Aguarde…' : btn.dataset.l || btn.textContent; } };
  if (btn && !btn.dataset.l) btn.dataset.l = btn.textContent;
  const email = fv('a-email'), pass = authRoot.querySelector('#a-pass')?.value || '';
  const mk = () => ({name: fv('a-market'), city: fv('a-city') || null, state: fv('a-uf') || null});
  try {
    if (authMode === 'signup') {
      if (!fv('a-market')) return setErr('Informe o nome do mercado.');
      if (!email) return setErr('Informe o e-mail.');
      if (pass.length < 8) return setErr('A senha precisa ter pelo menos 8 caracteres.');
      busy(true);
      const {data, error} = await sb.auth.signUp({email, password: pass, options: {emailRedirectTo: location.origin + location.pathname}});
      if (error) throw error;
      if (!data.session) { busy(false); return setErr('Conta criada. Confirme o e-mail pelo link que enviamos e depois entre aqui.'); }
      ACC.user = data.user;
      const {data: m, error: e2} = await sb.from('markets').insert(mk()).select('id,name,city,state').single();
      if (e2) throw e2;
      ACC.market = m; dlg.close();
      await loadLessons(); await enterDiagnosis(); toast('Conta criada. Seu diagnóstico está salvo.');
    } else if (authMode === 'login') {
      if (!email || !pass) return setErr('Informe e-mail e senha.');
      busy(true);
      const {data, error} = await sb.auth.signInWithPassword({email, password: pass});
      if (error) throw error;
      ACC.user = data.user; dlg.close(); await afterSignIn(authIntent);
    } else if (authMode === 'forgot') {
      if (!email) return setErr('Informe o e-mail.');
      busy(true);
      const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo: location.origin + location.pathname});
      if (error) throw error;
      busy(false); setErr(''); authRoot.querySelector('.fm').innerHTML = `<p class="okmsg">Pronto. Se houver conta com ${esc(email)}, o link chega em alguns minutos. Confira também o spam.</p>`; if (btn) btn.remove();
    } else if (authMode === 'newpass') {
      if (pass.length < 8) return setErr('A senha precisa ter pelo menos 8 caracteres.');
      busy(true);
      const {error} = await sb.auth.updateUser({password: pass});
      if (error) throw error;
      dlg.close(); toast('Senha alterada.'); await afterSignIn('');
    } else if (authMode === 'market') {
      if (!fv('a-market')) return setErr('Informe o nome do mercado.');
      busy(true);
      const q = ACC.market ? sb.from('markets').update(mk()).eq('id', ACC.market.id) : sb.from('markets').insert(mk());
      const {data, error} = await q.select('id,name,city,state').single();
      if (error) throw error;
      ACC.market = data; dlg.close();
      if (authIntent === 'gate') { await enterDiagnosis(); toast('Pronto. Seu diagnóstico está salvo.'); } else render();
    }
  } catch (e) {
    busy(false); setErr(ptErr(e));
    if (authMode === 'signup' && /já tem conta/.test(ptErr(e))) {
      const em = email;
      if (authRoot === app) { gateMode = 'login'; render(); } else openAuth('login');
      authMode = 'login'; authRoot.querySelector('#a-email').value = em; setErr('Esse e-mail já tem conta. Entre com a sua senha.'); authRoot.querySelector('#a-pass').focus();
    }
  }
}
async function signOut() {
  await sb.auth.signOut();
  ACC.user = null; ACC.market = null; ACC.savedAt = null; ACC.dirty = true;
  clearTimeout(SH.saveT); SH.rows = {}; SH.period = null; SH.prefill = null; SH.menu = false;
  S.ls = {}; S.a = R.questions.map(() => null); setData(null); S.seen = 0;   // nothing of the account stays on this device
  if (dlg.open) dlg.close(); gateMode = 'login'; go(0); toast('Você saiu da conta.');
}

// ---------- lessons dialog ----------
function openLesson(id) {
  const l = lessonById(id), ord = recs(), k = ord.findIndex(x => x.id === id);
  const nx = [...ord.slice(k + 1), ...ord.slice(0, Math.max(k, 0))].find(x => !S.ls[x.id] && x.id !== id);
  dlg.innerHTML = `<div class="dlg"><p class="eyebrow">Nível ${l.level} · ${l.minutes} min de leitura</p><h2>${esc(l.title)}</h2>${l.paragraphs.map(p => `<p>${esc(p)}</p>`).join('')}<div class="ex"><b>No exemplo:</b> ${esc(l.example)}</div>
 <div class="acts" style="gap:10px">${nx ? `<button class="btn gh" data-les="${esc(nx.id)}" data-from="${esc(l.id)}">Próxima: ${esc(nx.title)}</button>` : ''}<button class="btn pri" data-close data-done="${esc(l.id)}">Entendi</button></div></div>`;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('[data-done]').focus();
}
function completeLesson(id) {
  S.ls[id] = true; render();
  if (sb && ACC.user) sb.from('lesson_progress').upsert({lesson_id: id}, {onConflict: 'owner_id,lesson_id', ignoreDuplicates: true}).then(() => {});
}

// ---------- events ----------
app.addEventListener('click', e => {
  const b = e.target.closest('button,.scrim'); if (!b || b.disabled) return;
  if (inShell()) {
    if (b.hasAttribute('data-menu')) { SH.menu = !SH.menu; renderShell(false); if (SH.menu) app.querySelector('.sb-nav button')?.focus(); return; }
    if (b.dataset.page) return shellGo(b.dataset.page);
    if (b.dataset.period) { selectPeriod(b.dataset.period); return shellGo('diagnostico'); }
    if (b.dataset.go !== undefined) return shellGo('dados');
    if (b.hasAttribute('data-signout')) return signOut();
  }
  if (b.dataset.auth && ST[S.s].id === 'conta' && ['signup', 'login', 'forgot'].includes(b.dataset.auth)) { gateMode = b.dataset.auth; render(); const f = app.querySelector('#authform input'); if (f) f.focus(); return; }
  if (b.dataset.auth) return openAuth(b.dataset.auth, b.dataset.intent || '');
  if (b.dataset.pw) { const i = app.querySelector('#' + b.dataset.pw); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.textContent = show ? 'Ocultar' : 'Mostrar'; return; }
  if (b.dataset.go !== undefined) return go(+b.dataset.go, true);
  if (b.hasAttribute('data-next')) return go(S.s === ST.length - 1 ? firstOf('diagnostico') : S.s + 1, true);
  if (b.hasAttribute('data-back')) return go(S.s - 1, true);
  if (b.hasAttribute('data-save')) return saveDiagnosis();
  if (b.dataset.ans) {
    const [i, j] = b.dataset.ans.split(':').map(Number); S.a[i] = j; markDirty(); render(b.id);
    const here = S.s; setTimeout(() => { if (S.s === here) go(S.s + 1, false); const n = document.getElementById('next') || app.querySelector('.opt'); if (n) n.focus({preventScroll: true}); }, 280);
    return;
  }
  if (b.dataset.tg) { const d = S.d[b.dataset.tg]; d.on = !d.on; S.preset = ''; markDirty(); render(b.id); return; }
  if (b.dataset.preset) { applyPreset(b.dataset.preset); markDirty(); render(); return; }
  if (b.dataset.les) return openLesson(b.dataset.les);
});
app.addEventListener('input', e => {
  const t = e.target; if (!t.dataset.f) return;
  const raw = t.value.replace(/\D/g, '').slice(0, 10);
  S.d[t.dataset.f].v[+t.dataset.i] = raw === '' ? null : Number(raw);
  const pos = t.value.length - t.selectionStart; t.value = raw === '' ? '' : num(Number(raw));
  const np = Math.max(0, t.value.length - pos); try { t.setSelectionRange(np, np); } catch (_) {}
  S.preset = ''; markDirty(); save();
});
dlg.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b && b.dataset.pw) { const i = document.getElementById(b.dataset.pw); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.textContent = show ? 'Ocultar' : 'Mostrar'; return; }
  if (b && b.hasAttribute('data-signout')) return signOut();
  if (b && b.dataset.auth) return openAuth(b.dataset.auth);
  if (b && b.dataset.pw) return;
  if (b && (b.dataset.done || b.dataset.from)) completeLesson(b.dataset.done || b.dataset.from);
  if (e.target === dlg || (b && b.hasAttribute('data-close'))) { dlg.close(); const c = b && b.dataset.done && document.getElementById('les-' + b.dataset.done); if (c) c.focus(); return; }
  if (b && b.dataset.les) openLesson(b.dataset.les);
});
dlg.addEventListener('submit', e => { e.preventDefault(); authRoot = dlg; submitAuth(); });
app.addEventListener('change', async e => {
  if (!inShell()) return;
  const t = e.target;
  if (t.id === 'period') {
    if (SH.saveT && ACC.dirty) { clearTimeout(SH.saveT); await saveDiagnosis(); }
    selectPeriod(t.value); renderShell(false); return;
  }
  if (t.dataset.qa !== undefined) { S.a[+t.dataset.qa] = t.value === '' ? null : +t.value; scheduleSave(); renderShell(false); document.getElementById(t.id)?.focus(); }
});
app.addEventListener('submit', e => { e.preventDefault();
  if (e.target.id === 'f-market') return saveMarketForm();
  if (e.target.id === 'f-pass') return changePassword();
  authRoot = app; authMode = gateMode; authIntent = 'gate'; submitAuth(); });
document.addEventListener('keydown', e => {
  if (inShell()) { if (e.key === 'Escape' && SH.menu) { SH.menu = false; renderShell(false); } return; }
  if (dlg.open || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
  const st = ST[S.s];
  if (st && st.q !== undefined && /^[1-9]$/.test(e.key)) { const b = document.getElementById(`q${st.q}o${+e.key - 1}`); if (b) b.click(); }
});
addEventListener('hashchange', () => {
  if (!S || !ST.length) return;
  if (inShell()) { const p = location.hash.slice(1); if (PG[p] && p !== SH.page) shellGo(p); return; }
  const h = location.hash.slice(1), cur = ST[S.s].g || 'inicio';
  if (h === cur) return; if (h === 'inicio' || !h) return go(0);
  const i = firstOf(h); if (i >= 0) go(i, true);
});

// ---------- boot ----------
async function loadRules() {
  if (sb) {
    try {
      const {data, error} = await sb.from('rule_sets').select('id,version,content').eq('status', 'active').limit(1);
      if (!error && data && data[0]) { R = data[0].content; RS = {id: data[0].id, version: data[0].version}; return; }
    } catch (e) {}
  }
  const res = await fetch('rules.json', {cache: 'no-cache'});
  R = await res.json(); RS = {id: null, version: R.version};
}
async function boot(hot) {
  try { if (window.supabase && CFG.supabaseUrl) sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {auth: {flowType: 'pkce', detectSessionInUrl: true, persistSession: true}}); } catch (e) { sb = null; }
  let session = null;
  if (sb) sb.auth.onAuthStateChange((ev, s) => {
    if (ev === 'PASSWORD_RECOVERY') { ACC.user = s?.user || null; setTimeout(() => openAuth('newpass'), 0); }
    if (ev === 'SIGNED_OUT') { ACC.user = null; ACC.market = null; }
  });
  try {
    const [, ses] = await Promise.all([loadRules(), sb ? sb.auth.getSession().catch(() => null) : null]);
    session = ses?.data?.session || null;
  } catch (e) { app.innerHTML = '<div class="wrap"><h2>Não foi possível carregar</h2><p class="lead">Confira a internet e recarregue a página.</p></div>'; return; }
  buildSteps();
  let d = hot && hot.S;
  if (!d) { try { d = JSON.parse(localStorage.getItem('prumo-v1') || 'null'); } catch (e) { d = null; } }
  normalize(d);
  if (session) { ACC.user = session.user; try { await loadMarket(); await loadLessons(); } catch (e) {} }
  if (inShell()) { await openShell(); return; }
  const h = location.hash.slice(1), i = h && h !== 'inicio' ? firstOf(h) : -1;
  if (i >= 0 && !(hot && hot.S)) { S.s = i; S.seen = Math.max(S.seen, i); }
  if (S.s === gateIdx() && !gated()) S.s = diagIdx(); else S.s = routeTo(S.s);
  render();
  if (S.s >= diagIdx()) autoSave();
}
window.claude?.hot?.snapshot?.(() => ({S}));
window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data ?? {});
}
