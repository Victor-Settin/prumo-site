// Prumo · import products from a spreadsheet (CSV or Excel) and export them back.
// Flow: pick a file → columns are matched automatically (the owner can fix them) → preview → import.
// Products that already exist (same barcode, or same name) are updated instead of duplicated.

const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';   // loaded only for Excel files
const IMP_MAX = 5000;
const IFIELDS = [
  {k: 'name', t: 'Nome do produto', req: true, syn: ['nome', 'produto', 'nome do produto', 'descricao', 'descricao do produto', 'item', 'mercadoria']},
  {k: 'category', t: 'Categoria', syn: ['categoria', 'secao', 'departamento', 'grupo', 'setor', 'familia']},
  {k: 'unit', t: 'Unidade', syn: ['unidade', 'un', 'und', 'medida', 'unidade de medida']},
  {k: 'cost', t: 'Custo', req: true, syn: ['custo', 'preco de custo', 'valor de custo', 'custo unitario', 'preco compra', 'preco de compra', 'pc']},
  {k: 'price', t: 'Preço de venda', req: true, syn: ['preco de venda', 'preco venda', 'preco', 'pv', 'valor de venda', 'preco unitario']},
  {k: 'stock', t: 'Estoque', syn: ['estoque', 'estoque atual', 'saldo', 'qtd', 'quantidade', 'qtd estoque', 'quantidade em estoque']},
  {k: 'min_stock', t: 'Estoque mínimo', syn: ['estoque minimo', 'minimo', 'min', 'estoque min']},
  {k: 'sales_month', t: 'Vende por mês', syn: ['vendas por mes', 'venda por mes', 'vende por mes', 'vendas mes', 'venda mes', 'vendas', 'qtd vendida', 'quantidade vendida', 'giro', 'media de vendas']},
  {k: 'barcode', t: 'Código de barras', syn: ['codigo de barras', 'ean', 'gtin', 'codigo', 'cod', 'cod barras']},
  {k: 'spot', t: 'Lugar na loja', syn: ['lugar na loja', 'lugar', 'corredor', 'gondola', 'local', 'localizacao', 'posicao']}
];
const IMP = {step: 1, name: '', head: [], rows: [], map: {}, update: true, busy: false, err: ''};
const fold = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// ---------- reading ----------
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const cnt = c => (first.match(new RegExp('\\' + c, 'g')) || []).length;
  const d = [';', ',', '\t'].sort((a, b) => cnt(b) - cnt(a))[0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function loadXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = XLSX_URL; s.onload = () => ok(window.XLSX); s.onerror = () => no(new Error('xlsx')); document.head.appendChild(s); });
}
async function readFile(file) {
  if (/\.(xlsx|xlsm|xls|ods)$/i.test(file.name)) {
    const X = await loadXLSX(), wb = X.read(await file.arrayBuffer(), {type: 'array'});
    const ws = wb.Sheets[wb.SheetNames[0]];
    return X.utils.sheet_to_json(ws, {header: 1, raw: true, defval: ''});
  }
  const buf = await file.arrayBuffer();
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buf);   // Excel "CSV" saved without UTF-8
  return parseCSV(text);
}
// The header is the row (among the first 20) whose cells look most like known column names;
// spreadsheets exported from cash-register systems often carry a title or blank rows on top.
function headerRow(all) {
  let best = -1, bestScore = 0, first = -1;
  for (let i = 0; i < Math.min(all.length, 20); i++) {
    const filled = all[i].filter(c => c !== '' && c !== null);
    if (!filled.length) continue;
    if (first < 0 && filled.length >= 2) first = i;
    const score = Object.keys(guessMap(all[i].map(c => String(c ?? '')))).length;
    if (score > bestScore) { best = i; bestScore = score; }
  }
  return bestScore >= 2 ? best : first >= 0 ? first : all.findIndex(r => r.some(c => c !== '' && c !== null));
}
function guessMap(head) {
  const H = head.map(fold), cand = [];
  IFIELDS.forEach(f => f.syn.forEach(sy => H.forEach((h, i) => {
    if (!h) return;
    if (h === sy) cand.push({k: f.k, i, s: 1000 + sy.length});
    else if ((' ' + h + ' ').includes(' ' + sy + ' ')) cand.push({k: f.k, i, s: sy.length});
  })));
  cand.sort((a, b) => b.s - a.s);
  const map = {}, used = new Set();
  for (const c of cand) if (map[c.k] === undefined && !used.has(c.i)) { map[c.k] = c.i; used.add(c.i); }
  return map;
}
async function takeFile(file) {
  IMP.err = '';
  if (!file) return;
  if (file.size > 15 * 1024 * 1024) { IMP.err = 'Arquivo grande demais (máximo 15 MB).'; return renderImport(); }
  IMP.busy = true; renderImport();
  try {
    const all = (await readFile(file)).map(r => r.map(c => typeof c === 'string' ? c.trim() : c));
    const start = headerRow(all);
    if (start < 0) throw new Error('vazio');
    IMP.start = start;
    IMP.head = all[start].map(c => String(c ?? '').trim());
    IMP.rows = all.slice(start + 1).filter(r => r.some(c => c !== '' && c !== null));
    if (!IMP.rows.length) throw new Error('vazio');
    if (IMP.rows.length > IMP_MAX) throw new Error('max');
    IMP.name = file.name; IMP.map = guessMap(IMP.head); IMP.step = 2;
  } catch (e) {
    IMP.err = e.message === 'xlsx' ? 'Não foi possível abrir o Excel agora. Confira a internet, ou salve a planilha como CSV e tente de novo.'
      : e.message === 'vazio' ? 'A planilha está vazia ou só tem o cabeçalho.'
      : e.message === 'max' ? `A planilha tem mais de ${num(IMP_MAX)} linhas. Divida em arquivos menores.`
      : 'Não deu para ler este arquivo. Use CSV ou Excel (.xlsx).';
  }
  IMP.busy = false; renderImport();
}

// ---------- turning rows into products ----------
const UNIT = {un: 'un', und: 'un', unid: 'un', unidade: 'un', pc: 'un', peca: 'un', kg: 'kg', quilo: 'kg', kilo: 'kg', l: 'l', lt: 'l', litro: 'l', cx: 'cx', caixa: 'cx', pct: 'pct', pacote: 'pct', fd: 'pct', fardo: 'pct'};
const numCell = v => typeof v === 'number' ? v : parseNum(v);
function spotFor(v) {
  const f = fold(v); if (!f) return null;
  const hs = holders(), hit = hs.find(e => fold(e.name) === f) || hs.find(e => fold(e.name).startsWith(f + ' ')) || hs.find(e => fold(e.name).includes(f));
  return hit ? hit.id : null;
}
function buildImport() {
  const M = IMP.map, cell = (r, k) => M[k] === undefined || M[k] === '' || M[k] < 0 ? '' : r[M[k]];
  const byCode = new Map(), byName = new Map();
  CAT.list.forEach(p => { if (p.barcode) byCode.set(String(p.barcode), p); byName.set(fold(p.name), p); });
  const ok = [], bad = [], seen = new Set();
  IMP.rows.forEach((r, i) => {
    const line = (IMP.start || 0) + i + 2, name = String(cell(r, 'name') ?? '').trim().slice(0, 120);
    const cost = numCell(cell(r, 'cost')), price = numCell(cell(r, 'price'));
    if (!name) return bad.push({line, why: 'sem nome'});
    if (cost === null || cost < 0) return bad.push({line, name, why: 'custo vazio ou inválido'});
    if (price === null || price < 0) return bad.push({line, name, why: 'preço vazio ou inválido'});
    const code = String(cell(r, 'barcode') ?? '').replace(/\.0+$/, '').replace(/\s/g, '').slice(0, 32);
    const key = code || fold(name);
    if (seen.has(key)) return bad.push({line, name, why: 'repetido na planilha'});
    seen.add(key);
    const nn = v => { const x = numCell(v); return x === null ? null : x; };
    const old = (code && byCode.get(code)) || byName.get(fold(name)) || null;
    const p = {name, category: String(cell(r, 'category') ?? '').trim().slice(0, 60) || old?.category || 'Sem categoria',
      unit: UNIT[fold(cell(r, 'unit')).replace(/ /g, '')] || old?.unit || 'un', cost: Math.round(cost * 100) / 100, price: Math.round(price * 100) / 100,
      stock: nn(cell(r, 'stock')) ?? old?.stock ?? 0, min_stock: Math.max(0, nn(cell(r, 'min_stock')) ?? old?.min_stock ?? 0),
      sales_month: Math.max(0, nn(cell(r, 'sales_month')) ?? old?.sales_month ?? 0), barcode: code || old?.barcode || null,
      spot: (M.spot !== undefined && M.spot >= 0 ? spotFor(cell(r, 'spot')) : null) ?? old?.spot ?? null};
    ok.push({p, old});
  });
  return {ok, bad, nNew: ok.filter(x => !x.old).length, nOld: ok.filter(x => x.old).length};
}
async function runImport() {
  const {ok} = buildImport(), rows = ok.filter(x => !x.old || IMP.update);
  const ins = rows.filter(x => !x.old).map(x => ({...x.p, market_id: ACC.market.id}));
  const upd = rows.filter(x => x.old).map(x => ({...x.p, id: x.old.id, market_id: ACC.market.id}));
  IMP.busy = true; renderImport();
  try {
    for (let i = 0; i < ins.length; i += 500) { const {data, error} = await sb.from('products').insert(ins.slice(i, i + 500)).select(PCOLS); if (error) throw error; (data || []).forEach(upsertLocal); }
    for (let i = 0; i < upd.length; i += 500) { const {data, error} = await sb.from('products').upsert(upd.slice(i, i + 500), {onConflict: 'id'}).select(PCOLS); if (error) throw error; (data || []).forEach(upsertLocal); }
    IMP.busy = false; dlg.close();
    toast(`Importação pronta: ${ins.length} ${ins.length === 1 ? 'produto novo' : 'produtos novos'}${upd.length ? `, ${upd.length} ${upd.length === 1 ? 'atualizado' : 'atualizados'}` : ''}.`);
    SH.f = {...SH.f, q: '', cat: '', st: 'todos'}; shellGo('produtos/estoque');
  } catch (e) { IMP.busy = false; IMP.err = ptErr(e); renderImport(); }
}

// ---------- template and export ----------
const T_HEAD = ['Nome', 'Categoria', 'Unidade', 'Custo', 'Preço de venda', 'Estoque', 'Estoque mínimo', 'Vendas por mês', 'Código de barras', 'Lugar na loja'];
const csvCell = v => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvNum = v => v === null || v === undefined || v === '' ? '' : String(+v).replace('.', ',');
function download(name, text) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob(['\uFEFF' + text], {type: 'text/csv;charset=utf-8'}));
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function downloadTemplate() {
  const ex = [['Arroz tipo 1 5 kg', 'Mercearia', 'un', '21,90', '27,90', '140', '60', '420', '7891234567895', 'Corredor 1'],
    ['Banana prata', 'Hortifruti', 'kg', '3,20', '5,99', '60', '30', '320', '', 'Hortifruti']];
  download('modelo-produtos.csv', [T_HEAD, ...ex].map(r => r.map(csvCell).join(';')).join('\r\n'));
}
function exportProducts() {
  const rows = [...CAT.list].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map(p => [p.name, p.category, p.unit, csvNum(p.cost), csvNum(p.price), csvNum(p.stock), csvNum(p.min_stock), csvNum(p.sales_month), p.barcode || '', spotName(p.spot)]);
  const d = new Date(), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  download(`produtos-${stamp}.csv`, [T_HEAD, ...rows].map(r => r.map(csvCell).join(';')).join('\r\n'));
  toast(`${rows.length} produtos exportados.`);
}

// ---------- the dialog ----------
function openImport() { Object.assign(IMP, {step: 1, name: '', head: [], rows: [], map: {}, update: true, busy: false, err: ''}); renderImport(); }
function impStep1() {
  return `<div class="drop" id="drop"><input type="file" id="imp-file" accept=".csv,.txt,.xlsx,.xls,.xlsm,.ods" class="vh">${icon('box', 'big')}
   <b>${IMP.busy ? 'Lendo a planilha…' : 'Arraste a planilha aqui'}</b><span class="mut sm">ou</span><label for="imp-file" class="btn pri sm" role="button" tabindex="0">Escolher arquivo</label><span class="mut sm">CSV ou Excel (.xlsx), até ${num(IMP_MAX)} produtos</span></div>
   <div class="ihelp"><p class="sm"><b>Pode ser a planilha que você já tem</b>, exportada do sistema do caixa ou feita à mão. O Prumo reconhece as colunas pelo nome e você confere antes de importar.</p>
   <p class="sm mut" style="margin-top:6px">Obrigatórias: <b>nome</b>, <b>custo</b> e <b>preço de venda</b>. As outras são opcionais: categoria, unidade, estoque, estoque mínimo, vendas por mês, código de barras e lugar na loja.</p>
   <button type="button" class="link" data-tpl style="margin-top:10px">Baixar planilha modelo</button></div>`;
}
function impStep2() {
  const R2 = buildImport(), M = IMP.map, opts = [{id: '', t: '— não importar —'}, ...IMP.head.map((h, i) => ({id: i, t: h || `Coluna ${i + 1}`}))];
  const missingReq = IFIELDS.filter(f => f.req && !(M[f.k] >= 0));
  const prev = R2.ok.slice(0, 6);
  return `<p class="sm"><b>${esc(IMP.name)}</b> · ${num(IMP.rows.length)} ${IMP.rows.length === 1 ? 'linha' : 'linhas'} <button type="button" class="link" data-impback>Trocar arquivo</button></p>
   <h3 class="ih3">Confira as colunas</h3>
   <div class="imap">${IFIELDS.map(f => `<label for="im-${f.k}"><span>${f.t}${f.req ? ' <em>obrigatória</em>' : ''}</span><select id="im-${f.k}" data-imap="${f.k}" class="${f.req && !(M[f.k] >= 0) ? 'miss' : ''}">${opts.map(o => `<option value="${o.id}" ${String(o.id) === String(M[f.k] ?? '') ? 'selected' : ''}>${esc(o.t)}</option>`).join('')}</select></label>`).join('')}</div>
   ${missingReq.length ? `<p class="err">Escolha a coluna de: ${missingReq.map(f => f.t.toLowerCase()).join(', ')}.</p>` : `
   <h3 class="ih3">Prévia</h3>
   <div class="iprev"><div class="ipr ih"><span>Produto</span><span class="r">Custo</span><span class="r">Preço</span><span class="r">Margem</span><span class="r">Estoque</span></div>
   ${prev.map(({p, old}) => `<div class="ipr"><span><b>${esc(p.name)}</b><small>${esc(p.category)}${old ? ' · <i>atualiza</i>' : ''}</small></span><span class="r num">${brl2(p.cost)}</span><span class="r num">${brl2(p.price)}</span><span class="r">${p.price > 0 ? pct((p.price - p.cost) / p.price) : '—'}</span><span class="r num">${qty(p.stock, p.unit)}</span></div>`).join('')}</div>
   <div class="isum">${UI.stat({label: 'Novos', value: num(R2.nNew)})}${UI.stat({label: 'Já cadastrados', value: num(R2.nOld), sub: 'mesmo código ou nome'})}${UI.stat({label: 'Com problema', value: num(R2.bad.length), tone: R2.bad.length ? 'bad' : ''})}</div>
   ${R2.nOld ? `<label class="chk"><input type="checkbox" id="imp-upd" ${IMP.update ? 'checked' : ''}> ${R2.nOld === 1 ? 'Atualizar o produto que já existe' : `Atualizar os ${num(R2.nOld)} produtos que já existem`} (preço, custo, estoque…)</label>` : ''}
   ${R2.bad.length ? UI.exp({id: 'impbad', title: `${R2.bad.length} ${R2.bad.length === 1 ? 'linha fica' : 'linhas ficam'} de fora`, body: `<ul class="ibad">${R2.bad.slice(0, 50).map(b => `<li>Linha ${b.line}${b.name ? ` · ${esc(b.name)}` : ''}: ${b.why}</li>`).join('')}${R2.bad.length > 50 ? `<li>e mais ${R2.bad.length - 50}…</li>` : ''}</ul>`}) : ''}`}`;
}
function renderImport() {
  const R2 = IMP.step === 2 ? buildImport() : null, n = R2 ? R2.nNew + (IMP.update ? R2.nOld : 0) : 0;
  const ready = R2 && IFIELDS.every(f => !f.req || IMP.map[f.k] >= 0) && n > 0;
  openSheet(`<div class="psheet" id="f-imp">
   <div class="shh"><div><p class="eyebrow">Produtos · passo ${IMP.step} de 2</p><h2>Importar planilha</h2></div><button type="button" class="iconbtn" data-close aria-label="Fechar">${icon('x')}</button></div>
   <div class="shb">${IMP.step === 1 ? impStep1() : impStep2()}${IMP.err ? `<p class="err" role="alert">${esc(IMP.err)}</p>` : ''}</div>
   <div class="shf"><span class="sp"></span><button type="button" class="btn gh" data-close>Cancelar</button>${IMP.step === 2 ? `<button type="button" class="btn pri" data-impgo ${ready && !IMP.busy ? '' : 'disabled'}>${IMP.busy ? 'Importando…' : `Importar ${num(n)} ${n === 1 ? 'produto' : 'produtos'}`}</button>` : ''}</div></div>`);
}

// ---------- events (inside the dialog) ----------
dlg.addEventListener('change', e => {
  if (!dlg.querySelector('#f-imp')) return;
  const t = e.target;
  if (t.id === 'imp-file') return takeFile(t.files[0]);
  if (t.dataset.imap) { IMP.map[t.dataset.imap] = t.value === '' ? -1 : +t.value; return renderImport(); }
  if (t.id === 'imp-upd') { IMP.update = t.checked; return renderImport(); }
});
dlg.addEventListener('click', e => {
  if (!dlg.querySelector('#f-imp')) return;
  const b = e.target.closest('button'); if (!b) return;
  if (b.hasAttribute('data-tpl')) return downloadTemplate();
  if (b.hasAttribute('data-impback')) { IMP.step = 1; IMP.err = ''; return renderImport(); }
  if (b.hasAttribute('data-impgo')) return runImport();
});
dlg.addEventListener('keydown', e => { if (e.target.matches?.('label[for=imp-file]') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); document.getElementById('imp-file').click(); } });
dlg.addEventListener('dragover', e => { const d = e.target.closest?.('#drop'); if (!d) return; e.preventDefault(); d.classList.add('over'); });
dlg.addEventListener('dragleave', e => { e.target.closest?.('#drop')?.classList.remove('over'); });
dlg.addEventListener('drop', e => { const d = e.target.closest?.('#drop'); if (!d) return; e.preventDefault(); takeFile(e.dataTransfer.files[0]); });
