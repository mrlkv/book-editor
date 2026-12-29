'use strict';
const $ = id => document.getElementById(id);
const page = $('page'), scroller = $('scroll');
const icon = n => `<svg><use href="#i-${n}"/></svg>`;

/* ---------- Хранилище: всё лежит в IndexedDB этого браузера ---------- */
const db = (() => {
  let p;
  const open = () => p || (p = new Promise((ok, no) => {
    const r = indexedDB.open('shimo', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('chapters', { keyPath: 'id' }).createIndex('book', 'book'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
  const tx = async (mode, fn) => {
    const d = await open();
    return new Promise((ok, no) => {
      const t = d.transaction(['books', 'chapters'], mode);
      const r = fn(t.objectStore('books'), t.objectStore('chapters'));
      t.oncomplete = () => ok(r && r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  };
  return {
    books: () => tx('readonly', b => b.getAll()),
    book: id => tx('readonly', b => b.get(id)),
    chapters: id => tx('readonly', (b, c) => c.index('book').getAll(id)),
    save: (book, chapters = [], gone = []) => tx('readwrite', (b, c) => { if (book) b.put(book); chapters.forEach(x => c.put(x)); gone.forEach(x => c.delete(x)); }),
    drop: (id, ids) => tx('readwrite', (b, c) => { b.delete(id); ids.forEach(x => c.delete(x)); }),
  };
})();

/* ---------- Настройки вида ---------- */
const PAPERS = { rice: ['рисовая', '#fbf6ea'], warm: ['тёплая', '#f8ebcd'], rose: ['роза', '#f1dcd8'], bamboo: ['бамбук', '#dde3d0'], sky: ['небо', '#dbe4ec'], night: ['графит', '#313234'] };
/* Каждая тушь: на светлой бумаге и на ночной */
const INKS = { tush: ['тушь', '#2b2a26', '#e9e2d0'], indigo: ['индиго', '#34456f', '#b4c4ec'], plum: ['слива', '#6f3f5c', '#e2b6cf'], red: ['киноварь', '#963430', '#f0a79d'], tea: ['чай', '#6b4630', '#dfc0a4'], olive: ['олива', '#5b5a2e', '#d3d19b'], bamboo: ['бамбук', '#3f5f4c', '#aed0b8'], rain: ['дождь', '#44606f', '#aecbd8'] };
const look = Object.assign({ font: 'Literata', size: 20, line: 1.6, width: 34, just: true, spell: false, view: 'spread', edit: !matchMedia('(pointer:coarse)').matches, paper: matchMedia('(prefers-color-scheme:dark)').matches ? 'night' : 'rice', ink: 'tush' }, (() => { try { return JSON.parse(localStorage.getItem('shimo') || '{}'); } catch { return {}; } })());
if (!PAPERS[look.paper]) look.paper = 'rice';
if (!INKS[look.ink]) look.ink = 'tush';
/** Ночная бумага бывает только в открытой книге, полка всегда светлая. */
const setTheme = () => { document.documentElement.dataset.theme = book && look.paper === 'night' ? 'night' : 'day'; };
function applyLook(save) {
  const night = look.paper === 'night', s = document.documentElement.style;
  setTheme();
  s.setProperty('--page', PAPERS[look.paper][1]); s.setProperty('--pen', INKS[look.ink][night ? 2 : 1]);
  s.setProperty('--ff', `'${look.font}'`); s.setProperty('--fs', look.size + 'px'); s.setProperty('--lh', look.line);
  s.setProperty('--w', look.width * look.size + 'px'); s.setProperty('--al', look.just ? 'justify' : 'left'); s.setProperty('--hy', look.hyph ?? look.just ? 'auto' : 'manual');
  page.spellcheck = look.spell;
  $('l-size').value = look.size; $('l-line').value = look.line; $('l-hyph').checked = look.hyph ?? look.just; $('l-just').checked = look.just; $('l-spell').checked = look.spell;
  const dots = (box, set, key, col) => box.replaceChildren(...Object.entries(set).map(([k, v]) => { const b = document.createElement('button'); b.title = b.ariaLabel = v[0]; b.style.background = v[col]; b.setAttribute('aria-pressed', look[key] === k); b.onclick = () => { relook({ [key]: k }); box.querySelector('[aria-pressed=true]').focus(); }; return b; }));
  dots($('papers'), PAPERS, 'paper', 1);
  dots($('inks'), INKS, 'ink', night ? 2 : 1);
  document.querySelectorAll('[data-font]').forEach(b => b.setAttribute('aria-pressed', b.dataset.font === look.font));
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === look.view));
  if (save) try { localStorage.setItem('shimo', JSON.stringify(look)); } catch { /* настройки не сохранятся, книга не пострадает */ }
}
const relook = change => { const at = topBlock(); Object.assign(look, change); applyLook(true); if (book) { layout(); toBlock(at); } };
document.querySelectorAll('[data-font]').forEach(b => b.onclick = () => relook({ font: b.dataset.font }));
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => relook({ view: b.dataset.view }));
$('l-size').oninput = e => relook({ size: +e.target.value });
$('l-line').oninput = e => relook({ line: +e.target.value });
$('l-width').oninput = e => relook(paged() ? { leaf: +e.target.value } : { width: +e.target.value });
$('l-hyph').onchange = e => relook({ hyph: e.target.checked });
$('l-just').onchange = e => relook({ just: e.target.checked });
$('l-spell').onchange = e => relook({ spell: e.target.checked });

/* ---------- Сообщения, меню, вопросы ---------- */
let toastT;
function toast(text, action, fn) {
  const t = $('toast');
  t.hidden = false;
  t.firstChild.textContent = text;
  t.lastChild.hidden = !action;
  t.lastChild.textContent = action || '';
  t.lastChild.onclick = () => { t.hidden = true; fn(); };
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, action ? 9000 : Math.max(4000, text.length * 70));
}
function ask(title, text, buttons) {
  const d = $('d-ask');
  d.children[0].textContent = title;
  d.children[1].textContent = text;
  return new Promise(ok => {
    let answer = null;
    d.children[2].replaceChildren(...buttons.map(([label, value, main]) => { const b = document.createElement('button'); b.className = 'btn' + (main ? ' main' : ''); b.textContent = label; b.onclick = () => { answer = value; d.close(); }; return b; }));
    d.onclose = () => ok(answer);
    d.showModal();
  });
}
function menu(anchor, items) {
  const m = $('menu');
  m.replaceChildren(...items.map(([label, fn, off]) => { const b = document.createElement('button'); b.role = 'menuitem'; b.textContent = label; b.disabled = !!off; b.onclick = () => { m.hidden = true; fn(); }; return b; }));
  m.hidden = false;
  const r = anchor.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8)) + 'px';
  m.querySelector('button:not(:disabled)')?.focus();
}
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('#menu')) $('menu').hidden = true;
  if (!e.target.closest('#look,#b-look')) $('look').hidden = true;
  if (!e.target.closest('#note')) $('note').hidden = true;
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { for (const x of ['menu', 'look', 'note']) $(x).hidden = true; hideTools(); if (!$('toc').hidden) toggleToc(false); if (!$('find').hidden) closeFind(); }
  if (!book || document.querySelector('dialog[open]')) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.code === 'KeyF') { e.preventDefault(); openFind(); }
  if (mod && e.code === 'KeyS') { e.preventDefault(); flush().then(ok => ok && toast('Правки уже сохранены в этом браузере')); }
  if (!mod && !e.target.closest('input,select,dialog')) {
    const typing = editing && page.contains(document.activeElement);
    if (e.key === 'Escape' && typing) { document.activeElement.blur(); getSelection().removeAllRanges(); }
    const d = e.key === 'PageDown' || (!typing && (e.key === 'ArrowRight' || (e.key === ' ' && !e.shiftKey && !e.target.closest('button')))) ? 1 : e.key === 'PageUp' || (!typing && (e.key === 'ArrowLeft' || (e.key === ' ' && e.shiftKey))) ? -1 : 0;
    if (d && (paged() || /Arrow/.test(e.key))) { e.preventDefault(); if (paged()) flipPage(d); else go(d); }
  }
});

/* ---------- Полка ---------- */
let books = [];
async function showLibrary() {
  try { books = await db.books(); } catch { books = []; toast('Браузер не даёт хранить книги. Откройте страницу не в приватном окне.'); }
  books.sort((a, b) => b.updated - a.updated);
  $('hello').hidden = books.length > 0;
  $('shelf').hidden = !books.length;
  showCopyAge();
  const add = document.createElement('div');
  add.className = 'book add';
  add.innerHTML = `<button>${icon('plus')}Новая книга</button>`;
  add.firstChild.onclick = () => $('file').click();
  $('books').replaceChildren(...books.map(b => {
    const el = document.createElement('div');
    el.className = 'book';
    el.innerHTML = `<button><b></b><span></span></button><button class="ico" aria-label="Действия с книгой">${icon('more')}</button>`;
    el.firstChild.prepend(coverEl(b));
    el.querySelector('b').textContent = b.title;
    const part = (Math.max(0, b.order.indexOf(b.pos?.id)) + (b.pos?.part || 0)) / b.order.length;
    el.querySelector('span').textContent = part ? `прочитано ${Math.max(1, Math.round(part * 100))}%` : count(b.order.length, 'глава', 'главы', 'глав');
    el.firstChild.onclick = () => openBook(b.id);
    el.lastChild.onclick = e => menu(e.currentTarget, [
      ['Название и обложка', async () => { await openBook(b.id); if (book) bookDialog(false); }],
      ['Удалить книгу', () => removeBook(b)],
    ]);
    return el;
  }), add);
  document.title = 'Shímò';
}
function coverEl(b) {
  if (b.cover) { const i = new Image(); i.className = 'cover'; i.alt = ''; i.src = b.cover; return i; }
  const c = document.createElement('canvas');
  c.className = 'cover';
  drawCover(c, b, 480).catch(() => {});
  return c;
}
const count = (n, one, few, many) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many);
async function removeBook(b) {
  if (!await ask('Удалить книгу?', `«${b.title}» и все правки в ней исчезнут из этого браузера. Если она ещё нужна, сначала скачайте EPUB.`, [['Оставить', false], ['Удалить', true, true]])) return;
  const ch = await db.chapters(b.id);
  await db.drop(b.id, ch.map(c => c.id));
  await showLibrary();
  toast('Книга удалена', 'Вернуть', async () => { await db.save(b, ch); showLibrary(); });
}

/* ---------- Копия полки: один файл со всеми книгами ---------- */
const DAY = 864e5;
const copiedAt = () => { try { return +localStorage.getItem('shimo-copy') || 0; } catch { return 0; } };
function showCopyAge() {
  const at = copiedAt(), days = Math.floor((Date.now() - at) / DAY);
  $('b-copy').hidden = !books.length;
  $('lib-sub').textContent = !books.length ? 'собирать тушь' : !at ? 'книги хранятся только в этом браузере' : 'последняя копия ' + (days < 1 ? 'сегодня' : count(days, 'день', 'дня', 'дней') + ' назад');
}
/** Напоминает раз за посещение, если неделю есть правки, которых нет в копии. */
function remindCopy() {
  const at = copiedAt(), fresh = books.filter(b => b.updated > at);
  if (fresh.length && Date.now() - Math.max(at, Math.min(...books.map(b => b.created))) > 7 * DAY) toast(at ? 'В книгах есть правки, которых нет в копии' : 'У книг ещё нет запасной копии', 'Сохранить', saveCopy);
}
async function saveCopy() {
  try {
    const all = [];
    for (const b of await db.books()) all.push({ book: b, chapters: await db.chapters(b.id) });
    const now = Date.now(), d = new Date(now), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    download(new Blob([JSON.stringify({ shimo: 1, saved: now, books: all })], { type: 'application/json' }), 'json', 'Shimo, полка ' + day);
    try { localStorage.setItem('shimo-copy', now); } catch { /* напомним ещё раз */ }
    showCopyAge();
    toast('Копия скачана. Чтобы вернуть книги, бросьте этот файл на полку');
  } catch (e) { console.error(e); toast('Копия не сохранилась: ' + e.message); }
}
$('b-copy').onclick = saveCopy;
/** Возвращает книги из копии. Книги, которые уже есть на полке, не перезаписывает. */
async function restoreCopy(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { data = null; }
  if (data?.shimo !== 1 || !Array.isArray(data.books)) return ask('Файл не открылся', 'Это не копия полки Shímò.', [['Понятно', true, true]]);
  const have = new Map((await db.books()).map(b => [b.id, b]));
  const str = (v, d = '') => typeof v === 'string' ? v : d;
  let added = 0, same = 0;
  try {
    for (const { book: b, chapters: list } of data.books) {
      const mine = have.get(b.id);
      if (mine && mine.updated === b.updated) { same++; continue; }
      const id = mine ? uid() : str(b.id, uid()), ids = new Map();
      const chs = b.order.map(x => list.find(c => c.id === x)).filter(Boolean).map(c => { const n = mine ? uid() : str(c.id, uid()); ids.set(c.id, n); return { id: n, book: id, title: str(c.title, 'Глава'), html: clean(str(c.html)) }; });
      if (!chs.length) continue;
      await db.save({
        id, title: str(b.title, 'Книга') + (mine ? ' (из копии)' : ''), author: str(b.author), translator: str(b.translator), lang: str(b.lang, 'ru'),
        cover: /^data:image\/(png|jpeg|gif|webp);base64,/i.test(str(b.cover)) ? b.cover : '', color: COVERS[b.color] ? b.color : 0,
        order: chs.map(c => c.id), created: +b.created || Date.now(), updated: +b.updated || Date.now(),
        pos: b.pos && ids.has(b.pos.id) ? { id: ids.get(b.pos.id), block: +b.pos.block || 0, title: str(b.pos.title), part: +b.pos.part || 0 } : null,
      }, chs);
      added++;
    }
  } catch (e) { console.error(e); toast('Вернулись не все книги: ' + e.message); return showLibrary(); }
  await showLibrary();
  toast(added ? `Из копии вернулось: ${count(added, 'книга', 'книги', 'книг')}` : same ? 'Все книги из копии уже на полке' : 'В копии нет книг');
}

/* ---------- Добавление файлов ---------- */
const collator = new Intl.Collator('ru', { numeric: true });
async function takeFiles(list) {
  const files = [...list].filter(f => !/^[.~]/.test(f.name)).sort((a, b) => collator.compare(a.name, b.name));
  if (!files.length) return;
  const copy = files.find(f => /\.json$/i.test(f.name));
  if (copy) return book ? toast('Копию полки бросайте на полку, а не в открытую книгу') : restoreCopy(copy);
  const parts = [], bad = [];
  const slow = setTimeout(() => toast('Открываю…'), 700);
  for (const f of files) {
    try { parts.push(await readBookFile(f, files.length === 1 && !book)); } catch (e) { bad.push(`${f.name}: ${e.message}`); }
  }
  clearTimeout(slow);
  $('toast').hidden = true;
  if (bad.length) await ask(bad.length === 1 ? 'Файл не открылся' : 'Некоторые файлы не открылись', bad.join('; ') + '.', [['Понятно', true, true]]);
  if (!parts.length) return;
  const found = parts.flatMap(p => p.chapters);
  if (book) return addChapters(found);
  const meta = Object.assign({}, ...parts.map(p => p.meta).reverse());
  const id = uid();
  const only = files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '').replace(/_/g, ' ') : '';
  const title = meta.title || (only && !/^(glav|глав|chapter|ch\b)/i.test(only) ? only : 'Новая книга');
  // В готовой книге порядок уже верный, а номера могут начинаться заново в каждой части
  const chapters = (parts.some(p => p.ordered) ? found : byNumber(found)).map(c => ({ id: uid(), book: id, title: c.title, html: c.html }));
  const b = { id, title, author: meta.author || '', translator: meta.translator || '', lang: /^[a-z]{2}$/.test(meta.lang || '') ? meta.lang : 'ru', cover: meta.cover || '', color: books.length % COVERS.length, order: chapters.map(c => c.id), created: Date.now(), updated: Date.now(), pos: null };
  try { await db.save(b, chapters); } catch (e) { return toast('Не получилось сохранить книгу: в браузере мало места или хранение запрещено.'); }
  navigator.storage?.persist?.();
  await openBook(id);
  if (title === 'Новая книга') toast(`Собрано: ${count(chapters.length, 'глава', 'главы', 'глав')}. Дайте книге название`, 'Назвать', () => bookDialog(false));
}
/** Если у всех глав есть номера, ставит их по порядку. */
const byNumber = list => list.every(c => chapterNo(c.title) !== null) ? [...list].sort((a, b) => chapterNo(a.title) - chapterNo(b.title)) : list;

async function addChapters(found) {
  await flush();
  const old = new Map(book.order.map(id => [chapters.get(id).title.toLowerCase(), id]));
  const same = found.filter(c => old.has(c.title.toLowerCase()));
  let mode = 'copy';
  if (same.length) {
    mode = await ask('Такие главы уже есть', `В книге уже есть ${same.length === 1 ? `«${same[0].title}»` : count(same.length, 'глава', 'главы', 'глав') + ' с такими же названиями'}. Если заменить, ваши правки в них пропадут.`, [['Отмена', null], ['Заменить', 'replace'], ['Оставить мои', 'skip', true]]);
    if (!mode) return;
  }
  const snap = snapshot();
  const changed = [];
  let first = null, added = 0;
  for (const c of found) {
    const had = mode !== 'copy' && old.get(c.title.toLowerCase());
    if (had) {
      if (mode === 'replace') { const x = { ...chapters.get(had), html: c.html }; chapters.set(had, x); changed.push(x); }
      continue;
    }
    const x = { id: uid(), book: book.id, title: c.title, html: c.html };
    chapters.set(x.id, x); changed.push(x); added++;
    const n = chapterNo(x.title);
    let at = n === null ? -1 : book.order.findIndex(id => (chapterNo(chapters.get(id).title) ?? -1) > n);
    book.order.splice(at < 0 ? book.order.length : at, 0, x.id);
    first = first || x.id;
  }
  if (!changed.length) return toast('Новых глав в файлах не было');
  await store(changed);
  if (first) await openChapter(first); else await openChapter(cur, topBlock());
  toast(added ? `Добавлено: ${count(added, 'глава', 'главы', 'глав')}` : `Обновлено: ${count(changed.length, 'глава', 'главы', 'глав')}`, 'Отменить', () => restore(snap));
}
$('file').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await takeFiles(f); };
$('pick').onclick = $('add-files').onclick = () => $('file').click();

let dragDepth = 0;
const isFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', e => { if (isFiles(e)) { dragDepth++; $('drop').hidden = false; } });
addEventListener('dragleave', e => { if (isFiles(e) && --dragDepth <= 0) { dragDepth = 0; $('drop').hidden = $('pic-line').hidden = true; } });
addEventListener('dragover', e => { if (isFiles(e)) { e.preventDefault(); showDropLine(e); } });
addEventListener('drop', async e => {
  if (!isFiles(e)) return;
  e.preventDefault();
  dragDepth = 0; $('drop').hidden = $('pic-line').hidden = true;
  if (document.querySelector('dialog[open]')) return;
  const pics = [...e.dataTransfer.files];
  if (book && pics.length && pics.every(isPic)) return addPics(pics, dropPlace(e.clientX, e.clientY)?.after);
  const entries = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  const plainFiles = [...e.dataTransfer.files];
  if (!entries.some(x => x.isDirectory)) return takeFiles(plainFiles);
  const out = [];
  const walk = async en => {
    if (en.isFile) { const f = await new Promise((ok, no) => en.file(ok, no)); if (FORMATS.test(f.name)) out.push(f); return; }
    const rd = en.createReader();
    for (;;) { const b = await new Promise((ok, no) => rd.readEntries(ok, no)); if (!b.length) break; for (const x of b) await walk(x); }
  };
  for (const en of entries) await walk(en);
  takeFiles(out);
});
document.addEventListener('paste', e => { if (e.clipboardData?.files.length && !e.target.closest('#page,input')) { e.preventDefault(); const f = [...e.clipboardData.files]; if (book && f.every(isPic)) addPics(f, null); else takeFiles(f); } });

$('demo').onclick = () => takeFiles([new File([`# Глава 1. Как это работает

Это маленькая книга-пример. Щёлкните в любое место и начните печатать: страница одновременно и читалка, и редактор.

— А если я что-нибудь случайно сотру?

— Нажмите Ctrl+Z, как обычно. Правки сохраняются сами, отдельной кнопки для этого нет.

Выделите слово, и рядом появится небольшая панель: там жирный шрифт, *курсив*, заголовок, цитата, сноска¹ и картинка. Карандаш наверху выключает правку, чтобы ничего не задеть во время чтения.

Страницы листаются стрелками, колёсиком мыши или щелчком сбоку от книги. Кнопки гаснут сами, пока вы читаете, и возвращаются, когда вы двигаете мышь.

---

Кнопка «Аа» меняет бумагу, цвет туши, шрифт и размер букв. Для вечера есть ночная бумага.

---

¹ Нажмите на номер, и пояснение откроется прямо здесь. На Kindle сноски работают так же.

# Глава 2. Из файлов в книгу

Бросьте на страницу сразу несколько файлов. Главы встанут по номерам, даже если файлы лежали вперемешку. Новые главы можно добавлять и потом, когда готов следующий кусок перевода.

Лупа ищет по всей книге. Удобно, если имя героя нужно исправить сразу везде.

Когда всё готово, нажмите стрелку вниз в углу, проверьте название и обложку и отправьте файл на Kindle.
`], 'primer.md')]).then(() => { if (book) { book.title = 'Книга-пример'; store([]); fillBar(); $('toast').hidden = true; } });

/* ---------- Книга ---------- */
let book = null, chapters = new Map(), cur = null, editing = true, dirty = false, saveT = 0, unlock = null, readOnly = false;

async function openBook(id) {
  const b = await db.book(id);
  if (!b) return showLibrary();
  const list = await db.chapters(id);
  b.lang = langOf(list, b.lang);
  readOnly = false;
  if (navigator.locks) {
    await new Promise(ok => navigator.locks.request('shimo-' + id, { ifAvailable: true }, l => {
      if (!l) { readOnly = true; ok(); return; }
      return new Promise(free => { unlock = free; ok(); });
    }).catch(ok));
  }
  book = b;
  chapters = new Map(list.map(c => [c.id, c]));
  book.order = book.order.filter(x => chapters.has(x));
  if (!book.order.length) { const c = { id: uid(), book: id, title: 'Новая глава', html: '<h1>Новая глава</h1><p><br></p>' }; chapters.set(c.id, c); book.order.push(c.id); }
  setTheme();
  $('library').hidden = true;
  $('reader').hidden = false;
  setEditing(!readOnly && look.edit !== false, false);
  fillBar();
  toggleToc(false);
  wake();
  await openChapter(chapters.has(book.pos?.id) ? book.pos.id : book.order[0], book.pos?.block || 0);
  status(readOnly ? 'Открыта в другой вкладке, здесь только чтение' : '', readOnly);
}
async function closeBook() {
  if (!await flush()) return;
  toggleToc(false);
  if (!readOnly) { mark(); await db.save(book).catch(() => {}); }
  if (unlock) { unlock(); unlock = null; }
  book = null; cur = null;
  closeFind();
  page.replaceChildren();
  $('reader').hidden = true;
  $('library').hidden = false;
  setTheme();
  hideTools();
  showLibrary();
}
$('b-back').onclick = closeBook;
function fillBar() { $('b-title').textContent = $('h-book').textContent = document.title = book.title; $('toc-author').textContent = book.author || 'Название и обложка'; $('toc-cover').replaceChildren(coverEl(book)); }
$('toc-book').onclick = () => { toggleToc(false); bookDialog(false); };

function setEditing(on, save = true) {
  if (on && readOnly) { toast('Книга открыта в другой вкладке. Правьте там или закройте ту вкладку и откройте книгу заново.'); on = false; }
  editing = on;
  page.contentEditable = on;
  dressPics();
  $('b-edit').setAttribute('aria-pressed', on);
  $('b-edit').title = on ? 'Правка включена. Нажмите, чтобы только читать' : 'Только чтение. Нажмите, чтобы править';
  hideTools();
  if (save) { look.edit = on; applyLook(true); toast(on ? 'Правка включена: щёлкните в текст' : 'Только чтение: в тексте ничего не заденете'); }
}
$('b-edit').onclick = () => setEditing(!editing);

async function openChapter(id, block = 0) {
  if (page.contains(document.activeElement)) document.activeElement.blur();
  if (!await flush()) return;
  cur = id;
  page.innerHTML = clean(chapters.get(id).html);
  page.lang = book.lang || 'ru';
  dressPics();
  await Promise.all([...page.querySelectorAll('img')].map(i => i.decode().catch(() => {}))); // без размеров картинок страницы посчитаются неверно
  hideTools(); $('note').hidden = true;
  const i = book.order.indexOf(id);
  $('prev').disabled = i === 0;
  $('next').textContent = i < book.order.length - 1 ? 'Дальше: ' + chapters.get(book.order[i + 1]).title : 'Сохранить EPUB';
  $('h-ch').textContent = chapters.get(id).title;
  drawToc();
  layout();
  if (block === Infinity) showPage(pages - 1); else toBlock(block);
  progress();
  if (!$('find').hidden) paintHits();
}
const go = d => { const i = book.order.indexOf(cur) + d; if (i >= 0 && i < book.order.length) openChapter(book.order[i]); };
$('prev').onclick = () => go(-1);
$('next').onclick = () => cur === book.order[book.order.length - 1] ? bookDialog(true) : go(1);

const blocks = () => [...page.children].flatMap(b => b.matches('section') ? [...b.querySelectorAll('li')] : [b]);
const boxOf = x => (x.getClientRects ? x.getClientRects()[0] : null) || x.getBoundingClientRect();
function topBlock() {
  const v = scroller.getBoundingClientRect();
  return Math.max(0, blocks().findIndex(b => { const r = b.getBoundingClientRect(); return paged() ? r.right > v.left + 2 : r.bottom > v.top + 8; }));
}
function toBlock(i) {
  const b = blocks()[i];
  if (paged()) return showPage(i && b ? pageAt(b) : 0);
  if (!i || !b) scroller.scrollTop = 0; else scroller.scrollTop += b.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8;
}
/** Показывает место в тексте, где бы оно ни было. */
function reveal(x) {
  if (paged()) return showPage(pageAt(x));
  const v = scroller.getBoundingClientRect();
  scroller.scrollTop += boxOf(x).top - v.top - v.height * (innerWidth <= 900 ? .15 : .35);
}

/* Страницы: текст течёт колонками вбок, окно показывает одну или две */
let pages = 1, pg = 0, step = 1, cols = 1;
const paged = () => look.view !== 'scroll';
const pageAt = x => Math.floor((boxOf(x).left - scroller.getBoundingClientRect().left + scroller.scrollLeft + 2) / step);
function layout() {
  const r = $('reader'), b = $('book'), small = innerWidth <= 760;
  r.classList.toggle('paged', paged()); r.classList.toggle('scrolling', !paged());
  b.removeAttribute('style');
  if (!paged()) { r.classList.remove('spread', 'single'); scroller.scrollLeft = 0; Object.assign($('l-width'), { min: 24, max: 50, value: look.width }); return; }
  const room = innerWidth - (small ? 0 : 112), h = $('desk').clientHeight;
  cols = look.view === 'spread' && room >= 860 && innerWidth > h * 1.05 ? 2 : 1;
  // Ширина столбца: по умолчанию как у книжной страницы, ползунком можно растянуть до краёв окна
  const most = room / cols - (small ? 48 : 64), auto = small ? most : Math.min(room / cols, Math.max(h * .78, 420), 640) * .77;
  const text = Math.min(most, look.leaf ? Math.max(260, look.leaf * look.size) : auto);
  const px = small ? Math.round((room - text) / 2) : Math.round(Math.min(Math.max(32, text * .15), (room / cols - text) / 2)), leaf = text + px * 2, gap = cols === 2 ? px * 2 : 48;
  const inner = Math.floor(leaf * cols) - px * 2;
  r.classList.toggle('spread', cols === 2); r.classList.toggle('single', cols === 1);
  for (const [k, v] of [['width', inner + px * 2 + 'px'], ['--px', px + 'px'], ['--gap', gap + 'px'], ['--cols', cols], ['--pt', small ? '48px' : '68px'], ['--pb', small ? '44px' : '62px'], ['--ch', h - (small ? 92 : 130) + 'px']]) b.style.setProperty(k, v);
  step = inner + gap;
  Object.assign($('l-width'), { min: 16, max: Math.max(17, Math.floor(most / look.size)), value: Math.round(text / look.size) });
  measure();
}
function measure() {
  if (!paged()) return;
  const n = Math.round((page.scrollWidth + step - page.clientWidth) / (step / cols));
  pages = Math.max(1, Math.ceil(n / cols));
  $('sizer').style.left = (pages - 1) * step + page.clientWidth - 1 + 'px';
}
function showPage(n) {
  pg = Math.max(0, Math.min(pages - 1, n));
  scroller.scrollTop = 0;
  scroller.scrollLeft = pg * step;
  progress();
}
const calm = matchMedia('(prefers-reduced-motion:reduce)');
async function flipPage(d) {
  hideTools(); $('note').hidden = true;
  const i = book.order.indexOf(cur);
  if (pg + d >= 0 && pg + d < pages) showPage(pg + d);
  else if (book.order[i + d]) await openChapter(book.order[i + d], d < 0 ? Infinity : 0);
  else return d > 0 ? bookDialog(true) : undefined;
  if (!calm.matches) page.animate([{ transform: `translateX(${d * 28}px)`, opacity: .1 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' });
}
$('t-prev').onclick = () => flipPage(-1);
$('t-next').onclick = () => flipPage(1);
let wheelAt = 0;
scroller.addEventListener('wheel', e => {
  if (!paged() || e.ctrlKey) return;
  e.preventDefault();
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(d) < 12 || Date.now() - wheelAt < 450) { if (Math.abs(d) >= 12) wheelAt = Math.max(wheelAt, Date.now() - 250); return; }
  wheelAt = Date.now();
  flipPage(Math.sign(d));
}, { passive: false });
/* Пальцем: смахнуть или коснуться края — листать, коснуться середины — показать кнопки */
let touch = null;
$('book').addEventListener('touchstart', e => { touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null; }, { passive: true });
$('book').addEventListener('touchend', e => {
  if (!touch || !getSelection().isCollapsed) return;
  const p = e.changedTouches[0], dx = p.clientX - touch.x, dy = p.clientY - touch.y, quick = Date.now() - touch.t < 500;
  if (paged() && quick && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) return flipPage(dx < 0 ? 1 : -1);
  if (!quick || Math.hypot(dx, dy) > 10 || editing || e.target.closest('a,button')) return;
  const at = p.clientX / innerWidth;
  if (paged() && at < .28) flipPage(-1); else if (paged() && at > .72) flipPage(1);
  else $('reader').classList.toggle('quiet');
});
/* Кнопки гаснут, пока человек читает */
let quietT;
function wake() {
  $('reader').classList.remove('quiet');
  clearTimeout(quietT);
  quietT = setTimeout(() => { if (['look', 'toc', 'find', 'menu'].every(x => $(x).hidden) && !document.querySelector('.bar:hover,.turn:hover')) $('reader').classList.add('quiet'); }, 3500);
}
addEventListener('pointermove', e => { if (book && e.pointerType === 'mouse') wake(); });
let sizeT;
addEventListener('resize', () => { clearTimeout(sizeT); sizeT = setTimeout(() => { if (book) { const at = topBlock(); layout(); toBlock(at); } }, 120); });
document.fonts.addEventListener?.('loadingdone', () => { if (book && paged()) { measure(); showPage(pg); } });

/** Страница, на которой стоит курсор. Если его место видно и сейчас, остаёмся на текущей. */
function caretPage() {
  const { focusNode: n, focusOffset: o } = getSelection();
  if (!n || !page.contains(n)) return pg;
  const r = document.createRange(), left = scroller.getBoundingClientRect().left, at = [];
  const add = list => { for (const x of list) if (x.height) at.push(Math.floor((x.left - left + scroller.scrollLeft + 2) / step)); };
  r.setStart(n, o); r.collapse(true); add(r.getClientRects());
  // На стыке строк место двойное: конец прошлой строки и начало следующей
  if (n.nodeType === 3 && /\S/.test(n.data[o] || '')) { r.setEnd(n, o + 1); add([...r.getClientRects()].slice(-1)); }
  if (!at.length) add([...(n.nodeType === 3 ? n.parentElement : n.childNodes[o]?.nodeType === 1 ? n.childNodes[o] : n).getClientRects()].slice(0, 1));
  return !at.length || at.includes(pg) ? pg : at[0];
}
let posT;
scroller.onscroll = () => {
  if (paged()) {
    scroller.scrollTop = 0;
    const want = pg * step, now = scroller.scrollLeft;
    if (Math.abs(now - want) > 2) { measure(); return showPage(caretPage()); } // браузер подвинул текст к курсору: возвращаем страницу на место
  }
  hideTools(); $('note').hidden = true;
  progress();
};
function progress() {
  if (!book || !cur) return;
  const i = book.order.indexOf(cur), h = scroller.scrollHeight - scroller.clientHeight;
  const part = paged() ? (pg + 1) / pages : h > 4 ? scroller.scrollTop / h : 1;
  const whole = (i + part) / book.order.length * 100;
  $('s-line').style.width = whole + '%';
  $('s-pos').textContent = `${Math.round(whole)}% книги`;
  const label = n => n <= pages * cols ? String(n) : '';
  $('p-left').textContent = cols === 2 ? label(pg * 2 + 1) : `${pg + 1} из ${pages}`;
  $('p-right').textContent = label(pg * 2 + 2);
  $('t-prev').disabled = !pg && !i;
  clearTimeout(posT);
  posT = setTimeout(() => { if (!book) return; mark(); if (!readOnly && !dirty) db.save(book).catch(() => {}); }, 700);
}
function mark() {
  if (!cur || !chapters.has(cur)) return;
  const h = scroller.scrollHeight - scroller.clientHeight;
  book.pos = { id: cur, block: topBlock(), title: chapters.get(cur).title, part: paged() ? pg / pages : h > 4 ? scroller.scrollTop / h : 0 };
}
let statusT;
const status = (t, stay) => { $('s-save').textContent = t; $('s-save').classList.toggle('on', !!t); clearTimeout(statusT); if (!stay) statusT = setTimeout(() => $('s-save').classList.remove('on'), 2000); };

/* ---------- Сохранение ---------- */
page.addEventListener('input', () => {
  if (!book) return;
  dressPics();
  page.querySelectorAll('[style]:not(img)').forEach(e => e.removeAttribute('style')); // Chrome оставляет стили при склейке абзацев
  dirty = true;
  measure();
  progress();
  status('Сохраняю…');
  clearTimeout(saveT);
  saveT = setTimeout(flush, 500);
});
/** Записывает открытую главу. false — если браузер не смог сохранить. */
async function flush() {
  clearTimeout(saveT);
  if (!book || !dirty || !cur) return true;
  const c = chapters.get(cur);
  c.html = clean(page.innerHTML);
  const t = titleOf(newBody(c.html));
  const renamed = t && t !== c.title;
  if (t) c.title = t;
  dirty = false;
  if (!await store([c])) { dirty = true; return false; }
  if (renamed) drawToc();
  return true;
}
async function store(changed, gone) {
  book.updated = Date.now();
  mark();
  try { await db.save(book, changed, gone); if (changed?.length) status('Сохранено'); return true; } catch (e) {
    status('Не сохранено', true);
    toast('Браузер не смог сохранить правки, возможно, кончилось место. Скачайте книгу, чтобы не потерять их.', 'Скачать', () => bookDialog(true));
    return false;
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('pagehide', () => flush());
addEventListener('beforeunload', e => { if (dirty) { flush(); e.preventDefault(); } });

const snapshot = () => ({ order: [...book.order], chapters: new Map([...chapters].map(([k, v]) => [k, { ...v }])), cur, block: topBlock(), book: book.id });
async function restore(s) {
  if (!book || book.id !== s.book) return;
  const gone = [...chapters.keys()].filter(k => !s.chapters.has(k));
  dirty = false; clearTimeout(saveT);
  chapters = s.chapters; book.order = s.order; cur = null;
  await store([...chapters.values()], gone);
  await openChapter(s.cur, s.block);
  if (!$('find').hidden) search();
}

/* ---------- Оглавление ---------- */
function toggleToc(on) { $('toc').hidden = $('shade').hidden = !on; $('b-toc').setAttribute('aria-expanded', on); if (on) $('toc-list').querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }); }
$('b-toc').onclick = () => { closeFind(); toggleToc($('toc').hidden); };
$('shade').onclick = () => toggleToc(false);
function drawToc() {
  const keep = $('toc-list').parentElement.scrollTop;
  $('toc-list').replaceChildren(...book.order.map(id => {
    const li = document.createElement('li');
    if (id === cur) li.setAttribute('aria-current', 'true');
    li.innerHTML = `<button></button><button class="ico" aria-label="Действия с главой">${icon('more')}</button>`;
    li.firstChild.textContent = chapters.get(id).title;
    li.firstChild.onclick = () => { openChapter(id); toggleToc(false); };
    li.lastChild.onclick = e => chapterMenu(e.currentTarget, id);
    return li;
  }));
  $('toc-list').parentElement.scrollTop = keep;
}
let lastRange = null;
document.addEventListener('selectionchange', () => { const s = getSelection(); if (s.rangeCount && page.contains(s.anchorNode)) lastRange = s.getRangeAt(0).cloneRange(); });
function chapterMenu(btn, id) {
  const i = book.order.indexOf(id);
  const canCut = id === cur && lastRange && page.contains(lastRange.startContainer);
  const guard = fn => async () => { if (readOnly) return setEditing(true); if (await flush()) await fn(); };
  menu(btn, [
    ['Переименовать', guard(() => renameChapter(id))],
    ['Поднять выше', guard(() => moveChapter(i, -1)), i === 0],
    ['Опустить ниже', guard(() => moveChapter(i, 1)), i === book.order.length - 1],
    ['Склеить с предыдущей', guard(() => mergeChapter(i)), i === 0],
    ['Разделить там, где курсор', guard(cutChapter), !canCut],
    ['Удалить главу', guard(() => removeChapter(id)), book.order.length === 1],
  ]);
}
async function renameChapter(id) {
  const d = $('d-ask'), c = chapters.get(id);
  const p = ask('Название главы', '', [['Отмена', null], ['Готово', true, true]]);
  const input = document.createElement('input');
  input.id = 'chapter-name'; input.value = c.title; input.setAttribute('aria-label', 'Название главы');
  d.children[1].append(input);
  input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); d.querySelector('.main').click(); } };
  input.select();
  if (!await p) return;
  const t = input.value.trim();
  if (!t || t === c.title) return;
  const root = newBody(c.html), notes = pullNotes(root);
  const heads = [];
  for (const el of root.children) { if (!/^H\d$/.test(el.tagName)) break; heads.push(el); }
  const refs = heads.flatMap(h => [...h.querySelectorAll('sup')]);
  const h = heads[0] || root.ownerDocument.createElement('h1');
  h.textContent = t; h.append(...refs);
  if (!heads.length) root.prepend(h);
  heads.slice(1).forEach(x => x.remove());
  pushNotes(root, notes);
  c.title = t; c.html = root.innerHTML;
  await store([c]);
  if (id === cur) await openChapter(id, topBlock()); else drawToc();
}
async function moveChapter(i, d) { const [x] = book.order.splice(i, 1); book.order.splice(i + d, 0, x); await store([]); await openChapter(cur, topBlock()); }
async function removeChapter(id) {
  const s = snapshot(), i = book.order.indexOf(id), t = chapters.get(id).title;
  book.order.splice(i, 1); chapters.delete(id);
  const next = id === cur ? book.order[Math.min(i, book.order.length - 1)] : cur;
  const at = id === cur ? 0 : topBlock();
  cur = next;
  await store([], [id]);
  await openChapter(next, at);
  toast(`Удалено: ${t}`, 'Вернуть', () => restore(s));
}
async function mergeChapter(i) {
  const s = snapshot(), a = chapters.get(book.order[i - 1]), b = chapters.get(book.order[i]);
  const ra = newBody(a.html), rb = newBody(b.html);
  const notes = new Map([...pullNotes(ra), ...pullNotes(rb)]);
  const at = ra.children.length;
  ra.append(...rb.childNodes);
  pushNotes(ra, notes);
  a.html = clean(ra.innerHTML);
  book.order.splice(i, 1); chapters.delete(b.id);
  cur = a.id;
  await store([a], [b.id]);
  await openChapter(a.id, at);
  toast('Главы склеены', 'Отменить', () => restore(s));
}
async function cutChapter() {
  let el = lastRange.startContainer;
  while (el.parentNode !== page) el = el.parentNode;
  if (el.matches?.('section')) return toast('Поставьте курсор в основной текст, а не в сноску');
  const at = [...page.children].indexOf(el);
  if (at <= 0) return toast('Поставьте курсор в абзац, с которого начнётся новая глава');
  const s = snapshot(), c = chapters.get(cur);
  const ra = newBody(page.innerHTML), notes = pullNotes(ra), rb = newBody('');
  rb.append(...[...ra.children].slice(at));
  if (!/^H\d$/.test(rb.firstElementChild.tagName)) { const h = rb.ownerDocument.createElement('h1'); h.textContent = 'Новая глава'; rb.prepend(h); }
  pushNotes(ra, notes); pushNotes(rb, notes);
  c.html = clean(ra.innerHTML);
  const n = { id: uid(), book: book.id, title: titleOf(rb) || 'Новая глава', html: clean(rb.innerHTML) };
  chapters.set(n.id, n);
  book.order.splice(book.order.indexOf(cur) + 1, 0, n.id);
  await store([c, n]);
  await openChapter(n.id);
  toast('Глава разделена', 'Отменить', () => restore(s));
}
$('add-empty').onclick = async () => {
  if (readOnly) return setEditing(true);
  if (!await flush()) return;
  const c = { id: uid(), book: book.id, title: 'Новая глава', html: '<h1>Новая глава</h1><p><br></p>' };
  chapters.set(c.id, c);
  book.order.splice(book.order.indexOf(cur) + 1, 0, c.id);
  await store([c]);
  await openChapter(c.id);
};

/* ---------- Правка ---------- */
try { document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand('styleWithCSS', false, false); } catch { /* не везде есть */ }
page.addEventListener('paste', e => {
  e.preventDefault();
  if (!editing) return;
  const pics = [...e.clipboardData.files].filter(isPic);
  if (pics.length && !plain(newBody(e.clipboardData.getData('text/html'))) && !e.clipboardData.getData('text/plain').trim()) return addPics(pics, blockAt(getSelection().anchorNode));
  if (e.target.closest?.('figcaption')) return document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' ').trim());
  const html = e.clipboardData.getData('text/html'), text = e.clipboardData.getData('text/plain');
  if (html) {
    const root = newBody(clean(html));
    root.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
    root.querySelectorAll('a[href^="#"]').forEach(a => a.replaceWith(...a.childNodes));
    if (root.children.length === 1 && root.firstElementChild.tagName === 'P') document.execCommand('insertHTML', false, root.firstElementChild.innerHTML);
    else document.execCommand('insertHTML', false, root.innerHTML);
  } else if (/\n/.test(text.trim())) document.execCommand('insertHTML', false, text.split(/\n+/).filter(l => l.trim()).map(l => `<p>${esc(l)}</p>`).join(''));
  else document.execCommand('insertText', false, text);
});
page.addEventListener('dragstart', e => e.preventDefault());

const small = () => innerWidth <= 760;
/** На телефоне панель стоит внизу, над клавиатурой, если она открыта. */
function dock(t) {
  const v = window.visualViewport || { offsetTop: 0, height: innerHeight };
  t.style.top = v.offsetTop + v.height - t.offsetHeight - 14 + 'px';
  t.style.left = (innerWidth - t.offsetWidth) / 2 + 'px';
}
window.visualViewport?.addEventListener('resize', () => { for (const x of ['tools', 'pic']) if (!$(x).hidden && small()) dock($(x)); });
function hideTools() { $('tools').hidden = $('pic').hidden = true; page.querySelector('figure.sel')?.classList.remove('sel'); }
function placeTools() {
  const s = getSelection(), t = $('tools');
  if (!book || !editing || !s.rangeCount || s.isCollapsed || !page.contains(s.anchorNode) || !page.contains(s.focusNode) || s.anchorNode.parentElement.closest('figure')) { t.hidden = true; return; }
  const r = s.getRangeAt(0).getBoundingClientRect();
  t.hidden = false;
  const above = r.top - t.offsetHeight - 10, touch = matchMedia('(pointer:coarse)').matches;
  if (small()) return dock(t);
  t.style.top = Math.max(64, above > 60 && !touch ? above : Math.min(r.bottom + (touch ? 28 : 10), innerHeight - t.offsetHeight - 8)) + 'px';
  t.style.left = Math.max(8, Math.min(r.left + r.width / 2 - t.offsetWidth / 2, innerWidth - t.offsetWidth - 8)) + 'px';
}
document.addEventListener('pointerup', () => setTimeout(placeTools));
document.addEventListener('keyup', e => { if (e.shiftKey || e.key === 'Shift') placeTools(); else if (!e.target.closest?.('#tools')) $('tools').hidden = true; });
if (matchMedia('(pointer:coarse)').matches) document.addEventListener('selectionchange', placeTools);
$('tools').addEventListener('pointerdown', e => e.preventDefault());
$('tools').onclick = e => {
  const cmd = e.target.closest('button')?.dataset.cmd;
  if (!cmd) return;
  if (cmd === 'note') return addNote();
  if (cmd === 'pic') return pickPic(getSelection().getRangeAt(0).endContainer);
  if (cmd === 'bold' || cmd === 'italic') document.execCommand(cmd);
  else {
    let el = getSelection().anchorNode;
    while (el && el !== page && !(el.nodeType === 1 && el.tagName.toLowerCase() === cmd)) el = el.parentNode;
    const on = el && el !== page;
    if (cmd === 'blockquote' && on) document.execCommand('outdent'); else document.execCommand('formatBlock', false, on ? 'p' : cmd);
  }
  placeTools();
};
function addNote() {
  const r = getSelection().getRangeAt(0).cloneRange();
  const host = r.endContainer.nodeType === 1 ? r.endContainer : r.endContainer.parentElement;
  if (host.closest('.notes,sup')) return toast('Внутри сноски ещё одну сделать нельзя');
  r.collapse(false);
  const sup = document.createElement('sup');
  sup.innerHTML = '<a href="#new">0</a>';
  r.insertNode(sup);
  const li = document.createElement('li');
  li.innerHTML = '<p>Пояснение</p>';
  const map = pullNotes(page);
  map.set('new', li);
  pushNotes(page, map);
  hideTools();
  page.dispatchEvent(new Event('input'));
  const target = document.getElementById(sup.firstChild.getAttribute('href').slice(1));
  const sel = document.createRange();
  sel.selectNodeContents(target.querySelector('p').firstChild);
  page.focus({ preventScroll: true });
  getSelection().removeAllRanges(); getSelection().addRange(sel);
  reveal(sel);
}

/* ---------- Картинки: <figure class="small|mid|big"><img><figcaption></figcaption></figure> ---------- */
/** Абзац верхнего уровня, в котором лежит узел. */
function blockAt(n) { while (n && n.parentNode !== page) n = n.parentNode; return n || null; }
/** Служебные атрибуты живут только на экране, clean() их не сохраняет. */
function dressPics() {
  for (const f of page.querySelectorAll('figure')) {
    f.contentEditable = 'false';
    const c = f.querySelector('figcaption'), im = f.querySelector('img');
    if (c) c.contentEditable = editing ? 'true' : 'false';
    if (!im || im.style.length) continue;
    const fit = () => { im.style.setProperty('--r', im.naturalWidth / im.naturalHeight || 1); if (book) { measure(); progress(); } };
    if (im.complete && im.naturalWidth) im.style.setProperty('--r', im.naturalWidth / im.naturalHeight); else im.addEventListener('load', fit, { once: true });
  }
}
/** Уменьшает до 1600 точек. Перерисовка заодно убирает из снимка место и дату съёмки. */
async function shrinkPic(file) {
  let im;
  try { im = await createImageBitmap(file); } catch { throw new Error(/hei[cf]/i.test(file.type + file.name) ? 'этот браузер не читает HEIC, сохраните снимок как JPG' : 'эта картинка не открылась, попробуйте JPG или PNG'); }
  const k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(im, 0, 0, c.width, c.height);
  if (!/jpe?g|hei[cf]/i.test(file.type)) { const d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return c.toDataURL('image/png'); }
  return c.toDataURL('image/jpeg', .87);
}
let picPlace = null, picOld = null;
function pickPic(node, old) {
  picPlace = blockAt(node); picOld = old || null;
  hideTools();
  $('pic-file').multiple = !old;
  $('pic-file').click();
}
$('pic-file').onchange = async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  if (!picOld) return addPics(files, picPlace);
  try { const src = await shrinkPic(files[0]), im = picOld.querySelector('img'); if (!page.contains(im)) return; im.removeAttribute('style'); im.src = src; page.dispatchEvent(new Event('input')); await im.decode(); selectPic(picOld); } catch (x) { toast(x.message[0].toUpperCase() + x.message.slice(1)); }
};
/** Ставит картинки после абзаца. Без места: после первого видимого. */
async function addPics(files, after) {
  if (!editing) return toast('Чтобы добавить картинку, включите правку карандашом');
  const id = cur;
  let last = null;
  for (const file of files) {
    let src;
    try { src = await shrinkPic(file); } catch (x) { toast(x.message[0].toUpperCase() + x.message.slice(1)); continue; }
    if (cur !== id) return;
    const f = document.createElement('figure'), im = document.createElement('img');
    f.className = 'mid'; im.alt = ''; im.src = src;
    f.append(im);
    await im.decode().catch(() => {});
    let at = last || (after && page.contains(after) ? after : blocks()[topBlock()]) || page.lastElementChild;
    if (at?.closest('section.notes')) at = page.querySelector('section.notes').previousElementSibling; // в сносках картинкам не место
    if (at) at.after(f); else page.prepend(f);
    if (!f.nextElementSibling || f.nextElementSibling.matches('section')) { const p = document.createElement('p'); p.append(document.createElement('br')); f.after(p); } // чтобы было куда поставить курсор
    last = f;
  }
  if (!last) return;
  page.dispatchEvent(new Event('input'));
  selectPic(last);
}
function selectPic(f) {
  hideTools();
  if (f.tagName !== 'FIGURE') { const g = document.createElement('figure'); g.className = 'mid'; g.append(f.querySelector('img')); f.replaceWith(g); f = g; dressPics(); }
  reveal(f);
  // Прокрутка к картинке прячет панели, поэтому показываем их после неё
  setTimeout(() => {
    if (!page.contains(f)) return;
    f.classList.add('sel');
    const t = $('pic'), r = f.querySelector('img').getBoundingClientRect(), all = f.getBoundingClientRect();
    t.hidden = false;
    t.querySelectorAll('[data-size]').forEach(b => b.setAttribute('aria-pressed', f.classList.contains(b.dataset.size)));
    if (small()) return dock(t);
    const below = all.bottom + 12;
    t.style.top = Math.max(64, below + t.offsetHeight < innerHeight - 8 ? below : r.top - t.offsetHeight - 12 > 60 ? r.top - t.offsetHeight - 12 : r.bottom - t.offsetHeight - 12) + 'px';
    t.style.left = Math.max(8, Math.min(r.left + r.width / 2 - t.offsetWidth / 2, innerWidth - t.offsetWidth - 8)) + 'px';
  }, 60);
}
$('pic').addEventListener('pointerdown', e => e.preventDefault());
$('pic').onclick = e => {
  const b = e.target.closest('button'), f = page.querySelector('figure.sel');
  if (!b || !f) return;
  const done = () => page.dispatchEvent(new Event('input'));
  if (b.dataset.size) { f.className = b.dataset.size; done(); return selectPic(f); }
  if (b.dataset.pic === 'swap') return pickPic(f, f);
  if (b.dataset.pic === 'text') {
    let c = f.querySelector('figcaption');
    if (!c) { c = document.createElement('figcaption'); f.append(c); dressPics(); measure(); }
    hideTools();
    reveal(c);
    c.focus({ preventScroll: true });
    getSelection().selectAllChildren(c);
    return;
  }
  const next = f.nextSibling, id = cur;
  hideTools();
  f.remove(); done();
  toast('Картинка удалена', 'Вернуть', () => { if (cur !== id || (next && next.parentNode !== page)) return toast('Не получилось вернуть: глава уже изменилась'); page.insertBefore(f, next); done(); reveal(f); });
};
// Подпись в одну строку: Enter возвращает в текст под картинкой
page.addEventListener('keydown', e => {
  const f = e.key === 'Enter' && e.target.closest?.('figcaption')?.parentElement;
  if (!f) return;
  e.preventDefault();
  const to = f.nextElementSibling;
  e.target.blur();
  if (!to) return;
  page.focus({ preventScroll: true });
  getSelection().collapse(to, 0);
});
page.addEventListener('click', e => {
  if (!editing || e.target.tagName !== 'IMG') return;
  const f = e.target.closest('figure'), p = blockAt(e.target);
  if (f) selectPic(f);
  else if (p?.tagName === 'P' && !plain(p) && p.querySelectorAll('img').length === 1) selectPic(p);
});
document.addEventListener('pointerdown', e => { if (!$('pic').hidden && !e.target.closest('#pic,#page figure img')) hideTools(); });

/* Перетаскивание: линия показывает, между какими абзацами встанет картинка */
const picsOnly = e => { const i = [...(e.dataTransfer?.items || [])].filter(x => x.kind === 'file'); return i.length > 0 && i.every(x => /^image\//.test(x.type)); };
/** Место под указателем: { after, rect, top }. */
function dropPlace(x, y) {
  let best = null;
  const v = scroller.getBoundingClientRect();
  for (const b of page.children) for (const r of b.matches('section') ? [] : b.getClientRects()) {
    if (r.right < v.left + 2 || r.left > v.right - 2 || !r.height) continue;
    const far = Math.max(0, r.left - x, x - r.right) * 4 + Math.max(0, r.top - y, y - r.bottom);
    if (!best || far < best.far) best = { far, b, r };
  }
  if (!best) return null;
  const up = y < best.r.top + best.r.height / 2 && best.b.previousElementSibling;
  return { after: up || best.b, rect: best.r, top: up ? best.r.top : best.r.bottom };
}
function showDropLine(e) {
  const on = book && editing && isFiles(e) && picsOnly(e), p = on && dropPlace(e.clientX, e.clientY), l = $('pic-line');
  l.hidden = !p;
  if (!p) return false;
  $('drop').hidden = true;
  Object.assign(l.style, { left: p.rect.left + 'px', width: p.rect.width + 'px', top: p.top - 1 + 'px' });
  return true;
}

/* Ссылки и сноски */
page.addEventListener('click', e => {
  const a = e.target.closest('a');
  if (!a) return;
  e.preventDefault();
  const h = a.getAttribute('href') || '';
  if (!h.startsWith('#')) { if (!editing || e.ctrlKey || e.metaKey) open(h, '_blank', 'noopener'); return; }
  const to = document.getElementById(h.slice(1));
  if (!to || !page.contains(to)) return;
  const jump = x => { reveal(x); const b = x.closest('p,li,h1,h2') || x; b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); setTimeout(() => { b.classList.remove('flash'); if (!b.className) b.removeAttribute('class'); }, 1700); };
  if (!a.closest('sup')) return jump(to);
  const n = $('note'), copy = newBody(to.innerHTML);
  stripBack(copy);
  n.innerHTML = clean(copy);
  const b = document.createElement('button');
  b.textContent = editing ? 'Исправить сноску' : 'Перейти к сноске';
  b.onclick = () => { n.hidden = true; jump(to); };
  n.append(b);
  n.hidden = false;
  const r = a.getBoundingClientRect();
  n.style.left = Math.max(12, Math.min(r.left - n.offsetWidth / 2, innerWidth - n.offsetWidth - 12)) + 'px';
  n.style.top = (r.bottom + n.offsetHeight + 12 < innerHeight ? r.bottom + 8 : r.top - n.offsetHeight - 8) + 'px';
});

/* ---------- Поиск и замена ---------- */
let found = [], at = -1, findT;
function openFind() {
  toggleToc(false);
  wake();
  $('find').hidden = false;
  $('b-find').setAttribute('aria-expanded', 'true');
  const s = getSelection();
  if (page.contains(s.anchorNode) && !s.isCollapsed && s.toString().length < 60 && !/\n/.test(s.toString())) $('f-q').value = s.toString();
  hideTools();
  $('f-q').focus(); $('f-q').select();
  search();
}
function closeFind() { $('find').hidden = true; $('b-find').setAttribute('aria-expanded', 'false'); found = []; at = -1; if (window.CSS?.highlights) CSS.highlights.clear(); }
$('b-find').onclick = () => $('find').hidden ? openFind() : closeFind();
document.querySelector('[data-close=find]').onclick = closeFind;
const regex = () => makeRegex($('f-q').value, { matchCase: $('f-case').checked, whole: $('f-whole').checked });
async function search() {
  const q = $('f-q').value;
  found = []; at = -1;
  await flush();
  if (!book) return;
  if (q.trim()) for (const id of book.order) findIn(newBody(chapters.get(id).html), regex()).forEach((h, n) => found.push({ id, n, text: h.text, before: h.before, after: h.after }));
  const chN = new Set(found.map(f => f.id)).size;
  $('f-count').textContent = !q.trim() ? '' : !found.length ? 'Ничего не нашлось' : `${count(found.length, 'совпадение', 'совпадения', 'совпадений')} в ${chN} ${chN % 10 === 1 && chN % 100 !== 11 ? 'главе' : 'главах'}${found.length > 200 ? ', показаны первые 200' : ''}`;
  $('f-one').disabled = $('f-all').disabled = !found.length;
  let last = null;
  $('f-list').replaceChildren(...found.slice(0, 200).map((f, i) => {
    const b = document.createElement('button');
    if (f.id !== last) { const s = document.createElement('small'); s.textContent = chapters.get(last = f.id).title; b.append(s); }
    const m = document.createElement('mark');
    m.textContent = f.text;
    b.append((f.before.length === 40 ? '…' : '') + f.before, m, f.after + (f.after.length === 60 ? '…' : ''));
    b.onclick = () => showHit(i);
    return b;
  }));
  paintHits();
}
$('f-q').oninput = () => { clearTimeout(findT); findT = setTimeout(search, 250); };
$('f-case').onchange = $('f-whole').onchange = search;
$('f-q').onkeydown = e => { if (e.key === 'Enter' && found.length) { e.preventDefault(); showHit((at + (e.shiftKey ? -1 : 1) + found.length) % found.length); } };
const rangeOf = h => { const r = document.createRange(), z = h.segs[h.segs.length - 1]; r.setStart(h.segs[0].t, h.segs[0].s); r.setEnd(z.t, z.e); return r; };
function paintHits() {
  if (!window.CSS?.highlights) return;
  CSS.highlights.clear();
  if (!$('f-q').value.trim()) return;
  const rs = findIn(page, regex()).map(rangeOf);
  CSS.highlights.set('hit', new Highlight(...rs));
  const f = found[at];
  if (f && f.id === cur && rs[f.n]) { const h = new Highlight(rs[f.n]); h.priority = 1; CSS.highlights.set('now', h); }
}
async function showHit(i) {
  at = i;
  const f = found[i];
  if (f.id !== cur) await openChapter(f.id);
  const h = findIn(page, regex())[f.n];
  if (!h) return null;
  reveal(rangeOf(h));
  [...$('f-list').children].forEach((b, k) => b.classList.toggle('on', k === i));
  $('f-list').children[i]?.scrollIntoView({ block: 'nearest' });
  paintHits();
  return h;
}
$('f-one').onclick = async () => {
  if (readOnly) return setEditing(true);
  if (!found.length) return;
  if (at < 0) return showHit(0); // сначала показать, что именно заменится
  const i = at, h = await showHit(i);
  if (!h) return;
  replaceHits([h], $('f-r').value);
  dirty = true;
  await search();
  if (found.length) showHit(Math.min(i, found.length - 1));
};
$('f-all').onclick = async () => {
  if (readOnly) return setEditing(true);
  await search();
  if (!found.length) return;
  const s = snapshot(), n = found.length, block = topBlock(), changed = [];
  for (const id of new Set(found.map(f => f.id))) {
    const c = chapters.get(id), root = newBody(c.html);
    replaceHits(findIn(root, regex()), $('f-r').value);
    c.html = clean(root.innerHTML);
    c.title = titleOf(root) || c.title;
    changed.push(c);
  }
  await store(changed);
  await openChapter(cur, block);
  await search();
  toast(`Заменено: ${n}`, 'Отменить', () => restore(s));
};

/* ---------- Книга: название, обложка, скачивание ---------- */
$('b-save').onclick = () => bookDialog(true);
$('b-look').onclick = () => { $('look').hidden = !$('look').hidden; };
function bookDialog(saving) {
  $('d-head').textContent = saving ? 'Сохранить книгу' : 'О книге';
  for (const k of ['title', 'author', 'translator']) $('m-' + k).value = book[k] || '';
  drawDialogCover();
  $('d-book').showModal();
  if (book.title === 'Новая книга') $('m-title').select();
}
function drawDialogCover() {
  $('d-cover').replaceChildren(coverEl(book));
  $('d-drawn').hidden = $('d-colors').hidden = !book.cover;
  $('d-colors').hidden = !!book.cover;
  $('d-colors').replaceChildren(...COVERS.map((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.style.background = c.dot; b.title = b.ariaLabel = c.name; b.setAttribute('aria-pressed', i === (book.color || 0)); b.onclick = () => { book.color = i; drawDialogCover(); }; return b; }));
}
let coverT;
for (const k of ['title', 'author', 'translator']) $('m-' + k).addEventListener('input', e => {
  book[k] = e.target.value.trim() || (k === 'title' ? 'Без названия' : '');
  fillBar();
  clearTimeout(coverT);
  coverT = setTimeout(() => { if (book && !book.cover) drawDialogCover(); }, 200);
});
$('d-book').addEventListener('close', () => { if (book && !readOnly) store([]); });
$('d-book').querySelector('form').onsubmit = e => e.preventDefault();
$('d-cancel').onclick = () => $('d-book').close();
$('d-pick').onclick = () => $('file-cover').click();
$('d-drawn').onclick = () => { book.cover = ''; drawDialogCover(); };
$('file-cover').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const im = await createImageBitmap(f), k = Math.min(1, 1600 / im.width, 2560 / im.height), c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    book.cover = c.toDataURL('image/jpeg', .9);
    drawDialogCover();
  } catch { toast('Эта картинка не открылась, попробуйте JPG или PNG'); }
};
function download(blob, ext, name = book.title) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Книга') + '.' + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const inOrder = () => book.order.map(id => chapters.get(id));
for (const [ext, build, label] of [['epub', buildEpub, 'Скачать EPUB'], ['docx', buildDocx, 'Скачать Word']]) $('d-' + ext).onclick = async () => {
  const b = $('d-' + ext);
  b.disabled = true; b.textContent = 'Собираю…';
  try { await flush(); download(await build(book, inOrder()), ext); b.textContent = 'Скачано'; } catch (e) { console.error(e); b.textContent = 'Не получилось'; $('d-kindle').textContent = 'Книга не собралась: ' + e.message; }
  setTimeout(() => { b.disabled = false; b.textContent = label; }, 1800);
};
$('d-md').onclick = async () => { await flush(); if (inOrder().some(c => /<img/i.test(c.html))) toast('В .md картинки не попадают, только подписи. Целиком книга сохраняется в EPUB и Word'); download(new Blob([inOrder().map(c => htmlToMd(c.html)).join('\n')], { type: 'text/markdown' }), 'md'); };

applyLook();
showLibrary().then(remindCopy);

/* Работа без интернета и просьба к браузеру не стирать книги самому */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.storage?.persist?.().catch(() => {});
