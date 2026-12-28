/* Сборка EPUB 3 (с оглавлением EPUB 2 для старых читалок), чтение EPUB и рисование обложки. */
'use strict';

const EPUB_CSS = `body{margin:0;padding:0}
p{margin:0;text-indent:1.4em;text-align:justify}
h1,h2,h3,h4{text-align:center;text-indent:0;margin:2em 0 1.2em;line-height:1.25;page-break-after:avoid;break-after:avoid}
h1{font-size:1.5em}h2{font-size:1.25em}h3,h4{font-size:1.1em}
h1+p,h2+p,h3+p,h4+p,hr+p{text-indent:0}
p.center{text-align:center;text-indent:0}
blockquote{margin:1em 1.4em}
hr{border:0;border-top:1px solid;width:20%;margin:1.5em auto}
img{max-width:100%;height:auto}
figure{margin:1.2em 0;padding:0;text-align:center;page-break-inside:avoid;break-inside:avoid}
figcaption{font-size:.85em;font-style:italic;text-align:center;text-indent:0;margin-top:.4em}
table{border-collapse:collapse;margin:1em 0}td,th{border:1px solid;padding:.3em .5em}
sup{font-size:.75em;line-height:0}
.notes{margin-top:2.5em;border-top:1px solid;padding-top:1em;font-size:.9em}
.notes p{text-indent:0;text-align:left;margin:0 0 .5em}
.titlepage{text-align:center;padding-top:25%}.titlepage p{text-align:center;text-indent:0;margin:0 0 1em}
.cover{text-align:center;margin:0;padding:0}.cover img{max-width:100%;max-height:100%}
`;
const OPS = 'http://www.idpf.org/2007/ops';

/* Обложки: рисовая бумага и рисунок тушью */
const COVERS = [
  { name: 'Рисовая', paper: '#faf3e4', dot: '#efe2c4' },
  { name: 'Розовая', paper: '#f7e9e4', dot: '#e6b0ac' },
  { name: 'Жёлтая с хризантемой', paper: '#faefd6', art: 'chrys.png', dot: '#dba63f' },
  { name: 'Сиреневая', paper: '#ebe8f0', dot: '#b3a4c6' },
  { name: 'Зелёная', paper: '#e9eedd', dot: '#8ea26f' },
  { name: 'Голубая', paper: '#e4ebef', dot: '#7c97a5' },
];
const sceneOf = book => COVERS[(book.color || 0) % COVERS.length];
const pics = new Map();
const pic = f => pics.get(f) || pics.set(f, (async () => { const i = new Image(); i.src = 'img/' + f; await i.decode(); return i; })()).get(f);
/** Ждёт шрифты и картинки, рисует обложку. */
async function drawCover(cv, book, w = 1200) {
  const c = sceneOf(book);
  const [art, seal, rice] = await Promise.all([c.art && pic(c.art), pic('seal-bamboo.png'), pic('rice.jpg'),
    document.fonts.load('500 100px Literata', book.title || 'Б').catch(() => {}), document.fonts.load('400 50px Literata', book.author || 'Б').catch(() => {})]);
  const g = cv.getContext('2d');
  cv.width = w; cv.height = Math.round(w * 1.6);
  g.scale(w / 1200, w / 1200);
  g.imageSmoothingQuality = 'high';
  g.fillStyle = c.paper; g.fillRect(0, 0, 1200, 1920);
  g.globalCompositeOperation = 'multiply';
  g.drawImage(rice, 0, 0, 1200, 1200 * rice.height / rice.width);
  if (art) g.drawImage(art, 40, 1700 - 780 * art.height / art.width, 780, 780 * art.height / art.width);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#25221a';
  const wrap = (t, max) => { const r = []; let l = ''; for (const x of t.split(/\s+/)) { const n = l ? l + ' ' + x : x; if (l && g.measureText(n).width > max) { r.push(l); l = x; } else l = n; } r.push(l); return r; };
  // Название идёт сверху вниз, как на корешке
  let size = 190, lines;
  for (; size > 60; size -= 6) {
    g.font = `500 ${size}px Literata, serif`;
    lines = wrap(book.title || 'Без названия', 1440);
    if (lines.length * size * 1.12 < (size > 120 ? 460 : 620) && lines.every(l => g.measureText(l).width <= 1440)) break;
  }
  g.save();
  g.translate(1200 - 110, 120);
  g.rotate(Math.PI / 2);
  g.textBaseline = 'top';
  lines.forEach((l, i) => g.fillText(l, 0, i * size * 1.12));
  g.restore();
  const sw = seal.width >= seal.height ? 150 : 150 * seal.width / seal.height, sh = sw * seal.height / seal.width;
  g.drawImage(seal, 1200 - 110 - sw, 1920 - 110 - sh, sw, sh);
  if (book.author) {
    g.font = '400 56px Literata, serif';
    const al = wrap(book.author, 780).slice(0, 2);
    g.textBaseline = 'alphabetic';
    g.fillRect(100, 1920 - 116 - al.length * 70, 6, al.length * 70 + 6);
    al.forEach((l, i) => g.fillText(l, 134, 1920 - 130 - (al.length - 1 - i) * 70));
  }
}

const dataToBytes = d => Uint8Array.from(atob(d.slice(d.indexOf(',') + 1)), c => c.charCodeAt(0));
/** Kindle надёжно показывает только JPEG, PNG и GIF, остальное перерисовываем в PNG. */
async function kindleImage(src) {
  if (/^data:image\/(png|jpeg|gif)/i.test(src)) return src;
  const im = new Image();
  im.src = src;
  await im.decode();
  const c = document.createElement('canvas');
  c.width = im.naturalWidth; c.height = im.naturalHeight;
  c.getContext('2d').drawImage(im, 0, 0);
  return c.toDataURL('image/png');
}

async function buildEpub(book, chapters) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const o = zip.folder('OEBPS');
  const lang = book.lang || 'ru';
  const manifest = [], spine = [], toc = [];
  const page = (title, body, attrs = '') => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="${OPS}" lang="${lang}" xml:lang="${lang}"><head><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body${attrs}>${body}</body></html>`;

  let cover = book.cover;
  if (!cover) { const cv = document.createElement('canvas'); await drawCover(cv, book, 1600); cover = cv.toDataURL('image/jpeg', .9); }
  cover = await kindleImage(cover);
  const kind = /^data:image\/(\w+)/.exec(cover)[1].toLowerCase();
  const coverFile = 'images/cover.' + (kind === 'jpeg' ? 'jpg' : kind);
  o.file(coverFile, dataToBytes(cover));
  manifest.push(`<item id="cover-image" href="${coverFile}" media-type="image/${kind}" properties="cover-image"/>`);

  const add = (id, file, xhtml, props = '') => {
    o.file(file, xhtml);
    manifest.push(`<item id="${id}" href="${file}" media-type="application/xhtml+xml"${props}/>`);
    spine.push(`<itemref idref="${id}"/>`);
  };
  add('cover', 'cover.xhtml', page(book.title, `<div class="cover"><img src="${coverFile}" alt="Обложка"/></div>`, ' epub:type="cover"'));
  add('titlepage', 'title.xhtml', page(book.title, `<div class="titlepage">${book.author ? `<p>${esc(book.author)}</p>` : ''}<h1>${esc(book.title)}</h1>${book.translator ? `<p>Перевод: ${esc(book.translator)}</p>` : ''}</div>`, ' epub:type="titlepage"'));

  const images = new Map(), ratios = new Map();
  const ser = new XMLSerializer();
  let no = 0;
  for (const ch of chapters) {
    const root = newBody(clean(ch.html));
    for (const p of root.querySelectorAll('p,h1,h2,h3,h4')) if (!plain(p) && !p.querySelector('img')) p.remove();
    for (const s of root.querySelectorAll('ul,ol,section,blockquote')) if (!plain(s) && !s.querySelector('img')) s.remove();
    for (const t of root.querySelectorAll('table')) if (!t.querySelector('td,th')) t.remove();
    const ids = new Set([...root.querySelectorAll('[id]')].map(e => e.id));
    for (const a of root.querySelectorAll('a')) {
      const h = a.getAttribute('href') || '';
      let bad = !h;
      if (h.startsWith('#')) bad = !ids.has(h.slice(1));
      else if (h) { try { a.setAttribute('href', new URL(h).href); } catch { bad = true; } }
      if (bad) a.replaceWith(...a.childNodes);
    }
    for (const a of root.querySelectorAll('sup a[href^="#"]')) a.setAttributeNS(OPS, 'epub:type', 'noteref');
    const sec = root.querySelector('section.notes');
    if (sec) sec.setAttributeNS(OPS, 'epub:type', 'footnotes');
    for (const im of root.querySelectorAll('img')) {
      const src = im.getAttribute('src');
      if (!images.has(src)) {
        try {
          const d = await kindleImage(src);
          const k = /^data:image\/(\w+)/i.exec(d)[1].toLowerCase();
          const f = `images/img${images.size + 1}.${k === 'jpeg' ? 'jpg' : k}`;
          o.file(f, dataToBytes(d));
          const size = new Image(); size.src = d; await size.decode();
          ratios.set(f, size.naturalWidth / size.naturalHeight);
          manifest.push(`<item id="img${images.size + 1}" href="${f}" media-type="image/${k}"/>`);
          images.set(src, f);
        } catch { images.set(src, null); }
      }
      if (images.get(src)) im.setAttribute('src', images.get(src)); else im.remove();
    }
    // Ширина в долях страницы, а высокую картинку сужаем, чтобы влезла целиком вместе с подписью
    for (const f of root.querySelectorAll('figure')) {
      const im = f.querySelector('img');
      if (!im) { f.remove(); continue; }
      const r = ratios.get(im.getAttribute('src')) || 1;
      im.setAttribute('style', `width:${Math.min({ small: 40, big: 100 }[f.className] || 65, Math.round(r * 120))}%`);
    }
    const body = [...root.childNodes].map(n => ser.serializeToString(n)).join('\n');
    if (!body.trim()) continue;
    const id = 'ch' + String(++no).padStart(3, '0');
    const title = ch.title || 'Глава ' + no;
    add(id, id + '.xhtml', page(title, body, ' epub:type="bodymatter"'));
    toc.push([title, id + '.xhtml']);
  }
  if (!toc.length) throw new Error('В книге пока нет текста');

  o.file('style.css', EPUB_CSS);
  o.file('nav.xhtml', page('Оглавление', `<nav epub:type="toc" id="toc"><h1>Оглавление</h1><ol>${toc.map(([t, h]) => `<li><a href="${h}">${esc(t)}</a></li>`).join('')}</ol></nav>`));
  const urn = 'urn:shimo:' + book.id;
  o.file('toc.ncx', `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${urn}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${esc(book.title)}</text></docTitle><navMap>${toc.map(([t, h], i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(t)}</text></navLabel><content src="${h}"/></navPoint>`).join('')}</navMap></ncx>`);
  o.file('content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${urn}</dc:identifier><dc:title>${esc(book.title)}</dc:title><dc:language>${lang}</dc:language>
${book.author ? `<dc:creator id="author">${esc(book.author)}</dc:creator><meta refines="#author" property="role" scheme="marc:relators">aut</meta>` : ''}
${book.translator ? `<dc:contributor id="translator">${esc(book.translator)}</dc:contributor><meta refines="#translator" property="role" scheme="marc:relators">trl</meta>` : ''}
<meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta><meta name="cover" content="cover-image"/>
</metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>${manifest.join('')}</manifest>
<spine toc="ncx">${spine.join('')}</spine>
</package>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
}

async function readEpub(file) {
  let zip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new Error('файл повреждён или это не EPUB'); }
  const xml = async p => { const f = zip.file(p); if (!f) throw new Error('внутри EPUB не хватает файлов'); return new DOMParser().parseFromString(await f.async('string'), 'application/xml'); };
  const all = (d, n) => [...d.getElementsByTagNameNS('*', n)];
  const opfPath = all(await xml('META-INF/container.xml'), 'rootfile')[0].getAttribute('full-path');
  const opf = await xml(opfPath);
  const join = (from, rel) => decodeURIComponent(new URL(rel, 'http://x/' + from).pathname.slice(1));
  const items = new Map(all(opf, 'item').map(i => [i.getAttribute('id'), { path: join(opfPath, i.getAttribute('href')), type: i.getAttribute('media-type'), props: i.getAttribute('properties') || '' }]));
  const image = async path => {
    const it = [...items.values()].find(i => i.path === path), f = zip.file(path);
    return it && f && /^image\/(png|jpeg|gif|webp)$/.test(it.type) ? `data:${it.type};base64,` + await f.async('base64') : '';
  };
  const text = n => (all(opf, n)[0]?.textContent || '').trim();
  const meta = { title: text('title'), author: all(opf, 'creator').map(c => c.textContent.trim()).join(', '), translator: text('contributor'), lang: text('language').slice(0, 2) };
  const cid = all(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
  const cov = [...items.values()].find(i => /cover-image/.test(i.props)) || items.get(cid);
  if (cov) meta.cover = await image(cov.path);

  const names = new Map();
  const nav = [...items.values()].find(i => /\bnav\b/.test(i.props)), ncx = [...items.values()].find(i => i.type === 'application/x-dtbncx+xml');
  if (nav && zip.file(nav.path)) for (const a of all(await xml(nav.path), 'a')) { const p = join(nav.path, a.getAttribute('href') || ''); if (!names.has(p)) names.set(p, plain(a)); }
  else if (ncx && zip.file(ncx.path)) for (const n of all(await xml(ncx.path), 'navPoint')) { const p = join(ncx.path, all(n, 'content')[0].getAttribute('src')); if (!names.has(p)) names.set(p, plain(all(n, 'text')[0])); }

  const chapters = [];
  for (const r of all(opf, 'itemref')) {
    const it = items.get(r.getAttribute('idref'));
    if (!it || /\bnav\b/.test(it.props) || !zip.file(it.path)) continue;
    const raw = await zip.file(it.path).async('string');
    let doc = new DOMParser().parseFromString(raw, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(raw, 'text/html');
    const body = all(doc, 'body')[0];
    if (!body || /cover|titlepage/.test(body.getAttribute('epub:type') || '')) continue;
    for (const im of all(body, 'img')) im.setAttribute('src', await image(join(it.path, im.getAttribute('src') || '')));
    const root = newBody(clean(body));
    if (!plain(root) && !root.querySelector('img')) continue;
    pushNotes(root, pullNotes(root));
    chapters.push({ title: titleOf(root) || names.get(it.path) || 'Глава ' + (chapters.length + 1), html: root.innerHTML });
  }
  if (!chapters.length) throw new Error('в книге не нашлось текста');
  return { chapters, meta };
}
