// Page « Scanner » : lire l'ISBN (caméra, photo, saisie), trouver le livre, proposer une étagère, enregistrer.
// Aucun accès direct aux données : tout passe par js/data/repo.js (et js/books/lookup.js pour les catalogues).
import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { app, esc, showMessage, showError, clearMessage, busy, shelfName } from './dom.js';
import { normalizeIsbn } from '../books/isbn.js';
import { lookupBook } from '../books/lookup.js';
import { startLiveScan, readIsbnFromPhoto } from '../scan/scanner.js';
import { estimateThickness, parseThickness, roundCm } from '../domain/thickness.js';
import { suggestShelf, orderedShelves, fits } from '../domain/placement.js';

let ctxRef = null;
let lib = null;
let live = null;                 // { stop } quand la caméra tourne
let view = 'start';
let s = {};                      // état de l'ajout en cours

const fmt = (n) => roundCm(n).toLocaleString(document.documentElement.lang || 'fr');
const authorsText = (b) => (b.authors?.length ? b.authors.join(', ') : t('scan.unknownAuthor'));
// « Salon > Armoire A > Étagère 2 » : pièce et armoire viennent de la base, l'étagère est calculée (numéro + langue).
const placeText = (shelf) => [...shelf.path, shelfName(shelf.number)].join(' > ');

function stopCamera() {
  if (live) { live.stop(); live = null; }
}

function errText(code) {
  const key = `err.${code}`;
  return t(key) !== key ? t(key) : t('err.unknown');
}

function go(next) {
  stopCamera();
  view = next;
  render();
}

function render() {
  const views = { start: viewStart, searching: viewSearching, duplicate: viewDuplicate, manual: viewManual, confirm: viewConfirm, done: viewDone };
  app().innerHTML = `<div id="scan">
    <button class="link back" data-action="home">${t('structure.back')}</button>
    ${views[view]()}
  </div>`;
  const root = app().querySelector('#scan');
  root.onclick = onClick;
  root.onsubmit = onSubmit;
  root.oninput = onInput;
  root.onchange = onChange;
  if (view === 'confirm') updateConfirm();
  if (s.message) { showMessage(s.message.kind, s.message.text); s.message = null; }
}

// ---------- Vues ----------

function viewStart() {
  return `<h1>${t('scan.title')}</h1>
    <div id="msg" class="msg" role="alert" hidden></div>
    <button class="big" data-action="live">${t('scan.live')}</button>
    <div class="camera" id="camera" hidden>
      <video id="video" playsinline muted></video>
      <p class="hint">${t('scan.aim')}</p>
      <button class="secondary" data-action="stop-live">${t('scan.stop')}</button>
    </div>
    <label class="filebtn">${t('scan.photo')}
      <input type="file" id="photo" accept="image/*" capture="environment"></label>
    <form id="isbn-form" novalidate>
      <label>${t('scan.isbnLabel')}
        <input name="isbn" autocomplete="off" autocapitalize="characters" placeholder="978…" value="${esc(s.typed || '')}"></label>
      <button type="submit" class="secondary">${t('scan.search')}</button>
    </form>
    <button class="link" data-action="no-isbn">${t('scan.noIsbn')}</button>`;
}

const viewSearching = () => `<h1>${t('scan.title')}</h1><p>${t('scan.searching', { isbn: esc(s.isbn) })}</p>`;

function viewDuplicate() {
  return `<h1>${t('scan.duplicateTitle')}</h1>
    ${bookCard(s.book)}
    <div class="msg warn" role="alert">${esc(t(s.dupCount > 1 ? 'scan.duplicateMany' : 'scan.duplicateOne', { n: s.dupCount }))}</div>
    <div class="stack">
      <button data-action="dup-yes">${t('scan.duplicateYes')}</button>
      <button class="secondary" data-action="restart">${t('scan.duplicateNo')}</button>
    </div>`;
}

function viewManual() {
  const d = s.manual || {};
  return `<h1>${t('scan.manualTitle')}</h1>
    <div id="msg" class="msg" role="alert" hidden></div>
    <p>${esc(s.isbn ? t('scan.notFound', { isbn: s.isbn }) : t('scan.manualHelp'))}</p>
    <form id="manual-form" novalidate>
      <label>${t('scan.field.isbn')}<input name="isbn" autocomplete="off" value="${esc(d.isbn ?? s.isbn ?? '')}"></label>
      <label>${t('scan.field.title')}<input name="title" maxlength="500" autocomplete="off" value="${esc(d.title || '')}"></label>
      <label>${t('scan.field.author')}<input name="author" maxlength="200" autocomplete="off" value="${esc(d.author || '')}"></label>
      <label>${t('scan.field.pages')}<input name="pages" inputmode="numeric" autocomplete="off" value="${esc(d.pages || '')}"></label>
      <button type="submit">${t('scan.continue')}</button>
      <button type="button" class="secondary" data-action="restart">${t('structure.cancel')}</button>
    </form>`;
}

function cover(b) {
  const fallback = `<div class="cover fallback" style="background:${colorFor(b.title)}"><span>${esc(b.title)}</span></div>`;
  if (!b.cover_url) return fallback;
  return `<img class="cover" src="${esc(b.cover_url)}" alt="" data-fallback="${esc(fallback)}">`;
}

function colorFor(text) {
  let h = 0;
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return `hsl(${h} 45% 38%)`;
}

const bookCard = (b) => `<div class="book">${cover(b)}
  <div><div class="btitle">${esc(b.title)}</div><div class="bauthor">${esc(authorsText(b))}</div>
  ${b.pages ? `<div class="bmeta">${esc(t('scan.pages', { n: b.pages }))}</div>` : ''}</div></div>`;

function viewConfirm() {
  const b = s.book;
  return `<h1>${t('scan.confirmTitle')}</h1>
    ${bookCard(b)}
    <div id="msg" class="msg" role="alert" hidden></div>
    <label>${t('scan.field.thickness')}
      <input id="thickness" inputmode="decimal" autocomplete="off" value="${esc(s.thicknessText)}"></label>
    <p class="hint">${esc(b.pages ? t('scan.thicknessFromPages', { n: b.pages }) : t('scan.thicknessDefault'))}</p>
    <div class="suggest" id="suggest"></div>
    <div class="stack">
      <button id="place-here" data-action="place-here">${t('scan.placeHere')}</button>
      <button class="secondary" data-action="choose">${t('scan.chooseOther')}</button>
      <div id="shelf-list"></div>
      <button class="secondary" data-action="later">${t('scan.later')}</button>
    </div>`;
}

function viewDone() {
  const where = s.doneShelf ? t('scan.doneShelf', { path: placeText(s.doneShelf) }) : t('scan.doneLater');
  return `<h1>${t('scan.doneTitle')}</h1>
    ${bookCard(s.book)}
    <div class="msg ok" role="status">${esc(where)}</div>
    <div class="stack">
      <button class="big" data-action="restart">${t('scan.another')}</button>
      <button class="secondary" data-action="home">${t('structure.back')}</button>
    </div>`;
}

// Calcul en direct : épaisseur saisie → suggestion et liste des étagères.
function currentThickness() {
  const estimate = estimateThickness(s.book.pages);
  if (!s.thicknessEdited) return { value: estimate, manual: null, ok: true };
  const v = parseThickness(s.thicknessText);
  return v == null ? { ok: false } : { value: v, manual: v, ok: true };
}

function updateConfirm() {
  const root = app().querySelector('#scan');
  const th = currentThickness();
  const here = root.querySelector('#place-here');
  const box = root.querySelector('#suggest');
  if (!th.ok) {
    box.className = 'suggest error';
    box.textContent = t('err.bad_thickness');
    here.disabled = true;
    root.querySelector('#shelf-list').innerHTML = '';
    return;
  }
  const r = suggestShelf(s.tree, th.value);
  s.suggestion = r.status === 'ok' ? r.shelf : null;
  here.disabled = !s.suggestion;
  if (r.status === 'ok') {
    box.className = 'suggest';
    box.innerHTML = `<span>${t('scan.suggested')}</span><strong>${esc(placeText(r.shelf))}</strong>
      <span class="hint">${esc(t('scan.freeAfter', { free: fmt(r.shelf.free), need: fmt(th.value) }))}</span>`;
  } else {
    box.className = 'suggest error';
    box.textContent = r.status === 'no_shelves' ? t('scan.noShelves') : t('scan.noRoom', { need: fmt(th.value) });
  }
  const list = root.querySelector('#shelf-list');
  if (!s.showList) { list.innerHTML = ''; return; }
  const shelves = orderedShelves(s.tree);
  list.innerHTML = shelves.length
    ? `<ul class="shelves">${shelves.map((sh) => `<li><button class="secondary shelf${fits(sh, th.value) ? '' : ' tight'}" data-action="place" data-id="${sh.id}">
        <span>${esc(placeText(sh))}</span>
        <span class="meta">${esc(t(fits(sh, th.value) ? 'scan.free' : 'scan.freeTight', { free: fmt(Math.max(0, sh.free)) }))}</span></button></li>`).join('')}</ul>`
    : `<p>${t('scan.noShelves')}</p>`;
}

// ---------- Étapes ----------

async function handleIsbn(isbn) {
  stopCamera();
  s = { isbn };
  view = 'searching';
  render();
  try {
    const res = await lookupBook(isbn);
    if (!res.book) {
      s.manual = { isbn };
      if (res.apiError) s.message = { kind: 'error', text: t(`err.${res.apiError}_lookup`) };
      return go('manual');
    }
    s.book = res.book;
    if (res.book.id) {
      const n = await repo.countCopies(lib.id, res.book.id);
      if (n > 0) { s.dupCount = n; return go('duplicate'); }
    }
    await openConfirm();
  } catch (e) {
    console.error(e);
    s = { typed: isbn, message: { kind: 'error', text: errText(e.code) } };
    go('start');
  }
}

async function openConfirm() {
  view = 'searching';
  render();
  try {
    s.tree = await repo.loadStructure(lib.id);
  } catch (e) {
    s.tree = { rooms: [] };
    s.message = { kind: 'error', text: errText(e.code) };
  }
  s.thicknessText = fmt(estimateThickness(s.book.pages));
  s.thicknessEdited = false;
  s.showList = false;
  view = 'confirm';
  render();
}

async function save(button, shelf) {
  const th = currentThickness();
  if (!th.ok) return showError('bad_thickness');
  await busy(button, async () => {
    const book = s.book.id ? s.book : await repo.saveBook(s.book);
    s.book = book;
    await repo.addCopy({ libraryId: lib.id, bookId: book.id, shelfId: shelf?.id ?? null, thicknessCm: th.manual });
    s.doneShelf = shelf ?? null;
    go('done');
  });
}

// ---------- Événements ----------

async function onClick(e) {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const a = b.dataset.action;
  if (a === 'home') { stopCamera(); return ctxRef.openHome(lib); }
  if (a === 'restart') { s = {}; return go('start'); }
  if (a === 'no-isbn') { s = { manual: { isbn: '' } }; return go('manual'); }
  if (a === 'stop-live') { stopCamera(); return go('start'); }
  if (a === 'live') return openLive(b);
  if (a === 'dup-yes') return openConfirm();
  if (a === 'choose') { s.showList = !s.showList; return updateConfirm(); }
  if (a === 'place-here') return save(b, s.suggestion);
  if (a === 'later') return save(b, null);
  if (a === 'place') {
    const shelf = orderedShelves(s.tree).find((x) => x.id === b.dataset.id);
    if (shelf) return save(b, shelf);
  }
}

async function openLive(button) {
  clearMessage();
  const cam = app().querySelector('#camera');
  const video = app().querySelector('#video');
  button.disabled = true;
  cam.hidden = false;
  try {
    live = await startLiveScan(video, {
      onIsbn: (isbn) => { live = null; navigator.vibrate?.(80); handleIsbn(isbn); },
      onError: (err) => { live = null; cam.hidden = true; button.disabled = false; showError(err.code); },
    });
  } catch (err) {
    console.error('[scan]', err);
    cam.hidden = true;
    button.disabled = false;
    showError(err.code || 'camera_unavailable');
  }
}

async function onChange(e) {
  if (e.target.id !== 'photo') return;
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  clearMessage();
  stopCamera();
  showMessage('ok', t('scan.reading'));
  try {
    const isbn = await readIsbnFromPhoto(file);
    if (isbn) return handleIsbn(isbn);
    showError('photo_no_code');
  } catch (err) {
    console.error('[scan]', err);
    showError(err.code || 'photo_unreadable');
  }
}

function onInput(e) {
  if (e.target.id === 'thickness') {
    s.thicknessText = e.target.value;
    s.thicknessEdited = true;
    updateConfirm();
  }
}

function onSubmit(e) {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'isbn-form') {
    s.typed = f.elements.isbn.value;
    const isbn = normalizeIsbn(s.typed);
    if (!isbn) return showError('bad_isbn');
    return handleIsbn(isbn);
  }
  if (f.id === 'manual-form') {
    const raw = { isbn: f.elements.isbn.value.trim(), title: f.elements.title.value.trim(), author: f.elements.author.value.trim(), pages: f.elements.pages.value.trim() };
    s.manual = raw;
    const isbn = raw.isbn ? normalizeIsbn(raw.isbn) : null;
    if (raw.isbn && !isbn) return showError('bad_isbn');
    if (!raw.title) return showError('title_empty');
    const pages = raw.pages ? Number(raw.pages) : null;
    if (raw.pages && !(Number.isInteger(pages) && pages >= 1 && pages <= 20000)) return showError('bad_pages');
    s.isbn = isbn;
    s.book = { isbn, title: raw.title, authors: raw.author ? [raw.author] : [], pages, cover_url: null, source: 'manual' };
    return openConfirm();
  }
}

// Image de couverture cassée → titre sur fond de couleur.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img?.tagName === 'IMG' && img.dataset.fallback) img.outerHTML = img.dataset.fallback;
}, true);

// Téléphone verrouillé ou appli en arrière-plan : on coupe la caméra.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && live) { stopCamera(); if (view === 'start') render(); }
});

export function renderScan(ctx, library, { cached = false } = {}) {
  ctxRef = ctx;
  lib = library;
  stopCamera();
  if (!cached) { s = {}; view = 'start'; }
  if (view === 'searching') view = 'start';   // un changement de langue pendant une recherche : on repart proprement
  render();
}
