/* Готовые книги: EPUB и форматы Kindle (MOBI, AZW3). Оба читателя отдают части книги и
   оглавление, а joinBook() собирает из них главы и сноски. */
'use strict';

/** Переносит жирный, курсив и выравнивание из таблицы стилей в саму разметку. */
function inlineCss(body, css) {
  const props = new Map();
  const put = (el, st) => {
    const o = props.get(el) || props.set(el, {}).get(el);
    if (st.fontStyle) o.i = /italic|oblique/.test(st.fontStyle);
    if (st.fontWeight) o.b = /bold|[6-9]00/.test(st.fontWeight);
    if (st.textAlign) o.c = st.textAlign === 'center';
  };
  const run = rules => {
    for (const r of rules) {
      if (r.selectorText && (r.style.fontStyle || r.style.fontWeight || r.style.textAlign)) {
        try { if (body.matches(r.selectorText)) put(body, r.style); for (const el of body.querySelectorAll(r.selectorText)) put(el, r.style); } catch { /* незнакомый селектор */ }
      } else if (r.cssRules && !r.selectorText) run(r.cssRules);
    }
  };
  for (const text of css) { const s = new CSSStyleSheet(); try { s.replaceSync(text); run(s.cssRules); } catch { /* битый стиль */ } }
  for (const el of body.querySelectorAll('[style]')) if (el.style) put(el, el.style);

  const doc = body.ownerDocument;
  const walk = (el, up) => {
    const own = props.get(el) || {}, tag = el.tagName.toUpperCase();
    const now = { i: own.i ?? up.i, b: own.b ?? up.b, c: own.c ?? up.c };
    if (/^H[1-6]$/.test(tag)) { if (now.c) el.classList.add('center'); return; }
    // Жирный или курсивный абзац целиком: оборачиваем содержимое
    const block = isBlock(el);
    if (/^(EM|I|CITE|DFN|VAR)$/.test(tag)) now.i = own.i ?? true;
    if (/^(STRONG|B|TH)$/.test(tag)) now.b = own.b ?? true;
    for (const c of [...el.children]) walk(c, now);
    if (block && now.c && !hasBlocks(el)) el.classList.add('center');
    if (/^(EM|I|STRONG|B|TH|A|SUP|SUB|IMG|BR|HR|UL|OL|TABLE|TBODY|TR|BODY)$/.test(tag) || !plain(el) || hasBlocks(el)) return;
    // Унаследованное уже дошло до самого глубокого блока, строчным элементам хватает своего
    for (const [on, was, name] of [[now.i, up.i, 'em'], [now.b, up.b, 'strong']]) {
      if (!on || (!block && was)) continue;
      const w = doc.createElement(name);
      w.append(...el.childNodes);
      el.append(w);
    }
  };
  walk(body, {});
  for (const el of body.querySelectorAll('[style]')) el.removeAttribute('style');
}

const squash = s => s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Собирает книгу. parts: [{body, css}] по порядку чтения;
 * toc: [{title, level, part, el}], el может быть пустым (начало части);
 * links: Map(ссылка → элемент, на который она ведёт).
 */
function joinBook(parts, toc, links) {
  const whole = newBody(''), doc = whole.ownerDocument;
  for (const p of parts) inlineCss(p.body, p.css);

  // Ссылка часто ведёт на пустой якорь перед абзацем: берём сам абзац
  const solid = el => {
    let e = el;
    for (let i = 0; e && i < 8 && /^(A|SPAN)$/i.test(e.tagName) && !plain(e) && !e.closest('p,h1,h2,h3,h4,h5,h6,li,td'); i++) e = e.nextElementSibling;
    return e && (isBlock(e) || /^(A|SPAN)$/i.test(el.tagName)) ? e : el;
  };
  toc = toc.map(t => ({ ...t, el: t.el && solid(t.el) }));

  // Страница оглавления внутри книги не нужна: у читалки оно своё
  const contents = parts.map(p => {
    const as = [...p.body.querySelectorAll('a')].filter(a => links.has(a) && plain(a)), all = plain(p.body).length;
    return as.length > 3 && all < 60000 && as.reduce((n, a) => n + plain(a).length, 0) > all * .7;
  });

  const skip = new Set();
  let n = 0;
  for (const el of new Set([...links.values()].map(solid))) el.id = 'to' + (++n);
  for (const p of parts) for (const a of p.body.querySelectorAll('a')) {
    const to = links.get(a);
    if (to) a.setAttribute('href', '#' + solid(to).id);
    else if (!/^(https?:|mailto:)/i.test(a.getAttribute('href') || '')) a.removeAttribute('href');
  }

  // Метки начала частей и глав
  const cuts = [];
  const cut = (before, data) => { const h = doc.createElement('hr'); h.id = 'cut' + cuts.length; cuts.push(data); before(h); };
  const nested = 'blockquote,ul,ol,table,figure';
  parts.forEach((p, i) => {
    if (contents[i]) return;
    const mine = toc.filter(t => t.part === i);
    for (const t of mine) {
      let e = t.el || p.body.firstElementChild;
      if (!e || !p.body.contains(e)) continue;
      // спускаемся в первый блок с текстом: это, скорее всего, заголовок
      const inside = e === p.body ? null : e.closest('p,h1,h2,h3,h4,h5,h6');
      const blocks = [...p.body.querySelectorAll('p,h1,h2,h3,h4,h5,h6,div')].filter(b => plain(b) && !hasBlocks(b));
      const from = inside || blocks.find(b => e.contains(b) || (e.compareDocumentPosition(b) & 4));
      if (from) {
        skip.add(e); skip.add(from);
        for (const x of from.querySelectorAll('[id],a[name]')) skip.add(x);
        // Заголовок, набранный обычным абзацем, узнаём по оглавлению
        const at = blocks.indexOf(from), want = squash(t.title);
        for (let k = 1, sum = ''; k <= 3 && want && blocks[at + k - 1]; k++) {
          const b = blocks[at + k - 1];
          sum += squash(plain(b));
          if (!want.startsWith(sum)) break;
          if (sum !== want) continue;
          const group = blocks.slice(at, at + k);
          if (group.some(g => /^H[1-4]$/i.test(g.tagName))) break;
          group.forEach((g, j) => { const h = doc.createElement(j ? 'h2' : 'h1'); h.append(...g.childNodes); for (const s of h.querySelectorAll('strong,b')) s.replaceWith(...s.childNodes); if (g.id) h.id = g.id; if (e === g) e = h; g.replaceWith(h); skip.add(h); });
          break;
        }
      }
      let spot = e;
      if (spot === p.body) spot = p.body.firstChild;
      for (let b = spot.nodeType === 1 && spot.closest('p,h1,h2,h3,h4,h5,h6,' + nested); b && p.body.contains(b); b = b.parentElement.closest(nested)) spot = b;
      cut(h => spot.before(h), { ...t });
    }
    cut(h => p.body.prepend(h), { file: true });
    whole.append(...[...p.body.childNodes].map(x => doc.importNode(x, true)));
    // importNode копирует, поэтому пропуски отмечаем по id
  });
  const skipIds = new Set([...skip].map(e => e.id || e.getAttribute('name')).filter(Boolean));
  linkNotes(whole, { has: e => skipIds.has(e.id) });

  const root = newBody(clean(whole));
  const notes = pullNotes(root);
  for (const s of root.querySelectorAll('section.notes')) s.remove();

  // Разрезаем плоский текст по меткам
  const real = cuts.filter(c => !c.file), known = new Set(real.map(c => squash(c.title)));
  const list = [];
  let now = { nodes: [], size: 0 }, fresh = false, parent = null;
  list.push(now);
  const start = title => { if (now.nodes.some(x => plain(x) || x.querySelector('img'))) list.push(now = { nodes: [], size: 0 }); now.title = title; };
  const kids = [...root.children];
  kids.forEach((el, i) => {
    const c = el.tagName === 'HR' && /^cut\d+$/.test(el.id) ? cuts[+el.id.slice(3)] : null;
    if (!c) {
      if (el.tagName !== 'HR' || now.nodes.length) now.nodes.push(el);
      if (plain(el)) { fresh = false; if (!/^H\d$/.test(el.tagName)) now.size += plain(el).length; }
      return;
    }
    if (c.file) {
      fresh = true;
      if (!real.length) return start('');
      let k = i + 1;
      while (kids[k] && (/^cut/.test(kids[k].id) || !plain(kids[k]))) { if (cuts[+kids[k].id.slice(3)]?.title) return; k++; }
      if (kids[k] && /^H[12]$/.test(kids[k].tagName) && (NAMED.test(plain(kids[k])) || !now.title)) start('');
      return;
    }
    // Вложенные пункты оглавления бывают главами части, а бывают разделами внутри главы
    const own = !c.level || fresh || NAMED.test(c.title) || (parent && c.level > parent.level && (parent.group ??= now.size < 200));
    if (!c.level || !parent || c.level <= parent.level) parent = c;
    if (own) start(c.title);
  });

  const chapters = [], used = new Set();
  for (const { nodes, title } of list) {
    const body = newBody('');
    body.append(...nodes);
    while (body.lastElementChild && !body.lastElementChild.querySelector('img') && !plain(body.lastElementChild)) body.lastElementChild.remove();
    while (body.firstElementChild && !body.firstElementChild.querySelector('img') && !plain(body.firstElementChild)) body.firstElementChild.remove();
    if (!body.children.length) continue;
    // От страницы примечаний остался один заголовок: сами примечания уже в главах
    if (notes.size && [...body.children].every(e => /^H\d$/.test(e.tagName)) && /примечани|сноск|комментари|\bnotes\b/i.test(plain(body))) continue;
    for (const a of body.querySelectorAll('sup a[href^="#"]')) used.add(a.getAttribute('href').slice(1));
    pushNotes(body, notes);
    liftSupNotes(body);
    // Ссылки между главами на Kindle не переносим: останется просто текст
    const ids = new Set([...body.querySelectorAll('[id]')].map(e => e.id));
    for (const a of body.querySelectorAll('a')) {
      const h = a.getAttribute('href') || '';
      if (h.startsWith('#') ? !ids.has(h.slice(1)) : !h && !a.id.startsWith('f')) a.replaceWith(...a.childNodes);
    }
    for (const e of body.querySelectorAll('[id^="to"]')) if (![...body.querySelectorAll('a')].some(a => a.getAttribute('href') === '#' + e.id)) e.removeAttribute('id');
    const own = titleOf(body);
    chapters.push({ title: (own.length <= 150 && own) || title || own || (chapters.length ? 'Глава ' + (chapters.length + 1) : 'Начало'), html: clean(body.innerHTML) });
  }
  // Пояснения, на которые не нашлось ссылки в тексте, терять нельзя
  const rest = [...notes].filter(([id]) => !used.has(id)).map(([, li]) => `<p>${plain(li).replace(/[&<>]/g, esc)}</p>`);
  if (rest.length) chapters.push({ title: 'Примечания', html: '<h1>Примечания</h1>' + rest.join('') });
  return chapters;
}

/* ---------- EPUB ---------- */
const htmlDoc = raw => {
  let d = new DOMParser().parseFromString(raw, 'application/xhtml+xml');
  if (d.getElementsByTagName('parsererror').length) d = new DOMParser().parseFromString(raw, 'text/html');
  return d;
};
/** Рисунки внутри <svg> (так часто вставляют обложку) превращает в обычные. */
function unwrapSvg(body) {
  for (const s of deep(body, 'svg')) {
    const src = attrOf(deep(s, 'image')[0], 'href');
    if (!src) continue;
    const im = body.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'img');
    im.setAttribute('src', src);
    s.replaceWith(im);
  }
}

async function readEpub(file) {
  let zip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new Error('файл повреждён или это не EPUB'); }
  const lower = new Map(Object.keys(zip.files).map(k => [k.toLowerCase(), k]));
  const entry = p => zip.file(p) || zip.file(lower.get(p.toLowerCase()) || '\0');
  const str = async p => { const f = entry(p); if (!f) throw new Error('внутри EPUB не хватает файлов'); return decode(await f.async('arraybuffer')); };
  const xml = async p => new DOMParser().parseFromString(await str(p), 'application/xml');
  const opfPath = entry('META-INF/container.xml') ? attrOf(deep(await xml('META-INF/container.xml'), 'rootfile')[0], 'full-path') : Object.keys(zip.files).find(k => /\.opf$/i.test(k));
  if (!opfPath) throw new Error('внутри EPUB не хватает файлов');
  const opf = await xml(opfPath);
  /** Путь внутри архива и якорь. */
  const go = (from, rel) => {
    try {
      const u = new URL(rel, 'http://x/' + from);
      if (u.host !== 'x') return null;
      const un = s => { try { return decodeURIComponent(s); } catch { return s; } };
      return { path: un(u.pathname.slice(1)), id: un(u.hash.slice(1)) };
    } catch { return null; }
  };
  const items = new Map();
  for (const i of deep(opf, 'item')) { const t = go(opfPath, i.getAttribute('href') || ''); if (t) items.set(i.getAttribute('id'), { path: t.path, type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' }); }
  const cache = new Map();
  const image = path => {
    if (!cache.has(path)) cache.set(path, (async () => { const f = entry(path), m = mimeOf(path) || [...items.values()].find(i => i.path === path)?.type; return f && /^image\/(png|jpeg|gif|webp)$/.test(m) ? `data:${m};base64,` + await f.async('base64') : ''; })());
    return cache.get(path);
  };

  const spine = [];
  for (const r of deep(opf, 'itemref')) { const it = items.get(r.getAttribute('idref')); if (it && !/\bnav\b/.test(it.props) && entry(it.path) && !spine.includes(it)) spine.push(it); }
  if (entry('META-INF/encryption.xml')) {
    const locked = new Set(deep(await xml('META-INF/encryption.xml'), 'CipherReference').map(c => go('', c.getAttribute('URI') || '')?.path));
    if (spine.some(s => locked.has(s.path))) throw new Error('книга защищена от копирования (DRM), её открывает только программа магазина');
  }

  const text = name => (deep(opf, name)[0]?.textContent || '').trim();
  const role = c => attrOf(c, 'role') || deep(opf, 'meta').find(m => m.getAttribute('refines') === '#' + c.id && m.getAttribute('property') === 'role')?.textContent.trim();
  const people = deep(opf, 'creator').filter(c => ['aut', '', null, undefined].includes(role(c)));
  const meta = {
    title: text('title'), author: people.map(c => c.textContent.trim()).filter(Boolean).join(', '),
    translator: [...deep(opf, 'contributor'), ...deep(opf, 'creator')].filter(c => role(c) === 'trl').map(c => c.textContent.trim()).join(', '), lang: text('language').slice(0, 2).toLowerCase(),
  };
  const cid = deep(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const guide = deep(opf, 'reference').filter(r => /^cover/i.test(r.getAttribute('type') || '')).map(r => go(opfPath, r.getAttribute('href') || '')?.path);
  const cov = [...items.values()].find(i => /cover-image/.test(i.props)) || items.get(cid);
  if (cov) meta.cover = await image(cov.path);

  const parts = [], refs = [], links = new Map(), cssText = new Map();
  for (const it of spine) {
    const d = htmlDoc(await str(it.path)), body = deep(d, 'body')[0];
    if (!body || /cover|titlepage/.test(attrOf(body, 'type') || '')) continue;
    unwrapSvg(body);
    for (const im of deep(body, 'img')) { const t = go(it.path, im.getAttribute('src') || ''); im.setAttribute('data-from', t?.path || ''); im.setAttribute('src', t ? await image(t.path) : ''); }
    // Страница с одной обложкой: обложка уже есть у книги
    const only = deep(body, 'img');
    if (!plain(body) && (!only.length || (only.length === 1 && (guide.includes(it.path) || (!parts.length && /cover/i.test(it.path)) || only[0].dataset.from === cov?.path)))) { if (only.length && !meta.cover) meta.cover = only[0].getAttribute('src'); continue; }
    const css = deep(d, 'style').map(s => s.textContent);
    for (const l of deep(d, 'link')) {
      const t = /stylesheet/i.test(l.getAttribute('rel') || '') && go(it.path, l.getAttribute('href') || '');
      if (!t || !entry(t.path)) continue;
      if (!cssText.has(t.path)) cssText.set(t.path, await str(t.path));
      css.push(cssText.get(t.path));
    }
    parts.push({ path: it.path, body, css, ids: new Map([...body.querySelectorAll('[id],a[name]')].flatMap(e => [[e.getAttribute('name'), e], [e.id, e]])) });
    refs.push(...[...deep(body, 'a')].map(a => [a, go(it.path, a.getAttribute('href') || '')]));
  }
  if (!parts.length) throw new Error('в книге не нашлось текста');
  const at = new Map(parts.map((p, i) => [p.path, i]));
  for (const [a, t] of refs) if (t && a.getAttribute('href') && at.has(t.path)) { const p = parts[at.get(t.path)], el = t.id ? p.ids.get(t.id) : p.body.firstElementChild; if (el) links.set(a, el); }

  // Оглавление: новое (nav) или старое (ncx)
  const toc = [], seen = new Set();
  const entryOf = (from, href, title, level) => {
    const t = go(from, href || '');
    if (!t || !at.has(t.path) || !title) return;
    const part = at.get(t.path), el = t.id ? parts[part].ids.get(t.id) : null, key = part + '#' + (el ? t.id : '');
    if (!seen.has(key)) { seen.add(key); toc.push({ title, level, part, el }); }
  };
  const nav = [...items.values()].find(i => /\bnav\b/.test(i.props)), ncx = items.get(deep(opf, 'spine')[0]?.getAttribute('toc')) || [...items.values()].find(i => i.type === 'application/x-dtbncx+xml');
  if (nav && entry(nav.path)) {
    const d = htmlDoc(await str(nav.path)), navs = deep(d, 'nav'), main = navs.find(x => /\btoc\b/.test(attrOf(x, 'type') || '')) || navs[0];
    for (const a of deep(main, 'a')) { let level = -1; for (let e = a; e && e !== main; e = e.parentElement) if (/^ol$/i.test(e.localName)) level++; entryOf(nav.path, a.getAttribute('href'), plain(a), Math.max(0, level)); }
  }
  if (!toc.length && ncx && entry(ncx.path)) {
    const walk = (p, level) => { for (const x of kidsOf(p, 'navPoint')) { entryOf(ncx.path, kid(x, 'content')?.getAttribute('src'), plain(kid(x, 'navLabel') || x), level); walk(x, level + 1); } };
    walk(deep(await xml(ncx.path), 'navMap')[0], 0);
  }
  const chapters = joinBook(parts, toc, links);
  if (!chapters.length) throw new Error('в книге не нашлось текста');
  return { chapters, meta, ordered: true };
}

/* ---------- Kindle: MOBI, AZW, AZW3 ---------- */
function bytesToImage(buf) {
  const b = new Uint8Array(buf);
  const m = b[0] === 0xff && b[1] === 0xd8 ? 'jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0x47 && b[1] === 0x49 ? 'gif' : b[8] === 0x57 && b[9] === 0x45 ? 'webp' : '';
  if (!m) return '';
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return `data:image/${m};base64,` + btoa(s);
}
async function readMobi(file) {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 80).arrayBuffer());
  if (/^PK/.test(head)) return readEpub(file);
  if (/^(CONT|\xeaDRMION)/.test(head)) throw new Error('это новый формат Kindle (KFX), он закрытый. Подойдёт .azw3, .mobi или .epub');
  if (head.slice(60, 68) !== 'BOOKMOBI') throw new Error('файл повреждён или это не книга Kindle');
  const rec0 = new DataView(await file.slice(78, 82).arrayBuffer()).getUint32(0);
  if (new DataView(await file.slice(rec0 + 12, rec0 + 14).arrayBuffer()).getUint16(0)) throw new Error('книга защищена от копирования (DRM), её открывает только Kindle');
  const { MOBI } = await import('../vendor/mobi.js');
  const bk = await new MOBI({ unzlib: x => x }).open(file), kf8 = !!bk.mobi.headers.kf8;
  const m = bk.metadata || {};
  const meta = { title: m.title || '', author: [].concat(m.author || []).join(', '), lang: String([].concat(m.language || '')[0] || '').slice(0, 2).toLowerCase() };
  try { const c = await bk.getCover(); if (c) meta.cover = bytesToImage(await c.arrayBuffer()); } catch { /* без обложки */ }

  const parts = [], bySection = new Map(), cache = new Map(), links = new Map();
  const get = (key, f) => { if (!cache.has(key)) cache.set(key, f().catch(() => '')); return cache.get(key); };
  const flow = uri => get(uri, async () => (await bk.loadResourceBlob(uri))[0].text());
  const picture = uri => get(uri, async () => bytesToImage(kf8 ? await (await bk.loadResourceBlob(uri))[0].arrayBuffer() : await bk.mobi.loadResource(+uri - 1)));
  for (const [i, s] of bk.sections.entries()) {
    if (!s.text) continue;
    const raw = await s.text(), d = kf8 ? htmlDoc(raw) : new DOMParser().parseFromString(raw, 'text/html'), body = deep(d, 'body')[0];
    if (!body) continue;
    for (const im of deep(body, 'img')) {
      const src = kf8 ? im.getAttribute('src') || '' : im.getAttribute('recindex') || '';
      if (/^kindle:flow/.test(src)) { const t = new DOMParser().parseFromString(await flow(src), 'text/html').body; unwrapSvg(t); im.setAttribute('src', t.querySelector('img')?.getAttribute('src') || ''); }
    }
    unwrapSvg(body);
    for (const im of deep(body, 'img')) { const src = kf8 ? im.getAttribute('src') : im.getAttribute('recindex'); im.setAttribute('src', src ? await picture(src) : ''); }
    const pics = deep(body, 'img');
    if (!plain(body) && (!pics.length || (pics.length === 1 && pics[0].getAttribute('src') === meta.cover))) continue;
    const css = deep(d, 'style').map(x => x.textContent);
    for (const l of deep(d, 'link')) if (/^kindle:flow/.test(l.getAttribute('href') || '')) css.push(await flow(l.getAttribute('href')));
    bySection.set(i, parts.length);
    parts.push({ body, css, doc: d });
  }
  const find = async href => {
    try {
      const r = await bk.resolveHref(href), part = r && bySection.get(r.index);
      return part === undefined ? null : { part, el: r.anchor(parts[part].doc) };
    } catch { return null; }
  };
  for (const p of parts) for (const a of deep(p.body, 'a')) {
    const h = kf8 ? a.getAttribute('href') : a.hasAttribute('filepos') && 'filepos:' + a.getAttribute('filepos');
    if (!h || !/^(kindle:pos|filepos)/.test(h)) continue;
    const t = await find(h), el = t && (t.el || parts[t.part].body.firstElementChild);
    if (el) links.set(a, el);
  }
  const toc = [];
  const walk = async (list, level) => { for (const x of list || []) { const t = await find(x.href); if (t && x.label?.trim()) toc.push({ title: x.label.replace(/\s+/g, ' ').trim(), level, ...t }); await walk(x.subitems, level + 1); } };
  await walk(bk.toc, 0);
  const chapters = joinBook(parts, toc, links);
  if (!chapters.length) throw new Error('в книге не нашлось текста');
  return { chapters, meta, ordered: true };
}
