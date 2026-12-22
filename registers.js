// Prumo · register closings (fechamento de caixa): sales per checkout per day, by payment method.
// Feeds the "Caixas" tab in Finanças, the checkout panel and the "Caixas" layer on the store map.

const REG = {list: [], loaded: false};
const REGUI = {range: '30'};
const PAYS = [{k: 'pix', t: 'Pix'}, {k: 'debit', t: 'Débito'}, {k: 'credit', t: 'Crédito'}, {k: 'cash', t: 'Dinheiro'}, {k: 'other', t: 'Outros'}];
const DOW = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const RANGES = [{id: '7', t: '7 dias'}, {id: '30', t: '30 dias'}, {id: 'mes', t: 'Este mês'}, {id: 'ant', t: 'Mês passado'}];

// ---------- dates (local calendar days, stored as YYYY-MM-DD) ----------
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayD = iso => new Date(iso + 'T12:00:00');
const addDays = (iso, n) => { const d = dayD(iso); d.setDate(d.getDate() + n); return isoDay(d); };
const todayISO = () => isoDay(new Date());
const fmtDay = iso => { const d = dayD(iso); return `${DOW[d.getDay()].toLowerCase()}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
const daysBetween = (a, b) => Math.round((dayD(b) - dayD(a)) / 864e5) + 1;
function rangeOf(id = REGUI.range) {
  const t = todayISO(), d = dayD(t);
  let from, to = t, label;
  if (id === '7' || id === '30') { from = addDays(t, -(+id - 1)); label = `últimos ${id} dias`; }
  else if (id === 'mes') { from = isoDay(new Date(d.getFullYear(), d.getMonth(), 1)); label = 'este mês'; }
  else { from = isoDay(new Date(d.getFullYear(), d.getMonth() - 1, 1)); to = isoDay(new Date(d.getFullYear(), d.getMonth(), 0)); label = 'mês passado'; }
  const n = daysBetween(from, to);
  return {from, to, label, n, pFrom: addDays(from, -n), pTo: addDays(from, -1)};
}

// ---------- numbers ----------
const normC = r => { const c = {...r}; PAYS.forEach(p => c[p.k] = +c[p.k] || 0); c.receipts = +c.receipts || 0; c.total = PAYS.reduce((s, p) => s + c[p.k], 0); return c; };
const checkouts = () => (CAT.map?.elements || []).filter(e => e.kind === 'checkout');
const ckName = id => checkouts().find(e => e.id === id)?.name || REG.list.find(r => r.checkout_id === id)?.checkout_name || 'Caixa';
const regIn = (from, to) => REG.list.filter(r => r.day >= from && r.day <= to);
function regSummary(rg = rangeOf()) {
  const rows = regIn(rg.from, rg.to), prev = regIn(rg.pFrom, rg.pTo);
  const S = {rg, rows, tot: 0, rec: 0, pay: Object.fromEntries(PAYS.map(p => [p.k, 0])), byCk: new Map(), byDay: new Map(), prevTot: prev.reduce((s, r) => s + r.total, 0)};
  checkouts().forEach(e => S.byCk.set(e.id, {id: e.id, name: e.name, tot: 0, rec: 0, days: 0, pay: Object.fromEntries(PAYS.map(p => [p.k, 0])), dow: Array.from({length: 7}, () => ({s: 0, n: 0}))}));
  for (const r of rows) {
    S.tot += r.total; S.rec += r.receipts; PAYS.forEach(p => S.pay[p.k] += r[p.k]);
    if (!S.byCk.has(r.checkout_id)) S.byCk.set(r.checkout_id, {id: r.checkout_id, name: r.checkout_name, tot: 0, rec: 0, days: 0, pay: Object.fromEntries(PAYS.map(p => [p.k, 0])), dow: Array.from({length: 7}, () => ({s: 0, n: 0})), gone: true});
    const c = S.byCk.get(r.checkout_id); c.tot += r.total; c.rec += r.receipts; c.days++; PAYS.forEach(p => c.pay[p.k] += r[p.k]);
    const w = dayD(r.day).getDay(); c.dow[w].s += r.total; c.dow[w].n++;
    const d = S.byDay.get(r.day) || {tot: 0, rec: 0, n: 0}; d.tot += r.total; d.rec += r.receipts; d.n++; S.byDay.set(r.day, d);
  }
  S.ticket = S.rec ? S.tot / S.rec : 0;
  S.days = S.byDay.size; S.perDay = S.days ? S.tot / S.days : 0;
  S.cks = [...S.byCk.values()].filter(c => !c.gone || c.tot).map(c => ({...c, ticket: c.rec ? c.tot / c.rec : 0, share: S.tot ? c.tot / S.tot : 0, perDay: c.days ? c.tot / c.days : 0})).sort((a, b) => b.tot - a.tot);
  S.delta = S.prevTot ? (S.tot - S.prevTot) / S.prevTot : null;
  return S;
}
function regInsights(S) {
  const out = [], top = S.cks[0];
  if (top && top.tot && S.cks.length > 1) out.push(`<b>${esc(top.name)}</b> fez ${pct(top.share, 0)} da venda (${brl(top.tot)}), com ${num(top.rec)} vendas.`);
  const withT = S.cks.filter(c => c.rec >= 20);
  if (withT.length > 1) { const hi = [...withT].sort((a, b) => b.ticket - a.ticket)[0], lo = [...withT].sort((a, b) => a.ticket - b.ticket)[0];
    if (hi.ticket > lo.ticket * 1.15) out.push(`Ticket médio vai de ${brl2(lo.ticket)} no <b>${esc(lo.name)}</b> a ${brl2(hi.ticket)} no <b>${esc(hi.name)}</b>. Compras pequenas tendem a ir para o caixa de menor ticket.`); }
  const dw = Array.from({length: 7}, () => ({s: 0, n: 0}));
  for (const [day, d] of S.byDay) { const w = dayD(day).getDay(); dw[w].s += d.tot; dw[w].n++; }
  const avg = dw.map((x, i) => ({i, v: x.n ? x.s / x.n : 0})).filter(x => x.v);
  if (avg.length >= 5) { const best = avg.reduce((a, b) => b.v > a.v ? b : a), worst = avg.reduce((a, b) => b.v < a.v ? b : a);
    out.push(`${['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][best.i]} é o dia mais forte: ${brl(best.v)} em média, ${pct(best.v / worst.v - 1, 0)} a mais que ${['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][worst.i]}.`); }
  if (S.tot && S.pay.cash / S.tot > 0.25) out.push(`${pct(S.pay.cash / S.tot, 0)} entra em dinheiro. Faça sangria ao longo do dia para não acumular no caixa.`);
  const idle = S.cks.filter(c => !c.gone && S.days >= 7 && c.days < S.days * 0.5);
  if (idle.length) out.push(`${idle.map(c => `<b>${esc(c.name)}</b>`).join(', ')} abriu em menos da metade dos dias. Vale ver se precisa ficar no mapa ou abrir só nos horários de pico.`);
  return out;
}

// ---------- database ----------
const RCOLS = 'id,checkout_id,checkout_name,day,cash,pix,debit,credit,other,receipts,operator,updated_at';
async function loadRegisters() {
  const {data, error} = await sb.from('register_closings').select(RCOLS).eq('market_id', ACC.market.id).order('day', {ascending: false}).limit(5000);
  if (error) throw error;
  REG.list = (data || []).map(normC); REG.loaded = true;
}
function upsertClosingLocal(r) {
  r = normC(r);
  const i = REG.list.findIndex(x => x.id === r.id || (x.checkout_id === r.checkout_id && x.day === r.day));
  if (i < 0) REG.list.push(r); else REG.list[i] = {...REG.list[i], ...r};
}
async function saveClosing(row) {
  const {data, error} = await sb.from('register_closings').upsert({...row, market_id: ACC.market.id}, {onConflict: 'market_id,checkout_id,day'}).select(RCOLS).single();
  if (error) throw error;
  upsertClosingLocal(data);
}
async function deleteClosing(id) {
  const {error} = await sb.from('register_closings').delete().eq('id', id);
  if (error) throw error;
  REG.list = REG.list.filter(r => r.id !== id);
}
// 60 days of example closings for the checkouts on the map (weekend peaks, Caixa 1 busiest).
async function sampleClosings(days = 60) {
  const cks = checkouts(); if (!cks.length) return 0;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const wk = [0.75, 0.8, 0.85, 0.9, 0.95, 1.25, 1.5], share = [0.36, 0.28, 0.22, 0.14, 0.1, 0.08], tk = [34, 31, 29, 18, 22, 22];
  const rows = [], base = 4900;
  for (let i = days; i >= 1; i--) {
    const day = addDays(todayISO(), -i), w = dayD(day).getDay();
    cks.forEach((e, j) => {
      if (j === cks.length - 1 && cks.length > 2 && (w === 1 || w === 2)) return;   // the last checkout stays closed on slow days
      const tot = base * wk[w] * (share[j] ?? 0.1) * (0.85 + rnd() * 0.3), ticket = (tk[j] ?? 25) * (0.9 + rnd() * 0.2);
      const mix = {pix: 0.33 + rnd() * 0.06, debit: 0.25 + rnd() * 0.04, credit: 0.22 + rnd() * 0.05, cash: 0.13 + rnd() * 0.05, other: 0.01 + rnd() * 0.02};
      const ms = Object.values(mix).reduce((a, b) => a + b, 0), r2 = v => Math.round(v * 100) / 100;
      rows.push({market_id: ACC.market.id, checkout_id: e.id, checkout_name: e.name, day, receipts: Math.max(1, Math.round(tot / ticket)),
        ...Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, r2(tot * v / ms)]))});
    });
  }
  for (let i = 0; i < rows.length; i += 500) {
    const {data, error} = await sb.from('register_closings').upsert(rows.slice(i, i + 500), {onConflict: 'market_id,checkout_id,day'}).select(RCOLS);
    if (error) throw error; (data || []).forEach(upsertClosingLocal);
  }
  return rows.length;
}

// ---------- pieces ----------
const shareTxt = (v, tot) => tot ? pct(v / tot, 0) : '—';
function payBars(pay, tot) {
  return CH.hbars(PAYS.filter(p => pay[p.k] > 0 || p.k !== 'other').map(p => ({label: p.t, value: pay[p.k], right: `${brl(pay[p.k])} · ${shareTxt(pay[p.k], tot)}`, tip: `${p.t}\n${brl(pay[p.k])} · ${shareTxt(pay[p.k], tot)} do total`})));
}
function dayCols(S, ckId) {
  const out = [];
  const last = S.rg.to === todayISO() && !(ckId ? S.rows.some(x => x.day === S.rg.to && x.checkout_id === ckId) : S.byDay.has(S.rg.to)) ? addDays(S.rg.to, -1) : S.rg.to;   // today not closed yet
  for (let d = S.rg.from; d <= last; d = addDays(d, 1)) {
    let tot = 0, rec = 0;
    if (ckId) { const r = S.rows.find(x => x.day === d && x.checkout_id === ckId); if (r) { tot = r.total; rec = r.receipts; } }
    else { const x = S.byDay.get(d); if (x) { tot = x.tot; rec = x.rec; } }
    const dd = dayD(d);
    out.push({label: S.rg.n > 10 ? String(dd.getDate()) : DOW[dd.getDay()], value: tot, tip: `${fmtDay(d)}\n${tot ? `${brl(tot)} · ${num(rec)} vendas` : 'sem fechamento'}`, cls: dd.getDay() === 0 || dd.getDay() === 6 ? 'wk' : ''});
  }
  return `<div class="cxday${S.rg.n > 14 ? ' dense' : ''}">${CH.cols(out, {h: 150, labelEvery: S.rg.n > 20 ? 5 : S.rg.n > 10 ? 2 : 1})}<div class="legend"><span><i class="wd"></i>Segunda a sexta</span><span><i class="we"></i>Sábado e domingo</span></div></div>`;
}
function dowHeat(S) {
  const cks = S.cks.filter(c => c.days), vals = cks.flatMap(c => c.dow.map(x => x.n ? x.s / x.n : 0)), max = Math.max(1, ...vals);
  const cell = x => { if (!x.n) return `<td class="z" data-tip="sem fechamento">—</td>`; const v = x.s / x.n, i = Math.min(4, Math.floor(v / max * 5)), c = SEQ[i];
    return `<td style="background:${c};color:${DARK_TEXT.has(c) ? '#0d1f1b' : '#fff'}" data-tip="${brl(v)} em média · ${x.n} ${x.n === 1 ? 'dia' : 'dias'}">${brl(v)}</td>`; };
  return `<div class="wkh-w"><table class="wkh"><caption class="vh">Venda média por dia da semana em cada caixa</caption><thead><tr><th scope="col">Caixa</th>${DOW.map(d => `<th scope="col">${d}</th>`).join('')}</tr></thead>
  <tbody>${cks.map(c => `<tr><th scope="row">${esc(c.name)}</th>${c.dow.map(cell).join('')}</tr>`).join('')}</tbody></table></div>
  <div class="mleg"><span>menos venda</span><span class="ramp">${SEQ.map(c => `<i style="background:${c}"></i>`).join('')}</span><span>mais venda</span><span class="mut">média por dia aberto</span></div>`;
}

// Panel shown when a checkout is clicked on the map.
function ckPanel(e) {
  const S = regSummary(rangeOf('30')), c = S.cks.find(x => x.id === e.id);
  const head = {title: esc(e.name), sub: `Caixa · últimos 30 dias`, actions: `<button type="button" class="iconbtn" data-spot="" aria-label="Fechar">${icon('x')}</button>`};
  if (!c || !c.tot) return UI.card({...head, body: `<p class="mut sm" style="margin-bottom:12px">Nenhum fechamento deste caixa nos últimos 30 dias.</p>${UI.btn('Registrar fechamento', `data-closing="${e.id}"`, 'pri', 'plus')}`});
  const rank = S.cks.findIndex(x => x.id === e.id) + 1;
  return UI.card({...head, body: `${UI.stats([{label: 'Venda', value: brl(c.tot), sub: `${pct(c.share, 0)} da loja · ${rank}º de ${S.cks.length}`}, {label: 'Ticket médio', value: brl2(c.ticket), sub: `${num(c.rec)} vendas`}, {label: 'Média por dia', value: brl(c.perDay), sub: `${c.days} ${c.days === 1 ? 'dia aberto' : 'dias abertos'}`}])}
    <h3 class="ih3">Venda por dia</h3>${dayCols(S, e.id)}
    <h3 class="ih3">Formas de pagamento</h3>${payBars(c.pay, c.tot)}
    <div class="row2" style="margin-top:14px">${UI.btn('Registrar fechamento', `data-closing="${e.id}"`, 'pri', 'plus')}<button type="button" class="link" data-page="financas/caixas">Comparar caixas</button></div>`});
}
// Ranking of checkouts for the map side panel and Início.
function ckRank(S, n = 6) {
  return CH.hbars(S.cks.filter(c => c.tot).slice(0, n).map(c => ({label: c.name, value: c.tot, right: `${brl(c.tot)} · ${pct(c.share, 0)}`, tip: `${c.name}\n${brl(c.tot)} · ${num(c.rec)} vendas\nTicket médio ${brl2(c.ticket)}`})));
}

// ---------- Finanças › Caixas ----------
function pCaixas() {
  const S = regSummary(), act = UI.btn('Registrar fechamento', 'data-closing=""', 'pri', 'plus');
  const bar = `<div class="cxbar">${UI.seg('regrange', RANGES, REGUI.range, 'Período')}${act}</div>`;
  if (!REG.list.length) return bar + UI.card({body: UI.empty({art: 'money', title: 'Registre o fechamento de cada caixa',
    text: 'No fim do dia, anote quanto cada caixa recebeu em Pix, débito, crédito e dinheiro, e quantas vendas (cupons) passaram. O Prumo mostra qual caixa vende mais, o ticket médio de cada um, os dias mais fortes e de onde vem o dinheiro.',
    action: `<div class="row2">${act}${checkouts().length ? '<button type="button" class="link" data-regsample>Ver com 60 dias de exemplo</button>' : ''}</div>`})});
  if (!S.rows.length) return bar + UI.card({body: UI.empty({art: 'money', title: `Nenhum fechamento em ${S.rg.label}`, text: 'Escolha outro período ou registre o fechamento de hoje.', action: act})});
  const top = S.cks[0], ins = regInsights(S);
  const days = [...new Set(S.rows.map(r => r.day))].sort().reverse().slice(0, 14);
  return `${bar}${UI.stats([
    {label: 'Venda no período', value: brl(S.tot), sub: S.delta === null ? `${S.rg.label}` : `${signed(S.delta * 100, x => dec(x) + '%')} vs. período anterior`, tone: ''},
    {label: 'Ticket médio', value: brl2(S.ticket), sub: `${num(S.rec)} vendas · ${num(Math.round(S.rec / (S.days || 1)))} por dia`},
    {label: 'Média por dia', value: brl(S.perDay), sub: `${S.days} ${S.days === 1 ? 'dia' : 'dias'} com fechamento`},
    {label: 'Caixa que mais vendeu', value: esc(top.name), sub: `${pct(top.share, 0)} da venda`}])}
  ${ins.length ? UI.card({title: 'O que os caixas mostram', cls: 'mt', body: `<ul class="insg">${ins.map(t => `<li>${icon('sparkle')}<span>${t}</span></li>`).join('')}</ul>`}) : ''}
  <div class="cols2 mt">
   ${UI.card({title: 'Venda por caixa', sub: S.rg.label, body: `${ckRank(S, 20)}
     <div class="cxt"><div class="cxr cxh"><span>Caixa</span><span class="r">Vendas</span><span class="r">Ticket</span><span class="r">Por dia</span><span class="r">Dias</span></div>
     ${S.cks.map(c => `<button type="button" class="cxr" data-ckopen="${esc(c.id)}"><span><b>${esc(c.name)}</b>${c.gone ? '<small>fora do mapa</small>' : ''}</span><span class="r num">${num(c.rec)}</span><span class="r num">${brl2(c.ticket)}</span><span class="r num">${brl(c.perDay)}</span><span class="r num">${c.days}</span></button>`).join('')}</div>`})}
   ${UI.card({title: 'Formas de pagamento', sub: S.rg.label, body: payBars(S.pay, S.tot)})}
  </div>
  ${UI.card({title: 'Venda por dia', sub: 'todos os caixas', cls: 'mt', body: dayCols(S)})}
  ${UI.card({title: 'Dia da semana × caixa', sub: 'onde e quando a loja mais vende', cls: 'mt', body: dowHeat(S)})}
  ${UI.card({title: 'Fechamentos', sub: 'últimos dias com registro', cls: 'mt', body: days.map(d => { const rs = S.rows.filter(r => r.day === d).sort((a, b) => b.total - a.total), t = rs.reduce((s, r) => s + r.total, 0);
    return UI.exp({id: 'fx-' + d, title: cap(fmtDay(d)), meta: `${brl(t)} · ${rs.length} ${rs.length === 1 ? 'caixa' : 'caixas'}`, body: `<div class="cxt">${rs.map(r => `<button type="button" class="cxr" data-closing="${esc(r.checkout_id)}|${r.day}"><span><b>${esc(ckName(r.checkout_id))}</b>${r.operator ? `<small>${esc(r.operator)}</small>` : ''}</span><span class="r num">${num(r.receipts)} vendas</span><span class="r num">${brl2(r.receipts ? r.total / r.receipts : 0)}</span><span class="r num"><b>${brl2(r.total)}</b></span><span class="r">${icon('edit')}</span></button>`).join('')}</div>`}); }).join('')})}`;
}

// ---------- closing form ----------
function openClosing(ck, day) {
  const cks = checkouts();
  if (!cks.length) return openSheet(`<div class="psheet"><div class="shh"><div><p class="eyebrow">Fechamento de caixa</p><h2>Nenhum caixa no mapa</h2></div><button type="button" class="iconbtn" data-close aria-label="Fechar">${icon('x')}</button></div>
    <div class="shb"><p>Os fechamentos ficam ligados aos caixas da planta. Adicione os caixas em <b>Mapa da loja › Editar planta</b>.</p></div><div class="shf"><span class="sp"></span><button type="button" class="btn pri" data-gomap>Abrir o mapa</button></div></div>`);
  ck = ck && cks.some(e => e.id === ck) ? ck : (ck && REG.list.some(r => r.checkout_id === ck) ? ck : cks[0].id); day = day || todayISO();
  const r = REG.list.find(x => x.checkout_id === ck && x.day === day) || {};
  const opts = [...cks.map(e => ({id: e.id, t: e.name})), ...(cks.some(e => e.id === ck) ? [] : [{id: ck, t: ckName(ck) + ' (fora do mapa)'}])];
  const mf = (k, t) => UI.field({id: 'rc-' + k, label: t, value: r.id ? numIn(r[k]) : '', attrs: 'inputmode="decimal" autocomplete="off" placeholder="0,00"', prefix: 'R$'});
  openSheet(`<form class="auth psheet" id="f-closing" data-own novalidate data-id="${r.id || ''}">
  <div class="shh"><div><p class="eyebrow">Fechamento de caixa</p><h2>${r.id ? 'Editar fechamento' : 'Registrar fechamento'}</h2></div><button type="button" class="iconbtn" data-close aria-label="Fechar">${icon('x')}</button></div>
  <div class="shb"><div class="fm">
   <div class="two2">${UI.select({id: 'rc-ck', label: 'Caixa', value: ck, options: opts})}${UI.field({id: 'rc-day', label: 'Dia', type: 'date', value: day, attrs: `max="${todayISO()}" required`})}</div>
   ${r.id ? `<p class="sm mut">Este caixa já tem fechamento neste dia. Salvar substitui os valores.</p>` : ''}
   <div class="two2">${mf('pix', 'Pix')}${mf('debit', 'Débito')}</div>
   <div class="two2">${mf('credit', 'Crédito')}${mf('cash', 'Dinheiro')}</div>
   <div class="two2">${mf('other', 'Outros (vale, fiado)')}${UI.field({id: 'rc-rec', label: 'Número de vendas', value: r.id ? r.receipts : '', attrs: 'inputmode="numeric" autocomplete="off" placeholder="0"', hint: 'Quantos cupons ou notas o caixa emitiu'})}</div>
   <div id="rc-calc" class="pcalc" aria-live="polite"></div>
   ${UI.field({id: 'rc-op', label: 'Operador (opcional)', value: r.operator || '', attrs: 'maxlength="60" autocomplete="off"'})}
  </div><p class="err" id="rc-err" role="alert"></p></div>
  <div class="shf">${r.id ? `<button type="button" class="btn gh danger" data-delclosing="${r.id}">Excluir</button>` : ''}<span class="sp"></span><button type="button" class="btn gh" data-close>Cancelar</button><button class="btn pri" type="submit" id="rc-save">Salvar</button></div></form>`);
  closingCalc();
}
function closingVals() {
  const v = {}; PAYS.forEach(p => v[p.k] = parseNum(document.getElementById('rc-' + p.k)?.value || '') ?? 0);
  v.receipts = Math.round(parseNum(document.getElementById('rc-rec')?.value || '') ?? 0);
  v.total = PAYS.reduce((s, p) => s + v[p.k], 0); return v;
}
function closingCalc() {
  const box = document.getElementById('rc-calc'); if (!box) return;
  const v = closingVals(), ck = document.getElementById('rc-ck').value, S = regSummary(rangeOf('30')), c = S.cks.find(x => x.id === ck);
  box.innerHTML = `<div class="pc1"><span>Total</span><b class="num">${brl2(v.total)}</b><span class="mut">${v.total ? PAYS.filter(p => v[p.k]).map(p => `${p.t} ${pct(v[p.k] / v.total, 0)}`).join(' · ') : 'some as formas de pagamento'}</span></div>
   <div class="pc1"><span>Ticket médio</span><b class="num">${v.receipts ? brl2(v.total / v.receipts) : '—'}</b><span class="mut">${c && c.ticket ? `média deste caixa: ${brl2(c.ticket)}` : ''}</span></div>`;
}
async function submitClosing() {
  const f = document.getElementById('f-closing'), err = document.getElementById('rc-err'), v = closingVals();
  const ck = document.getElementById('rc-ck').value, day = document.getElementById('rc-day').value;
  const bad = PAYS.some(p => (parseNum(document.getElementById('rc-' + p.k).value || '0') ?? -1) < 0) || (parseNum(document.getElementById('rc-rec').value || '0') ?? -1) < 0;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > todayISO()) { err.textContent = 'Escolha um dia até hoje.'; return; }
  if (bad) { err.textContent = 'Use só números (ex.: 1.250,90).'; return; }
  if (!v.total) { err.textContent = 'Informe ao menos um valor recebido.'; return; }
  if (v.total && !v.receipts) { err.textContent = 'Informe o número de vendas (cupons) do caixa: é o que dá o ticket médio.'; return; }
  const btn = document.getElementById('rc-save'); btn.disabled = true; btn.textContent = 'Salvando…';
  const old = f.dataset.id && REG.list.find(r => r.id === f.dataset.id);
  try {
    if (old && (old.checkout_id !== ck || old.day !== day)) await deleteClosing(old.id);   // moved to another caixa or day
    await saveClosing({checkout_id: ck, checkout_name: ckName(ck).slice(0, 40), day, cash: v.cash, pix: v.pix, debit: v.debit, credit: v.credit, other: v.other, receipts: v.receipts, operator: document.getElementById('rc-op').value.trim() || null});
    dlg.close(); toast(`Fechamento de ${ckName(ck)} salvo: ${brl2(v.total)}.`); renderShell(false);
  } catch (e) { err.textContent = ptErr(e); btn.disabled = false; btn.textContent = 'Salvar'; }
}

// ---------- events ----------
dlg.addEventListener('input', e => { if (e.target.closest('#f-closing')) closingCalc(); });
dlg.addEventListener('change', e => {
  const f = e.target.closest('#f-closing'); if (!f) return;
  if (e.target.id === 'rc-ck' || e.target.id === 'rc-day') {
    const ck = document.getElementById('rc-ck').value, day = document.getElementById('rc-day').value;
    if (REG.list.some(r => r.checkout_id === ck && r.day === day) || f.dataset.id) openClosing(ck, day);
    else closingCalc();
  }
});
dlg.addEventListener('submit', e => { if (e.target.id !== 'f-closing') return; e.preventDefault(); submitClosing(); });
dlg.addEventListener('click', async e => {
  if (e.target.closest('[data-gomap]')) { dlg.close(); MAPUI.edit = true; MAPUI.sel = null; return shellGo('loja'); }
  const b = e.target.closest('[data-delclosing]'); if (!b) return;
  if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Confirmar exclusão'; return; }
  try { await deleteClosing(b.dataset.delclosing); dlg.close(); toast('Fechamento excluído.'); renderShell(false); } catch (er) { toast(ptErr(er)); }
});
