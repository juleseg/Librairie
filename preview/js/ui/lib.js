// Interface principale : Ma maison (recherche, meubles), un meuble (étagères visuelles), Scanner et Amis.
// Deux onglets et le scan au milieu (0.24.0, D-042) ; fiches et réglages en panneau qui monte du bas.
// Données : js/data/library.js (en mémoire) qui écrit par js/data/repo.js.
import { repo } from '../data/repo.js';
import { t, getLang, setLang } from '../i18n.js';
import { app, esc } from './dom.js';
import { cover, colorFor, hash, setCoverLookup } from './cover.js';
import { createLibrary } from '../data/library.js';
import { normalize } from '../domain/books.js';
import { isbn13to10, isbnQuery, isbnSearchText } from '../books/isbn.js';
import { installMode, promptInstall } from '../pwa.js';
import { DASHBOARD, ticketUrl, MESSAGES_URL, NOTIFS_URL } from '../sso.js';
import { pushSupported, pushState, enablePush, disablePush, refreshPush, forgetPush, onPushOpen } from '../push.js';
import { scanView, stopScan, scanClick, scanSubmit } from './scan.js';
import { openImport, importClick, importChange } from './import.js';
import { openShare, shareClick } from './sharing.js';
import { bookChanges } from '../domain/bookedit.js';
import { SHELF_COUNT } from '../domain/shelves.js';
import { friendsView, friendView, friendsClick, friendsSubmit, friendsInput, openLend, openProfile, startBadge, resetFriends, knownBook, PEOPLE, day } from './friends.js';

let ctx = null;
export let L = null;                               // librairie ouverte (données)
export const S = { view: 'house', cabinetId: null, focus: null, reorder: null, q: '', target: null, fq: '' };

// ---------- Réglages d'affichage (propres à cet appareil) ----------
const VIEW_KEY = 'lib-view';
export const prefs = (() => { try { return { mode: 'cover', rooms: null, ...JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') }; } catch { return { mode: 'cover', rooms: null }; } })();
const savePrefs = () => { try { localStorage.setItem(VIEW_KEY, JSON.stringify(prefs)); } catch { /* stockage indisponible */ } };
// Pièces : masquées tant que je n'en ai qu'une chez moi, sauf si l'utilisateur a choisi.
export const roomsOn = () => (prefs.rooms ?? (L?.rooms.filter((r) => r.libId === L.lib.id).length > 1));

// ---------- Petits outils ----------
const $ = (sel) => document.querySelector(sel);
export const errText = (code) => { const k = `err.${code}`; const s = t(k); return s !== k ? s : t('err.unknown'); };
export const authorsText = (b) => (b.authors?.length ? b.authors.join(', ') : t('scan.unknownAuthor'));
export function where(it) {
  if (it?.loan) return it.loan.name ? t('loan.lentTo', { name: it.loan.name, date: day(it.loan.lentOn) }) : t('loan.lentSince', { date: day(it.loan.lentOn) });
  const p = it?.shelfId ? L.place(it.shelfId) : null;
  if (!p) return t('lib.later');
  return shelfPath(p.shelf.id);
}
export function shelfPath(shelfId) {
  const p = L.place(shelfId);
  if (!p) return '';
  return [roomsOn() ? p.room.name : null, p.cabinet.name, t('shelf.name', { n: p.shelf.number })].filter(Boolean).join(' · ');
}
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const ICON = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
  addPerson: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6.2 6.5-6.2s6.5 2.6 6.5 6.2M19 8v6M16 11h6"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/></svg>',
  go: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  house: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V5h5v15M9 20V8h5v12M14 20l3-14 4 1-3 13"/><path d="M2 20h20"/></svg>',
  scan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3"/><path d="M8 9v6M11 9v6M13.5 9v6M16 9v6"/></svg>',
};

// Petite image d'un meuble : ses étagères avec leurs premières couvertures. hi = copyId à montrer.
// pick : chaque étagère se touche pour y ranger un livre.
export function mini(cabinet, hi = null, pick = false) {
  const max = pick ? 16 : 10;
  const rows = cabinet.shelves.map((s) => {
    let list = L.onShelf(s.id);
    const at = hi ? list.findIndex((i) => i.copyId === hi) : -1;
    if (at >= max) list = list.slice(at - max + 2);   // le livre à montrer reste visible
    const imgs = list.slice(0, max).map((i) => `<span class="${i.copyId === hi ? 'hi' : ''}">${cover(i.book, 'xs')}</span>`).join('');
    return pick
      ? `<button type="button" class="r" data-pick="${s.id}" aria-label="${esc(shelfPath(s.id))}"><b>${s.number}</b>${imgs}</button>`
      : `<div class="r${at >= 0 ? ' hi' : ''}">${imgs}</div>`;
  }).join('');
  return `<div class="mini${pick ? ' pick' : ''}">${rows}</div>`;
}
export const count = (n) => t(n === 1 ? 'lib.count.one' : 'lib.count.other', { n });
export const initial = (name) => (String(name || '?').trim().charAt(0) || '?').toUpperCase();
export const avatar = (name) => `<span class="av" style="background:${colorFor(name)}" title="${esc(name)}">${esc(initial(name))}</span>`;
export const pills = (people) => `<span class="pills">${people.map((p) => avatar(p.name)).join('')}</span>`;
// Lignes d'un panneau, dans un cadre <div class="grp">.
export const rowGo = (attrs, label, sub = '') => `<button type="button" class="rw" ${attrs}><span class="tx"><b>${label}</b>${sub ? `<i>${sub}</i>` : ''}</span>${ICON.go}</button>`;
export const rowSwitch = (attrs, on, label, sub = '', disabled = false) => `<button type="button" class="rw" role="switch" aria-checked="${on}" ${attrs}${disabled ? ' disabled' : ''}><span class="tx"><b>${label}</b><i>${sub}</i></span><span class="sw"></span></button>`;
export const rowBtn = (attrs, label, cls = '') => `<button type="button" class="rw ${cls}" ${attrs}><span class="tx"><b>${label}</b></span></button>`;

// ---------- Point d'entrée ----------
export async function renderLib(c, lib, opts = {}) {
  ctx = c;
  if (!L || L.lib.id !== lib.id || opts.reload) {
    document.body.classList.add('in');
    app().innerHTML = `<p class="loading">${t('common.loading')}</p>`;
    L?.stop();
    L = createLibrary(lib, (c.libraries || []).filter((x) => x.id !== lib.id));
    try { await L.load(); } catch (e) {
      L = null;
      app().innerHTML = `<div class="msg error" role="alert">${esc(errText(e.code))}</div>
        <div class="stack"><button id="retry">${t('common.retry')}</button>
        <button class="secondary" id="out">${t('home.logout')}</button></div>`;
      app().querySelector('#retry').onclick = () => renderLib(c, lib, { reload: true });
      app().querySelector('#out').onclick = logout;
      return;
    }
    setCoverLookup((id) => L?.items.find((i) => i.book.id === id)?.book || knownBook(id));
    // Ouverte depuis une notification du téléphone : directement dans Amis.
    const fromPush = new URLSearchParams(location.search).get('tab') === 'friends';
    if (fromPush) history.replaceState(history.state, '', location.pathname);
    S.view = opts.view || (fromPush ? 'friends' : 'house'); S.target = null; S.q = ''; stopReorder();
    refreshPush().catch(() => {});
    // Fiches encore incomplètes : complétées en arrière-plan, une fois pour tous les comptes.
    const opened = L;
    setTimeout(() => opened.completeSome(), 5000);
  }
  mount();
}

function mount() {
  document.body.classList.add('in');
  app().innerHTML = `<div class="lib" id="lib">
    <div class="lhead"><a class="nuage" href="${DASHBOARD}/" aria-label="${esc(t('nuage.back'))}" title="nuagepean"><img src="icons/nuagepean.svg" alt="" width="28" height="28"></a><header class="lh" id="lh"></header></div>
    <div class="lm" id="lm"></div>
    <nav class="ln" aria-label="${esc(t('lib.nav'))}">
      <button type="button" id="n-house" data-go="house">${ICON.house}<span>${t('lib.tab.house')}</span></button>
      <button type="button" id="n-scan" class="scanbtn" data-go="scan" aria-label="${esc(t('lib.tab.scan'))}">${ICON.scan}</button>
      <button type="button" id="n-friends" data-go="friends">${PEOPLE}<span>${t('friends.tab')}</span><i class="dot" hidden></i></button>
    </nav>
    <div class="reoact" id="reoact" hidden><button type="button" class="btn alt" id="b-reocancel">${t('structure.cancel')}</button><button type="button" class="btn" id="b-done">${t('lib.done')}</button></div>
    <div class="veil" id="veil"></div>
    <div class="sheet" id="sheet" role="dialog" aria-modal="true" tabindex="-1"></div>
    <div class="toast" id="toast" role="status"><span></span><button type="button" id="t-undo">${t('lib.undo')}</button></div>
  </div>`;
  const root = $('#lib');
  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('contextmenu', (e) => { if (e.target.closest('.bk,.spine,.reo')) e.preventDefault(); });
  render();
  startBadge();
  if (ctx.flash) { toast(ctx.flash); ctx.flash = null; }
}

export function render() {
  if (!$('#lib')) return;
  if (S.view !== 'scan') stopScan();
  document.querySelectorAll('.ln [data-go]').forEach((b) => b.removeAttribute('aria-current'));
  const tab = { house: '#n-house', cabinet: '#n-house', scan: '#n-scan', friends: '#n-friends', friend: '#n-friends' }[S.view];
  $(tab)?.setAttribute('aria-current', 'page');
  const lm = $('#lm');
  $('#reoact').hidden = !(S.view === 'cabinet' && S.reorder);   // prend la place des onglets pendant le tri
  lm.innerHTML = '';
  ({ house: houseView, cabinet: cabinetView, scan: () => scanView(), friends: () => friendsView({ reload: true }), friend: friendView })[S.view]();
  if (S.view !== 'cabinet') lm.scrollTop = 0;
}

// Les vues « meuble » et les panneaux s'empilent dans l'historique : le bouton Retour du téléphone les ferme.
export function go(view, extra = {}) {
  if (reorderDirty()) return askReorder(() => go(view, extra));
  stopReorder();
  const depth = { cabinet: 1, friend: 1 };
  const deeper = (depth[view] || 0) > (depth[S.view] || 0);
  Object.assign(S, { view }, extra);
  if (deeper) history.pushState({ lib: view }, '');
  render();
}
// Bouton Retour du téléphone : ferme le panneau ouvert, sinon revient de la vue « meuble » à la maison.
onPushOpen(() => { if ($('#lib')) { closeSheet(); go('friends'); } });

window.addEventListener('popstate', () => {
  if (!$('#lib')) return;
  if ($('#sheet').classList.contains('open')) {
    closeSheet();
    if (['cabinet', 'friend'].includes(S.view)) history.pushState({ lib: S.view }, '');
    return;
  }
  if (S.view === 'cabinet' && reorderDirty()) {   // ordre pas encore enregistré : on reste et on demande
    history.pushState({ lib: 'cabinet' }, '');
    return askReorder(leaveCabinet);
  }
  if (S.view === 'cabinet') { S.view = 'house'; stopReorder(); render(); }
  else if (S.view === 'friend') { S.view = 'friends'; render(); }
});

// ---------- Ma maison ----------
const HIDDEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-3 3.4M6.6 6.6C4.3 8.1 3 12 3 12s4 6 9 6c1.6 0 3-.4 4.3-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
const cardOf = (c) => {
  const sh = L.shareOf(c);
  return `<button type="button" class="card" data-cabinet="${c.id}">${mini(c)}<b>${esc(c.name)}${c.hidden ? ` <span class="hid" title="${esc(t('friends.hiddenBadge'))}">${HIDDEN}</span>` : ''}</b>
    <span class="ft"><i>${esc(count(L.inCabinet(c.id)))}</i>${sh ? pills(sh.others) : ''}</span></button>`;
};

function houseView() {
  $('#lh').innerHTML = `<h1>${t('lib.house')}</h1>
    <button type="button" class="ib" id="b-set" aria-label="${esc(t('lib.settings'))}">${ICON.sliders}</button>`;
  $('#lm').innerHTML = `<div class="search">${ICON.search}<input id="q" type="search" autocomplete="off" placeholder="${esc(t('lib.search'))}" aria-label="${esc(t('lib.search'))}" value="${esc(S.q)}"></div>
    <div id="invites"></div><div id="house"></div>`;
  drawHouse();
  showInvitations();
}
// Sous le champ de recherche : les meubles, ou les livres trouvés.
function drawHouse() {
  $('#house').innerHTML = S.q.trim() ? searchResults() : `${laterStrip()}${L.cabinets().length ? houseCards() : welcome()}`;
}
function laterStrip() {
  const un = L.unplaced();
  return un.length ? `<section class="later"><div class="hd"><span>${t('lib.later')}</span><span class="hint">${un.length}</span></div>
    <div class="strip">${un.map((i) => `<button type="button" data-open="${i.copyId}" aria-label="${esc(i.book.title)}">${cover(i.book, 'sm')}</button>`).join('')}</div></section>` : '';
}
const welcome = () => `<div class="welcome"><div class="shelfart" aria-hidden="true"><i></i><i></i><i></i></div>
  <h2>${t('lib.empty.title')}</h2><p>${t('lib.empty.help')}</p>
  <button type="button" class="btn" id="b-add">${t('lib.addCabinet')}</button></div>`;
function houseCards() {
  const add = `<button type="button" class="card add" id="b-add">+ ${t('lib.cabinet')}</button>`;
  // Mes meubles d'abord, puis ceux des amis chez qui je range.
  const all = L.cabinets();
  const mine = all.filter((c) => L.isMine(c)).sort((a, b) => a.order - b.order);
  const theirs = all.filter((c) => !L.isMine(c));
  const cards = (list, more = '') => `<div class="cards">${list.map(cardOf).join('')}${more}</div>`;
  let h;
  if (roomsOn()) {
    // Un meuble partagé à part reste affiché dans sa pièce (même nom, autre librairie en base).
    const rooms = new Map(L.rooms.filter((r) => r.libId === L.lib.id).map((r) => [r.name, []]));
    for (const c of mine) { const n = L.room(c.roomId).name; rooms.set(n, [...(rooms.get(n) || []), c]); }
    const names = [...rooms.keys()];
    h = names.map((n, i) => `<div class="room">${esc(n)}</div>${cards(rooms.get(n), i === names.length - 1 ? add : '')}`).join('') || cards([], add);
  } else h = cards(mine, add);
  const hosts = [...new Set(theirs.map((c) => L.shareOf(c)?.hostName || ''))];
  h += hosts.map((n) => `<div class="room">${esc(t('friends.at', { name: n }))}</div>${cards(theirs.filter((c) => (L.shareOf(c)?.hostName || '') === n))}`).join('');
  const sh = L.homeShare();
  if (!mine.length) return h;
  return `${h}<div class="pad"><button type="button" class="btn alt wide" id="b-sharehome">${ICON.addPerson} ${esc(sh ? t('share.homeWith', { names: names(sh.guests) }) : t('share.home'))}</button></div>`;
}
export const names = (people) => new Intl.ListFormat(getLang(), { type: 'conjunction' }).format(people.map((p) => p.name));

function searchResults() {
  const q = normalize(isbnQuery(S.q));
  const coll = new Intl.Collator(getLang(), { sensitivity: 'base' });
  const list = L.items.filter((it) => normalize(`${it.book.title} ${authorsText(it.book)} ${isbnSearchText(it.book.isbn)}`).includes(q))
    .sort((a, b) => coll.compare(a.book.title, b.book.title));
  if (!list.length) return `<p class="hint pad">${t(L.items.length ? 'lib.search.none' : 'lib.search.empty')}</p>`;
  return list.slice(0, 100).map((it) => `<button type="button" class="li" data-open="${it.copyId}">
    <div class="c">${cover(it.book, 'sm')}</div><div><b>${esc(it.book.title)}</b><i>${esc(where(it))}</i></div></button>`).join('');
}

async function showInvitations() {
  let list = [];
  try { list = await repo.myInvitations(); } catch { return; }
  const box = $('#invites');
  if (!box || !list.length) return;
  box.innerHTML = list.map((i) => `<div class="invite"><span>${esc(t('home.invited', { owner: i.ownerName, name: i.libraryName }))}</span>
    <button type="button" class="btn alt" data-invite="${esc(i.token)}">${t('home.seeInvite')}</button></div>`).join('');
}

// ---------- Un meuble ----------
function coverBtn(it) {
  const b = it.book;
  return `<button type="button" class="bk${S.focus === it.copyId ? ' focus' : ''}" data-copy="${it.copyId}" aria-label="${esc(`${b.title}, ${authorsText(b)}`)}">${cover(b, 'md')}</button>`;
}
function spineBtn(it) {
  const b = it.book;
  const w = Math.max(18, Math.min(46, Math.round((b.pages || 250) / 22) + 12));
  const h = 128 + (hash(b.title) % 34);
  return `<button type="button" class="spine${S.focus === it.copyId ? ' focus' : ''}" data-copy="${it.copyId}" style="width:${w}px;height:${h}px;background:${colorFor(b.title)}" aria-label="${esc(`${b.title}, ${authorsText(b)}`)}"><span>${esc(b.title)}</span></button>`;
}
const reoItems = (list) => list.map((i) => `<div class="ri" data-rid="${i.copyId}">${cover(i.book, 'sm')}</div>`).join('');

function cabinetView() {
  const c = L.cabinet(S.cabinetId);
  if (!c) { S.view = 'house'; return houseView(); }
  const sh = L.shareOf(c);
  $('#lh').innerHTML = `<button type="button" class="ib" id="b-back" aria-label="${esc(t('lib.back'))}">${ICON.back}</button>
    <h1 class="sm">${esc(c.name)}</h1>
    ${S.reorder ? '' : `${L.isMine(c) ? `<button type="button" class="btn sm pill" data-share="${c.id}">${ICON.addPerson} ${t('share.button')}</button>` : ''}
    <button type="button" class="ib" id="b-edit" aria-label="${esc(t('lib.editCabinet'))}">${ICON.more}</button>`}`;
  const band = sh && !S.reorder ? `<button type="button" class="withb" data-share="${c.id}">${pills(sh.others)}<span>${t('share.band', { names: `<b>${esc(names(sh.others))}</b>` })}</span></button>` : '';
  let h = `${band}<div class="wall">`;
  for (const s of c.shelves) {
    const list = L.onShelf(s.id);
    let inner;
    if (S.reorder === s.id) {
      inner = `<div class="reobar"><span class="hint">${t('lib.reorder.help')}</span></div>
        <div class="reo" id="reo" data-shelf="${s.id}">${reoItems(order ? order.map((id) => L.item(id)).filter(Boolean) : list)}</div>`;
    } else {
      // Au bout de chaque étagère : « + » pour y ranger d'autres livres en les scannant.
      const add = `<button type="button" class="addbk" data-fill="${s.id}" aria-label="${esc(t('lib.addHere', { n: s.number }))}">+</button>`;
      inner = `<div class="row${prefs.mode === 'spine' ? ' flat' : ''}">${list.map(prefs.mode === 'spine' ? spineBtn : coverBtn).join('')}${add}</div>`;
    }
    h += `<section class="shelf" data-shelf="${s.id}" aria-label="${esc(t('shelf.name', { n: s.number }))}"><span class="num">${s.number}</span>${inner}<div class="plank"></div></section>`;
  }
  $('#lm').innerHTML = `${h}</div>`;
  if (S.focus) {
    const el = document.querySelector(`[data-copy="${CSS.escape(S.focus)}"]`);
    if (el) {
      el.closest('.shelf').scrollIntoView({ block: 'center' });
      const row = el.parentElement;
      row.scrollLeft = el.offsetLeft - row.clientWidth / 2 + el.offsetWidth / 2;
    }
    const id = S.focus;
    setTimeout(() => { if (S.focus === id) S.focus = null; document.querySelectorAll('.focus').forEach((e) => e.classList.remove('focus')); }, 2600);
  }
}

// ---------- Panneaux ----------
export function openSheet(html) {
  const sh = $('#sheet');
  const wasOpen = sh.classList.contains('open');
  sh.innerHTML = `<div class="grab"></div>${html}`;
  sh.classList.add('open');
  $('#veil').classList.add('open');
  sh.scrollTop = 0;
  if (!wasOpen) sh.focus({ preventScroll: true });
}
export function closeSheet() {
  const sh = $('#sheet');
  if (!sh?.classList.contains('open')) return;
  sh.classList.remove('open');
  $('#veil').classList.remove('open');
  sh.innerHTML = '';
}

let pickCb = null;
// it : le livre à ranger (celui de quelqu'un d'autre ne va que là où cette personne le voit).
export function openPicker(title, cb, it = null) {
  pickCb = cb;
  const list = L.cabinets().filter((c) => L.canHold(c, it)).sort((a, b) => L.isMine(b) - L.isMine(a));
  if (!list.length) {
    openSheet(`<h2>${esc(title)}</h2><p class="hint">${t('lib.pick.none')}</p><button type="button" class="btn wide" id="b-add">${t('lib.addCabinet')}</button>`);
    return;
  }
  openSheet(`<h2>${esc(title)}</h2><p class="hint">${t('lib.pick.help')}</p><div class="picklist">${list.map((c) => `<div class="pm"><b>${esc((roomsOn() ? `${L.room(c.roomId)?.name} · ` : '') + c.name)}</b>${mini(c, null, true)}</div>`).join('')}</div>`);
}

let bookOpen = { id: null, more: false, blurb: false };   // parties dépliées de la fiche ouverte
export function openBook(copyId, { more = false, del = false } = {}) {
  const it = L.item(copyId);
  if (!it) return closeSheet();
  const b = it.book;
  const p = L.place(it.shelfId);
  bookOpen = { id: copyId, more, blurb: bookOpen.id === copyId && bookOpen.blurb };
  const owner = L.ownerName(it);
  const read = L.isRead(b.id);
  if (del) {
    openSheet(`<h2>${t('lib.remove')}</h2><p>${esc(t('lib.remove.confirm', { title: b.title }))}</p>
      <div class="col"><button type="button" class="btn warn wide" data-del="${it.copyId}">${t('lib.remove.yes')}</button><button type="button" class="btn alt wide" data-open="${it.copyId}">${t('lib.no')}</button></div>`);
    return;
  }
  openSheet(`<div class="bhead"><div class="c">${cover(b, 'lg')}</div><div><h2>${esc(b.title)}</h2><div class="au">${esc(authorsText(b))}</div>
      ${p && !it.loan ? `<button type="button" class="where lnkw" data-see="${it.copyId}">${esc(where(it))}</button>` : `<div class="where">${esc(where(it))}</div>`}
      ${it.loan ? `<div class="meta">${esc(t('loan.placeKept', { place: p ? shelfPath(p.shelf.id) : t('lib.later') }))}</div>` : ''}
      ${it.loan?.note ? `<div class="meta loannote">${esc(it.loan.note)}</div>` : ''}
      ${owner ? `<div class="meta">${esc(t('share.bookOf', { name: owner }))}</div>` : ''}</div></div>
    <div class="row2">${it.loan ? '' : `<button type="button" class="btn" data-place="${it.copyId}">${t(p ? 'lib.move' : 'lib.place')}</button>`}
      ${it.loan ? `${it.loan.mine ? `<button type="button" class="btn" data-giveback="${it.copyId}">${t('loan.returned')}</button>` : ''}${it.loan.borrower ? `<button type="button" class="btn alt" data-askback="${it.loan.id}"${it.loan.returnAsked ? ' disabled' : ''}>${t(it.loan.returnAsked ? 'loan.askedBackShort' : 'loan.askBack')}</button>` : it.loan.mine ? `<button type="button" class="btn alt" data-editloan="${it.copyId}">${t('loan.edit')}</button>` : ''}`
    : `<button type="button" class="btn alt" data-lend="${it.copyId}">${t('loan.lend')}</button>`}</div>
    <div class="bbar"><button type="button" class="btn alt sm pill${read ? ' on' : ''}" data-read="${it.copyId}" aria-pressed="${read}">${read ? '✓ ' : ''}${t(read ? 'read.label' : 'read.mark')}</button>
      <button type="button" class="lnk" id="b-sum" aria-expanded="${bookOpen.blurb}" aria-controls="b-blurb">${t('lib.blurb.open')}</button>
      <button type="button" class="ib" id="b-bmore" aria-label="${esc(t('lib.options'))}" aria-expanded="${more}">${ICON.more}</button></div>
    <div class="blurb" id="b-blurb" data-book="${esc(b.id)}" hidden></div>
    <div class="grp" id="b-opts"${more ? '' : ' hidden'}>
      ${rowBtn(`data-editbook="${it.copyId}"`, t('book.edit'))}
      ${rowSwitch(`data-hidebook="${it.copyId}"`, !!it.hidden || !!p?.cabinet.hidden, t('friends.hide'), p?.cabinet.hidden ? t('friends.hideBookCab') : '', !!p?.cabinet.hidden)}
      ${rowBtn(`data-askdel="${it.copyId}"`, t('lib.remove'), 'red')}</div>`);
  if (bookOpen.blurb) showDetails(b);
}

// Résumé (4e de couverture), éditeur, année, collection : dans la base commune, sinon cherchés une fois.
async function showDetails(book) {
  const box = $('#b-blurb');
  box.hidden = false;
  if (book.isbn && !book.detailsAt) box.innerHTML = `<p class="hint"><span class="spin" aria-hidden="true"></span>${t('lib.blurb.loading')}</p>`;
  const d = await L.completeBook(book).catch(() => book);
  if (!box.isConnected || box.dataset.book !== book.id) return;   // fiche fermée ou autre livre entre-temps
  const pub = [d.publisher, d.year, d.collection, d.pages ? t('scan.pages', { n: d.pages }) : null].filter(Boolean).join(' · ');
  const isbn = d.isbn ? `ISBN ${d.isbn}${isbn13to10(d.isbn) ? ` (${isbn13to10(d.isbn)})` : ''}` : t('book.noIsbn');
  const src = [d.source ? t('lib.source', { name: t(`source.${d.source}`) }) : null, d.summarySource ? t('lib.blurb.source', { name: t(`source.${d.summarySource}`) }) : null].filter(Boolean).join(' · ');
  box.innerHTML = `${d.summary ? `<p class="txt">${esc(d.summary).replace(/\n\n/g, '<br><br>')}</p>` : `<p class="hint">${t('lib.blurb.none')}</p>`}
    <p class="hint">${[pub, isbn, src].filter(Boolean).map(esc).join('<br>')}</p>`;
}

// Corriger la fiche d'un livre : la correction vaut pour tous les comptes (base commune, 0.22.0).
function openEditBook(copyId) {
  const it = L.item(copyId);
  if (!it) return closeSheet();
  const b = it.book;
  const v = (x) => esc(x ?? '');
  openSheet(`<h2>${t('book.edit')}</h2><p class="hint">${t('book.edit.help')}</p><form id="f-book" data-copy="${it.copyId}" novalidate>
    ${b.isbn ? `<p class="hint">ISBN ${esc(b.isbn)}</p>` : `<label class="fld">${t('scan.field.isbn')}<input id="k-isbn" autocapitalize="characters" maxlength="20" autocomplete="off"></label>`}
    <label class="fld">${t('scan.field.title')}<input id="k-title" maxlength="500" autocomplete="off" value="${v(b.title)}"></label>
    <label class="fld">${t('book.authors')}<input id="k-authors" maxlength="1000" autocomplete="off" value="${v((b.authors || []).join(', '))}"></label>
    <label class="fld">${t('book.publisher')}<input id="k-publisher" maxlength="200" autocomplete="off" value="${v(b.publisher)}"></label>
    <label class="fld">${t('book.year')}<input id="k-year" inputmode="numeric" maxlength="4" autocomplete="off" value="${v(b.year)}"></label>
    <label class="fld">${t('book.collection')}<input id="k-collection" maxlength="300" autocomplete="off" value="${v(b.collection)}"></label>
    <label class="fld">${t('book.pages')}<input id="k-pages" inputmode="numeric" maxlength="5" autocomplete="off" value="${v(b.pages)}"></label>
    <label class="fld">${t('lib.blurb')}<textarea id="k-summary" rows="6" maxlength="8000">${v(b.summary)}</textarea></label>
    <p class="err" id="f-err" hidden></p><div class="row2"><button type="submit" class="btn">${t('structure.save')}</button><button type="button" class="btn alt" data-open="${it.copyId}">${t('book.cancel')}</button></div></form>`);
}

// ---------- Réglages ----------
async function openSettings() {
  openSheet(`<h2>${t('lib.settings')}</h2>
    <div class="grp">${rowSwitch('data-fset="share"', true, t('fset.share'), '', true)}
      ${pushSupported() ? rowSwitch('id="b-push"', false, t('push.short'), '', true) : ''}
      ${ext(NOTIFS_URL, t('push.settings'))}</div>
    <div class="grp">${rowGo('data-set="show"', t('set.show'), t('set.show.sub'))}
      ${rowGo('data-set="me"', t('set.me'), t('set.me.sub'))}
      ${rowGo('id="b-import"', t('set.import'), t('set.import.sub'))}
      ${rowGo('data-set="help"', t('set.help'), t('set.help.sub'))}</div>
    <button type="button" class="btn alt wide" id="b-logout">${t('home.logout')}</button>`);
  if (pushSupported()) pushState().then(showPushState);
  const p = await repo.myProfile().catch(() => null);
  const sw = $('#sheet [data-fset="share"]');
  if (sw && p) { sw.disabled = false; sw.setAttribute('aria-checked', String(p.shareBooks)); }
}
export const setTitle = (label) => `<div class="shh"><button type="button" class="ib" id="b-setback" aria-label="${esc(t('lib.back'))}">${ICON.back}</button><h2>${label}</h2></div>`;

function openDisplay() {
  const mine = L.rooms.filter((r) => r.libId === L.lib.id);
  openSheet(`${setTitle(t('set.show'))}
    <div class="seg"><button type="button" data-mode="cover" aria-pressed="${prefs.mode === 'cover'}">${t('lib.set.covers')}</button><button type="button" data-mode="spine" aria-pressed="${prefs.mode === 'spine'}">${t('lib.set.spines')}</button></div>
    <div class="grp">${rowSwitch('data-sw="rooms"', roomsOn(), t('lib.set.rooms'), t('lib.set.roomsHelp'))}
      ${roomsOn() ? `${mine.map((r) => rowGo(`data-room="${r.id}"`, esc(r.name))).join('')}${rowBtn('id="b-addroom"', `+ ${t('lib.room')}`, 'acc')}` : ''}
      ${L.cabinets().length > 1 ? rowGo('id="b-order"', t('order.open')) : ''}</div>
    <label class="fld">${t('lib.set.lang')}<select id="langsel"><option value="fr"${getLang() === 'fr' ? ' selected' : ''}>Français</option><option value="en"${getLang() === 'en' ? ' selected' : ''}>English</option></select></label>`);
}

const ext = (href, label) => `<a class="rw" href="${esc(href)}" target="_blank" rel="noopener"><span class="tx"><b>${label}</b></span>${ICON.go}</a>`;
function openHelp() {
  const mode = installMode();
  openSheet(`${setTitle(t('set.help'))}
    <div class="grp">${ext(ticketUrl(), t('ticket.open'))}${ext(MESSAGES_URL, t('contact.admin'))}</div>
    <div class="grp">${rowGo('id="b-shareapp"', t('about.share'))}<a class="rw" href="about.html"><span class="tx"><b>${t('about.open')}</b></span>${ICON.go}</a></div>
    ${mode === 'prompt' ? `<button type="button" class="btn alt wide" id="b-install">${t('install.button')}</button>` : mode === 'ios' ? `<p class="hint">${t('install.ios')}</p>` : ''}`);
}

let stepN = 4;
function stepper(n) {
  stepN = n;
  return `<div class="fld"><span>${t('lib.shelves')}</span><div class="step"><button type="button" class="sq" data-n="-1" aria-label="${esc(t('lib.less'))}">−</button><b id="step-n">${n}</b><button type="button" class="sq" data-n="1" aria-label="${esc(t('lib.moreOne'))}">+</button></div></div>`;
}
// En modification, un meuble ne change de pièce qu'à l'intérieur de sa librairie (le partage le déplace ailleurs).
const roomSelect = (sel, sameLib = null) => {
  const rooms = L.rooms.filter((r) => r.libId === (sameLib || L.lib.id));
  return roomsOn() && rooms.length ? `<label class="fld">${t('lib.room')}<select id="f-room">${rooms.map((r) => `<option value="${r.id}"${r.id === sel ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>` : '';
};

function openAddCabinet() {
  openSheet(`<h2>${t('lib.addCabinet')}</h2><form id="f-add" novalidate>
    <label class="fld">${t('structure.field.name')}<input id="f-name" maxlength="100" autocomplete="off" placeholder="${esc(t('lib.cabinet.ph'))}"></label>
    ${roomSelect(null)}${stepper(4)}
    <div class="tg"><div>${t('friends.visible')}<small>${t('friends.visibleHelp')}</small></div>
      <button type="button" class="sw" role="switch" id="f-vis" aria-checked="true" aria-label="${esc(t('friends.visible'))}"></button></div>
    <p class="err" id="f-err" hidden></p>
    <button type="submit" class="btn wide">${t('structure.create')}</button></form>`);
  setTimeout(() => $('#f-name')?.focus(), 50);
}

// « … » d'un meuble. Chez un ami, on ne règle ni ce que ses amis voient, ni la suppression.
function openCabinetMenu(id) {
  const c = L.cabinet(id);
  if (!c) return closeSheet();
  const mine = L.isMine(c);
  openSheet(`<h2>${esc(c.name)}</h2><div class="grp">
    ${rowBtn(`data-cabname="${c.id}"`, t(roomsOn() ? 'cab.renameRoom' : 'structure.rename'))}
    ${rowBtn(`data-cabcount="${c.id}"`, t('lib.shelves'))}
    ${L.inCabinet(c.id) > 1 ? rowBtn(`data-cabsort="${c.id}"`, t('cab.sort')) : ''}
    ${mine ? rowSwitch(`data-hide="${c.id}"`, !!c.hidden, t('friends.hide')) + rowBtn(`data-askdelcab="${c.id}"`, t('lib.cabinet.delete'), 'red') : ''}</div>`);
}
function openCabinetForm(id, field) {
  const c = L.cabinet(id);
  if (!c) return closeSheet();
  openSheet(`<h2>${esc(c.name)}</h2><form id="f-edit" data-id="${c.id}" novalidate>
    ${field === 'name' ? `<label class="fld">${t('structure.field.name')}<input id="f-name" maxlength="100" autocomplete="off" value="${esc(c.name)}"></label>
      ${roomSelect(c.roomId, L.room(c.roomId)?.libId)}` : stepper(c.shelves.length)}
    <p class="err" id="f-err" hidden></p><button type="submit" class="btn wide">${t('structure.save')}</button></form>`);
}
function askDeleteCabinet(id) {
  const c = L.cabinet(id);
  openSheet(`<h2>${t('lib.cabinet.delete')}</h2><p>${esc(t('structure.confirmDelete', { name: c.name }))}</p>
    <div class="col"><button type="button" class="btn warn wide" data-delcab="${c.id}">${t('structure.confirmYes')}</button><button type="button" class="btn alt wide" data-cabmenu="${c.id}">${t('lib.no')}</button></div>`);
}
function openSort(id) {
  openSheet(`<h2>${t('cab.sort')}</h2><p>${t('cab.sort.help')}</p>
    <div class="col"><button type="button" class="btn wide" data-sortcab="${id}" data-by="author">${t('cab.sort.author')}</button>
    <button type="button" class="btn alt wide" data-sortcab="${id}" data-by="title">${t('cab.sort.title')}</button></div>
    <p class="hint">${t('cab.sort.hand')}</p>`);
}
// Trie les livres de chaque étagère (personne ne change d'étagère) ; « Annuler » remet l'ordre d'avant.
async function sortShelves(id, by) {
  const c = L.cabinet(id);
  const coll = new Intl.Collator(getLang(), { sensitivity: 'base', numeric: true });
  const last = (it) => (it.book.authors?.[0] || '\uffff').trim().split(/\s+/).slice(-1)[0];
  const cmp = (a, b) => (by === 'author' ? coll.compare(last(a), last(b)) : 0) || coll.compare(a.book.title, b.book.title);
  const ids = (list) => list.map((i) => i.copyId);
  const before = c.shelves.map((s) => [s.id, ids(L.onShelf(s.id))]);
  const save = async (orders) => {
    try { for (const [shelfId, list] of orders) await L.reorder(shelfId, list); } catch (err) { toastError(err); await L.load().catch(() => {}); render(); return false; }
    render();
    return true;
  };
  if (await save(c.shelves.map((s) => [s.id, ids(L.onShelf(s.id).sort(cmp))]))) {
    closeSheet();
    toast(t('cab.sorted'), () => save(before));
  }
}

// Après un partage : la liste de mes librairies change (lieu partagé créé ou supprimé) ; on recharge tout.
export async function reloadSpaces() {
  ctx.libraries = await repo.loadLibraries(t('home.defaultLibraryName'));
  L.spaces = ctx.libraries.filter((x) => x.id !== L.lib.id);
  await L.load();
}
// Un ami vient de partager ou d'accepter un lien : Ma maison se met à jour toute seule, si rien n'est ouvert.
export async function refreshQuietly() {
  try { await reloadSpaces(); } catch { return; }
  if (S.view === 'house' && !S.q && !$('#sheet')?.classList.contains('open')) render();
}
export const openInvite = (token) => { closeSheet(); stopScan(); document.body.classList.remove('in'); return ctx.openInvite(token); };

// ---------- Ordre des meubles (0.14.0) : flèches, ou A → Z d'un coup, pièce par pièce ----------
function openOrder() {
  const coll = new Intl.Collator(getLang(), { sensitivity: 'base', numeric: true });
  const rooms = L.rooms.filter((r) => r.cabinets.length);
  openSheet(`<h2>${t('order.title')}</h2><p class="hint">${t('order.help')}</p>
    ${rooms.map((r) => {
    const sorted = r.cabinets.every((c, i, a) => !i || coll.compare(a[i - 1].name, c.name) <= 0);
    return `${roomsOn() ? `<div class="sec">${esc(r.name)}</div>` : ''}
      <div class="ord">${r.cabinets.map((c, i) => `<div class="or"><b>${esc(c.name)}</b>
        <button type="button" class="sq" data-up="${c.id}" aria-label="${esc(t('order.up', { name: c.name }))}"${i ? '' : ' disabled'}>↑</button>
        <button type="button" class="sq" data-down="${c.id}" aria-label="${esc(t('order.down', { name: c.name }))}"${i < r.cabinets.length - 1 ? '' : ' disabled'}>↓</button></div>`).join('')}</div>
      <button type="button" class="btn alt wide" data-az="${r.id}"${sorted ? ' disabled' : ''}>${t('order.az')}</button>`;
  }).join('')}`);
}
async function sortCabinets(roomId) {
  const room = L.room(roomId);
  if (!room) return;
  const coll = new Intl.Collator(getLang(), { sensitivity: 'base', numeric: true });
  const ids = [...room.cabinets].sort((a, b) => coll.compare(a.name, b.name)).map((c) => c.id);
  try { await L.orderCabinets(roomId, ids); } catch (err) { toastError(err); await L.reloadTree().catch(() => {}); }
  openOrder(); render();
}
async function moveCabinet(id, dir) {
  const c = L.cabinet(id);
  const room = c && L.room(c.roomId);
  if (!room) return;
  const ids = room.cabinets.map((x) => x.id);
  const i = ids.indexOf(id);
  const j = i + dir;
  if (j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  try { await L.orderCabinets(room.id, ids); } catch (err) { toastError(err); await L.reloadTree().catch(() => {}); }
  openOrder(); render();
}

function openRoom(id, confirmDel = false) {
  const r = id ? L.room(id) : null;
  openSheet(`<h2>${r ? esc(r.name) : t('lib.room.add')}</h2><form id="f-room-form" data-id="${r?.id || ''}" novalidate>
    <label class="fld">${t('structure.field.name')}<input id="f-name" maxlength="100" autocomplete="off" value="${esc(r?.name || '')}" placeholder="${esc(t('structure.placeholder.room'))}"></label>
    <p class="err" id="f-err" hidden></p><button type="submit" class="btn wide">${t(r ? 'structure.save' : 'structure.create')}</button></form>
    ${r ? (confirmDel
    ? `<p>${esc(t('structure.confirmDelete', { name: r.name }))}</p><div class="row2"><button type="button" class="btn warn" data-delroom="${r.id}">${t('structure.confirmYes')}</button><button type="button" class="btn alt" data-room="${r.id}">${t('lib.no')}</button></div>`
    : `<div class="gap"></div><button type="button" class="btn alt wide" data-askdelroom="${r.id}">${t('lib.room.delete')}</button>`) : ''}`);
}

// Saisie à la main d'un livre introuvable, toujours avec son ISBN ; onDone(fiche enregistrée).
let manualDone = null;
export function openManual(isbn, onDone) {
  manualDone = onDone;
  openSheet(`<h2>${t('scan.manualTitle')}</h2><form id="f-manual" novalidate>
    <p class="hint">${esc(t('lib.manual.notFound', { isbn }))}</p>
    <input type="hidden" id="m-isbn" value="${esc(isbn)}">
    <label class="fld">${t('scan.field.title')}<input id="m-title" maxlength="500" autocomplete="off"></label>
    <label class="fld">${t('scan.field.author')}<input id="m-author" maxlength="200" autocomplete="off"></label>
    <p class="err" id="f-err" hidden></p><button type="submit" class="btn wide">${t('lib.add')}</button></form>`);
  setTimeout(() => $('#m-title')?.focus(), 50);
}

// ---------- Messages ----------
let toastTimer = null;
let undoFn = null;
export function toast(msg, undo = null) {
  const el = $('#toast');
  if (!el) return;
  el.querySelector('span').textContent = msg;
  undoFn = undo;
  $('#t-undo').hidden = !undo;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), undo ? 5000 : 3500);
}
export const toastError = (e) => toast(errText(e?.code || 'unknown'));
function formError(e) {
  const box = $('#f-err');
  if (!box) return toastError(e);
  let text = errText(e?.code || 'unknown');
  if (e?.code === 'shelves_not_empty' && e.shelves?.length) {
    text = t(`err.shelves_not_empty.${e.shelves.length === 1 ? 'one' : 'other'}`, { list: e.shelves.map((n) => t('shelf.name', { n })).join(', ') });
  }
  box.textContent = text;
  box.hidden = false;
}
// Bouton occupé pendant l'appel.
export async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } finally { if (btn?.isConnected) btn.disabled = false; }
}

// Interrupteur « Notifications sur ce téléphone » des réglages.
export function showPushState(st) {
  const b = $('#b-push');
  if (!b) return;
  b.setAttribute('aria-checked', String(st === 'on'));
  b.disabled = st === 'denied';
  b.querySelector('i').textContent = st === 'denied' ? t('push.denied') : '';
}

export async function togglePush(btn) {
  const on = btn.getAttribute('aria-checked') !== 'true';
  btn.disabled = true;
  try {
    const st = on ? await enablePush() : await disablePush();
    showPushState(st);
    if (on && st === 'on') toast(t('push.on'));
    if (on && st === 'denied') toast(t('push.denied'));
    return st;
  } catch (err) { toastError(err); showPushState(await pushState()); return null; }
}

async function logout() {
  stopScan();
  await forgetPush();
  L?.stop();
  try { await repo.signOut(); } catch { /* on revient à la connexion quoi qu'il arrive */ }
  L = null;
  resetFriends();
  document.body.classList.remove('in');
  ctx.go('login');
}

// ---------- Événements ----------
let lpFired = false;
async function onClick(e) {
  const tg = e.target.closest('button,label,[data-go]');
  if (!tg) { if (e.target.id === 'veil') closeSheet(); return; }
  if (lpFired) { lpFired = false; e.preventDefault(); return; }
  const d = tg.dataset;
  if (scanClick(tg, e)) return;
  if (friendsClick(tg)) return;
  if (shareClick(tg)) return;
  if (d.lend) return openLend(d.lend);
  if (d.read) {
    const it = L.item(d.read);
    tg.disabled = true;
    try { await L.setRead(it.book.id, !L.isRead(it.book.id)); } catch (err) { tg.disabled = false; return toastError(err); }
    return openBook(d.read, { more: bookOpen.more });
  }
  if (d.hide) {
    const on = tg.getAttribute('aria-checked') !== 'true';
    tg.setAttribute('aria-checked', String(on));
    try { await L.setHidden(d.hide, on); } catch (err) { tg.setAttribute('aria-checked', String(!on)); return toastError(err); }
    return toast(t(on ? 'friends.hidden' : 'friends.shown'));
  }
  if (tg.id === 'f-vis') return tg.setAttribute('aria-checked', String(tg.getAttribute('aria-checked') === 'false'));
  if (d.hidebook) {
    const on = tg.getAttribute('aria-checked') !== 'true';
    tg.setAttribute('aria-checked', String(on));
    try { await L.setBookHidden(d.hidebook, on); } catch (err) { tg.setAttribute('aria-checked', String(!on)); return toastError(err); }
    return toast(t(on ? 'friends.bookHidden' : 'friends.bookShown'));
  }
  if (tg.id === 'b-order') return openOrder();
  if (d.az) return sortCabinets(d.az);
  if (d.up || d.down) return moveCabinet(d.up || d.down, d.up ? -1 : 1);
  if (tg.id === 'b-import') return openImport();
  if (importClick(tg)) return;
  if (d.go) { closeSheet(); return go(d.go, d.go === 'house' ? { q: '' } : {}); }
  if (tg.id === 'b-set' || tg.id === 'b-setback') return openSettings();
  if (d.set) return { show: openDisplay, me: openProfile, help: openHelp }[d.set]();
  if (tg.id === 'b-bmore') {
    bookOpen.more = !bookOpen.more;
    $('#b-opts').hidden = !bookOpen.more;
    tg.setAttribute('aria-expanded', String(bookOpen.more));
    if (bookOpen.more) $('#b-opts').scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
    return;
  }
  if (tg.id === 'b-sum') {
    bookOpen.blurb = !bookOpen.blurb;
    tg.setAttribute('aria-expanded', String(bookOpen.blurb));
    if (bookOpen.blurb) return showDetails(L.item(bookOpen.id).book);
    $('#b-blurb').hidden = true;
    return;
  }
  if (tg.id === 'b-sharehome') return openShare(null);
  if (d.share) return openShare(d.share);
  if (tg.id === 'b-back') return reorderDirty() ? askReorder(leaveCabinet) : leaveCabinet();
  if (tg.id === 'veil') return closeSheet();
  if (tg.id === 'b-edit') return openCabinetMenu(S.cabinetId);
  if (tg.id === 'b-add') return openAddCabinet();
  if (tg.id === 'b-addroom') return openRoom(null);
  if (tg.id === 't-undo') { $('#toast').classList.remove('on'); const f = undoFn; undoFn = null; f?.(); return; }
  if (tg.id === 'b-shareapp') {
    const url = new URL('about.html', location.href).href;
    if (navigator.share) { try { await navigator.share({ title: 'Librairie', text: t('about.shareText'), url }); return; } catch (err) { if (err?.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(`${t('about.shareText')} ${url}`); toast(t('about.copied')); } catch { toast(url); }
    return;
  }
  if (tg.id === 'b-push') return togglePush(tg);
  if (tg.id === 'b-install') { if (await promptInstall()) toast(t('install.done')); return; }
  if (tg.id === 'b-logout') { closeSheet(); return logout(); }
  if (tg.id === 'b-done') return busy(tg, finishReorder);
  if (tg.id === 'b-reocancel') return cancelReorder();
  if (tg.id === 'b-reosave') return busy(tg, async () => { closeSheet(); if (await finishReorder()) afterReorder?.(); });
  if (tg.id === 'b-reodrop') { closeSheet(); cancelReorder(); return afterReorder?.(); }
  if (d.cabinet) return go('cabinet', { cabinetId: d.cabinet, focus: null });
  if (d.open) return openBook(d.open);
  if (d.askdel) return openBook(d.askdel, { del: true });
  if (d.editbook) return openEditBook(d.editbook);
  if (d.invite) return openInvite(d.invite);
  if (d.del) {
    const it = L.item(d.del);
    return busy(tg, async () => {
      try { await L.remove(d.del); } catch (err) { return toastError(err); }
      closeSheet(); render();
      toast(t('lib.removed', { title: it.book.title }), async () => {
        try { await L.addBook(it.book, it.shelfId); render(); } catch (err) { toastError(err); }
      });
    });
  }
  if (d.see) { const it = L.item(d.see); closeSheet(); return go('cabinet', { cabinetId: L.place(it.shelfId).cabinet.id, focus: it.copyId }); }
  if (d.place) {
    const it = L.item(d.place);
    return openPicker(t(L.place(it.shelfId) ? 'lib.moveTo' : 'lib.placeOn'), async (shelfId) => {
      const old = [it.shelfId, it.position];
      try { await L.move(it.copyId, shelfId); } catch (err) { return toastError(err); }
      closeSheet(); render();
      toast(t('lib.placed', { place: shelfPath(shelfId) }), async () => {
        try { await L.restore(it.copyId, ...old); render(); } catch (err) { toastError(err); }
      });
    }, it);
  }
  if (d.pick) return pickCb?.(d.pick);
  if (d.fill) return go('scan', { target: d.fill });
  if (d.mode) { prefs.mode = d.mode; savePrefs(); openDisplay(); return render(); }
  if (d.sw) { prefs.rooms = !roomsOn(); savePrefs(); openDisplay(); return render(); }
  if (d.n) { stepN = Math.max(SHELF_COUNT.min, Math.min(SHELF_COUNT.max, stepN + Number(d.n))); $('#step-n').textContent = stepN; return; }
  if (d.room) return openRoom(d.room);
  if (d.askdelroom) return openRoom(d.askdelroom, true);
  if (d.delroom) {
    return busy(tg, async () => {
      try { await repo.deleteNode('room', d.delroom); await L.reloadTree(); } catch (err) { return formError(err.code === 'not_empty' ? { code: 'room_not_empty' } : err); }
      openDisplay(); render();
    });
  }
  if (d.cabmenu) return openCabinetMenu(d.cabmenu);
  if (d.cabname) return openCabinetForm(d.cabname, 'name');
  if (d.cabcount) return openCabinetForm(d.cabcount, 'count');
  if (d.cabsort) return openSort(d.cabsort);
  if (d.sortcab) return busy(tg, () => sortShelves(d.sortcab, d.by));
  if (d.askdelcab) return askDeleteCabinet(d.askdelcab);
  if (d.delcab) {
    return busy(tg, async () => {
      try { await repo.deleteNode('cabinet', d.delcab); await L.reloadTree(); } catch (err) { return toast(errText(err.code === 'not_empty' ? 'cabinet_not_empty' : err.code)); }
      closeSheet(); go('house');
    });
  }
  if (d.copy) return openBook(d.copy);
}

async function onSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const btn = f.querySelector('[type=submit]');
  if (scanSubmit(f)) return;
  if (friendsSubmit(f)) return;
  if (f.id === 'f-add') {
    return busy(btn, async () => {
      try {
        const roomId = $('#f-room')?.value || await L.defaultRoom(t('lib.room.default'));
        const name = $('#f-name').value;
        const visible = $('#f-vis')?.getAttribute('aria-checked') !== 'false';
        const c = await L.createCabinet(roomId, name, stepN);
        if (!visible && c) await L.setHidden(c.id, true);
        closeSheet(); render(); toast(t(visible ? 'lib.cabinet.created' : 'lib.cabinet.createdHidden', { name: name.trim() }));
      } catch (err) { formError(err); }
    });
  }
  if (f.id === 'f-edit') {
    const c = L.cabinet(f.dataset.id);
    return busy(btn, async () => {
      try {
        const name = $('#f-name')?.value;
        if (name != null && name.trim() !== c.name) await repo.updateNode('cabinet', c.id, { name });
        const room = $('#f-room')?.value;
        if (room && room !== c.roomId) await repo.moveCabinet(c.id, room);
        if ($('#step-n') && stepN !== c.shelves.length) await repo.setShelfCount(c.id, stepN);
        await L.reloadTree();
        closeSheet(); render();
      } catch (err) { await L.reloadTree().catch(() => {}); formError(err); }
    });
  }
  if (f.id === 'f-room-form') {
    return busy(btn, async () => {
      try {
        const name = $('#f-name').value;
        if (f.dataset.id) await repo.updateNode('room', f.dataset.id, { name });
        else await repo.createRoom(L.lib.id, { name });
        await L.reloadTree();
        openDisplay(); render();
      } catch (err) { formError(err); }
    });
  }
  if (f.id === 'f-book') {
    return busy(btn, async () => {
      try {
        const it = L.item(f.dataset.copy);
        const val = (k) => $(`#k-${k}`)?.value;
        const changes = bookChanges(it.book, {
          isbn: val('isbn'), title: val('title'), authors: val('authors'), publisher: val('publisher'),
          year: val('year'), collection: val('collection'), pages: val('pages'), summary: val('summary'),
        });
        if (Object.keys(changes).length) {
          await L.updateBook(it.book.id, changes);
          render(); toast(t('book.saved'));
        }
        openBook(it.copyId);
      } catch (err) { formError(err); }
    });
  }
  if (f.id === 'f-manual') {
    return busy(btn, async () => {
      try {
        const author = $('#m-author').value.trim();
        const isbn = $('#m-isbn').value;
        const book = await repo.saveBook({ isbn, title: $('#m-title').value, authors: author ? [author] : [], source: 'manual' });
        // Saisi à la main après « introuvable » : signalé d'office, avec le titre tapé (pour l'admin du dashboard).
        repo.reportMissing(isbn, [book.title, author].filter(Boolean).join(' — ')).catch(() => {});
        closeSheet();
        await manualDone?.(book);
      } catch (err) { formError(err); }
    });
  }
}

function onInput(e) {
  if (friendsInput(e)) return;
  if (e.target.id === 'q') { S.q = e.target.value; drawHouse(); }
}

async function onChange(e) {
  const el = e.target;
  if (importChange(el)) return;
  if (el.id === 'langsel') { await setLang(el.value, { remember: true }); closeSheet(); mount(); }
  if (el.id === 'photo') { /* géré par le scanner */ }
}

// Appui long sur un livre : l'étagère passe en mode « réordonner ».
let lp = null;
function onDown(e) {
  const reo = e.target.closest('#reo');
  if (reo) return dragStart(e, reo);
  const bk = e.target.closest('.bk,.spine');
  if (!bk || S.reorder) return;
  clearTimeout(lp?.t);
  lp = {
    x: e.clientX, y: e.clientY,
    t: setTimeout(() => {
      const it = L.item(bk.dataset.copy);
      if (!it) return;
      stopReorder(); S.reorder = it.shelfId; lpFired = true;
      try { navigator.vibrate?.(30); } catch { /* facultatif */ }
      render();
      $('#reo')?.closest('.shelf').scrollIntoView({ block: 'start' });
    }, 520),
  };
}
document.addEventListener('pointermove', (e) => {
  if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 8) { clearTimeout(lp.t); lp = null; }
  if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) dropHold();   // le doigt fait défiler
  if (drag) dragMove(e);
}, { passive: true });
document.addEventListener('pointerup', () => {
  clearTimeout(lp?.t); lp = null; setTimeout(() => { lpFired = false; }, 60);
  dropHold();
  if (drag) dragEnd();
});
document.addEventListener('pointercancel', () => { clearTimeout(lp?.t); lp = null; dropHold(); if (drag) dragEnd(); });

// Glisser pour réordonner (ordre local, enregistré au bouton « Terminé »).
// Au doigt, un livre se prend en le maintenant un court instant : un geste rapide fait défiler la page.
// À la souris, il se prend tout de suite (la molette fait défiler).
const HOLD_MS = 200;
const EDGE = 90;         // distance du bord (px) où la page défile seule pendant un déplacement
let hold = null;         // doigt posé sur un livre, pas encore pris
let drag = null;         // { id, x, y, raf } : livre en cours de déplacement
let order = null;        // ordre affiché (copyId de gauche à droite), null tant que rien n'a bougé
let afterReorder = null; // suite prévue après la question « Enregistrer / Abandonner »

function dropHold() { clearTimeout(hold?.t); hold = null; }
function dragStart(e, reo) {
  const item = e.target.closest('.ri');
  if (!item || drag || !e.isPrimary || e.button > 0) return;
  dropHold();
  if (e.pointerType !== 'touch') return dragBegin(e, reo, item);
  hold = { x: e.clientX, y: e.clientY, t: setTimeout(() => {
    hold = null;
    if (!item.isConnected) return;
    dragBegin(e, reo, item);
    try { navigator.vibrate?.(15); } catch { /* facultatif */ }
  }, HOLD_MS) };
}
function dragBegin(e, reo, item) {
  drag = { id: item.dataset.rid, x: e.clientX, y: e.clientY };
  try { reo.setPointerCapture(e.pointerId); } catch { /* facultatif */ }
  item.classList.add('drag');
  drag.raf = requestAnimationFrame(autoScroll);
}
function dragMove(e) {
  drag.x = e.clientX; drag.y = e.clientY;
  dragOver();
}
// Zone visible de la liste : sous l'en-tête, au-dessus de la barre « Annuler / Terminé ».
const dragZone = () => ({ top: $('#lm').getBoundingClientRect().top, bottom: $('#reoact').getBoundingClientRect().top });
// Met le livre à la place de celui qui est sous le doigt.
function dragOver() {
  const reo = $('#reo');
  if (!reo) return;
  const z = dragZone();
  const y = Math.max(z.top + 4, Math.min(z.bottom - 4, drag.y));
  const over = document.elementFromPoint(drag.x, y)?.closest('.ri');
  if (!over || over.dataset.rid === drag.id) return;
  const el = reo.querySelector(`[data-rid="${CSS.escape(drag.id)}"]`);
  if (!el) return;
  // On déplace l'élément sans redessiner la grille : le geste tactile en cours reste attaché au livre.
  const after = el.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING;
  reo.insertBefore(el, after ? over.nextSibling : over);
  order = [...reo.children].map((x) => x.dataset.rid);
}
// Livre tenu près du haut ou du bas : la page défile seule, plus vite près du bord.
function autoScroll() {
  if (!drag) return;
  const lm = $('#lm');
  if (!lm || !$('#reo')) { drag = null; return; }
  const z = dragZone();
  const up = z.top + EDGE - drag.y;
  const down = drag.y - (z.bottom - EDGE);
  const over = Math.max(up, down);
  if (over > 0) {
    const before = lm.scrollTop;
    lm.scrollTop += Math.sign(up > 0 ? -1 : 1) * Math.ceil(Math.min(over, EDGE) / EDGE * 12);
    if (lm.scrollTop !== before) dragOver();
  }
  drag.raf = requestAnimationFrame(autoScroll);
}
function dragEnd() {
  cancelAnimationFrame(drag?.raf);
  drag = null;
  document.querySelectorAll('.ri.drag').forEach((x) => x.classList.remove('drag'));
}
// Pendant un déplacement, le doigt ne doit pas faire défiler la page (non passif : preventDefault).
document.addEventListener('touchmove', (e) => { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });

function stopReorder() { dropHold(); dragEnd(); S.reorder = null; order = null; }
// Vrai si l'ordre affiché n'est pas celui qui est enregistré.
function reorderDirty() {
  return !!(S.reorder && order && L && order.join() !== L.onShelf(S.reorder).map((i) => i.copyId).join());
}
// Redessine le meuble hors du mode tri, en restant sur l'étagère triée.
function leaveReorder(shelfId) {
  stopReorder();
  render();
  document.querySelector(`.shelf[data-shelf="${CSS.escape(shelfId)}"]`)?.scrollIntoView({ block: 'nearest' });
}
function cancelReorder() { leaveReorder(S.reorder); }
// Renvoie false si l'enregistrement a échoué (le message est affiché).
async function finishReorder() {
  const shelfId = S.reorder;
  if (!shelfId) return true;
  const ids = order;
  let ok = true;
  if (ids) {
    try { await L.reorder(shelfId, ids); } catch (err) { ok = false; toastError(err); await L.load().catch(() => {}); }
  }
  leaveReorder(shelfId);
  return ok;
}
function leaveCabinet() { if (history.state?.lib === 'cabinet') history.back(); else go('house'); }
// Sortie avec un ordre modifié : on demande au lieu de le perdre. next : ce qui était demandé.
function askReorder(next) {
  afterReorder = next;
  openSheet(`<h2>${esc(t('lib.reorder.leave'))}</h2><p>${esc(t('lib.reorder.leaveHelp'))}</p>
    <div class="row2"><button type="button" class="btn" id="b-reosave">${t('structure.save')}</button><button type="button" class="btn alt" id="b-reodrop">${t('lib.reorder.drop')}</button></div>`);
}
// Page fermée ou rechargée pendant un tri modifié : le navigateur demande confirmation.
window.addEventListener('beforeunload', (e) => { if (reorderDirty()) e.preventDefault(); });
