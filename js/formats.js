/* Word, OpenDocument, FB2, RTF и HTML. Каждый разборщик отдаёт HTML с сносками вида
   <sup><a href="#n1">1</a></sup> … <section class="notes"><ol><li id="n1">…</li></ol></section>;
   дальше текст идёт через splitChapters() и clean(), как и обычный .md. */
'use strict';

const kidsOf = (el, name) => el ? [...el.children].filter(x => !name || x.localName === name) : [];
const kid = (el, name) => kidsOf(el, name)[0];
const deep = (el, name) => el ? [...el.getElementsByTagNameNS('*', name)] : [];
/** Атрибут без оглядки на приставку: w:val, r:id, l:href. */
const attrOf = (el, name) => { if (el) for (const a of el.attributes) if (a.localName === name) return a.value; return null; };
function parseXml(text) {
  const d = new DOMParser().parseFromString(text, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('файл повреждён');
  return d;
}
const mimeOf = p => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[p.split('.').pop().toLowerCase()]);
async function zipImage(zip, path) {
  const f = zip.file(path), m = mimeOf(path);
  return f && m ? `<img alt="" src="data:${m};base64,${await f.async('base64')}">` : '';
}
/** Оформление куска текста: b, i, u, s, sup, sub. */
function styled(t, f) {
  if (!t.trim() || /^(<br>|\s)*$/.test(t)) return t;
  if (f.sup || f.sub) t = f.sup ? `<sup>${t}</sup>` : `<sub>${t}</sub>`;
  if (f.s) t = `<s>${t}</s>`;
  if (f.u) t = `<u>${t}</u>`;
  if (f.i) t = `<em>${t}</em>`;
  if (f.b) t = `<strong>${t}</strong>`;
  return t;
}
/** Word дробит фразу на много кусков с одинаковым оформлением, склеиваем их обратно. */
function joinRuns(h) {
  for (let was = ''; was !== h;) { was = h; h = h.replace(/<\/(em|strong|u|s|sup|sub)>(\s*)<\1>/g, '$2'); }
  return h;
}
function para(h, { level, center, quote } = {}) {
  h = joinRuns(h).replace(/^(\s|<br>)+|(\s|<br>)+$/g, '');
  if (!h) return '';
  if (/^(-{3,}|_{3,}|\*\s?\*\s?\*)$/.test(h)) return '<hr>';
  if (level) return `<h${level}>${h.replace(/<\/?(strong|u)>/g, '')}</h${level}>`;
  const p = `<p${center ? ' class="center"' : ''}>${h}</p>`;
  return quote ? `<blockquote>${p}</blockquote>` : p;
}
const notesHtml = notes => notes.size ? `<section class="notes"><ol>${[...notes].map(([id, h]) => `<li id="${id}">${h || '<p></p>'}</li>`).join('')}</ol></section>` : '';
const noteRef = id => `<sup><a href="#${id}">1</a></sup>`;
const tidy = h => h.replace(/<\/blockquote><blockquote>/g, '').replace(/<\/ul><ul>|<\/ol><ol>/g, '');

/* ---------- Word ---------- */
async function readDocx(zip) {
  const load = async p => { const f = zip.file(p); return f ? parseXml(await f.async('string')) : null; };
  const doc = await load('word/document.xml');
  if (!doc) throw new Error('это не документ Word');
  const on = el => !!el && !/^(0|false|off|none)$/.test(attrOf(el, 'val') || '');
  const fmt = pr => {
    const f = {};
    for (const [tag, k] of [['b', 'b'], ['i', 'i'], ['strike', 's'], ['u', 'u'], ['vanish', 'hide']]) { const e = kid(pr, tag); if (e) f[k] = on(e); }
    const v = attrOf(kid(pr, 'vertAlign'), 'val');
    if (v) { f.sup = v === 'superscript'; f.sub = v === 'subscript'; }
    return f;
  };
  const styles = new Map();
  for (const s of deep(await load('word/styles.xml'), 'style')) {
    const pPr = kid(s, 'pPr');
    styles.set(attrOf(s, 'styleId'), { name: (attrOf(kid(s, 'name'), 'val') || '').toLowerCase(), base: attrOf(kid(s, 'basedOn'), 'val'), f: fmt(kid(s, 'rPr')), out: attrOf(kid(pPr, 'outlineLvl'), 'val'), jc: attrOf(kid(pPr, 'jc'), 'val') });
  }
  const chain = id => { const r = []; for (let s = styles.get(id); s && r.length < 12; s = styles.get(s.base)) r.push(s); return r; };
  const inherited = id => Object.assign({}, ...chain(id).map(s => s.f).reverse());
  const levelOf = pPr => {
    const c = chain(attrOf(kid(pPr, 'pStyle'), 'val'));
    for (const s of c) { const m = /^(?:heading|заголовок) (\d)/.exec(s.name); if (m) return Math.min(4, +m[1]); if (s.name === 'title') return 'title'; }
    const o = attrOf(kid(pPr, 'outlineLvl'), 'val') ?? c.find(s => s.out !== null)?.out;
    return o !== null && o !== undefined && +o < 9 ? Math.min(4, +o + 1) : 0;
  };
  // Списки: диалоги с «автоматическим» тире должны остаться обычными абзацами
  const num = await load('word/numbering.xml'), abs = new Map(deep(num, 'abstractNum').map(a => [attrOf(a, 'abstractNumId'), a]));
  const marks = new Map(deep(num, 'num').map(n => [attrOf(n, 'numId'), abs.get(attrOf(kid(n, 'abstractNumId'), 'val'))]));
  const markOf = pPr => {
    const n = kid(pPr, 'numPr'), a = marks.get(attrOf(kid(n, 'numId'), 'val')), l = attrOf(kid(n, 'ilvl'), 'val') || '0';
    const lvl = kidsOf(a, 'lvl').find(x => attrOf(x, 'ilvl') === l);
    return lvl ? { kind: attrOf(kid(lvl, 'numFmt'), 'val'), text: attrOf(kid(lvl, 'lvlText'), 'val') || '' } : null;
  };

  const relsOf = async part => new Map(deep(await load(`word/_rels/${part}.xml.rels`), 'Relationship').map(r => [attrOf(r, 'Id'), attrOf(r, 'Target')]));
  const notes = new Map(), meta = {};
  const reader = rels => {
    const run = async (r, base) => {
      const pr = kid(r, 'rPr'), f = { ...base, ...inherited(attrOf(kid(pr, 'rStyle'), 'val')), ...fmt(pr) };
      if (f.hide) return '';
      let h = '', extra = '';
      for (const x of r.children) {
        const n = x.localName;
        if (n === 't') h += esc(x.textContent);
        else if (n === 'tab') h += ' ';
        else if (n === 'noBreakHyphen') h += '\u2011';
        else if (n === 'cr' || (n === 'br' && !/page|column/.test(attrOf(x, 'type') || ''))) h += '<br>';
        else if (n === 'footnoteReference' || n === 'endnoteReference') extra += noteRef((n[0] === 'f' ? 'f' : 'e') + attrOf(x, 'id'));
        else if (n === 'drawing' || n === 'pict' || n === 'AlternateContent') {
          if (deep(x, 'rect').some(e => /^t/.test(attrOf(e, 'hr') || ''))) h += '---';
          const id = attrOf(deep(x, 'blip')[0], 'embed') || attrOf(deep(x, 'imagedata')[0], 'id'), to = id && rels.get(id);
          if (to) extra += await zipImage(zip, to.startsWith('/') ? to.slice(1) : 'word/' + to);
        }
      }
      return styled(h, f) + extra;
    };
    const inline = async (el, base) => {
      let h = '';
      for (const x of el.children) {
        const n = x.localName;
        if (n === 'r') h += await run(x, base);
        else if (n === 'hyperlink') { const t = await inline(x, { ...base, u: false }), to = rels.get(attrOf(x, 'id')) || ''; h += /^https?:/.test(to) ? `<a href="${esc(to)}">${t}</a>` : t; }
        else if (/^(ins|smartTag|sdt|sdtContent|fldSimple|moveTo|dir|bdo)$/.test(n)) h += await inline(x, base);
      }
      return h;
    };
    const blocks = async el => {
      const out = [];
      for (const x of el.children) {
        const n = x.localName;
        if (n === 'p') {
          const pPr = kid(x, 'pPr'), sid = attrOf(kid(pPr, 'pStyle'), 'val'), c = chain(sid), level = levelOf(pPr);
          const jc = attrOf(kid(pPr, 'jc'), 'val') ?? c.find(s => s.jc)?.jc;
          const h = await inline(x, level ? {} : inherited(sid));
          // Титульный лист нашего же файла: см. buildDocx()
          const own = { 'book author': 'author', 'book translator': 'translator' }[c[0]?.name];
          if (own) { meta[own] = plain(newBody(h)).replace(/^Перевод: /, ''); continue; }
          const mark = !level && h.trim() ? markOf(pPr) : null;
          if (!h.trim() && kid(kid(pPr, 'pBdr'), 'bottom')) out.push('<hr>');
          else if (mark && mark.kind !== 'none' && !/^[-–—−]$/.test(mark.text)) { const t = mark.kind === 'bullet' ? 'ul' : 'ol'; out.push(`<${t}><li>${joinRuns(h)}</li></${t}>`); }
          else {
            const dash = mark && /^[-–—−]$/.test(mark.text) ? '— ' : '';
            const s = para(dash + h, { level: level === 'title' ? 1 : level, center: jc === 'center', quote: c.some(s => /quote|цитата/.test(s.name)) });
            out.push(level === 'title' ? s.replace('<h1', '<h1 class="title"') : s);
          }
        } else if (n === 'tbl') {
          let t = '';
          for (const r of kidsOf(x, 'tr')) { t += '<tr>'; for (const d of kidsOf(r, 'tc')) t += `<td>${await blocks(d)}</td>`; t += '</tr>'; }
          out.push(`<table>${t}</table>`);
        } else if (/^(sdt|sdtContent|ins|customXml)$/.test(n)) out.push(await blocks(x));
      }
      return out.join('');
    };
    return blocks;
  };
  let html = await reader(await relsOf('document'))(kid(doc.documentElement, 'body'));
  for (const [part, tag, k] of [['footnotes', 'footnote', 'f'], ['endnotes', 'endnote', 'e']]) {
    const d = await load(`word/${part}.xml`);
    if (!d) continue;
    const blocks = reader(await relsOf(part));
    for (const n of kidsOf(d.documentElement, tag)) if (!/separator/i.test(attrOf(n, 'type') || '')) notes.set(k + attrOf(n, 'id'), await blocks(n));
  }
  // Стиль «Название»: заголовок книги, если в файле есть и обычные заголовки, иначе заголовок главы
  const titles = html.match(/<h1 class="title">[\s\S]*?<\/h1>/g) || [];
  if (titles.length === 1 && /<h[1-4]>/.test(html)) { meta.title = plain(newBody(titles[0])); html = html.replace(titles[0], ''); }
  return { html: tidy(html) + notesHtml(notes), meta };
}

/* ---------- OpenDocument ---------- */
async function readOdt(zip) {
  const styles = new Map();
  for (const p of ['styles.xml', 'content.xml']) {
    const f = zip.file(p);
    if (!f) continue;
    for (const s of deep(parseXml(await f.async('string')), 'style')) {
      const t = kid(s, 'text-properties'), g = kid(s, 'paragraph-properties'), v = {};
      const w = attrOf(t, 'font-weight'), i = attrOf(t, 'font-style'), pos = attrOf(t, 'text-position'), u = attrOf(t, 'text-underline-style'), l = attrOf(t, 'text-line-through-style');
      if (w) v.b = /bold|[6-9]00/.test(w);
      if (i) v.i = i !== 'normal';
      if (u) v.u = u !== 'none';
      if (l) v.s = l !== 'none';
      if (pos) { v.sup = /^(super|[1-9])/.test(pos); v.sub = /^(sub|-)/.test(pos); }
      styles.set(attrOf(s, 'name'), { base: attrOf(s, 'parent-style-name'), name: (attrOf(s, 'display-name') || attrOf(s, 'name') || '').toLowerCase(), f: v, center: attrOf(g, 'text-align') && attrOf(g, 'text-align') === 'center', line: !!attrOf(g, 'border-bottom') && attrOf(g, 'border-bottom') !== 'none' });
    }
  }
  const chain = id => { const r = []; for (let s = styles.get(id); s && r.length < 12; s = styles.get(s.base)) r.push(s); return r; };
  const look = id => Object.assign({}, ...chain(id).map(s => s.f).reverse());
  const file = zip.file('content.xml');
  if (!file) throw new Error('это не текстовый документ');
  const notes = new Map();
  const inline = async (el, f) => {
    let h = '';
    for (const x of el.childNodes) {
      if (x.nodeType === 3) { h += styled(esc(x.data.replace(/\s+/g, ' ')), f); continue; }
      if (x.nodeType !== 1) continue;
      const n = x.localName;
      if (n === 'span') h += await inline(x, { ...f, ...look(attrOf(x, 'style-name')) });
      else if (n === 's') h += ' '.repeat(Math.min(20, +attrOf(x, 'c') || 1));
      else if (n === 'tab') h += ' ';
      else if (n === 'line-break') h += '<br>';
      else if (n === 'note') { const id = 'n' + (notes.size + 1); notes.set(id, ''); notes.set(id, await blocks(kid(x, 'note-body'))); h += noteRef(id); }
      else if (n === 'a') { const to = attrOf(x, 'href') || '', t = await inline(x, f); h += /^https?:/.test(to) ? `<a href="${esc(to)}">${t}</a>` : t; }
      else if (n === 'frame') { const i = deep(x, 'image')[0]; if (i) h += await zipImage(zip, (attrOf(i, 'href') || '').replace(/^\.\//, '')); }
      else if (!/^(annotation|annotation-end|tracked-changes|bookmark.*|soft-page-break|change.*)$/.test(n)) h += await inline(x, f);
    }
    return h;
  };
  const blocks = async el => {
    let out = '';
    for (const x of kidsOf(el)) {
      const n = x.localName, id = attrOf(x, 'style-name'), c = chain(id);
      if (n === 'p' || n === 'h') {
        const title = id === 'Title' || c.some(s => s.name === 'title'), level = n === 'h' ? Math.min(4, +attrOf(x, 'outline-level') || 1) : title ? 1 : 0;
        const h = await inline(x, level ? {} : look(id));
        if (!h.trim() && c.some(s => s.line)) out += '<hr>';
        else { const s = para(h, { level, center: c.find(s => s.center !== null)?.center, quote: c.some(s => /quot|цитата/.test(s.name)) }); out += title ? s.replace('<h1', '<h1 class="title"') : s; }
      } else if (n === 'list') { for (const i of kidsOf(x, 'list-item')) out += `<ul><li>${(await blocks(i)).replace(/<\/p><p[^>]*>/g, '<br>').replace(/<\/?p[^>]*>/g, '')}</li></ul>`; }
      else if (n === 'table') { out += '<table>'; for (const r of deep(x, 'table-row')) { out += '<tr>'; for (const d of kidsOf(r, 'table-cell')) out += `<td>${await blocks(d)}</td>`; out += '</tr>'; } out += '</table>'; }
      else if (n === 'section') out += await blocks(x);
    }
    return out;
  };
  let html = await blocks(deep(parseXml(await file.async('string')), 'text').find(t => t.parentElement.localName === 'body'));
  const meta = {}, titles = html.match(/<h1 class="title">[\s\S]*?<\/h1>/g) || [];
  if (titles.length === 1 && /<h[1-4]>/.test(html)) { meta.title = plain(newBody(titles[0])); html = html.replace(titles[0], ''); }
  return { html: tidy(html) + notesHtml(notes), meta };
}

/* ---------- FB2 ---------- */
function readFb2(buf) {
  const enc = /encoding=["']([\w-]+)/i.exec(new TextDecoder('latin1').decode(buf.slice(0, 200)));
  let text;
  try { text = enc && !/^utf/i.test(enc[1]) ? new TextDecoder(enc[1]).decode(buf) : decode(buf); } catch { text = decode(buf); }
  const root = parseXml(text.replace(/^\ufeff/, '').replace(/^\s*<\?xml[^>]*\?>/, '')).documentElement;
  const info = kid(kid(root, 'description'), 'title-info');
  const who = tag => kidsOf(info, tag).map(a => ['first-name', 'middle-name', 'last-name'].map(n => plain(kid(a, n) || a.ownerDocument.createElement('x'))).filter(Boolean).join(' ')).filter(Boolean).join(', ');
  const pics = new Map(kidsOf(root, 'binary').map(b => [attrOf(b, 'id'), b]));
  const image = el => { const b = pics.get((attrOf(el, 'href') || '').slice(1)); return b ? `data:${(attrOf(b, 'content-type') || 'image/jpeg').replace('/jpg', '/jpeg')};base64,${b.textContent.replace(/\s+/g, '')}` : ''; };
  const meta = { title: plain(kid(info, 'book-title') || root.ownerDocument.createElement('x')), author: who('author'), translator: who('translator'), lang: (kid(info, 'lang')?.textContent || '').trim().slice(0, 2).toLowerCase() };
  const cover = deep(kid(info, 'coverpage'), 'image')[0];
  if (cover) meta.cover = okImg.test(image(cover)) ? image(cover) : '';

  const notes = new Map(), bodies = kidsOf(root, 'body');
  const main = bodies.filter((b, i) => !i || !/notes|comments/i.test(attrOf(b, 'name') || '')), side = bodies.filter(b => !main.includes(b));
  const ids = new Map();
  side.flatMap(b => deep(b, 'section')).filter(s => attrOf(s, 'id')).forEach((s, i) => ids.set(attrOf(s, 'id'), ['n' + (i + 1), s]));
  const TAGS = { emphasis: 'em', strong: 'strong', strikethrough: 's', sup: 'sup', sub: 'sub', code: 'code' };
  const inline = el => [...el.childNodes].map(x => {
    if (x.nodeType === 3 || x.nodeType === 4) return esc(x.data);
    if (x.nodeType !== 1) return '';
    const n = x.localName;
    if (n === 'image') return `<img alt="" src="${image(x)}">`;
    if (n === 'a') {
      const to = attrOf(x, 'href') || '', note = ids.get(to.slice(1));
      if (note) { notes.set(note[0], blocks(note[1], 9).replace(/^<h\d>[\s\S]*?<\/h\d>/, '')); return noteRef(note[0]); }
      return /^https?:/.test(to) ? `<a href="${esc(to)}">${inline(x)}</a>` : inline(x);
    }
    return TAGS[n] ? `<${TAGS[n]}>${inline(x)}</${TAGS[n]}>` : inline(x);
  }).join('');
  const blocks = (el, depth) => kidsOf(el).map(x => {
    const n = x.localName;
    if (n === 'p') return para(inline(x));
    if (n === 'title') { const l = Math.min(4, Math.max(1, depth)); return `<h${l}>${kidsOf(x, 'p').map(inline).join('<br>').replace(/<\/?strong>/g, '')}</h${l}>`; }
    // Части и главы: заголовок вложенного раздела тоже начинает главу, если над ним нет своего текста
    if (n === 'section') return blocks(x, kidsOf(el, 'p').length ? 3 : 1);
    if (n === 'subtitle') return para(`<strong>${inline(x)}</strong>`, { center: true });
    if (n === 'empty-line') return '<p><br></p>';
    if (n === 'image') return `<p class="center"><img alt="" src="${image(x)}"></p>`;
    if (/^(epigraph|cite|poem|annotation)$/.test(n)) return `<blockquote>${blocks(x, 4).replace(/<\/?blockquote>/g, '')}</blockquote>`;
    if (n === 'stanza') return `<p>${kidsOf(x, 'v').map(inline).join('<br>')}</p>`;
    if (n === 'v' || n === 'date') return para(inline(x));
    if (n === 'text-author') return para(`<em>${inline(x)}</em>`);
    if (n === 'table') return `<table>${kidsOf(x, 'tr').map(r => `<tr>${kidsOf(r).map(d => `<td>${inline(d)}</td>`).join('')}</tr>`).join('')}</table>`;
    return '';
  }).join('');
  let html = '';
  for (const b of main) for (const x of kidsOf(b)) {
    if (x.localName === 'title' && main[0] === b) { if (!meta.title) meta.title = plain(x); continue; }
    const box = b.cloneNode(false); // один элемент за раз, чтобы заголовок книги не стал главой
    box.append(x.cloneNode(true));
    html += blocks(box, 1);
  }
  return { html: html + notesHtml(notes), meta };
}

/* ---------- RTF ---------- */
function readRtf(buf) {
  const s = new TextDecoder('latin1').decode(buf);
  const CP = { 204: 1251, 238: 1250, 161: 1253, 162: 1254, 186: 1257, 0: 1252 };
  const SIGN = { emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', tab: ' ', cell: ' ' };
  const SKIP = /^(colortbl|info|pict|object|header[lrf]?|footer[lrf]?|fldinst|themedata|colorschememapping|datastore|latentstyles|listtable|listoverridetable|generator|xmlnstbl|rsidtbl|pgptbl|ftnsep\w*|aftnsep\w*|template|filetbl|revtbl|nonshppict|listtext|pntext|bkmkstart|bkmkend|mmathPr|wgrffmtfilter|shp|shpinst|atnid|atnauthor|annotation|atrfstart|atrfend|xe|tc)$/;
  const decoders = {}, dec = cp => decoders[cp] || (decoders[cp] = (() => { try { return new TextDecoder('windows-' + cp); } catch { return new TextDecoder('windows-1252'); } })());
  const fonts = new Map(), heads = new Map(), notes = new Map();
  let cp = 1252, bytes = [], bytesCp = 0, skip = 0;
  const pane = () => ({ out: '', line: '' });
  let st = { f: {}, uc: 1, dest: '', font: null, level: 0, center: false, to: pane() };
  const stack = [], top = st.to;
  const put = t => {
    if (st.dest === 'fonttbl' || st.dest === 'skip') return;
    if (st.dest === 'stylesheet') { st.name = (st.name || '') + t; return; }
    if (!st.f.hide) st.to.line += styled(esc(t), st.f);
  };
  const flush = () => { if (bytes.length) { const t = dec(bytesCp).decode(new Uint8Array(bytes)); bytes = []; put(t); } };
  const endPara = () => { st.to.out += para(st.to.line, { level: st.level, center: st.center }); st.to.line = ''; };
  const re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi;
  for (let m; (m = re.exec(s));) {
    const [, word, arg, hex, sym, brace, text] = m, n = arg === undefined ? null : +arg;
    if (hex) {
      if (skip) { skip--; continue; }
      const c = fonts.get(st.font) || cp;
      if (c !== bytesCp) flush();
      bytesCp = c; bytes.push(parseInt(hex, 16));
      continue;
    }
    if (text) { let t = text; if (skip) { const k = Math.min(skip, t.length); t = t.slice(k); skip -= k; } if (t) { flush(); if (/[\x80-\xff]/.test(t)) t = dec(fonts.get(st.font) || cp).decode(Uint8Array.from(t, c => c.charCodeAt(0))); put(t); } continue; }
    if (!word && !sym && !brace) continue;
    flush();
    if (brace === '{') { skip = 0; stack.push(st); st = { ...st, f: { ...st.f }, name: undefined, sid: undefined, note: undefined, star: false }; continue; }
    if (brace === '}') {
      skip = 0;
      if (st.note) { if (st.to.line) endPara(); notes.set(st.note, st.to.out); }
      if (st.dest === 'stylesheet' && st.name && st.sid !== undefined) { const h = /^(?:heading|заголовок) (\d)/i.exec(st.name.trim()); if (h) heads.set(st.sid, Math.min(4, +h[1])); }
      const level = st.level, center = st.center, same = stack.length && stack[stack.length - 1].to === st.to;
      st = stack.pop() || st;
      if (same) { st.level = level; st.center = center; }
      continue;
    }
    if (sym) {
      if (sym === '*') st.star = true;
      else if (skip) skip--;
      else if (sym === '~') put('\u00a0'); else if (sym === '_') put('\u2011'); else if (/[\\{}]/.test(sym)) put(sym); else if (/[\r\n]/.test(sym)) endPara();
      continue;
    }
    const star = st.star; st.star = false;
    if (skip && word !== 'u') { skip--; continue; }
    if (word === 'ansicpg') cp = n || 1252;
    else if (word === 'fonttbl' || word === 'stylesheet') st.dest = word;
    else if (SKIP.test(word)) st.dest = 'skip';
    else if (word === 'footnote') { if (st.dest !== 'skip') { const id = 'n' + (notes.size + 1); notes.set(id, ''); st.to.line += noteRef(id); st.note = id; st.to = pane(); st.f = {}; st.level = 0; st.center = false; } }
    else if (star && !/^(shppict|cs)$/.test(word)) st.dest = 'skip';
    else if (word === 'u') { put(String.fromCharCode(n < 0 ? n + 65536 : n)); skip = st.uc; }
    else if (word === 'uc') st.uc = n || 0;
    else if (word === 'f') st.font = n;
    else if (word === 'fcharset') { if (CP[n]) fonts.set(st.font, n ? CP[n] : cp); }
    else if (word === 's' && st.dest === 'stylesheet') st.sid = n;
    else if (st.dest === 'fonttbl' || st.dest === 'skip' || st.dest === 'stylesheet') continue;
    else if (word === 's') st.level = heads.get(n) || 0;
    else if (word === 'outlinelevel') st.level = n < 9 ? Math.min(4, n + 1) : st.level;
    else if (word === 'par' || word === 'sect' || word === 'row') endPara();
    else if (word === 'line') st.to.line += '<br>';
    else if (word === 'pard') { st.level = 0; st.center = false; }
    else if (word === 'qc') st.center = true;
    else if (/^q[lrj]$/.test(word)) st.center = false;
    else if (word === 'plain') st.f = {};
    else if (word === 'b' || word === 'i') st.f[word] = n !== 0;
    else if (word === 'ul') st.f.u = n !== 0;
    else if (word === 'ulnone') st.f.u = false;
    else if (word === 'strike') st.f.s = n !== 0;
    else if (word === 'v') st.f.hide = n !== 0;
    else if (word === 'super') { st.f.sup = n !== 0; st.f.sub = false; }
    else if (word === 'sub') { st.f.sub = n !== 0; st.f.sup = false; }
    else if (word === 'nosupersub') st.f.sup = st.f.sub = false;
    else if (SIGN[word]) put(SIGN[word]);
  }
  flush();
  st.to = top;
  endPara();
  return { html: top.out + notesHtml(notes), meta: {} };
}

/* ---------- HTML ---------- */
function readHtml(buf) {
  const enc = /charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(buf.slice(0, 2048)));
  let text;
  try { text = enc && !/^utf/i.test(enc[1]) ? new TextDecoder(enc[1]).decode(buf) : decode(buf); } catch { text = decode(buf); }
  const doc = new DOMParser().parseFromString(text, 'text/html'), body = doc.body, meta = {};
  linkNotes(body);
  const name = doc.title.trim(), h1 = [...body.querySelectorAll('h1')];
  if (name && h1.length > 1 && plain(h1[0]) === name.replace(/\s+/g, ' ')) { meta.title = name; h1[0].remove(); }
  return { html: body.innerHTML, meta };
}
/** Сноски на веб-страницах делают по-разному: номер-ссылка ведёт на пояснение ниже. Приводит их к общему виду. */
function linkNotes(body, skip) {
  const doc = body.ownerDocument, notes = [], taken = new Set();
  const targets = new Map([...body.querySelectorAll('[id],a[name]')].flatMap(e => [[e.getAttribute('name'), e], [e.id, e]]).filter(([k]) => k));
  for (const a of body.querySelectorAll('a[href^="#"]')) {
    if (!/^[[(]?(\d{1,3}|\*{1,3})[\])]?$/.test(plain(a)) || [...taken].some(t => t.contains(a))) continue;
    const to = targets.get(a.getAttribute('href').slice(1));
    if (!to || skip?.has(to) || !(a.compareDocumentPosition(to) & 4)) continue; // пояснение всегда ниже номера
    const box = to.closest('li') || (/^(P|DIV|ASIDE)$/.test(to.tagName) ? to : to.closest('p,div'));
    if (!box || taken.has(box) || box.contains(a) || box.querySelector('h1,h2,h3') || plain(box).length > 6000) continue;
    taken.add(box);
    for (const b of [...box.querySelectorAll('a')]) if (/^[[(]?(\d{1,3}|\*{1,3}|[↑↩\uFE0E\s]*)[\])]?$/.test(plain(b))) { const s = b.closest('sup'); (s && plain(s) === plain(b) ? s : b).remove(); }
    const sup = doc.createElement('sup'), ref = doc.createElement('a');
    ref.href = '#n' + (notes.length + 1); ref.textContent = '1'; sup.append(ref);
    const outer = a.closest('sup');
    (outer && plain(outer) === plain(a) ? outer : a).replaceWith(sup);
    notes.push(box);
  }
  if (!notes.length) return;
  const sec = doc.createElement('section'), ol = doc.createElement('ol');
  sec.className = 'notes';
  notes.forEach((box, i) => {
    const li = doc.createElement('li');
    li.id = 'n' + (i + 1);
    if (box.tagName === 'P') li.append(box.cloneNode(true)); else li.append(...box.childNodes);
    ol.append(li);
    for (const p of [li, li.firstElementChild]) if (p?.firstChild?.nodeType === 3) p.firstChild.data = p.firstChild.data.trimStart();
    const up = box.parentElement;
    box.remove();
    for (let e = up; e && e !== body && !plain(e) && !e.querySelector('img'); ) { const x = e; e = e.parentElement; x.remove(); }
  });
  sec.append(ol);
  body.append(sec);
}

/** Узнаёт формат по содержимому: под именем .doc часто лежит RTF или HTML. */
const FORMATS = /\.(md|markdown|txt|epub|docx|odt|fb2|fb2\.zip|rtf|html?|doc|mobi|azw3?|prc|kfx|pdf)$/i;
const KINDLE = /^(mobi|azw3?|prc|kfx)$/;
async function readRich(file, ext) {
  const buf = await file.arrayBuffer(), head = new TextDecoder('latin1').decode(buf.slice(0, 400)).trimStart();
  if (/^\{\\rtf/.test(head)) return readRtf(buf);
  if (/^PK/.test(head)) {
    let zip;
    try { zip = await JSZip.loadAsync(buf); } catch { throw new Error('файл повреждён'); }
    if (zip.file('word/document.xml')) return readDocx(zip);
    if (zip.file('content.xml')) return readOdt(zip);
    const fb2 = zip.file(/\.fb2$/i)[0];
    if (fb2) return readFb2(await fb2.async('arraybuffer'));
    throw new Error('внутри не нашлось книги');
  }
  if (ext === 'fb2') return readFb2(buf);
  if (/^html?$/.test(ext) || /^(\ufeff|ï»¿)?<(!doctype|html)/i.test(head)) return readHtml(buf);
  throw new Error(ext === 'doc' ? 'это старый формат Word, откройте файл в Word или Google Документах и сохраните как .docx' : 'файл повреждён');
}
