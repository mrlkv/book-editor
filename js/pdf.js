/* PDF: в нём нет абзацев, только строки на своих местах. Собираем текст обратно:
   строки → абзацы, колонтитулы убираем, мелкий текст внизу страницы с номером считаем сноской. */
'use strict';

async function readPdf(file) {
  const lib = await import('../vendor/pdf.min.js');
  lib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', document.baseURI).href;
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, fontExtraProperties: true, verbosity: 0 });
  let pdf;
  try { pdf = await task.promise; } catch (e) { throw new Error(e?.name === 'PasswordException' ? 'он закрыт паролем' : 'файл повреждён'); }
  try {
    const info = (await pdf.getMetadata().catch(() => null))?.info || {};
    const ok = s => typeof s === 'string' && s.trim() && !s.includes('\ufffd') && !/^(microsoft word|untitled|без имени|безымянный|document\d*$)|\.(docx?|indd|pdf|odt|rtf)$/i.test(s.trim()) ? s.trim() : '';
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) { const p = await pdf.getPage(i); pages.push(await pdfLines(p)); p.cleanup(); }
    const outline = [];
    const walk = (list, level) => { for (const o of list || []) { if (o.title) outline.push(squash(o.title)); if (level < 1) walk(o.items, level + 1); } };
    walk(await pdf.getOutline().catch(() => null), 0);
    const html = pdfToHtml(pages, new Set(outline.filter(Boolean)));
    if (!html) throw new Error('в этом PDF только снимки страниц (скан), самого текста в нём нет');
    return { html, meta: { title: ok(info.Title), author: ok(info.Author) } };
  } finally { task.destroy(); }
}

/** Две колонки: ищем посередине полосу, через которую почти ничего не проходит. */
function columns(rows) {
  const all = rows.flatMap(r => r.items);
  if (rows.length < 12) return [rows];
  const lo = Math.min(...all.map(i => i.x)), hi = Math.max(...all.map(i => i.x + i.w));
  for (let k = .4; k <= .6; k += .01) {
    const x = lo + (hi - lo) * k, cross = r => r.items.some(i => i.x < x + 4 && i.x + i.w > x - 4);
    const both = rows.filter(r => !cross(r) && r.items.some(i => i.x < x) && r.items.some(i => i.x > x)).length, wide = rows.filter(cross).length;
    if (both < rows.length * .5 || wide > rows.length * .15) continue;
    const out = [];
    let left = [], right = [];
    for (const r of rows) {
      if (cross(r)) { out.push(left, right, [r]); left = []; right = []; continue; }
      for (const [side, items] of [[left, r.items.filter(i => i.x < x)], [right, r.items.filter(i => i.x > x)]]) if (items.length) side.push({ ...r, items });
    }
    out.push(left, right);
    return out;
  }
  return [rows];
}

/** Строки страницы: {x0, x1, y, size, runs:[{t, size, y, b, i}]}. */
async function pdfLines(page) {
  const content = await page.getTextContent();
  await page.getOperatorList(); // без него неизвестны имена шрифтов, а с ними курсив и жирный
  const fonts = new Map();
  const font = n => {
    if (!fonts.has(n)) { let f = ''; try { f = page.commonObjs.get(n)?.name || ''; } catch { /* шрифт не загрузился */ } fonts.set(n, { b: /bold|black|semibold|heavy/i.test(f), i: /ital|obli/i.test(f) }); }
    return fonts.get(n);
  };
  // Куски идут в файле не по порядку, поэтому строки собираем по местам на странице
  const items = [];
  for (const it of content.items) {
    if (!it.str?.trim() || !it.transform) continue;
    const [a, b, , , x, y] = it.transform, size = Math.hypot(a, b) || it.height;
    if (Math.abs(b) <= Math.abs(a)) items.push({ x, y, size, w: it.width, t: it.str, ...font(it.fontName) }); // повёрнутое: водяные знаки, поля
  }
  const rows = [];
  for (const it of [...items].sort((p, q) => q.size - p.size)) {
    let row = null, d = Infinity;
    for (const r of rows) { const k = Math.abs(r.y - it.y); if (k < d && k < r.size * (it.size < r.size * .8 ? .55 : .3)) { row = r; d = k; } }
    if (row) row.items.push(it); else rows.push({ y: it.y, size: it.size, items: [it] });
  }
  rows.sort((p, q) => q.y - p.y);
  const lines = [];
  for (const side of columns(rows)) for (const row of side) {
    const l = { x0: Infinity, x1: -Infinity, y: row.y, size: row.size, runs: [] };
    for (const it of row.items.sort((p, q) => p.x - q.x)) {
      if (it.x < l.x1 - it.size * .5) l.mixed = true;
      const last = l.runs.at(-1);
      if (last && it.x - l.x1 > it.size * .14 && !/\s$/.test(last.t) && !/^\s/.test(it.t)) last.t += ' ';
      l.runs.push({ t: it.t, size: it.size, y: it.y, b: it.b, i: it.i });
      l.x0 = Math.min(l.x0, it.x); l.x1 = Math.max(l.x1, it.x + it.w);
    }
    lines.push(l);
  }
  for (const x of lines) x.text = x.runs.map(r => r.t).join('').replace(/\s+/g, ' ').trim();
  return { lines: lines.filter(x => x.text), height: page.view[3] - page.view[1], bottom: page.view[1] };
}

function pdfToHtml(pages, outline) {
  const most = list => { const m = new Map(); let best = 0, k; for (const [v, n] of list) { const s = (m.get(v) || 0) + n; m.set(v, s); if (s > best) { best = s; k = v; } } return k; };
  const all = pages.flatMap(p => p.lines);
  if (all.reduce((n, l) => n + l.text.length, 0) < Math.max(20, pages.length * 5)) return '';
  // Буквы и знаки из разных шрифтов лежат внахлёст: где чья запятая, уже не узнать
  if (all.filter(l => l.mixed).length > all.length * .25) throw new Error('в этом PDF знаки препинания записаны отдельно от букв, и текст вышел бы испорченным. Лучше взять .docx или .epub');
  const base = most(all.map(l => [Math.round(l.size * 2) / 2, l.text.length]));
  const gap = most(pages.flatMap(p => p.lines.slice(1).map((l, i) => [Math.round((p.lines[i].y - l.y) * 2) / 2, l.text.length])).filter(([g]) => g > base * .8 && g < base * 3)) || base * 1.3;

  // Колонтитулы: повторяются на страницах или состоят из одного номера
  const key = l => l.text.toLowerCase().replace(/\d+|\b[ivxlc]+\b/g, '#');
  const edge = p => { const s = [...p.lines].sort((a, b) => b.y - a.y); return new Set([...s.slice(0, 2), ...s.slice(-2)]); };
  const often = new Map();
  for (const p of pages) for (const k of new Set([...edge(p)].map(key))) often.set(k, (often.get(k) || 0) + 1);
  for (const p of pages) {
    const e = edge(p), far = l => { const h = (l.y - p.bottom) / p.height; return h < .12 || h > .88; };
    p.lines = p.lines.filter(l => !(e.has(l) && far(l) && (/^[\s\d—–\-.|•]+$/.test(l.text) || (l.text.length < 120 && !NAMED.test(l.text) && often.get(key(l)) >= Math.min(3, pages.length)))));
  }

  // Слова, которые пишутся через дефис: при склейке строк он не пропадает
  const hyphened = new Set(all.flatMap(l => (l.text.toLowerCase().match(/[\p{L}]+-[\p{L}]+/gu) || [])));
  // Переносов в книге почти нет: значит, дефис в конце строки настоящий
  const solidHyphens = all.filter(l => /\p{L}[-\u2010]$/u.test(l.text)).length < all.length * .02;
  const notes = new Map(), out = [];
  const leaders = /(\.\s?){4,}\s*\d+$/; // строка оглавления
  let para = null, noteNo = 0;
  const flush = () => { if (para) out.push(para); para = null; };
  const mark = l => l.runs.filter(r => r.size < l.size * .8 && r.y > l.y + l.size * .12 && /^\s*(\d{1,3}|\*{1,3})\s*$/.test(r.t));

  pages.forEach((p, pageNo) => {
    // Сноски: внизу страницы строка с номером, который уже встретился в тексте выше.
    // Номер там приподнят или вся строка мельче основного текста
    const refs = new Set();
    let from = p.lines.length;
    p.lines.some((l, i) => {
      const m = /^(\d{1,3}|\*{1,3})(?=\D|$)/.exec(l.text);
      if (m && refs.has(m[1]) && (mark(l).includes(l.runs[0]) || l.size < base * .93)) { from = i; return true; }
      for (const r of mark(l)) if (r !== l.runs[0]) refs.add(r.t.trim());
      return false;
    });
    const ids = new Map();
    let last = null;
    for (const l of p.lines.slice(from)) {
      const m = /^(\d{1,3}|\*{1,3})[\s.)]*(?=\S)/.exec(l.text);
      const fresh = m && refs.has(m[1]) && !ids.has(m[1]);
      if (fresh) { last = { id: 'n' + (++noteNo), lines: [] }; ids.set(m[1], last.id); notes.set(last.id, last); trimStart(l, m[0].length); }
      last.lines.push(l);
    }
    const lines = p.lines.slice(0, from);
    const left = l => {
      const xs = lines.filter(o => o.x0 < l.x1 && o.x1 > l.x0).map(o => o.x0).sort((a, b) => a - b);
      // самый левый край, у которого стоит хотя бы десятая часть строк: одиночный заголовок не в счёт
      return xs.length < 3 ? l.x0 : xs.find(x => x <= l.x0 + 1 && xs.filter(o => Math.abs(o - x) < 2).length >= Math.max(2, xs.length * .1)) ?? xs[0];
    };
    const right = l => { const xs = lines.filter(o => o.x0 < l.x1 && o.x1 > l.x0).map(o => o.x1).sort((a, b) => b - a); return xs.length < 3 ? xs[0] : xs.find(x => x >= l.x1 - 1 && xs.filter(o => Math.abs(o - x) < base).length >= Math.max(2, xs.length * .1)) ?? xs[0]; };
    lines.forEach((l, i) => {
      for (const r of mark(l)) { const id = ids.get(r.t.trim()); if (id) r.ref = id; }
      const prev = lines[i - 1], lo = left(l), hi = right(l), w = hi - lo, in0 = l.x0 - lo, in1 = hi - l.x1;
      const center = in0 > base * 2.2 && Math.abs(in0 - in1) < Math.max(base, w * .04);
      const bold = l.runs.every(r => r.b || !r.t.trim());
      const short = l.text.length < 120;
      const head = short && !/[,;]$/.test(l.text) && (l.size > base * 1.15 || outline.has(squash(l.text)) || (NAMED.test(l.text) && (center || bold) && l.text.length < 90)) && /[\p{L}\p{N}]/u.test(l.text);
      const big = head && (NAMED.test(l.text) || outline.has(squash(l.text)) || l.size > base * 1.3);
      const kind = head ? 'h' : center ? 'c' : 'p';
      let join = para && para.kind === kind;
      if (join && kind === 'h') join = para.page === pageNo && Math.abs(para.size - l.size) < 1 && prev && prev.y - l.y < l.size * 1.9 && !(outline.has(squash(l.text)) || NAMED.test(l.text));
      else if (join && kind === 'c') join = false;
      else if (join) {
        const indent = in0 > base * .7 && in0 < base * 6;
        const wide = prev && prev.y - l.y > gap * 1.45;
        // Первое слово поместилось бы на прошлой строке, значит, там кончился абзац
        const word = l.text.split(' ')[0].length * (l.x1 - l.x0) / l.text.length;
        const ended = /[.!?…:;»"”)\]\d]$/.test(para.end) && (para.room > word * 1.25 + base * .3 || (/:$/.test(para.end) && /^[—–-] ?\p{Lu}/u.test(l.text)));
        join = !leaders.test(l.text) && !leaders.test(para.end) && !indent && !wide && !ended;
      }
      if (!join) { flush(); para = { kind, big, size: l.size, page: pageNo, lines: [] }; }
      para.lines.push(l);
      para.room = in1;
      para.end = l.text;
    });
  });
  flush();

  function trimStart(l, n) { for (const r of l.runs) { const k = Math.min(n, r.t.length); r.t = r.t.slice(k); n -= k; if (!n) break; } }
  const render = lines => {
    let runs = [];
    lines.forEach((l, i) => {
      const rs = l.runs.map(r => ({ ...r })).filter(r => r.t), tail = runs.at(-1);
      if (tail && rs[0]) {
        const a = /(\p{L}+)([-\u00ad\u2010])\s*$/u.exec(tail.t), b = /^\s*(\p{Ll}+)/u.exec(rs[0].t);
        if (a && b) {
          const both = solidHyphens || hyphened.has(`${a[1]}-${b[1]}`.toLowerCase()) || /^(то|нибудь|либо|ка|таки)$/.test(b[1]) || /^(кое|по|из)$/i.test(a[1]);
          tail.t = tail.t.trimEnd().slice(0, both && a[2] !== '\u00ad' ? undefined : -1);
          rs[0].t = rs[0].t.trimStart();
        } else tail.t = tail.t.trimEnd() + ' ';
      }
      runs.push(...rs);
    });
    const packed = [];
    for (const r of runs) { const p = packed.at(-1); if (p && !p.ref && !r.ref && p.b === r.b && p.i === r.i) p.t += r.t; else packed.push(r); }
    return packed.map(r => r.ref ? noteRef(r.ref) : styled(esc(r.t.replace(/\u00ad/g, '').replace(/\s+/g, ' ')), { b: r.b, i: r.i })).join('').trim();
  };
  // Страница содержания: несколько заголовков подряд, и каждый ещё встретится дальше
  const names = out.map(p => p.kind === 'h' ? squash(p.lines.map(l => l.text).join(' ')) : '');
  for (let i = 0; i < out.length; i++) {
    let k = i;
    while (names[k] && names.some((n, j) => j > k && n && (n === names[k] || (n.length > 3 && names[k].startsWith(n))))) k++;
    if (k - i > 2) { out.splice(i, k - i); names.splice(i, k - i); }
  }
  const strip = h => h.replace(/<\/?strong>/g, '');
  const body = out.map(p => {
    const h = render(p.lines);
    return p.kind === 'h' ? (p.big ? `<h1>${strip(h)}</h1>` : `<h3>${strip(h)}</h3>`) : p.kind === 'c' ? `<p class="center">${h}</p>` : `<p>${h}</p>`;
  }).join('\n');
  return body + notesHtml(new Map([...notes].map(([id, n]) => [id, `<p>${render(n.lines)}</p>`])));
}
