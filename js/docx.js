/* Сборка .docx: заголовки обычными стилями Word, сноски настоящие, картинки внутри файла. */
'use strict';

const DOCX_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const DOCX_WIDTH = 9354, DOCX_HEIGHT = 13400; // поле текста на листе A4, в двадцатых долях пункта

const docxStyles = lang => {
  const style = (id, name, { base = 'Normal', p = '', r = '', next = '', extra = '' } = {}) => `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${name}"/>${id === 'Normal' ? '' : `<w:basedOn w:val="${base}"/>`}${next ? `<w:next w:val="${next}"/>` : ''}${extra}<w:qFormat/>${p ? `<w:pPr>${p}</w:pPr>` : ''}${r ? `<w:rPr>${r}</w:rPr>` : ''}</w:style>`;
  const head = (n, size) => style('Heading' + n, 'heading ' + n, { next: 'Normal', p: `<w:keepNext/><w:keepLines/><w:spacing w:before="${n === 1 ? 480 : 280}" w:after="${n === 1 ? 280 : 160}"/><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:outlineLvl w:val="${n - 1}"/>`, r: `<w:b/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>` });
  const none = '<w:ind w:firstLine="0"/>', middle = '<w:ind w:firstLine="0"/><w:jc w:val="center"/>';
  return `${XML_HEAD}<w:styles ${DOCX_NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="SimSun" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="${lang}" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>`
    + style('Normal', 'Normal', { p: '<w:spacing w:line="300" w:lineRule="auto"/><w:ind w:firstLine="567"/><w:jc w:val="both"/>' })
    + head(1, 34) + head(2, 28) + head(3, 26) + head(4, 24)
    + style('Title', 'Title', { p: `<w:spacing w:before="4200" w:after="360"/>${middle}`, r: '<w:b/><w:sz w:val="52"/><w:szCs w:val="52"/>' })
    + style('BookAuthor', 'Book Author', { p: `<w:spacing w:after="120"/>${middle}`, r: '<w:sz w:val="28"/><w:szCs w:val="28"/>' })
    + style('BookTranslator', 'Book Translator', { p: middle })
    + style('Centered', 'Centered', { p: middle })
    + style('Quote', 'Quote', { p: '<w:spacing w:before="120" w:after="120"/><w:ind w:left="567" w:right="567" w:firstLine="0"/>' })
    + style('Caption', 'caption', { p: `<w:spacing w:before="80" w:after="240"/>${middle}`, r: '<w:i/><w:sz w:val="20"/><w:szCs w:val="20"/>' })
    + style('ListParagraph', 'List Paragraph', { p: none })
    + style('TableText', 'Table Text', { p: `<w:spacing w:line="240" w:lineRule="auto"/>${none}<w:jc w:val="left"/>` })
    + style('FootnoteText', 'footnote text', { p: `<w:spacing w:line="240" w:lineRule="auto"/>${none}`, r: '<w:sz w:val="20"/><w:szCs w:val="20"/>' })
    + style('Footer', 'footer', { p: middle, r: '<w:sz w:val="20"/><w:szCs w:val="20"/>' })
    + '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>'
    + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style></w:styles>';
};

async function buildDocx(book, chapters) {
  const zip = new JSZip(), word = zip.folder('word');
  const x = s => esc(String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''));
  const LANGS = { ru: 'ru-RU', uk: 'uk-UA', be: 'be-BY', kk: 'kk-KZ', en: 'en-US', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR' };
  const lang = LANGS[book.lang] || book.lang || 'ru-RU';
  const notesOut = [], nums = [], media = new Map(), kinds = new Set();
  let shapes = 0;
  /** Связи у текста и у сносок свои. */
  const part = () => ({ list: [], ids: new Map(), add(type, target, out) { const k = type + target; if (!this.ids.has(k)) { this.ids.set(k, 'rId' + (this.list.length + 1)); this.list.push(`<Relationship Id="${this.ids.get(k)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${x(target)}"${out ? ' TargetMode="External"' : ''}/>`); } return this.ids.get(k); } });
  const main = part(), foot = part();

  const run = (t, f) => t ? `<w:r>${props(f)}<w:t xml:space="preserve">${x(t)}</w:t></w:r>` : '';
  const props = f => { const p = (f.link ? '<w:rStyle w:val="Hyperlink"/>' : '') + (f.code ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>' : '') + (f.b ? '<w:b/>' : '') + (f.i !== undefined ? (f.i ? '<w:i/>' : '<w:i w:val="0"/>') : '') + (f.s ? '<w:strike/>' : '') + (f.u ? '<w:u w:val="single"/>' : '') + (f.v ? `<w:vertAlign w:val="${f.v}"/>` : ''); return p && `<w:rPr>${p}</w:rPr>`; };

  async function picture(im, rel, share, maxH = .62) {
    const src = im.getAttribute('src') || '';
    if (!media.has(src)) {
      try {
        const d = await kindleImage(src), size = new Image();
        size.src = d; await size.decode();
        const kind = /^data:image\/(\w+)/i.exec(d)[1].toLowerCase(), name = `media/image${media.size + 1}.${kind}`;
        word.file(name, dataToBytes(d)); kinds.add(kind);
        media.set(src, { name, w: size.naturalWidth, h: size.naturalHeight });
      } catch { media.set(src, null); }
    }
    const m = media.get(src);
    if (!m) return '';
    // Без заданного размера берём родной (96 точек на дюйм), но не шире страницы
    let w = Math.min(DOCX_WIDTH, share ? DOCX_WIDTH * share : m.w * 15), h = w * m.h / m.w;
    if (h > DOCX_HEIGHT * maxH) { h = DOCX_HEIGHT * maxH; w = h * m.w / m.h; }
    const size = `cx="${Math.max(1, Math.round(w * 635))}" cy="${Math.max(1, Math.round(h * 635))}"`, n = ++shapes;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${n}" name="Рисунок ${n}" descr="${x(im.getAttribute('alt') || '')}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${m.name.slice(6)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel.add('image', m.name)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  /** Строчное содержимое: текст, картинки, ссылки, номера сносок. */
  async function inline(node, ctx, f = {}) {
    let h = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { h += run(n.data.replace(/\s*\n\s*/g, ' '), f); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (tag === 'BR') h += '<w:r><w:br/></w:r>';
      else if (tag === 'IMG') h += await picture(n, ctx.rel, 0);
      else if (tag === 'SUP' && ctx.notes && n.querySelector('a[href^="#"]')) {
        const li = ctx.notes.get(n.querySelector('a').getAttribute('href').slice(1));
        h += li ? await footnote(li) : await inline(n, ctx, { ...f, v: 'superscript' });
      } else if (tag === 'A') {
        const url = n.getAttribute('href') || '';
        let id = '';
        if (/^(https?:|mailto:)/i.test(url)) { try { id = ctx.rel.add('hyperlink', new URL(url).href, true); } catch { /* битая ссылка: останется текст */ } }
        h += id ? `<w:hyperlink r:id="${id}">${await inline(n, ctx, { ...f, link: true })}</w:hyperlink>` : await inline(n, ctx, f);
      } else {
        const add = { STRONG: { b: true }, EM: { i: true }, U: { u: true }, S: { s: true }, SUP: { v: 'superscript' }, SUB: { v: 'subscript' }, CODE: { code: true } }[tag];
        h += await inline(n, ctx, { ...f, ...add });
      }
    }
    return h;
  }
  const p = (style, content, extra = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>${content}</w:p>`;

  async function footnote(li) {
    const id = notesOut.length + 1, at = notesOut.push('') - 1, box = li.cloneNode(true);
    stripBack(box);
    const mark = '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr>';
    const body = await blocks(box, { rel: foot, style: 'FootnoteText' });
    if (!body.length) body.push(p('FootnoteText', ''));
    if (!/^<w:p>/.test(body[0])) body.unshift(p('FootnoteText', ''));
    body[0] = body[0].replace('</w:pPr>', `</w:pPr>${mark}<w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>`);
    if (!/<\/w:p>$/.test(body.at(-1))) body.push(p('FootnoteText', ''));
    notesOut[at] = `<w:footnote w:id="${id}">${body.join('')}</w:footnote>`;
    return `${mark}<w:footnoteReference w:id="${id}"/></w:r>`;
  }

  /** Список абзацев и таблиц Word. ctx.style задаёт стиль обычного абзаца. */
  async function blocks(root, ctx) {
    const out = [];
    let loose = [];
    const flush = async () => {
      const box = document.createElement('p');
      box.append(...loose.map(n => n.cloneNode(true)));
      loose = [];
      if (plain(box) || box.querySelector('img')) out.push(p(ctx.style, await inline(box, ctx, ctx.f), ctx.extra));
    };
    for (const el of root.childNodes) {
      if (!isBlock(el)) { loose.push(el); continue; }
      await flush();
      const tag = el.tagName;
      if (/^H[1-4]$/.test(tag)) out.push(p('Heading' + tag[1], await inline(el, ctx)));
      else if (tag === 'HR') out.push(p('Centered', run('* * *', {}), '<w:spacing w:before="200" w:after="200"/>'));
      else if (tag === 'BLOCKQUOTE') out.push(...await blocks(el, { ...ctx, style: 'Quote', extra: '' }));
      else if (tag === 'UL' || tag === 'OL') out.push(...await list(el, ctx, 0));
      else if (tag === 'TABLE') out.push(await table(el, ctx));
      else if (tag === 'FIGURE') {
        const im = el.querySelector('img'), cap = el.querySelector('figcaption'), text = cap && plain(cap);
        const pic = im && await picture(im, ctx.rel, { small: .4, big: 1 }[el.className] || .65);
        if (pic) out.push(p('Centered', pic, (text ? '<w:keepNext/>' : '') + `<w:spacing w:before="240"${text ? '' : ' w:after="240"'}/>`));
        if (text) out.push(p('Caption', await inline(cap, ctx)));
      } else if (tag === 'SECTION' || hasBlocks(el)) out.push(...await blocks(el, ctx));
      else {
        const h = await inline(el, ctx, ctx.f), only = !plain(el) && el.querySelector('img');
        if (h) out.push(p(el.classList.contains('center') || only ? 'Centered' : ctx.style, h, ctx.extra));
      }
    }
    await flush();
    return out;
  }
  async function list(el, ctx, level) {
    const out = [], id = nums.push(el.tagName === 'OL');
    for (const li of el.children) {
      const box = li.cloneNode(true), inner = [...box.children].filter(c => /^[UO]L$/.test(c.tagName));
      inner.forEach(c => c.remove());
      const num = `<w:numPr><w:ilvl w:val="${Math.min(level, 8)}"/><w:numId w:val="${id}"/></w:numPr>`;
      const items = await blocks(box, { ...ctx, style: 'ListParagraph', extra: '' });
      items.forEach((t, i) => out.push(i ? t.replace('</w:pPr>', `<w:ind w:left="${567 * (level + 1)}" w:firstLine="0"/></w:pPr>`) : t.replace('</w:pPr>', num + '</w:pPr>')));
      for (const c of inner) out.push(...await list(c, ctx, level + 1));
    }
    return out;
  }
  async function table(el, ctx) {
    // Объединённые по вертикали ячейки в Word нужно повторить в каждой строке
    const rows = [...el.querySelectorAll('tr')].filter(r => r.closest('table') === el), held = [], grid = [];
    for (const r of rows) {
      const line = [];
      let col = 0;
      const hang = () => { while (held[col]?.left) { const g = held[col]; g.left--; line.push({ span: g.span, merge: true }); col += g.span; } };
      for (const c of r.children) {
        hang();
        const span = Math.min(60, +c.getAttribute('colspan') || 1), down = (+c.getAttribute('rowspan') || 1) - 1;
        held[col] = { left: down, span };
        line.push({ span, cell: c, start: down > 0 }); col += span;
      }
      hang();
      grid.push(line);
    }
    const cols = Math.max(1, ...grid.map(l => l.reduce((n, c) => n + c.span, 0))), w = Math.floor(DOCX_WIDTH / cols);
    let h = `<w:tbl><w:tblPr><w:tblW w:w="${w * cols}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(cols)}</w:tblGrid>`;
    for (const line of grid) {
      const short = cols - line.reduce((n, c) => n + c.span, 0);
      for (let i = 0; i < short; i++) line.push({ span: 1 });
      h += '<w:tr>';
      for (const c of line) {
        const body = c.cell ? await blocks(c.cell, { ...ctx, style: 'TableText', extra: '', f: { b: c.cell.tagName === 'TH' } }) : [];
        if (!/<\/w:p>$/.test(body.at(-1) || '')) body.push(p('TableText', ''));
        h += `<w:tc><w:tcPr><w:tcW w:w="${w * c.span}" w:type="dxa"/>${c.span > 1 ? `<w:gridSpan w:val="${c.span}"/>` : ''}${c.merge ? '<w:vMerge/>' : c.start ? '<w:vMerge w:val="restart"/>' : ''}</w:tcPr>${body.join('')}</w:tc>`;
      }
      h += '</w:tr>';
    }
    return h + '</w:tbl>';
  }

  const text = [];
  for (const c of chapters) {
    const root = newBody(clean(c.html)), notes = new Map(), sec = root.querySelector('section.notes');
    for (const a of root.querySelectorAll('sup a[href^="#"]')) { const li = [...root.querySelectorAll('li[id]')].find(l => l.id === a.getAttribute('href').slice(1)); if (li) notes.set(li.id, li); }
    // Пояснения без ссылки в тексте остаются абзацами в конце главы
    const rest = sec ? [...sec.querySelectorAll('li')].filter(l => !notes.has(l.id)) : [];
    sec?.remove();
    const out = await blocks(root, { rel: main, notes, style: '', extra: '' });
    for (const l of rest) { stripBack(l); out.push(...await blocks(l, { rel: main, style: '', extra: '' })); }
    if (!out.length) continue;
    // Каждая глава с новой страницы
    if (/^<w:tbl>/.test(out[0])) out.unshift(p('', ''));
    out[0] = out[0].replace(/<w:pPr>(<w:pStyle[^>]*>)?(<w:keepNext\/>)?/, '$&<w:pageBreakBefore/>');
    if (/<\/w:tbl>$/.test(out.at(-1))) out.push(p('', ''));
    text.push(...out);
  }
  if (!text.length) throw new Error('В книге пока нет текста');

  const front = [p('Title', run(book.title, {}))];
  if (book.author) front.push(p('BookAuthor', run(book.author, {})));
  if (book.translator) front.push(p('BookTranslator', run('Перевод: ' + book.translator, {})));

  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.', REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const rels = list => `${XML_HEAD}<Relationships xmlns="${REL}">${list.join('')}</Relationships>`;
  const foothills = [-1, 0].map(i => `<w:footnote w:type="${i ? 'separator' : 'continuationSeparator'}" w:id="${i}"><w:p><w:pPr><w:spacing w:line="240" w:lineRule="auto"/><w:ind w:firstLine="0"/></w:pPr><w:r><w:${i ? 'separator' : 'continuationSeparator'}/></w:r></w:p></w:footnote>`).join('');
  main.add('styles', 'styles.xml'); main.add('settings', 'settings.xml'); main.add('footnotes', 'footnotes.xml');
  const footer = main.add('footer', 'footer1.xml');
  if (nums.length) main.add('numbering', 'numbering.xml');
  word.file('document.xml', `${XML_HEAD}<w:document ${DOCX_NS}><w:body>${front.join('')}${text.join('')}<w:sectPr><w:footerReference w:type="default" r:id="${footer}"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1418" w:header="709" w:footer="567" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>`);
  word.file('styles.xml', docxStyles(lang));
  word.file('settings.xml', `${XML_HEAD}<w:settings ${DOCX_NS}><w:defaultTabStop w:val="567"/><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat><w:doNotExpandShiftReturn/><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`);
  word.file('footnotes.xml', `${XML_HEAD}<w:footnotes ${DOCX_NS}>${foothills}${notesOut.join('')}</w:footnotes>`);
  word.file('footer1.xml', `${XML_HEAD}<w:ftr ${DOCX_NS}><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>2</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`);
  if (nums.length) {
    const levels = ordered => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? 'decimal' : 'bullet'}"/><w:lvlText w:val="${ordered ? `%${i + 1}.` : '•'}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${567 * (i + 1)}" w:hanging="340"/></w:pPr></w:lvl>`).join('');
    word.file('numbering.xml', `${XML_HEAD}<w:numbering ${DOCX_NS}>${[false, true].map((o, i) => `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="multilevel"/>${levels(o)}</w:abstractNum>`).join('')}${nums.map((o, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${+o}"/>${Array.from({ length: 9 }, (_, l) => `<w:lvlOverride w:ilvl="${l}"><w:startOverride w:val="1"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`);
  }
  word.file('_rels/document.xml.rels', rels(main.list));
  if (foot.list.length) word.file('_rels/footnotes.xml.rels', rels(foot.list));
  const now = new Date().toISOString().slice(0, 19) + 'Z';
  zip.file('docProps/core.xml', `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(book.title)}</dc:title><dc:creator>${x(book.author || '')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
  zip.file('_rels/.rels', rels([`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>`, `<Relationship Id="rId2" Type="${REL}/metadata/core-properties" Target="docProps/core.xml"/>`]));
  zip.file('[Content_Types].xml', `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...kinds].map(k => `<Default Extension="${k}" ContentType="image/${k}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="${type}document.main+xml"/>${[['styles', 'styles'], ['settings', 'settings'], ['footnotes', 'footnotes'], ['footer1', 'footer'], ...(nums.length ? [['numbering', 'numbering']] : [])].map(([f, t]) => `<Override PartName="/word/${f}.xml" ContentType="${type}${t}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  for (const k of Object.keys(zip.files)) if (zip.files[k].dir) delete zip.files[k]; // записи о папках Word не всегда терпит
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE' });
}
