// Prumo · reusable UI pieces. Each one is a pure function: data in, HTML string out.
// Shared by every page. Styles live in index.html under "components".

const IC = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
  money: '<path d="M4 18V9M10 18V5M16 18v-7M22 18H2"/>',
  book: '<path d="M4 19V6a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20 4v5h-5"/>',
  chev: '<path d="M8 10l4 4 4-4"/>',
  alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  sparkle: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>',
  restock: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2"/><path d="M20 4v5h-5M4 20v-5h5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>'
};
const icon = (k, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k] || ''}</svg>`;

// Numbers ---------------------------------------------------------------
const brl2 = v => new Intl.NumberFormat('pt-BR', {style: 'currency', currency: 'BRL'}).format(v || 0);
const qty = (v, unit) => `${(+v || 0).toLocaleString('pt-BR', {maximumFractionDigits: unit === 'kg' || unit === 'l' ? 1 : 0})} ${unit === 'un' || !unit ? 'un' : unit}`;
const signed = (v, f) => (v > 0 ? '+' : v < 0 ? '−' : '') + f(Math.abs(v));
const pctS = v => signed(v, x => pct(x));
const brlS = v => signed(v, x => brl(x));
// Brazilian money/number input: "1.234,56", "12,5" and "12.50" all work.
function parseNum(s) {
  s = String(s ?? '').trim().replace(/[R$\s]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
const numIn = v => v === null || v === undefined || v === '' ? '' : (+v).toLocaleString('pt-BR', {maximumFractionDigits: 3});

// Building blocks ---------------------------------------------------------
const UI = {
  card({title = '', sub = '', actions = '', body = '', cls = '', id = ''}) {
    return `<section class="card ${cls}" ${id ? `id="${id}"` : ''}>${title ? `<div class="ch"><div class="cht"><h3>${title}</h3>${sub ? `<p class="csub">${sub}</p>` : ''}</div>${actions ? `<div class="cact">${actions}</div>` : ''}</div>` : ''}${body}</section>`;
  },
  stat({label, value, sub = '', tone = '', delta = '', deltaTone = '', tip = ''}) {
    return `<div class="stat ${tone ? 'st-' + tone : ''}" ${tip ? `data-tip="${esc(tip)}"` : ''}><span class="sl">${label}</span><b class="sv num">${value}</b>${delta ? `<span class="sd ${deltaTone}">${delta}</span>` : ''}${sub ? `<span class="ss2">${sub}</span>` : ''}</div>`;
  },
  stats(items) { return `<div class="stats">${items.map(UI.stat).join('')}</div>`; },
  tabs(tabs, cur, attr = 'data-tab') {
    return `<div class="tabs" role="tablist">${tabs.map(t => `<button role="tab" ${attr}="${t.id}" aria-selected="${t.id === cur}" class="${t.id === cur ? 'on' : ''}">${t.t}${t.n ? `<em>${t.n}</em>` : ''}</button>`).join('')}</div>`;
  },
  seg(name, opts, val, label = '') {
    return `<div class="seg" role="radiogroup" ${label ? `aria-label="${esc(label)}"` : ''}>${opts.map(o => `<button type="button" role="radio" data-seg="${name}" data-v="${o.id}" aria-checked="${o.id === val}">${o.t}${o.n !== undefined ? ` <em>${o.n}</em>` : ''}</button>`).join('')}</div>`;
  },
  exp({id, title, meta = '', body, open}) {
    const o = open ?? EXP.has(id);
    return `<details class="exp" data-exp="${esc(id)}" ${o ? 'open' : ''}><summary><span class="et">${title}</span><span class="em">${meta}</span>${icon('chev', 'ec')}</summary><div class="eb">${body}</div></details>`;
  },
  chip: (t, tone = 'lock') => `<span class="chip c-${tone}">${t}</span>`,
  curve: c => c ? `<span class="cv cv-${c}" title="Curva ${c}">${c}</span>` : '',
  empty({title, text = '', action = '', art = 'box'}) {
    return `<div class="empty2">${icon(art, 'big')}<b>${title}</b>${text ? `<p>${text}</p>` : ''}${action}</div>`;
  },
  meter(v, max, tone = '') { const w = max > 0 ? Math.max(0, Math.min(100, v / max * 100)) : 0; return `<span class="meter2 ${tone}"><b style="width:${w}%"></b></span>`; },
  btn(t, attrs = '', kind = 'gh', ic = '') { return `<button type="button" class="btn ${kind} sm" ${attrs} ${ic ? `aria-label="${esc(String(t).replace(/<[^>]+>/g, ''))}"` : ''}>${ic ? icon(ic) : ''}<span class="bt">${t}</span></button>`; },
  field({id, label, value = '', type = 'text', attrs = '', hint = '', suffix = '', prefix = ''}) {
    const input = `<input id="${id}" name="${id}" type="${type}" value="${esc(value)}" ${attrs}>`;
    return `<label for="${id}">${label}${prefix || suffix ? `<span class="inp2">${prefix ? `<span>${prefix}</span>` : ''}${input}${suffix ? `<span>${suffix}</span>` : ''}</span>` : input}${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
  },
  select({id, label, options, value = '', attrs = ''}) {
    return `<label for="${id}">${label}<select id="${id}" name="${id}" ${attrs}>${options.map(o => `<option value="${esc(o.id)}" ${String(o.id) === String(value) ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}</select></label>`;
  }
};

// Expanders keep their open/closed state across re-renders.
const EXP = new Set();
document.addEventListener('toggle', e => {
  const d = e.target; if (!(d instanceof HTMLDetailsElement) || !d.dataset.exp) return;
  d.open ? EXP.add(d.dataset.exp) : EXP.delete(d.dataset.exp);
}, true);

// Charts (HTML + SVG, no library) ------------------------------------------
// Every mark carries data-tip, read by the shared tooltip below.
const CH = {
  // Vertical columns. data: [{label, value, tip, cls}]
  cols(data, {fmt = brl, h = 180, labelEvery = 1} = {}) {
    const max = Math.max(1, ...data.map(d => d.value || 0)), last = data.length - 1;
    const iMax = data.findIndex(d => d.value === max);
    return `<div class="cols" style="--h:${h}px">${data.map((d, i) => `<div class="col" data-tip="${esc(d.tip || `${d.label}: ${fmt(d.value)}`)}" tabindex="0">
      <span class="cvl">${i === iMax || (i === last && Math.abs(last - iMax) > 3) ? fmt(d.value) : ''}</span><span class="ctr"><b class="${d.cls || ''}" style="height:${(d.value || 0) / max * 100}%"></b></span><span class="cxl">${i % labelEvery === 0 ? esc(d.label) : ''}</span></div>`).join('')}</div>`;
  },
  // Horizontal bars with optional target tick. rows: [{label, value, right, tip, target, cls}]
  hbars(rows, {max, fmt = brl, targetLabel = 'meta'} = {}) {
    const m = max || Math.max(1, ...rows.map(r => Math.max(r.value || 0, r.target || 0)));
    return `<div class="hb2">${rows.map(r => `<div class="hr" data-tip="${esc(r.tip || `${r.label}: ${fmt(r.value)}`)}" tabindex="0"><span class="hl">${esc(r.label)}</span><span class="ht"><b class="${r.cls || ''}" style="width:${Math.max(0, (r.value || 0) / m * 100)}%"></b>${r.target ? `<i class="tg" style="left:${r.target / m * 100}%" aria-label="${targetLabel}"></i>` : ''}</span><span class="hv2 num">${r.right ?? fmt(r.value)}</span></div>`).join('')}</div>`;
  },
  // ABC Pareto: columns per product (colored by curve) + cumulative share line.
  pareto(items, {aUpTo, bUpTo}) {
    const n = items.length; if (!n) return '';
    const max = Math.max(...items.map(i => i.rev)), pts = items.map((it, i) => `${(i + .5) / n * 100},${100 - it.cum * 100}`).join(' ');
    return `<div class="pareto"><div class="pcols">${items.map(it => `<span class="pc" data-tip="${esc(`${it.name}\nCurva ${it.curve} · ${brl(it.rev)}/mês\nAcumulado: ${pct(it.cum, 0)} da venda`)}"><b class="cvb-${it.curve}" style="height:${it.rev / max * 100}%"></b></span>`).join('')}</div>
      <svg class="pline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="100" y1="${100 - aUpTo * 100}" y2="${100 - aUpTo * 100}" class="pg"/><line x1="0" x2="100" y1="${100 - bUpTo * 100}" y2="${100 - bUpTo * 100}" class="pg"/><polyline points="${pts}"/></svg>
      <span class="pgl" style="top:${100 - aUpTo * 100}%">${pct(aUpTo, 0)}</span><span class="pgl" style="top:${100 - bUpTo * 100}%">${pct(bUpTo, 0)}</span></div>
      <div class="legend">${['A', 'B', 'C'].map(c => `<span><i class="cvb-${c}"></i>Curva ${c}</span>`).join('')}<span><i class="ln"></i>Venda acumulada</span></div>`;
  },
  // Today vs projection. rows: [{label, a, b, fmt}]
  compare(rows, {la = 'Hoje', lb = 'Projeção'} = {}) {
    return `<div class="cmp">${rows.map(r => { const m = Math.max(1e-9, Math.abs(r.a), Math.abs(r.b)), f = r.fmt || brl, d = r.b - r.a;
      return `<div class="cr"><div class="crh"><span>${esc(r.label)}</span><b class="num ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${r.dfmt ? r.dfmt(d) : signed(d, f)}</b></div>
      <div class="crb" data-tip="${esc(`${r.label}\n${la}: ${f(r.a)}\n${lb}: ${f(r.b)}`)}" tabindex="0"><span class="crl">${la}</span><span class="crt"><b class="s0" style="width:${Math.abs(r.a) / m * 100}%"></b></span><span class="crv num">${f(r.a)}</span>
      <span class="crl">${lb}</span><span class="crt"><b class="s1" style="width:${Math.abs(r.b) / m * 100}%"></b></span><span class="crv num">${f(r.b)}</span></div></div>`; }).join('')}</div>
      <div class="legend"><span><i class="s0"></i>${la}</span><span><i class="s1"></i>${lb}</span></div>`;
  }
};

// Shared tooltip ------------------------------------------------------------
const tipEl = Object.assign(document.createElement('div'), {id: 'tip', role: 'tooltip'});
document.body.appendChild(tipEl);
function showTip(t, x, y) {
  tipEl.textContent = t; tipEl.className = 'on';
  const r = tipEl.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  let left = x + 14, top = y + 14;
  if (left + r.width > W - 8) left = x - r.width - 14;
  if (top + r.height > H - 8) top = y - r.height - 14;
  tipEl.style.left = Math.max(8, left) + 'px'; tipEl.style.top = Math.max(8, top) + 'px';
}
const hideTip = () => { tipEl.className = ''; };
document.addEventListener('pointermove', e => {
  const t = e.target.closest && e.target.closest('[data-tip]');
  if (t && e.pointerType !== 'touch') showTip(t.dataset.tip, e.clientX, e.clientY); else hideTip();
});
document.addEventListener('focusin', e => {
  const t = e.target.closest && e.target.closest('[data-tip]');
  if (t) { const r = t.getBoundingClientRect(); showTip(t.dataset.tip, r.left + r.width / 2, r.bottom); } else hideTip();
});
document.addEventListener('scroll', hideTip, true);
