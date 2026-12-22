// Prumo · products, ABC curve, pricing and the store map data.
// Thresholds, target margins and elasticities come from the rules (R.catalog), never from here.

const CAT = {list: [], map: null, loaded: false, live: false, ch: null, pending: false, mapT: null};
const CR = () => R.catalog;

// ---------- per-product numbers ----------
function catTarget(cat) { const c = CR().categories.find(x => x.id === cat); return c ? c.targetMargin : CR().defaultMargin; }
function metrics(p) {
  const price = +p.price || 0, cost = +p.cost || 0, q = +p.sales_month || 0, st = +p.stock || 0;
  const margin = price > 0 ? (price - cost) / price : null;
  const markup = cost > 0 ? (price - cost) / cost : null;
  const cover = q > 0 ? st / (q / 30) : (st > 0 ? Infinity : 0);
  return {margin, markup, rev: price * q, profit: (price - cost) * q, cover, stockCost: Math.max(0, st) * cost};
}
function stockStatus(p, m = metrics(p)) {
  const S2 = CR().stock, st = +p.stock || 0, q = +p.sales_month || 0;
  if (st <= 0) return {id: 'falta', t: 'Em falta', tone: 'bad', rank: 0};
  if (st <= +p.min_stock || (q > 0 && m.cover < S2.lowCoverDays)) return {id: 'baixo', t: 'Baixo', tone: 'bad', rank: 1};
  if (q <= 0) return {id: 'parado', t: 'Parado', tone: 'lock', rank: 3};
  if (m.cover > S2.highCoverDays) return {id: 'excesso', t: 'Excesso', tone: 'warn', rank: 2};
  return {id: 'ok', t: 'Em dia', tone: 'ok', rank: 4};
}
const lowMargin = (p, m = metrics(p)) => m.margin !== null && m.margin < catTarget(p.category) - CR().lowMarginGap;
const coverText = c => c === Infinity ? 'sem venda' : c <= 0 ? '0 dias' : `${Math.round(c)} ${Math.round(c) === 1 ? 'dia' : 'dias'}`;

// ---------- ABC ----------
// Sort by monthly revenue; the first products up to aUpTo of the revenue are A, up to bUpTo are B.
function abc(list = CAT.list) {
  const {aUpTo, bUpTo} = CR().abc;
  const rows = list.map(p => ({p, rev: metrics(p).rev})).sort((a, b) => b.rev - a.rev);
  const tot = rows.reduce((s, r) => s + r.rev, 0) || 1;
  let cum = 0; const byId = new Map();
  rows.forEach(r => { const before = cum / tot; cum += r.rev; r.cum = cum / tot; r.curve = r.rev <= 0 ? 'C' : before < aUpTo ? 'A' : before < bUpTo ? 'B' : 'C'; byId.set(r.p.id, r.curve); });
  return {rows, byId, tot};
}

// ---------- pricing ----------
const round9 = v => Math.max(0.09, Math.round(v * 10) / 10 - 0.01);   // R$ 7,49 · R$ 12,99
function suggest(p, curve) {
  const cost = +p.cost || 0, price = +p.price || 0, q = +p.sales_month || 0, cv = CR().curves[curve || 'C'];
  if (cost <= 0 || price <= 0) return null;
  const target = Math.min(0.85, Math.max(0.03, catTarget(p.category) + cv.marginShift));
  const ideal = cost / (1 - target);
  const loss = price <= cost, m0 = (price - cost) / price;
  if (!loss && Math.abs(m0 - target) <= CR().lowMarginGap) return null;   // already close to the target for this curve
  let ch = ideal / price - 1;
  if (!loss) ch = Math.max(-cv.maxChange, Math.min(cv.maxChange, ch));
  let np = round9(price * (1 + ch));
  if (np <= cost) np = round9(cost * 1.06 + 0.1);
  const dp = np / price - 1;
  if (!loss && Math.abs(dp) < CR().minChangeToSuggest) return null;
  const q1 = Math.max(0, q * (1 + cv.elasticity * dp));
  const r = {price: np, dp, target, curve: curve || 'C', loss,
    rev0: price * q, rev1: np * q1, prof0: (price - cost) * q, prof1: (np - cost) * q1, q0: q, q1,
    m0: (price - cost) / price, m1: (np - cost) / np};
  r.why = loss ? 'Vende abaixo do custo: cada venda dá prejuízo.'
    : dp > 0 ? (curve === 'C' ? 'Curva C: o cliente compara pouco, cabe margem maior.' : `Margem de ${pct(r.m0)} abaixo da meta de ${pct(target)} para ${p.category.toLowerCase()}.`)
    : `Curva A com margem acima da meta: preço mais baixo atrai cliente para a loja.`;
  return r;
}
function recommendations(list = CAT.list) {
  const {byId} = abc(list);
  return list.map(p => ({p, s: suggest(p, byId.get(p.id))})).filter(x => x.s && (x.s.loss || x.s.prof1 > x.s.prof0))   // only what earns more (or stops a loss)
    .sort((a, b) => (b.s.loss - a.s.loss) || ((b.s.prof1 - b.s.prof0) - (a.s.prof1 - a.s.prof0)));
}
// Whole-store projection for a % change per curve ({A: 2, B: 0, C: 8}) or 'rec' (apply suggestions).
function simulate(change) {
  const {byId} = abc(), t = {rev0: 0, rev1: 0, prof0: 0, prof1: 0, cost0: 0, cost1: 0};
  for (const p of CAT.list) {
    const cost = +p.cost || 0, price = +p.price || 0, q = +p.sales_month || 0, c = byId.get(p.id) || 'C';
    let np = price;
    if (change === 'rec') { const s = suggest(p, c); if (s && (s.loss || s.prof1 > s.prof0)) np = s.price; }
    else np = price * (1 + (change[c] || 0) / 100);
    const dp = price > 0 ? np / price - 1 : 0, q1 = Math.max(0, q * (1 + CR().curves[c].elasticity * dp));
    t.rev0 += price * q; t.rev1 += np * q1; t.prof0 += (price - cost) * q; t.prof1 += (np - cost) * q1;
  }
  t.m0 = t.rev0 ? t.prof0 / t.rev0 : 0; t.m1 = t.rev1 ? t.prof1 / t.rev1 : 0;
  return t;
}

// ---------- categories ----------
function categories(list = CAT.list) {
  const {byId} = abc(list), m = new Map();
  for (const p of list) {
    const k = p.category, mm = metrics(p);
    if (!m.has(k)) m.set(k, {id: k, items: [], rev: 0, profit: 0, stockCost: 0, low: 0, A: 0});
    const c = m.get(k); c.items.push(p); c.rev += mm.rev; c.profit += mm.profit; c.stockCost += mm.stockCost;
    if (['falta', 'baixo'].includes(stockStatus(p, mm).id)) c.low++;
    if (byId.get(p.id) === 'A') c.A++;
  }
  return [...m.values()].map(c => ({...c, margin: c.rev ? c.profit / c.rev : 0, target: catTarget(c.id)})).sort((a, b) => b.rev - a.rev);
}
function totals(list = CAT.list) {
  const t = {n: list.length, rev: 0, profit: 0, stockCost: 0, falta: 0, baixo: 0, excesso: 0, parado: 0, loss: 0, lowm: 0, excessCost: 0, paradoCost: 0};
  for (const p of list) {
    const m = metrics(p), s = stockStatus(p, m);
    t.rev += m.rev; t.profit += m.profit; t.stockCost += m.stockCost; t[s.id] = (t[s.id] || 0) + 1;
    if (s.id === 'excesso') t.excessCost += m.stockCost; if (s.id === 'parado') t.paradoCost += m.stockCost;
    if (+p.price <= +p.cost && +p.price > 0) t.loss++;
    if (lowMargin(p, m)) t.lowm++;
  }
  t.margin = t.rev ? t.profit / t.rev : 0;
  return t;
}
const allCategories = () => [...new Set([...CR().categories.map(c => c.id), ...CAT.list.map(p => p.category)])];

// ---------- store map helpers ----------
const kindOf = k => CR().mapKinds.find(x => x.id === k) || {id: k, label: k, items: false};
const holders = () => (CAT.map?.elements || []).filter(e => kindOf(e.kind).items);
const spotName = id => (CAT.map?.elements || []).find(e => e.id === id)?.name || '';

// ---------- database ----------
const PCOLS = 'id,name,category,unit,cost,price,stock,min_stock,sales_month,spot,barcode,updated_at';
const normP = p => ({...p, cost: +p.cost, price: +p.price, stock: +p.stock, min_stock: +p.min_stock, sales_month: +p.sales_month});
async function loadCatalog() {
  const [{data: pr, error: e1}, {data: mp}] = await Promise.all([
    sb.from('products').select(PCOLS).eq('market_id', ACC.market.id).order('name'),
    sb.from('store_maps').select('width_m,depth_m,elements').eq('market_id', ACC.market.id).limit(1)
  ]);
  if (e1) throw e1;
  CAT.list = (pr || []).map(normP);
  CAT.map = mp && mp[0] ? {width_m: +mp[0].width_m, depth_m: +mp[0].depth_m, elements: mp[0].elements || []} : null;
  CAT.loaded = true;
}
function upsertLocal(p) { const i = CAT.list.findIndex(x => x.id === p.id); p = normP(p); if (i < 0) CAT.list.push(p); else CAT.list[i] = {...CAT.list[i], ...p}; }
async function saveProduct(p) {
  const row = {name: p.name, category: p.category, unit: p.unit, cost: p.cost, price: p.price, stock: p.stock, min_stock: p.min_stock, sales_month: p.sales_month, spot: p.spot || null, barcode: p.barcode || null};
  const q = p.id ? sb.from('products').update(row).eq('id', p.id) : sb.from('products').insert({...row, market_id: ACC.market.id});
  const {data, error} = await q.select(PCOLS).single();
  if (error) throw error;
  upsertLocal(data); return data;
}
async function patchProducts(changes) {   // [{id, ...fields}]
  const done = [];
  for (const c of changes) {
    const {id, ...f} = c;
    const {data, error} = await sb.from('products').update(f).eq('id', id).select(PCOLS).single();
    if (error) throw error; upsertLocal(data); done.push(data);
  }
  return done;
}
async function deleteProduct(id) {
  const {error} = await sb.from('products').delete().eq('id', id);
  if (error) throw error;
  CAT.list = CAT.list.filter(p => p.id !== id);
}
async function saveMapNow() {
  if (!CAT.map) return;
  const {error} = await sb.from('store_maps').upsert({market_id: ACC.market.id, width_m: CAT.map.width_m, depth_m: CAT.map.depth_m, elements: CAT.map.elements}, {onConflict: 'market_id'});
  if (error) toast(ptErr(error));
}
function saveMapSoon() { clearTimeout(CAT.mapT); CAT.mapT = setTimeout(saveMapNow, 700); }
// Every market starts with a standard floor plan, ready to adjust (DEC-010).
let STD_MAP = null;
async function stdMap() {
  if (!STD_MAP) { const s = await (await fetch('sample.json', {cache: 'no-cache'})).json(); STD_MAP = s.map; }
  return JSON.parse(JSON.stringify(STD_MAP));
}
const isStdMap = () => !!(CAT.map && STD_MAP && JSON.stringify({w: CAT.map.width_m, d: CAT.map.depth_m, e: CAT.map.elements}) === JSON.stringify({w: STD_MAP.width_m, d: STD_MAP.depth_m, e: STD_MAP.elements}));
async function ensureMap() {
  try { if (!STD_MAP) await stdMap(); } catch (e) { /* offline: fall back to a generated plan */ }
  if (CAT.map) return;
  CAT.map = STD_MAP ? await stdMap() : {width_m: 20, depth_m: 15, elements: genPlan(20, 15, 5, 3)};
  await saveMapNow();
}
async function loadSample() {
  const res = await fetch('sample.json', {cache: 'no-cache'}); const s = await res.json();
  if (!CAT.map || !CAT.map.elements.length || isStdMap()) { CAT.map = s.map; await saveMapNow(); }
  const rows = s.products.map(p => ({...p, market_id: ACC.market.id}));
  const {data, error} = await sb.from('products').insert(rows).select(PCOLS);
  if (error) throw error;
  (data || []).forEach(upsertLocal);
  if (!REG.list.length) await sampleClosings();
}

// ---------- live updates (another phone or computer changed something) ----------
function goLive() {
  if (!sb || !sb.channel || CAT.ch) return;
  const f = `market_id=eq.${ACC.market.id}`;
  CAT.ch = sb.channel('market-' + ACC.market.id)
    .on('postgres_changes', {event: '*', schema: 'public', table: 'products', filter: f}, ev => {
      if (ev.eventType === 'DELETE') CAT.list = CAT.list.filter(p => p.id !== ev.old.id); else upsertLocal(ev.new);
      liveRefresh();
    })
    .on('postgres_changes', {event: '*', schema: 'public', table: 'store_maps', filter: f}, ev => {
      if (ev.eventType === 'DELETE' || (typeof MAPUI !== 'undefined' && MAPUI.edit)) return;   // never overwrite the plan being edited
      CAT.map = {width_m: +ev.new.width_m, depth_m: +ev.new.depth_m, elements: ev.new.elements || []};
      liveRefresh();
    })
    .on('postgres_changes', {event: '*', schema: 'public', table: 'register_closings', filter: f}, ev => {
      if (ev.eventType === 'DELETE') REG.list = REG.list.filter(r => r.id !== ev.old.id); else upsertClosingLocal(ev.new);
      liveRefresh();
    })
    .subscribe(st => { CAT.live = st === 'SUBSCRIBED'; const d = document.getElementById('livedot'); if (d) d.className = CAT.live ? 'live on' : 'live'; });
}
function stopLive() { if (CAT.ch) { sb.removeChannel(CAT.ch); CAT.ch = null; CAT.live = false; } }
function liveRefresh() {
  const busy = (dlg.open) || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '');
  if (busy) { CAT.pending = true; return; }
  CAT.pending = false; if (inShell()) renderShell(false);
}
