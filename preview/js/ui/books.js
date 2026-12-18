// Page « Mes livres » (étape 7) : liste, recherche, filtre par emplacement, fiche, déplacer, retirer.
// Aucun accès direct aux données : tout passe par js/data/repo.js ; la logique pure est dans js/domain/books.js.
import { repo } from '../data/repo.js';
import { t, getLang } from '../i18n.js';
import { app, esc, showMessage, busy, shelfName } from './dom.js';
import { cover } from './cover.js';
import { buildRows, filterRows, paginate, PAGE_SIZE } from '../domain/books.js';
import { orderedShelves, fits } from '../domain/placement.js';
import { effectiveThickness, roundCm } from '../domain/thickness.js';

let ctxRef = null;
let lib = null;
let data = null;                     // { copies, books, tree } tel que lu en base
let rows = [];
let view = 'list';                   // 'list' | 'detail'
let st = { query: '', place: '', shown: PAGE_SIZE, copyId: null, mode: '', message: null };

const fmt = (n) => roundCm(n).toLocaleString(getLang());
const authorsText = (b) => (b.authors?.length ? b.authors.join(', ') : t('scan.unknownAuthor'));
const placeText = (p) => (p ? [p.roomName, p.cabinetName, shelfName(p.number)].join(' > ') : t('books.noPlace'));
const shelfText = (sh) => [...sh.path, shelfName(sh.number)].join(' > ');

function rebuild() {
  rows = data ? buildRows(data.copies, data.books, data.tree, getLang()) : [];
}

function render() {
  const body = view === 'detail' ? viewDetail() : viewList();   // viewDetail peut revenir à la liste
  app().innerHTML = `<div id="books">
    ${view === 'list' ? `<button class="link back" data-action="home">${t('structure.back')}</button>` : ''}
    ${body}
  </div>`;
  const root = app().querySelector('#books');
  root.onclick = onClick;
  root.oninput = onInput;
  root.onchange = onChange;
  if (view === 'list') updateList();
  if (st.message) { showMessage(st.message.kind, st.message.text); st.message = null; }
}

// ---------- Liste ----------

function placeOptions() {
  const opts = [`<option value="">${esc(t('books.filter.all'))}</option>`, `<option value="none">${esc(t('books.filter.none'))}</option>`];
  for (const r of data?.tree?.rooms ?? []) {
    opts.push(`<option value="r:${r.id}">${esc(r.name)}</option>`);
    for (const c of r.cabinets ?? []) {
      opts.push(`<option value="c:${c.id}">${esc(`${r.name} > ${c.name}`)}</option>`);
      for (const s of c.shelves ?? []) {
        opts.push(`<option value="s:${s.id}">${esc(`${r.name} > ${c.name} > ${shelfName(s.number)}`)}</option>`);
      }
    }
  }
  return opts.join('');
}

function viewList() {
  if (!rows.length) {
    return `<h1>${t('books.title')}</h1>
      <div id="msg" class="msg" role="alert" hidden></div>
      <div class="empty">${t('books.empty')}</div>
      <button class="big" data-action="scan">${t('home.scan')}</button>`;
  }
  return `<h1>${t('books.title')}</h1>
    <div id="msg" class="msg" role="alert" hidden></div>
    <div class="filters">
      <label class="sr-label">${t('books.search')}
        <input id="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="${esc(t('books.searchPlaceholder'))}" value="${esc(st.query)}"></label>
      <label class="sr-label">${t('books.filter.label')}
        <select id="place">${placeOptions()}</select></label>
    </div>
    <p class="hint" id="count"></p>
    <ul class="booklist" id="list"></ul>
    <button class="secondary" id="more" data-action="more" hidden></button>`;
}

// Mise à jour de la liste seule (recherche instantanée sans redessiner le champ de saisie).
function updateList() {
  const root = app().querySelector('#books');
  const sel = root.querySelector('#place');
  if (!sel) return;
  // Filtre devenu invalide (étagère retirée entre-temps) → « Tous ».
  if (st.place && ![...sel.options].some((o) => o.value === st.place)) st.place = '';
  sel.value = st.place;
  const found = filterRows(rows, { query: st.query, place: st.place });
  const { visible, more } = paginate(found, st.shown);
  // Singulier : 0 et 1 en français, 1 seulement en anglais.
  const one = getLang() === 'fr' ? found.length < 2 : found.length === 1;
  root.querySelector('#count').textContent = t(one ? 'books.count.one' : 'books.count.other', { n: found.length, total: rows.length });
  root.querySelector('#list').innerHTML = visible.length
    ? visible.map((r) => `<li><button class="bookrow" data-action="open" data-id="${r.copyId}">
        ${cover(r.book, 'small')}
        <span class="bookrow-text"><span class="btitle">${esc(r.book.title)}</span>
        <span class="bauthor">${esc(authorsText(r.book))}</span>
        <span class="bplace${r.place ? '' : ' none'}">${esc(placeText(r.place))}</span></span></button></li>`).join('')
    : `<li class="empty">${t('books.noMatch')}</li>`;
  const btn = root.querySelector('#more');
  btn.hidden = more === 0;
  btn.textContent = t('books.more', { n: Math.min(more, PAGE_SIZE) });
}

// ---------- Fiche ----------

const currentRow = () => rows.find((r) => r.copyId === st.copyId) || null;

function viewDetail() {
  const r = currentRow();
  if (!r) { view = 'list'; return viewList(); }
  const b = r.book;
  const th = effectiveThickness({ manual: r.thicknessCm, pages: b.pages });
  const details = [
    b.pages ? t('scan.pages', { n: b.pages }) : null,
    t(r.thicknessCm != null ? 'books.thicknessManual' : 'books.thicknessEstimated', { cm: fmt(th) }),
    b.isbn ? `ISBN ${b.isbn}` : null,
  ].filter(Boolean);
  return `<button class="link back" data-action="list">${t('books.backToList')}</button>
    <div class="detail">${cover(b, 'large')}
      <div class="btitle">${esc(b.title)}</div>
      <div class="bauthor">${esc(authorsText(b))}</div>
      ${details.map((d) => `<div class="bmeta">${esc(d)}</div>`).join('')}
    </div>
    <div id="msg" class="msg" role="alert" hidden></div>
    <div class="suggest${r.place ? '' : ' none'}"><span>${t('books.place')}</span><strong>${esc(placeText(r.place))}</strong></div>
    ${st.mode === 'move' ? viewMove(r, th) : ''}
    ${st.mode === 'remove' ? `<div class="confirm"><p>${esc(t('books.confirmRemove', { title: b.title }))}</p>
      <div class="actions"><button class="danger" data-action="remove-yes">${t('books.removeYes')}</button>
      <button class="secondary" data-action="cancel">${t('structure.cancel')}</button></div></div>` : ''}
    ${st.mode ? '' : `<div class="stack">
      <button data-action="move">${t('books.move')}</button>
      <button class="secondary danger-text" data-action="remove">${t('books.remove')}</button>
    </div>`}`;
}

function viewMove(r, th) {
  const shelves = orderedShelves(data.tree);
  const items = shelves.map((sh) => {
    const here = sh.id === r.shelfId;
    const ok = here || fits(sh, th);
    const meta = here ? t('books.current') : t(ok ? 'scan.free' : 'scan.freeTight', { free: fmt(Math.max(0, sh.free)) });
    return `<li><button class="secondary shelf${ok ? '' : ' tight'}" data-action="move-to" data-id="${sh.id}"${here ? ' disabled' : ''}>
      <span>${esc(shelfText(sh))}</span><span class="meta">${esc(meta)}</span></button></li>`;
  });
  return `<h2>${t('books.moveTitle')}</h2>
    ${shelves.length ? `<ul class="shelves">${items.join('')}</ul>` : `<p>${t('scan.noShelves')}</p>`}
    <div class="stack">
      ${r.shelfId ? `<button class="secondary" data-action="move-to" data-id="">${t('books.moveNone')}</button>` : ''}
      <button class="link" data-action="cancel">${t('structure.cancel')}</button>
    </div>`;
}

// ---------- Données ----------

async function reload() {
  data = await repo.loadMyBooks(lib.id);
  rebuild();
}

async function load() {
  app().innerHTML = `<p>${t('common.loading')}</p>`;
  try {
    await reload();
    render();
  } catch (e) {
    app().innerHTML = `<button class="link back" id="home">${t('structure.back')}</button>
      <div class="msg error" role="alert">${esc(errText(e.code))}</div>
      <button id="retry">${t('common.retry')}</button>`;
    app().querySelector('#retry').onclick = load;
    app().querySelector('#home').onclick = () => ctxRef.openHome(lib);
  }
}

function errText(code) {
  const key = `err.${code}`;
  return t(key) !== key ? t(key) : t('err.unknown');
}

// Après une écriture : on relit tout (l'emplacement et la place libre doivent refléter la base).
async function afterWrite(okKey, vars) {
  try { await reload(); } catch (e) { st.message = { kind: 'error', text: errText(e.code) }; }
  if (okKey) st.message = { kind: 'ok', text: t(okKey, vars) };
  render();
}

// ---------- Événements ----------

async function onClick(e) {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const a = b.dataset.action;
  if (a === 'home') return ctxRef.openHome(lib);
  if (a === 'scan') return ctxRef.openScan(lib);
  if (a === 'more') { st.shown += PAGE_SIZE; return updateList(); }
  if (a === 'open') { st.copyId = b.dataset.id; st.mode = ''; view = 'detail'; render(); return window.scrollTo?.(0, 0); }
  if (a === 'list') { view = 'list'; st.mode = ''; return render(); }
  if (a === 'move' || a === 'remove') { st.mode = a; return render(); }
  if (a === 'cancel') { st.mode = ''; return render(); }
  if (a === 'move-to') {
    const r = currentRow();
    if (!r) return;
    const shelfId = b.dataset.id || null;
    await busy(b, async () => {
      await repo.moveCopy(r.copyId, shelfId);
      st.mode = '';
      const target = shelfId ? orderedShelves(data.tree).find((x) => x.id === shelfId) : null;
      await afterWrite(target ? 'books.moved' : 'books.movedNone', { path: target ? shelfText(target) : '' });
    });
    return;
  }
  if (a === 'remove-yes') {
    const r = currentRow();
    if (!r) return;
    await busy(b, async () => {
      await repo.removeCopy(r.copyId);
      st.mode = '';
      view = 'list';
      await afterWrite('books.removed', { title: r.book.title });
    });
  }
}

function onInput(e) {
  if (e.target.id === 'q') { st.query = e.target.value; st.shown = PAGE_SIZE; updateList(); }
}

function onChange(e) {
  if (e.target.id === 'place') { st.place = e.target.value; st.shown = PAGE_SIZE; updateList(); }
}

export function renderBooks(ctx, library, { cached = false } = {}) {
  ctxRef = ctx;
  lib = library;
  if (cached && data) { rebuild(); return render(); }   // changement de langue : on garde l'état
  view = 'list';
  st = { query: '', place: '', shown: PAGE_SIZE, copyId: null, mode: '', message: null };
  return load();
}
