/* Разбор файлов и чистка текста. Всё, что попадает в книгу, проходит через clean(). */
'use strict';

const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newBody = html => new DOMParser().parseFromString('<!DOCTYPE html><body>' + (html || ''), 'text/html').body;

const BLOCKS = 'P,H1,H2,H3,H4,H5,H6,DIV,BLOCKQUOTE,UL,OL,LI,HR,TABLE,TBODY,THEAD,TFOOT,TR,TD,TH,SECTION,ARTICLE,MAIN,ASIDE,FIGURE,HEADER,FOOTER,NAV,PRE,DL,DT,DD,CENTER,ADDRESS,FIGCAPTION';
const isBlock = el => el.nodeType === 1 && BLOCKS.split(',').includes(el.tagName.toUpperCase());
const hasBlocks = el => [...el.getElementsByTagName('*')].some(isBlock);
const KEEP_BLOCK = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'HR', 'TABLE', 'TBODY', 'THEAD', 'TR', 'TD', 'TH']);
const RENAME = { B: 'STRONG', I: 'EM', H5: 'H4', H6: 'H4', STRIKE: 'S', DEL: 'S' };
const KEEP_INLINE = new Set(['STRONG', 'EM', 'U', 'S', 'SUP', 'SUB', 'BR', 'A', 'IMG', 'CODE']);
const DROP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'META', 'LINK', 'TEMPLATE', 'IFRAME', 'OBJECT', 'SVG', 'MATH', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'NOSCRIPT', 'AUDIO', 'VIDEO', 'CANVAS', 'FORM']);
const okId = /^[A-Za-z_][\w.-]*$/;
const okImg = /^data:image\/(png|jpeg|gif|webp|bmp);base64,/i;

/** Оставляет только безопасную книжную разметку. Возвращает строку HTML. */
function clean(input) {
  const src = typeof input === 'string' ? newBody(input) : input;
  const doc = document.implementation.createHTMLDocument('');
  const out = doc.body;

  const walk = (node, parent) => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3 || n.nodeType === 4) {
        const t = n.data.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufeff\ufffe\uffff\u200b]/g, '');
        if (t) parent.append(t);
        continue;
      }
      if (n.nodeType !== 1) continue;
      let tag = n.tagName.toUpperCase();
      if (DROP.has(tag)) continue;
      tag = RENAME[tag] || tag;
      const style = n.getAttribute('style') || '';
      const centered = /text-align:\s*center/i.test(style) || n.classList.contains('center') || tag === 'CENTER' || n.getAttribute('align') === 'center';

      if (tag === 'SECTION' && n.classList.contains('notes')) {
        const s = doc.createElement('section');
        s.className = 'notes';
        walk(n, s);
        if (s.querySelector('li')) parent.append(s);
        continue;
      }
      if (tag === 'FIGURE') {
        // Картинка с подписью: ровно один рисунок и ничего, кроме подписи
        const pics = n.getElementsByTagName('img'), cap = n.getElementsByTagName('figcaption')[0];
        const src = pics.length === 1 ? pics[0].getAttribute('src') || '' : '';
        if (okImg.test(src) && plain(n) === (cap ? plain(cap) : '')) {
          const f = doc.createElement('figure'), im = doc.createElement('img');
          f.className = ['small', 'big'].find(c => n.classList.contains(c)) || 'mid';
          im.setAttribute('src', src);
          im.setAttribute('alt', (cap && plain(cap)) || pics[0].getAttribute('alt') || '');
          f.append(im);
          if (cap && plain(cap)) { const c = doc.createElement('figcaption'), box = newBody(clean(cap.innerHTML)); c.append(...(box.children.length === 1 && box.firstElementChild.tagName === 'P' ? box.firstElementChild.childNodes : [plain(cap)])); f.append(c); }
          parent.append(f);
          continue;
        }
      }
      if (KEEP_BLOCK.has(tag) || (isBlock(n) && !hasBlocks(n))) {
        const el = doc.createElement(KEEP_BLOCK.has(tag) ? tag : 'P');
        if (centered && /^(P|H\d)$/.test(el.tagName)) el.className = 'center';
        const id = n.getAttribute('id');
        if (id && okId.test(id)) el.id = id;
        for (const a of ['colspan', 'rowspan']) if (/^T[DH]$/.test(tag) && /^\d+$/.test(n.getAttribute(a) || '')) el.setAttribute(a, n.getAttribute(a));
        walk(n, el);
        parent.append(el);
        continue;
      }
      if (KEEP_INLINE.has(tag) && !hasBlocks(n)) {
        if ((tag === 'STRONG' && /font-weight:\s*(normal|400)/i.test(style)) || (tag === 'EM' && /font-style:\s*normal/i.test(style))) { walk(n, parent); continue; }
        if (tag === 'IMG') {
          const s = n.getAttribute('src') || '';
          if (okImg.test(s)) { const im = doc.createElement('img'); im.setAttribute('src', s); im.setAttribute('alt', n.getAttribute('alt') || ''); parent.append(im); }
          continue;
        }
        const el = doc.createElement(tag);
        if (tag === 'A') {
          const h = n.getAttribute('href') || '';
          const id = n.getAttribute('id') || '';
          if (/^(https?:|mailto:|#)/i.test(h)) el.setAttribute('href', h);
          if (okId.test(id)) el.id = id;
          if (!el.hasAttribute('href') && !el.id) { walk(n, parent); continue; }
        }
        walk(n, el);
        if (tag === 'BR' || el.childNodes.length) parent.append(el);
        continue;
      }
      if (tag === 'SPAN' || tag === 'FONT') {
        let host = parent;
        const wrap = t => { const w = doc.createElement(t); host.append(w); host = w; };
        if (!hasBlocks(n) && n.textContent.trim()) {
          if (/font-weight:\s*(bold|[6-9]00)/i.test(style)) wrap('strong');
          if (/font-style:\s*italic/i.test(style)) wrap('em');
        }
        walk(n, host);
        continue;
      }
      walk(n, parent);
    }
  };
  walk(src, out);

  for (const li of [...out.querySelectorAll('li')]) {
    if (!/^(UL|OL)$/.test(li.parentElement.tagName)) { const p = doc.createElement('p'); p.append(...li.childNodes); li.replaceWith(p); }
  }
  for (const list of out.querySelectorAll('ul,ol')) {
    for (const c of [...list.childNodes]) {
      if (c.nodeType === 3 && !c.data.trim()) c.remove();
      else if (c.nodeName !== 'LI') { const li = doc.createElement('li'); c.replaceWith(li); li.append(c); }
    }
  }
  wrapLoose(out);
  const seen = new Set();
  const final = newBody(out.innerHTML); // повторный разбор чинит недопустимую вложенность
  for (const el of final.querySelectorAll('[id]')) { if (seen.has(el.id)) el.removeAttribute('id'); else seen.add(el.id); }
  return final.innerHTML;
}

/** Голый текст на верхнем уровне заворачивает в абзацы. */
function wrapLoose(root) {
  let p = null;
  for (const n of [...root.childNodes]) {
    if (n.nodeType === 1 && isBlock(n)) { p = null; continue; }
    if (n.nodeType === 3 && !n.data.trim() && !p) { n.remove(); continue; }
    if (!p) { p = root.ownerDocument.createElement('p'); n.before(p); }
    p.append(n);
  }
}

/* ---------- Сноски ----------
   В тексте: <sup><a id="fr-X" href="#fn-X">1</a></sup>
   В конце главы: <section class="notes"><ol><li id="fn-X"><p>…</p></li></ol></section> */

/** Вынимает сноски из текста: Map(id → li). */
function pullNotes(root) {
  const map = new Map();
  for (const a of root.querySelectorAll('sup a[href^="#"]')) {
    const id = a.getAttribute('href').slice(1);
    const li = [...root.querySelectorAll('li[id]')].find(x => x.id === id);
    if (!li) continue;
    stripBack(li);
    map.set(id, li);
    li.remove();
  }
  for (const s of root.querySelectorAll('section.notes, ol')) if (!s.querySelector('li')) s.remove();
  return map;
}
function stripBack(li) {
  for (const b of li.querySelectorAll('a[href^="#"]')) if (/^[\s↑↩\uFE0E\u21a9]*$/.test(b.textContent)) b.remove();
  const last = li.lastElementChild || li;
  if (last.lastChild && last.lastChild.nodeType === 3) last.lastChild.data = last.lastChild.data.trimEnd();
}
/** Возвращает в текст те сноски, на которые он ссылается, и нумерует их заново. */
function pushNotes(root, map) {
  const doc = root.ownerDocument;
  let sec = root.querySelector('section.notes');
  const orphans = sec ? [...sec.querySelectorAll('li')] : [];
  if (sec) sec.remove();
  const ol = doc.createElement('ol');
  let n = 0;
  for (const a of root.querySelectorAll('sup a[href^="#"]')) {
    const li = map.get(a.getAttribute('href').slice(1));
    if (!li) continue;
    const k = uid();
    const copy = doc.importNode(li, true);
    copy.id = 'fn-' + k;
    a.id = 'fr-' + k;
    a.setAttribute('href', '#fn-' + k);
    a.textContent = ++n;
    if (!copy.querySelector('p')) { const p = doc.createElement('p'); p.append(...copy.childNodes); copy.append(p); }
    const back = doc.createElement('a');
    back.setAttribute('href', '#fr-' + k);
    back.textContent = '↑';
    copy.lastElementChild.append(' ', back);
    ol.append(copy);
  }
  ol.append(...orphans.map(o => doc.importNode(o, true)));
  if (ol.children.length) {
    sec = doc.createElement('section');
    sec.className = 'notes';
    sec.append(ol);
    root.append(sec);
  }
}

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const supToNum = s => +[...s].map(c => SUP.indexOf(c)).join('');
const numToSup = n => [...String(n)].map(c => SUP[+c]).join('');

/** «¹ пояснение» после черты в конце главы превращает в настоящие сноски. */
function liftSupNotes(root) {
  const kids = [...root.children];
  const lead = el => el.tagName === 'P' && el.firstChild && el.firstChild.nodeType === 3 && /^\s*([⁰¹²³⁴⁵⁶⁷⁸⁹]+)\s*/.exec(el.firstChild.data);
  let start = -1;
  for (let i = kids.length - 1; i >= 0; i--) if (kids[i].tagName === 'HR') { start = i; break; }
  if (start < 0 || start === kids.length - 1 || !lead(kids[start + 1])) return;
  const notes = new Map();
  let cur = null;
  for (const el of kids.slice(start + 1)) {
    const m = lead(el);
    if (m) {
      el.firstChild.data = el.firstChild.data.slice(m[0].length);
      cur = root.ownerDocument.createElement('li');
      notes.set(supToNum(m[1]), cur);
    }
    cur.append(el);
  }
  kids[start].remove();
  const map = new Map();
  const tw = root.ownerDocument.createTreeWalker(root, 4);
  const texts = [];
  while (tw.nextNode()) texts.push(tw.currentNode);
  for (let t of texts) {
    let m;
    while ((m = /[⁰¹²³⁴⁵⁶⁷⁸⁹]+/.exec(t.data))) {
      const num = supToNum(m[0]);
      const rest = t.splitText(m.index + m[0].length);
      if (notes.has(num) && !map.has('n' + num)) {
        t.data = t.data.slice(0, m.index);
        const sup = root.ownerDocument.createElement('sup');
        const a = root.ownerDocument.createElement('a');
        a.setAttribute('href', '#n' + num);
        a.textContent = num;
        sup.append(a);
        rest.before(sup);
        map.set('n' + num, notes.get(num));
      }
      t = rest;
    }
  }
  // Пояснения без знака в тексте не теряем
  const lost = [...notes].filter(([n]) => !map.has('n' + n));
  if (lost.length) {
    root.append(root.ownerDocument.createElement('hr'));
    for (const [n, li] of lost) { li.firstElementChild.prepend(numToSup(n) + ' '); root.append(...li.childNodes); }
  }
  pushNotes(root, map);
}

/* ---------- Markdown ---------- */
let mdParser;
function mdToHtml(text) {
  if (!mdParser) {
    // Списки, «код» с отступом и подчёркнутые заголовки в прозе только мешают: «1988. Год…», «Текст\n---»
    mdParser = window.markdownit({ html: false, breaks: true }).use(window.markdownitFootnote).disable(['list', 'code', 'lheading', 'reference']);
  }
  let lines = text.replace(/\r\n?/g, '\n').split('\n');
  // Файл, где строки разбиты по ширине, склеиваем; иначе новая строка с тире или скобкой = новый абзац
  const inner = lines.filter((l, i) => l.trim() && (lines[i + 1] || '').trim() && !/^[#>|]/.test(l));
  const wrapped = inner.length > 20 && inner.filter(l => l.length > 55 && l.length < 100).length / inner.length > 0.8;
  mdParser.set({ breaks: !wrapped });
  if (!wrapped) lines = lines.flatMap((l, i) => i && lines[i - 1].trim() && !/^[>|]/.test(lines[i - 1]) && /^\s*([—–\-«\[](?!\^)|[⁰¹²³⁴⁵⁶⁷⁸⁹])/.test(l) && !/^\s*-{3,}\s*$/.test(l) ? ['', l] : [l]);
  return mdParser.render(lines.map(l => l.replace(/^[ \t\u3000]+(?=\S)/, '')).join('\n'), {}).replace(/<br>\n/g, '<br>');
}

function htmlToMd(html) {
  const root = newBody(html);
  const refs = new Map();
  let n = 0;
  for (const a of root.querySelectorAll('sup a[href^="#"]')) refs.set(a.getAttribute('href').slice(1), ++n);
  const inline = node => [...node.childNodes].map(c => {
    if (c.nodeType === 3) return c.data.replace(/\s*\n\s*/g, ' ').replace(/([\\*`])/g, '\\$1').replace(/(^|\s)_|_(?=\s|$)/g, m => m.replace('_', '\\_'));
    if (c.nodeType !== 1) return '';
    if (c.tagName === 'BR') return '\n';
    if (c.tagName === 'IMG') return '';
    if (c.tagName === 'SUP' && c.querySelector('a[href^="#"]')) { const k = refs.get(c.querySelector('a').getAttribute('href').slice(1)); return numToSup(k); }
    if (c.tagName === 'A' && /^#/.test(c.getAttribute('href') || '')) return '';
    const t = inline(c);
    const mark = { EM: '*', STRONG: '**', S: '~~' }[c.tagName];
    if (mark && t.trim()) return t.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, a, b, z) => a + mark + b + mark + z);
    if (c.tagName === 'A') return `[${t}](${c.getAttribute('href')})`;
    return t;
  }).join('');
  const out = [];
  const block = el => {
    const tag = el.tagName;
    if (tag === 'HR') return out.push('---');
    if (/^H\d$/.test(tag)) return out.push('#'.repeat(+tag[1]) + ' ' + inline(el).replace(/\n/g, ' ').trim());
    if (tag === 'SECTION') {
      const items = [...el.querySelectorAll('li')];
      if (items.length) out.push('---');
      for (const li of items) { stripBack(li); out.push(numToSup(refs.get(li.id) || 0).replace(/^⁰$/, '') + ' ' + (li.children.length ? [...li.children] : [li]).map(p => inline(p).trim()).join('\n\n')); }
      return;
    }
    if (tag === 'BLOCKQUOTE') { const at = out.length; if (el.children.length) [...el.children].forEach(block); else out.push(inline(el)); const q = out.splice(at).join('\n\n'); return out.push(q.split('\n').map(l => ('> ' + l).trimEnd()).join('\n')); }
    if (tag === 'FIGURE') { const c = el.querySelector('figcaption'), t = c && inline(c).trim(); if (t) out.push(/^\*.*\*$/.test(t) ? t : `*${t}*`); return; }
    if (/^(UL|OL)$/.test(tag)) return [...el.children].forEach((li, i) => out.push((tag === 'OL' ? i + 1 + '. ' : '• ') + inline(li).trim()));
    if (tag === 'TABLE') {
      const rows = [...el.rows].map(r => '| ' + [...r.cells].map(c => inline(c).replace(/\n/g, ' ').trim()).join(' | ') + ' |');
      if (rows.length) rows.splice(1, 0, '|' + ' --- |'.repeat(el.rows[0].cells.length));
      return out.push(rows.join('\n'));
    }
    const t = inline(el).trim();
    if (t) out.push(t.replace(/^(#{1,6} |>|---)/, '\\$1'));
  };
  [...root.children].forEach(block);
  return out.join('\n\n') + '\n';
}

/* ---------- Деление на главы ---------- */
const NAMED = /^(?:(?:глава|часть|книга|том|арка|экстра|chapter|part|book)\s*(?:№\s*)?(?:\d+|[ivxlcdm]+|[а-яё]+(?:ая|ья|ый|ой|ий))(?=$|[\s.,:—–-])|(?:пролог|эпилог|предисловие|послесловие|введение|заключение|экстра|prologue|epilogue|afterword|foreword|preface)(?=$|[\s.:—–-]))/i;
const chapterNo = t => { const m = /^\s*(?:глава|chapter)?\s*№?\s*(\d+)/i.exec(t || ''); return m ? +m[1] : null; };
const plain = el => (el.textContent || '').replace(/\s+/g, ' ').trim();

/** Название главы: подряд идущие заголовки в начале. */
function titleOf(root) {
  const t = [];
  for (const el of root.children) {
    if (!/^H[1-4]$/.test(el.tagName)) { if (plain(el) || el.tagName === 'HR') break; continue; }
    const c = el.cloneNode(true);
    c.querySelectorAll('sup').forEach(s => s.remove());
    c.querySelectorAll('br').forEach(b => b.replaceWith(' '));
    const s = plain(c);
    if (s) t.push(s);
  }
  return t.map((s, i) => (i < t.length - 1 && !/[.!?…:]$/.test(s) ? s + '.' : s)).join(' ');
}

function splitChapters(html, fallback, whole) {
  const root = newBody(clean(html));
  const count = s => root.querySelectorAll(':scope > ' + s).length;
  if (!count('h1') && !count('h2')) {
    const minor = ['h3', 'h4'].find(count);
    for (const el of [...root.children]) {
      const t = plain(el);
      if (minor ? el.tagName === minor.toUpperCase() : el.tagName === 'P' && t.length <= 90 && NAMED.test(t) && !/[,;]$/.test(t)) {
        const h = root.ownerDocument.createElement('h1');
        h.append(...el.childNodes);
        el.replaceWith(h);
      }
    }
  }
  const h1 = count('h1'), h2 = count('h2');
  const starts = el => el.tagName === 'H1' || (el.tagName === 'H2' && (!h1 || NAMED.test(plain(el)) || (whole && h1 === 1 && h2 > 1)));
  const notes = pullNotes(root);
  const parts = [];
  let cur = null, body = false;
  for (const el of [...root.childNodes]) {
    if (el.nodeType !== 1) continue;
    if (!cur || (starts(el) && (body || el.tagName === 'H1' || (whole && h1 === 1 && cur === parts[0])))) { cur = newBody(''); parts.push(cur); body = false; }
    if (!/^H\d$/.test(el.tagName) && plain(el)) body = true;
    cur.append(el);
  }
  const chapters = [];
  for (const p of parts) {
    for (const end of ['firstElementChild', 'lastElementChild']) while (p[end] && (p[end].tagName === 'HR' || (!plain(p[end]) && !p[end].querySelector('img')))) {
      // черта перед «¹ …» нужна liftSupNotes, но крайняя черта всегда лишняя
      p[end].remove();
    }
    if (!p.children.length) continue;
    pushNotes(p, notes);
    liftSupNotes(p);
    chapters.push({ title: titleOf(p) || (parts.length > 1 && !chapters.length ? 'Начало' : fallback), html: p.innerHTML });
  }
  let bookTitle = '';
  if (whole && h1 === 1 && h2 > 1 && chapters.length > 1) {
    const f = newBody(chapters[0].html);
    if ([...f.children].every(e => /^H\d$/.test(e.tagName))) bookTitle = chapters.shift().title;
  }
  return { chapters, bookTitle };
}

/* ---------- Чтение файлов ---------- */
function decode(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1251').decode(buf); }
}

/** Язык нужен для переносов и для читалки. Узнаём по буквам, а если их мало, верим тому, что записано в книге. */
function langOf(chapters, known = 'ru') {
  let t = '';
  for (const c of chapters) { t += c.html.replace(/<[^>]*>/g, ' '); if (t.length > 60000) break; }
  const n = re => (t.match(re) || []).length;
  const cyr = n(/[а-яё]/gi), lat = n(/[a-z]/gi), han = n(/[\u4e00-\u9fff]/g), kana = n(/[\u3040-\u30ff]/g), hangul = n(/[\uac00-\ud7af]/g);
  const top = Math.max(cyr, lat, han * 3, kana * 3, hangul * 3);
  if (top < 40) return known;
  if (top === cyr) return n(/ў/gi) > cyr * .002 ? 'be' : n(/[әғқңұһ]/gi) > cyr * .01 ? 'kk' : n(/[їєґі]/gi) > cyr * .01 ? 'uk' : /^(bg|sr|mk|ky|tg|mn|tt)$/.test(known) ? known : 'ru';
  if (top === lat) return /^(ru|uk|be|kk|bg|sr|mk|ky|tg|mn|tt|zh|ja|ko)$/.test(known) ? 'en' : known;
  return kana * 10 > han ? 'ja' : top === hangul * 3 ? 'ko' : 'zh';
}

const isPic = f => !/\.djvu?$/i.test(f.name || '') && (/^image\//.test(f.type) || /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)$/i.test(f.name || ''));
/** Возвращает {chapters:[{title,html}], meta:{}} или бросает Error с понятным текстом. */
async function readBookFile(file, whole) {
  const ext = (/\.([^.]+)$/.exec(file.name) || [, ''])[1].toLowerCase();
  const name = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
  if (ext === 'epub') return readEpub(file);
  if (KINDLE.test(ext)) return readMobi(file);
  if (ext === 'pdf') {
    const { html, meta } = await readPdf(file);
    const { chapters } = splitChapters(html, name, false);
    if (!chapters.length) throw new Error('в файле не нашлось текста');
    return { chapters, meta };
  }
  if (['docx', 'doc', 'odt', 'rtf', 'fb2', 'zip', 'html', 'htm'].includes(ext)) {
    const { html, meta } = await readRich(file, ext);
    const { chapters, bookTitle } = splitChapters(html, name.replace(/\.fb2$/i, ''), whole);
    if (!chapters.length) throw new Error('в файле не нашлось текста');
    if (bookTitle && !meta.title) meta.title = bookTitle;
    return { chapters, meta };
  }
  if (isPic(file)) throw new Error('картинку добавляют в открытую книгу: включите правку и бросьте её между абзацами');
  if (ext === 'pages') throw new Error('сохраните его в Pages через «Экспортировать» как Word или EPUB');
  if (!['md', 'markdown', 'txt'].includes(ext)) throw new Error('этот формат не открывается, подойдут .epub, .fb2, .mobi, .azw3, .docx, .pdf, .md, .txt, .odt, .rtf и .html');
  let text = decode(await file.arrayBuffer()).replace(/^\ufeff/, '');
  const meta = {};
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(text.replace(/\r\n?/g, '\n'));
  if (fm && fm[1].split('\n').every(l => /^\s*$|^[\w-]+:|^\s+|^- /.test(l))) {
    for (const l of fm[1].split('\n')) { const m = /^(title|author|translator):\s*["']?(.*?)["']?\s*$/i.exec(l); if (m) meta[m[1].toLowerCase()] = m[2]; }
    text = text.replace(/\r\n?/g, '\n').slice(fm[0].length);
  }
  if (!text.trim()) throw new Error('файл пустой');
  const { chapters, bookTitle } = splitChapters(mdToHtml(text), name, whole);
  if (!chapters.length) throw new Error('в файле не нашлось текста');
  if (bookTitle && !meta.title) meta.title = bookTitle;
  return { chapters, meta };
}

/* ---------- Поиск ---------- */
function makeRegex(q, { matchCase, whole }) {
  let s = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s\u00a0]+/g, '[\\s\\u00a0]+');
  if (whole) s = `(?<![\\p{L}\\p{N}_])${s}(?![\\p{L}\\p{N}_])`;
  return new RegExp(s, 'gu' + (matchCase ? '' : 'i'));
}
/** Совпадения внутри абзацев; одно совпадение может идти через курсив и другие куски. */
function findIn(root, re) {
  const groups = [];
  const tw = root.ownerDocument.createTreeWalker(root, 4);
  let last = null;
  while (tw.nextNode()) {
    const t = tw.currentNode;
    let b = t.parentElement;
    while (b !== root && !isBlock(b)) b = b.parentElement;
    if (b === root && !t.data.trim()) continue;
    if (!last || last.block !== b) groups.push(last = { block: b, text: '', nodes: [] });
    last.nodes.push({ t, at: last.text.length });
    last.text += t.data;
  }
  const hits = [];
  for (const g of groups) {
    re.lastIndex = 0;
    for (const m of g.text.matchAll(re)) {
      if (!m[0]) continue;
      const a = m.index, z = a + m[0].length;
      const segs = g.nodes.filter(n => n.at < z && n.at + n.t.data.length > a)
        .map(n => ({ t: n.t, s: Math.max(0, a - n.at), e: Math.min(n.t.data.length, z - n.at) }));
      hits.push({ segs, text: m[0], before: g.text.slice(Math.max(0, a - 40), a), after: g.text.slice(z, z + 60) });
    }
  }
  return hits;
}
function replaceHits(hits, value) {
  for (const h of [...hits].reverse()) h.segs.forEach((x, i) => { x.t.data = x.t.data.slice(0, x.s) + (i ? '' : value) + x.t.data.slice(x.e); });
}
