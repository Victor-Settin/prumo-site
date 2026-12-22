// Prumo · store map: floor plan in meters, heat layers and the plan editor.

const MAPUI = {edit: false, sel: null, open: null, mode: 'demanda'};
let mdrag = null;

const SEQ = ['#e3f1ec', '#b5dccb', '#7cc0a4', '#3a9677', '#0b5e48'];          // one hue, light → dark
const DIV = ['#dc3c3d', '#f2a093', '#e9ecea', '#93bdf0', '#257de0'];          // falta ← em dia → excesso
const DARK_TEXT = new Set([SEQ[0], SEQ[1], SEQ[2], DIV[1], DIV[2], DIV[3]]);
const HEAT = {
  demanda: {t: 'Demanda', legend: () => ['menos venda', 'mais venda']},
  estoque: {t: 'Estoque', legend: () => ['falta', 'em dia', 'excesso']},
  margem: {t: 'Margem', legend: () => ['< 15%', '15–22%', '22–30%', '30–40%', '> 40%']},
  abc: {t: 'Curva A', legend: () => ['pouca A', 'muita A']},
  caixas: {t: 'Caixas', legend: () => ['menos venda', 'mais venda']}
};
const bin = (v, cuts) => { let i = 0; while (i < cuts.length && v >= cuts[i]) i++; return i; };

// Numbers per map element (only kinds that hold products).
function spotStats() {
  const {byId} = abc(), out = new Map();
  for (const e of holders()) out.set(e.id, {e, items: [], rev: 0, profit: 0, low: 0, over: 0, revA: 0});
  for (const p of CAT.list) {
    const s = out.get(p.spot); if (!s) continue;
    const m = metrics(p), st = stockStatus(p, m).id;
    s.items.push(p); s.rev += m.rev; s.profit += m.profit;
    if (st === 'falta' || st === 'baixo') s.low++;
    if (st === 'excesso' || st === 'parado') s.over++;
    if (byId.get(p.id) === 'A') s.revA += m.rev;
  }
  return out;
}
function heatOf(s, mode, maxRev) {
  if (!s || !s.items.length) return {fill: null, tip: 'Sem produtos cadastrados aqui'};
  const n = s.items.length, base = `${n} ${n === 1 ? 'produto' : 'produtos'}`;
  if (mode === 'demanda') return {fill: SEQ[Math.min(4, Math.floor(s.rev / (maxRev || 1) * 5))], tip: `${base}\nVenda: ${brl(s.rev)}/mês`};
  if (mode === 'estoque') { const sc = (s.over - s.low) / n; return {fill: DIV[bin(sc, [-0.3, -0.05, 0.05, 0.3])], tip: `${base}\n${s.low} em falta ou baixo · ${s.over} com excesso ou parado`}; }
  if (mode === 'margem') { const m = s.rev ? s.profit / s.rev : 0; return {fill: SEQ[bin(m, [0.15, 0.22, 0.30, 0.40])], tip: `${base}\nMargem: ${pct(m)}`}; }
  const a = s.rev ? s.revA / s.rev : 0; return {fill: SEQ[bin(a, [0.2, 0.4, 0.6, 0.8])], tip: `${base}\n${pct(a, 0)} da venda vem da curva A`};
}

// ---------- SVG ----------
function labelFit(text, w, h) {
  const vert = h > w * 1.4, avail = (vert ? h : w) - 0.3, thick = (vert ? w : h);
  const fs = Math.max(0.26, Math.min(0.55, avail / (text.length * 0.56), thick * 0.42));
  return {fs, vert};
}
function elSVG(e, stats, maxRev, opt) {
  const k = kindOf(e.kind), s = stats.get(e.id), sel = MAPUI.edit ? MAPUI.sel === e.id : MAPUI.open === e.id;
  let fill = 'var(--map-fix)', tip = `${e.name}\n${k.label} · ${fmtM(e.w)} × ${fmtM(e.h)} m`, txt = 'var(--ink)';
  const ck = e.kind === 'checkout' && !opt.mini && !MAPUI.edit ? opt.ck?.get(e.id) : null;
  if (e.kind === 'checkout' && !opt.mini && !MAPUI.edit) {
    tip = ck && ck.tot ? `${e.name}\nÚltimos 30 dias: ${brl(ck.tot)} · ${pct(ck.share, 0)} da loja\n${num(ck.rec)} vendas · ticket ${brl2(ck.ticket)}` : `${e.name}\nSem fechamento nos últimos 30 dias`;
    if (MAPUI.mode === 'caixas') { if (ck && ck.tot) { fill = SEQ[Math.min(4, Math.floor(ck.tot / (opt.ckMax || 1) * 5))]; txt = DARK_TEXT.has(fill) ? '#0d1f1b' : '#fff'; } else fill = 'url(#hatch)'; }
  }
  if (k.items && MAPUI.edit && !opt.mini) fill = 'var(--map-edit)';
  else if (k.items && !opt.mini && MAPUI.mode === 'caixas') { const hh = heatOf(s, 'demanda', maxRev); tip = `${e.name}\n${hh.tip}`; }
  else if (k.items && !opt.mini) {
    const hh = heatOf(s, MAPUI.mode, maxRev);
    tip = `${e.name}\n${hh.tip}`; if (hh.fill) { fill = hh.fill; txt = DARK_TEXT.has(hh.fill) ? '#0d1f1b' : '#fff'; } else fill = 'url(#hatch)';
  } else if (k.items && opt.mini) { const hh = heatOf(s, 'demanda', maxRev); fill = hh.fill || (CAT.list.length ? 'url(#hatch)' : 'var(--map-edit)'); }
  if (e.kind === 'entrance') fill = 'var(--map-in)'; if (e.kind === 'exit') fill = 'var(--map-out)'; if (e.kind === 'storage') fill = 'url(#hatch2)';
  const lbl = opt.mini && !opt.labels ? '' : (() => { const {fs, vert} = labelFit(e.name, e.w, e.h), cx = e.x + e.w / 2, cy = e.y + e.h / 2;
    return `<text x="${cx}" y="${cy}" font-size="${fs}" fill="${txt}" ${vert ? `transform="rotate(-90 ${cx} ${cy})"` : ''}>${esc(e.name)}</text>`; })();
  const handle = MAPUI.edit && sel ? `<rect data-rs="${e.id}" class="rs" x="${e.x + e.w - 0.35}" y="${e.y + e.h - 0.35}" width="0.6" height="0.6" rx="0.1"/>` : '';
  return `<g data-el="${e.id}" class="el k-${e.kind}${sel ? ' sel' : ''}" ${opt.mini ? '' : `tabindex="0" role="button" aria-label="${esc(e.name)}" data-tip="${esc(tip)}"`}><rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="0.15" fill="${fill}"/>${lbl}${handle}</g>`;
}
const fmtM = v => (+v).toLocaleString('pt-BR', {maximumFractionDigits: 1});
function mapSVG(opt = {}) {
  if (!opt.mini && !MAPUI.edit) { const cs = regSummary(rangeOf('30')).cks; opt = {...opt, ck: new Map(cs.map(c => [c.id, c])), ckMax: Math.max(0, ...cs.map(c => c.tot))}; }
  const M = CAT.map, W = M.width_m, D = M.depth_m, stats = spotStats(), maxRev = Math.max(0, ...[...stats.values()].map(s => s.rev));
  const grid = MAPUI.edit && !opt.mini ? Array.from({length: Math.floor(W) - 0}, (_, i) => `<line x1="${i + 1}" y1="0" x2="${i + 1}" y2="${D}"/>`).join('') + Array.from({length: Math.floor(D)}, (_, i) => `<line x1="0" y1="${i + 1}" x2="${W}" y2="${i + 1}"/>`).join('') : '';
  return `<svg class="smap${opt.mini ? ' mini' : ''}${MAPUI.edit && !opt.mini ? ' editing' : ''}" viewBox="-0.6 -0.9 ${W + 1.2} ${D + 1.5}" role="img" aria-label="Planta da loja, ${fmtM(W)} por ${fmtM(D)} metros">
  <defs><pattern id="hatch" width="0.5" height="0.5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="0.5" height="0.5" fill="var(--map-empty)"/><line x1="0" y1="0" x2="0" y2="0.5" stroke="var(--line)" stroke-width="0.12"/></pattern>
  <pattern id="hatch2" width="0.4" height="0.4" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="0.4" height="0.4" fill="var(--map-fix)"/><line x1="0" y1="0" x2="0" y2="0.4" stroke="var(--mut)" stroke-width="0.06"/></pattern></defs>
  <rect class="floor" x="0" y="0" width="${W}" height="${D}"/>${grid ? `<g class="grid">${grid}</g>` : ''}
  ${opt.mini ? '' : `<text class="dim" x="${W / 2}" y="-0.35">${fmtM(W)} m</text><text class="dim" x="${W + 0.35}" y="${D / 2}" transform="rotate(90 ${W + 0.35} ${D / 2})">${fmtM(D)} m</text>`}
  ${M.elements.map(e => elSVG(e, stats, maxRev, opt)).join('')}</svg>`;
}

// ---------- page ----------
function mapLegend() {
  const L = HEAT[MAPUI.mode].legend();
  const sw = MAPUI.mode === 'estoque' ? [DIV[0], DIV[2], DIV[4]] : MAPUI.mode === 'margem' ? SEQ : [SEQ[0], SEQ[4]];
  if (MAPUI.mode === 'margem') return `<div class="mleg">${SEQ.map((c, i) => `<span><i style="background:${c}"></i>${L[i]}</span>`).join('')}<span><i class="hz"></i>sem produtos</span></div>`;
  if (MAPUI.mode === 'estoque') return `<div class="mleg">${sw.map((c, i) => `<span><i style="background:${c}"></i>${L[i]}</span>`).join('')}<span><i class="hz"></i>sem produtos</span></div>`;
  return `<div class="mleg"><span>${L[0]}</span><span class="ramp">${SEQ.map(c => `<i style="background:${c}"></i>`).join('')}</span><span>${L[1]}</span><span><i class="hz"></i>${MAPUI.mode === 'caixas' ? 'sem fechamento · 30 dias' : 'sem produtos'}</span></div>`;
}
function pLoja() {
  if (!CAT.map) { ensureMap().then(() => inShell() && SH.page === 'loja' && renderShell(false)); return UI.card({body: UI.empty({art: 'map', title: 'Preparando a planta da loja…'})}); }
  const M = CAT.map, area = M.width_m * M.depth_m;
  const std = !MAPUI.edit && isStdMap() ? `<div class="stdmap card">${icon('map')}<div><b>Esta é a planta padrão. Deixe igual ao seu mercado.</b><span class="mut sm">Mude as medidas, arraste gôndolas, caixas, entrada e saída, renomeie e apague o que não tiver. Tudo salva sozinho.</span></div>${UI.btn('Ajustar a planta', 'data-mapedit', 'pri', 'edit')}</div>` : '';
  const head = `<div class="mbar">${MAPUI.edit ? `<div class="mtools"><span class="mut sm">Adicionar:</span>${CR().mapKinds.map(k => `<button type="button" class="chipbtn" data-addel="${k.id}">${icon('plus')}${k.label}</button>`).join('')}</div>${UI.btn('Concluir edição', 'data-mapedit', 'pri')}`
    : `${UI.seg('heat', Object.entries(HEAT).map(([id, h]) => ({id, t: h.t})), MAPUI.mode, 'Camada do mapa')}${mapLegend()}${UI.btn('Editar planta', 'data-mapedit', 'gh', 'edit')}`}</div>`;
  return `${std}${head}<div class="mlay"><div class="mwrap card">${mapSVG()}<p class="mfoot mut sm">${fmtM(M.width_m)} × ${fmtM(M.depth_m)} m · ${fmtM(area)} m² · ${MAPUI.edit ? 'arraste para mover, puxe o canto para mudar o tamanho, setas do teclado movem 50 cm' : 'passe o mouse ou toque para ver os produtos'}</p></div>
  <aside class="mside">${MAPUI.edit ? editPanel() : viewPanel()}</aside></div>`;
}
function viewPanel() {
  const stats = spotStats(), e = MAPUI.open && CAT.map.elements.find(x => x.id === MAPUI.open);
  if (e && e.kind === 'checkout') return ckPanel(e);
  if (!e && MAPUI.mode === 'caixas') { const S = regSummary(rangeOf('30'));
    return UI.card({title: 'Caixas · últimos 30 dias', actions: `<button class="link" data-page="financas/caixas">Detalhes</button>`, body: S.tot ? `${ckRank(S)}<p class="mut sm" style="margin-top:10px">Clique num caixa do mapa para ver os dias e as formas de pagamento.</p>` : `<p class="mut sm" style="margin-bottom:12px">Ainda não há fechamentos. Registre o de hoje e o mapa mostra qual caixa mais vende.</p>${UI.btn('Registrar fechamento', 'data-closing=""', 'pri', 'plus')}`}); }
  if (!e) {
    const rank = [...stats.values()].filter(s => s.items.length).sort((a, b) => b.rev - a.rev).slice(0, 6);
    const none = CAT.list.filter(p => !p.spot || !stats.has(p.spot)).length, lowSpots = [...stats.values()].filter(s => s.low).sort((a, b) => b.low - a.low).slice(0, 4);
    return UI.card({title: 'Onde vende mais', body: rank.length ? CH.hbars(rank.map(s => ({label: s.e.name.replace(/^Corredor (\d+) · /, 'C$1 · '), value: s.rev, tip: `${s.e.name}\n${brl(s.rev)}/mês · ${s.items.length} produtos`}))) : '<p class="mut sm">Coloque produtos nas gôndolas para ver a demanda.</p>'})
      + (lowSpots.length ? UI.card({title: 'Repor primeiro', cls: 'mt', body: `<ul class="lst">${lowSpots.map(s => `<li><button type="button" class="lrow" data-spot="${s.e.id}"><span>${esc(s.e.name)}</span>${UI.chip(`${s.low} em falta ou baixo`, 'bad')}</button></li>`).join('')}</ul>`}) : '')
      + (none ? UI.card({cls: 'mt', body: `<p class="sm"><b>${none} ${none === 1 ? 'produto está' : 'produtos estão'} sem lugar no mapa.</b> <button type="button" class="link" data-golist="semlugar">Ver e posicionar</button></p>`}) : '');
  }
  const s = stats.get(e.id), k = kindOf(e.kind);
  const items = (s?.items || []).map(p => ({p, m: metrics(p), st: stockStatus(p)})).sort((a, b) => a.st.rank - b.st.rank || b.m.rev - a.m.rev);
  return UI.card({title: esc(e.name), sub: `${k.label} · ${fmtM(e.w * e.h)} m²`, actions: `<button type="button" class="iconbtn" data-spot="" aria-label="Fechar">${icon('x')}</button>`,
    body: (k.items ? `${UI.stats([{label: 'Venda/mês', value: brl(s?.rev || 0)}, {label: 'Margem', value: s?.rev ? pct(s.profit / s.rev) : '—'}, {label: 'Precisam repor', value: s?.low || 0, tone: s?.low ? 'bad' : ''}])}
      <div class="ilist">${items.length ? items.map(({p, m, st}) => `<button type="button" class="irow" data-prod="${p.id}"><span class="in"><b>${esc(p.name)}</b><small>${qty(p.stock, p.unit)} · cobre ${coverText(m.cover)}</small></span>${UI.chip(st.t, st.tone)}<span class="ip num">${brl2(p.price)}</span></button>`).join('') : '<p class="mut sm">Nenhum produto aqui ainda.</p>'}</div>
      ${UI.btn('Adicionar produto aqui', `data-newprod="${e.id}"`, 'gh', 'plus')}` : `<p class="mut sm">${k.label} não guarda produtos.</p>`)});
}
function editPanel() {
  const e = MAPUI.sel && CAT.map.elements.find(x => x.id === MAPUI.sel), M = CAT.map;
  if (!e) return UI.card({title: 'Medidas da loja', body: `<form class="auth" id="f-store"><div class="fm"><div class="two2">${UI.field({id: 'ms-w', label: 'Largura', value: numIn(M.width_m), attrs: 'inputmode="decimal" required', suffix: 'm'})}${UI.field({id: 'ms-d', label: 'Profundidade', value: numIn(M.depth_m), attrs: 'inputmode="decimal" required', suffix: 'm'})}</div></div>
    <p class="sm mut" style="margin:10px 0">Área: <b class="num">${fmtM(M.width_m * M.depth_m)} m²</b></p><button class="btn gh sm" type="submit">Aplicar medidas</button></form>`})
    + `<p class="mapio sm mut">Já tem a planta em arquivo? <button type="button" class="link" data-mapimport>Importar planta</button> · <button type="button" class="link" data-mapexport>Exportar</button><input type="file" id="map-file" accept=".json,application/json" class="vh" tabindex="-1"></p>`
    + UI.card({title: 'Montar de novo', cls: 'mt', sub: 'Troca a planta atual por uma planta inicial.', body: `<form class="auth" id="f-gen"><div class="fm"><div class="two2">${UI.field({id: 'mg-a', label: 'Gôndolas', value: M.elements.filter(x => x.kind === 'aisle').length || 6, attrs: 'inputmode="numeric" required'})}${UI.field({id: 'mg-c', label: 'Caixas', value: M.elements.filter(x => x.kind === 'checkout').length || 3, attrs: 'inputmode="numeric" required'})}</div></div><button class="btn gh sm" type="submit" style="margin-top:12px">Montar</button></form>`});
  const k = kindOf(e.kind), n = CAT.list.filter(p => p.spot === e.id).length;
  return UI.card({title: 'Item selecionado', sub: `${k.label}${k.items ? ` · ${n} ${n === 1 ? 'produto' : 'produtos'}` : ''}`, body: `<form class="auth" id="f-el"><div class="fm">
    ${UI.field({id: 'me-name', label: 'Nome', value: e.name, attrs: 'maxlength="40" required'})}
    ${UI.select({id: 'me-kind', label: 'Tipo', value: e.kind, options: CR().mapKinds.map(x => ({id: x.id, t: x.label}))})}
    <div class="two2">${UI.field({id: 'me-x', label: 'Posição X', value: numIn(e.x), attrs: 'inputmode="decimal"', suffix: 'm'})}${UI.field({id: 'me-y', label: 'Posição Y', value: numIn(e.y), attrs: 'inputmode="decimal"', suffix: 'm'})}</div>
    <div class="two2">${UI.field({id: 'me-w', label: 'Largura', value: numIn(e.w), attrs: 'inputmode="decimal"', suffix: 'm'})}${UI.field({id: 'me-h', label: 'Comprimento', value: numIn(e.h), attrs: 'inputmode="decimal"', suffix: 'm'})}</div></div>
    <p class="sm mut" style="margin:10px 0">Ocupa <b class="num">${fmtM(e.w * e.h)} m²</b></p>
    <div class="row2">${UI.btn('Girar', 'data-elrot', 'gh', 'rotate')}${UI.btn('Duplicar', 'data-eldup', 'gh', 'copy')}${UI.btn('Excluir', 'data-eldel', 'gh danger', 'trash')}</div></form>`});
}

// ---------- editing ----------
const snap = v => Math.round(v * 10) / 10;
const newId = () => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function clampEl(e) {
  const M = CAT.map;
  e.w = Math.max(0.3, Math.min(M.width_m, snap(e.w))); e.h = Math.max(0.3, Math.min(M.depth_m, snap(e.h)));
  e.x = Math.max(0, Math.min(M.width_m - e.w, snap(e.x))); e.y = Math.max(0, Math.min(M.depth_m - e.h, snap(e.y)));
}
function genPlan(W, D, nA, nC) {
  const els = [], A = Math.max(0, Math.min(20, nA | 0)), C = Math.max(0, Math.min(12, nC | 0));
  els.push({id: newId(), kind: 'fridge', name: 'Refrigerados', x: snap(W * 0.1), y: 0.4, w: snap(W * 0.6), h: 1.2});
  els.push({id: newId(), kind: 'storage', name: 'Depósito', x: snap(W * 0.78), y: 0.4, w: snap(Math.min(4, W * 0.18)), h: 3});
  const top = 3.2, len = Math.max(2, snap(D * 0.45)), x0 = W * 0.12, span = W * 0.72;
  for (let i = 0; i < A; i++) els.push({id: newId(), kind: 'aisle', name: `Corredor ${i + 1}`, x: snap(x0 + (A === 1 ? span / 2 : span * i / (A - 1))), y: top, w: 1.2, h: len});
  const cy = snap(Math.min(D - 3.2, top + len + 2)), cspan = W * 0.4, cx0 = W * 0.3;
  for (let i = 0; i < C; i++) els.push({id: newId(), kind: 'checkout', name: `Caixa ${i + 1}`, x: snap(cx0 + (C === 1 ? cspan / 2 : cspan * i / (C - 1))), y: cy, w: 1.6, h: 2.2});
  els.push({id: newId(), kind: 'entrance', name: 'Entrada', x: snap(W * 0.06), y: snap(D - 0.5), w: 3, h: 0.5});
  els.push({id: newId(), kind: 'exit', name: 'Saída', x: snap(W * 0.8), y: snap(D - 0.5), w: 3, h: 0.5});
  els.forEach(clampEl);
  return els;
}
function addEl(kind) {
  const k = kindOf(kind), M = CAT.map, n = M.elements.filter(e => e.kind === kind).length + 1;
  const e = {id: newId(), kind, name: kind === 'aisle' ? `Corredor ${n}` : `${k.label}${['entrance', 'exit'].includes(kind) && n === 1 ? '' : ' ' + n}`, x: M.width_m / 2 - k.w / 2, y: M.depth_m / 2 - k.h / 2, w: k.w, h: k.h};
  clampEl(e); M.elements.push(e); MAPUI.sel = e.id; saveMapSoon(); renderShell(false);
}
function selEl() { return CAT.map.elements.find(x => x.id === MAPUI.sel); }
function toM(svg, ev) { const p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); }
function redrawEl(e) {
  const g = app.querySelector(`.smap [data-el="${e.id}"]`); if (!g) return;
  const st = spotStats(), mx = Math.max(0, ...[...st.values()].map(s => s.rev));
  g.outerHTML = elSVG(e, st, mx, {});
}
function syncElForm(e) {
  const set = (id, v) => { const i = document.getElementById(id); if (i && document.activeElement !== i) i.value = numIn(v); };
  set('me-x', e.x); set('me-y', e.y); set('me-w', e.w); set('me-h', e.h);
}

app.addEventListener('pointerdown', ev => {
  if (!inShell() || SH.page !== 'loja' || !MAPUI.edit) return;
  const svg = ev.target.closest('svg.smap'); if (!svg || svg.classList.contains('mini')) return;
  const h = ev.target.closest('[data-rs]'), g = ev.target.closest('[data-el]');
  if (!g && !h) { if (MAPUI.sel) { MAPUI.sel = null; renderShell(false); } return; }
  const id = h ? h.dataset.rs : g.dataset.el, e = CAT.map.elements.find(x => x.id === id); if (!e) return;
  ev.preventDefault();
  if (MAPUI.sel !== id) { MAPUI.sel = id; renderShell(false); }
  const svg2 = app.querySelector('svg.smap'), p = toM(svg2, ev);
  mdrag = {id, resize: !!h, sx: p.x, sy: p.y, o: {...e}, moved: false, svg: svg2};
  svg2.setPointerCapture(ev.pointerId);
});
app.addEventListener('pointermove', ev => {
  if (!mdrag) return;
  const e = CAT.map.elements.find(x => x.id === mdrag.id), p = toM(mdrag.svg, ev), dx = p.x - mdrag.sx, dy = p.y - mdrag.sy;
  if (Math.abs(dx) + Math.abs(dy) > 0.05) mdrag.moved = true;
  if (mdrag.resize) { e.w = mdrag.o.w + dx; e.h = mdrag.o.h + dy; } else { e.x = mdrag.o.x + dx; e.y = mdrag.o.y + dy; }
  clampEl(e); redrawEl(e); syncElForm(e);
});
app.addEventListener('pointerup', () => { if (!mdrag) return; const moved = mdrag.moved; mdrag = null; if (moved) { saveMapSoon(); renderShell(false); } });
app.addEventListener('keydown', ev => {
  if (!inShell() || SH.page !== 'loja') return;
  const g = ev.target.closest && ev.target.closest('.smap [data-el]'); if (!g) return;
  if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); g.dispatchEvent(new MouseEvent('click', {bubbles: true})); return; }
  if (!MAPUI.edit || !/^Arrow/.test(ev.key)) return;
  ev.preventDefault();
  const e = CAT.map.elements.find(x => x.id === g.dataset.el), d = 0.5, k = ev.key;
  MAPUI.sel = e.id;
  if (ev.shiftKey) { if (k === 'ArrowRight') e.w += d; if (k === 'ArrowLeft') e.w -= d; if (k === 'ArrowDown') e.h += d; if (k === 'ArrowUp') e.h -= d; }
  else { if (k === 'ArrowRight') e.x += d; if (k === 'ArrowLeft') e.x -= d; if (k === 'ArrowDown') e.y += d; if (k === 'ArrowUp') e.y -= d; }
  clampEl(e); saveMapSoon(); renderShell(false);
  app.querySelector(`.smap [data-el="${e.id}"]`)?.focus();
});

// ---------- import / export the plan (a Prumo .json file) ----------
function exportMap() {
  const M = CAT.map, a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([JSON.stringify({prumo: 'planta', version: 1, width_m: M.width_m, depth_m: M.depth_m, elements: M.elements}, null, 1)], {type: 'application/json'}));
  a.href = url; a.download = `planta-${(ACC.market?.name || 'mercado').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.json`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function importMap(file) {
  try {
    if (file.size > 2e6) throw new Error('size');
    const j = JSON.parse(await file.text()), kinds = new Set(CR().mapKinds.map(k => k.id));
    const W = +j.width_m, D = +j.depth_m;
    if (!(W >= 4 && W <= 200 && D >= 4 && D <= 200) || !Array.isArray(j.elements) || !j.elements.length || j.elements.length > 400) throw new Error('shape');
    const els = j.elements.filter(e => e && kinds.has(e.kind) && [e.x, e.y, e.w, e.h].every(v => Number.isFinite(+v))).map(e => ({id: String(e.id || newId()).slice(0, 40), kind: e.kind, name: String(e.name || kindOf(e.kind).label).slice(0, 40), x: +e.x, y: +e.y, w: +e.w, h: +e.h}));
    if (!els.length) throw new Error('shape');
    const n = CAT.list.filter(p => p.spot).length;
    if (!await askConfirm('Trocar a planta atual?', `A planta do arquivo tem ${fmtM(W)} × ${fmtM(D)} m e ${els.length} peças.${n ? ' Produtos ligados a gôndolas que não existem no arquivo ficam sem lugar.' : ''}`, 'Trocar planta')) return;
    CAT.map = {width_m: W, depth_m: D, elements: els}; els.forEach(clampEl); MAPUI.sel = null; await saveMapNow(); toast('Planta importada.'); renderShell(false);
  } catch (e) { toast(e.message === 'size' ? 'Arquivo grande demais.' : 'Este arquivo não é uma planta do Prumo. Use um arquivo exportado em Mapa da loja › Exportar.'); }
}
app.addEventListener('change', e => { if (e.target.id === 'map-file' && e.target.files[0]) importMap(e.target.files[0]); });
