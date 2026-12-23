// Interface principale (refonte décembre 2026) : Ma maison (meubles), un meuble (étagères visuelles),
// Scanner (caméra en continu) et Rechercher. Barre d'onglets en bas, fiches en panneau qui monte du bas.
// Données : js/data/library.js (en mémoire) qui écrit par js/data/repo.js.
import { repo } from '../data/repo.js';
import { t, getLang, setLang } from '../i18n.js';
import { app, esc } from './dom.js';
import { cover, spineStyle, colorFor, hash, setCoverLookup } from './cover.js';
import { createLibrary } from '../data/library.js';
import { normalize } from '../domain/books.js';
import { isbn13to10, isbnQuery, isbnSearchText } from '../books/isbn.js';
import { installMode, promptInstall } from '../pwa.js';
import { ticketUrl, MESSAGES_URL } from '../sso.js';
import { pushSupported, pushState, enablePush, disablePush, refreshPush, forgetPush, onPushOpen } from '../push.js';
import { scanView, stopScan, scanClick, scanSubmit } from './scan.js';
import { openImport, importClick, importChange } from './import.js';
import { bookChanges } from '../domain/bookedit.js';
import { SHELF_COUNT } from '../domain/shelves.js';
import { friendsView, friendView, friendCabinetView, friendsClick, friendsSubmit, friendsInput, friendsChange, friendsTyping, openLend, startBadge, resetFriends, knownBook, PEOPLE, day } from './friends.js';

let ctx = null;
export let L = null;                               // librairie ouverte (données)
export const S = { view: 'house', cabinetId: null, focus: null, reorder: null, q: '', filter: 'all', target: null, fcab: null, fq: '' };

// ---------- Réglages d'affichage (propres à cet appareil) ----------
const VIEW_KEY = 'lib-view';
export const prefs = (() => { try { return { mode: 'cover', captions: true, rooms: null, ...JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') }; } catch { return { mode: 'cover', captions: true, rooms: null }; } })();
const savePrefs = () => { try { localStorage.setItem(VIEW_KEY, JSON.stringify(prefs)); } catch { /* stockage indisponible */ } };
// Pièces : masquées tant qu'il n'y en a qu'une, sauf si l'utilisateur a choisi.
export const roomsOn = () => (prefs.rooms ?? (L?.rooms.length > 1));

// ---------- Petits outils ----------
const $ = (sel) => document.querySelector(sel);
export const errText = (code) => { const k = `err.${code}`; const s = t(k); return s !== k ? s : t('err.unknown'); };
export const authorsText = (b) => (b.authors?.length ? b.authors.join(', ') : t('scan.unknownAuthor'));
export function where(it) {
  if (it?.loan) return t('loan.lentTo', { name: it.loan.name, date: day(it.loan.lentOn) });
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
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  house: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V5h5v15M9 20V8h5v12M14 20l3-14 4 1-3 13"/><path d="M2 20h20"/></svg>',
  scan: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3"/><path d="M8 9v6M11 9v6M13.5 9v6M16 9v6"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};

// Mini dessin d'un meuble : une ligne par étagère, une barre par livre. hi = copyId à montrer.
export function mini(cabinet, hi = null, pick = false) {
  const rows = cabinet.shelves.map((s) => {
    const list = L.onShelf(s.id);
    const hiRow = hi && list.some((i) => i.copyId === hi);
    const bars = list.slice(0, 40).map((i) => `<i class="${i.copyId === hi ? 'hi' : ''}" style="height:${60 + (hash(i.book.title) % 40)}%;background:${colorFor(i.book.title)}"></i>`).join('');
    const label = esc(shelfPath(s.id));
    return pick
      ? `<button type="button" class="r" data-pick="${s.id}" aria-label="${label}"><b>${s.number}</b>${bars}</button>`
      : `<div class="r${hiRow ? ' hi' : ''}">${bars}</div>`;
  }).join('');
  return `<div class="mini${pick ? ' pick' : ''}">${rows}</div>`;
}

// ---------- Point d'entrée ----------
export async function renderLib(c, lib, opts = {}) {
  ctx = c;
  if (!L || L.lib.id !== lib.id || opts.reload) {
    document.body.classList.add('in');
    app().innerHTML = `<p class="loading">${t('common.loading')}</p>`;
    L?.stop();
    L = createLibrary(lib, (c.libraries || []).filter((x) => x.sharedSpace));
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
    S.view = opts.view || (fromPush ? 'friends' : 'house'); S.target = null; stopReorder();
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
    <header class="lh" id="lh"></header>
    <div class="lm" id="lm"></div>
    <nav class="ln" aria-label="${esc(t('lib.nav'))}">
      <button type="button" id="n-house" data-go="house">${ICON.house}<span>${t('lib.tab.house')}</span></button>
      <button type="button" id="n-search" data-go="search">${ICON.search}<span>${t('lib.tab.search')}</span></button>
      <button type="button" id="n-scan" class="scanbtn" data-go="scan" aria-label="${esc(t('lib.tab.scan'))}">${ICON.scan}</button>
      <button type="button" id="n-friends" data-go="friends">${PEOPLE}<span>${t('friends.tab')}</span><i class="dot" hidden></i></button>
      <button type="button" id="n-set">${ICON.gear}<span>${t('lib.tab.settings')}</span></button>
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
  const tab = { house: '#n-house', cabinet: '#n-house', scan: '#n-scan', search: '#n-search', friends: '#n-friends', friend: '#n-friends', fcabinet: '#n-friends' }[S.view];
  $(tab)?.setAttribute('aria-current', 'page');
  const lm = $('#lm');
  $('#reoact').hidden = !(S.view === 'cabinet' && S.reorder);   // prend la place des onglets pendant le tri
  if (S.view !== 'search') lm.innerHTML = '';
  ({ house: houseView, cabinet: cabinetView, scan: () => scanView(), search: searchView,
    friends: () => friendsView({ reload: true }), friend: friendView, fcabinet: friendCabinetView })[S.view]();
  if (S.view !== 'cabinet' && S.view !== 'search') lm.scrollTop = 0;
}

// Les vues « meuble » et les panneaux s'empilent dans l'historique : le bouton Retour du téléphone les ferme.
export function go(view, extra = {}) {
  if (reorderDirty()) return askReorder(() => go(view, extra));
  stopReorder();
  const depth = { cabinet: 1, friend: 1, fcabinet: 2 };
  const deeper = (depth[view] || 0) > (depth[S.view] || 0);
  Object.assign(S, { view }, extra);
  if (deeper) history.pushState({ lib: view }, '');
  if (view === 'search') $('#lm').innerHTML = '';
  render();
}
// Bouton Retour du téléphone : ferme le panneau ouvert, sinon revient de la vue « meuble » à la maison.
onPushOpen(() => { if ($('#lib')) { closeSheet(); go('friends'); } });

window.addEventListener('popstate', () => {
  if (!$('#lib')) return;
  if ($('#sheet').classList.contains('open')) {
    closeSheet();
    if (['cabinet', 'friend', 'fcabinet'].includes(S.view)) history.pushState({ lib: S.view }, '');
    return;
  }
  if (S.view === 'cabinet' && reorderDirty()) {   // ordre pas encore enregistré : on reste et on demande
    history.pushState({ lib: 'cabinet' }, '');
    return askReorder(leaveCabinet);
  }
  if (S.view === 'cabinet') { S.view = 'house'; stopReorder(); render(); }
  else if (S.view === 'fcabinet') { S.view = 'friend'; render(); }
  else if (S.view === 'friend') { S.view = 'friends'; render(); }
});

// ---------- Ma maison ----------
const HIDDEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-3 3.4M6.6 6.6C4.3 8.1 3 12 3 12s4 6 9 6c1.6 0 3-.4 4.3-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
function houseView() {
  const title = L.lib.isPersonal || L.lib.isPersonal === undefined ? t('lib.house') : L.lib.name;
  $('#lh').innerHTML = `<h1>${esc(title)}<span class="sub">${esc(t(L.items.length === 1 ? 'lib.count.one' : 'lib.count.other', { n: L.items.length }))}</span></h1>`;
  const un = L.unplaced();
  const later = un.length ? `<section class="later"><div class="hd"><span>${t('lib.later')}</span><span class="hint">${un.length}</span></div>
    <div class="strip">${un.map((i) => `<button type="button" data-open="${i.copyId}" aria-label="${esc(i.book.title)}">${cover(i.book, 'sm')}</button>`).join('')}</div></section>` : '';
  const sharedOf = (c) => L.room(c.roomId)?.shared;
  const card = (c) => `<button type="button" class="card" data-cabinet="${c.id}">${mini(c)}<b>${esc(c.name)}${c.hidden ? ` <span class="hid" title="${esc(t('friends.hiddenBadge'))}">${HIDDEN}</span>` : ''}${sharedOf(c) ? ` <span class="hid shr" title="${esc(t('share.with', { names: sharedOf(c).with }))}">${PEOPLE}</span>` : ''}</b>
    <i>${esc(t(L.inCabinet(c.id) === 1 ? 'lib.count.one' : 'lib.count.other', { n: L.inCabinet(c.id) }))} · ${esc(t(c.shelves.length === 1 ? 'structure.count.shelves.one' : 'structure.count.shelves.other', { n: c.shelves.length }))}</i></button>`;
  const add = `<button type="button" class="card add" id="b-add">+ ${t('lib.cabinet')}</button>`;
  let body;
  if (!L.cabinets().length) {
    body = `<div class="welcome"><div class="shelfart" aria-hidden="true"><i></i><i></i><i></i></div>
      <h2>${t('lib.empty.title')}</h2><p>${t('lib.empty.help')}</p>
      <button type="button" class="btn" id="b-add">${t('lib.addCabinet')}</button></div>`;
  } else if (roomsOn()) {
    // Le « + Meuble » va après ma dernière pièce ; les pièces partagées suivent, avec leurs amis.
    const own = L.rooms.filter((r) => !r.shared);
    const lastOwn = own.length ? own[own.length - 1] : L.rooms[L.rooms.length - 1];
    body = L.rooms.map((r) => `<div class="room">${esc(r.name)}${r.shared ? ` <span class="shr">${esc(t('share.with', { names: r.shared.with }))}</span>` : ''}</div>
      <div class="cards">${r.cabinets.map(card).join('')}${r === lastOwn ? add : ''}</div>`).join('');
  } else {
    body = `<div class="cards">${L.cabinets().map(card).join('')}${add}</div>`;
  }
  const out = L.lent();
  const lent = out.length ? `<section class="later"><div class="hd"><span>${t('loan.lentShelf')}</span><span class="hint">${out.length}</span></div>
    <div class="strip">${out.map((i) => `<button type="button" class="lentc" data-open="${i.copyId}" aria-label="${esc(`${i.book.title}, ${where(i)}`)}">${cover(i.book, 'sm')}<small>${esc(i.loan.name)}</small></button>`).join('')}</div></section>` : '';
  $('#lm').innerHTML = `<div id="invites"></div>${later}${lent}${body}`;
  showInvitations();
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
const SLOT = 60;   // largeur d'un livre vu sur la tranche (px)
function book3d(it) {
  const b = it.book;
  const sp = `<span>${esc(b.title)}</span>`;
  return `<button type="button" class="bk${S.focus === it.copyId ? ' focus' : ''}" data-copy="${it.copyId}" aria-label="${esc(`${b.title}, ${authorsText(b)}`)}">
    <div class="b3"><div class="fr">${cover(b, 'md')}</div>
    <div class="sp l" data-spine="${b.id}" style="${spineStyle(b)}">${sp}</div><div class="sp r" data-spine="${b.id}" style="${spineStyle(b)}">${sp}</div></div></button>`;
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
  const room = L.room(c.roomId);
  $('#lh').innerHTML = `<button type="button" class="ib" id="b-back" aria-label="${esc(t('lib.back'))}">${ICON.back}</button>
    <h1>${esc(c.name)}${roomsOn() && room ? `<span class="sub">${esc(room.name)}</span>` : ''}</h1>
    ${S.reorder ? '' : `<button type="button" class="ib" id="b-edit" aria-label="${esc(t('lib.editCabinet'))}">${ICON.more}</button>`}`;
  let h = '<div class="wall">';
  for (const s of c.shelves) {
    const list = L.onShelf(s.id);
    let inner;
    if (S.reorder === s.id) {
      inner = `<div class="reobar"><span class="hint">${t('lib.reorder.help')}</span></div>
        <div class="reo" id="reo" data-shelf="${s.id}">${reoItems(order ? order.map((id) => L.item(id)).filter(Boolean) : list)}</div>`;
    } else if (!list.length) {
      inner = `<button type="button" class="emptyshelf" data-fill="${s.id}">${t('lib.emptyShelf')}</button>`;
    } else if (prefs.mode === 'spine') {
      inner = `<div class="flat">${list.map(spineBtn).join('')}</div>`;
    } else {
      inner = `<div class="flow">${list.map(book3d).join('')}</div>`;
    }
    const cap = prefs.captions && prefs.mode === 'cover' && list.length && S.reorder !== s.id ? '<div class="cap"></div>' : '';
    // Étagère qui a déjà des livres : petit « + » pour en ranger d'autres (demande de Biboune, 0.14.0).
    const more = list.length && S.reorder !== s.id ? `<button type="button" class="addbk" data-fill="${s.id}" aria-label="${esc(t('lib.addHere', { n: s.number }))}">+</button>` : '';
    h += `<section class="shelf" data-shelf="${s.id}" aria-label="${esc(t('shelf.name', { n: s.number }))}"><span class="num">${s.number}</span>${more}${inner}<div class="plank"></div>${cap}</section>`;
  }
  $('#lm').innerHTML = `${h}</div>${S.reorder ? '' : `<p class="hint center">${t('lib.reorder.tip')}</p>`}`;
  document.querySelectorAll('.flow').forEach((f) => {
    f.addEventListener('scroll', () => requestAnimationFrame(() => flow(f)), { passive: true });
    flow(f);
  });
  if (S.focus) {
    const el = document.querySelector(`[data-copy="${CSS.escape(S.focus)}"]`);
    if (el) {
      el.closest('.shelf').scrollIntoView({ block: 'center' });
      const row = el.parentElement;
      row.scrollLeft = el.offsetLeft - row.clientWidth / 2 + el.offsetWidth / 2;
      if (row.classList.contains('flow')) flow(row);
    }
    const id = S.focus;
    setTimeout(() => { if (S.focus === id) S.focus = null; document.querySelectorAll('.focus').forEach((e) => e.classList.remove('focus')); }, 2600);
  }
}

// Effet « carrousel » : le livre du milieu de face, les autres tournés pour montrer leur tranche.
function flow(row) {
  const r = row.getBoundingClientRect();
  const mid = r.left + r.width / 2;
  let best = null; let bd = Infinity;
  for (const el of row.children) {
    const br = el.getBoundingClientRect();
    const d = (br.left + br.width / 2 - mid) / SLOT;
    const k = Math.max(-1, Math.min(1, d));
    const ad = Math.abs(d);
    el.firstElementChild.style.transform = `perspective(700px) translateX(${k * 28}px) rotateY(${k * 74}deg) scale(${1 - Math.min(ad, 1) * 0.08})`;
    el.style.zIndex = String(1000 - Math.round(ad * 10));
    el.dataset.d = d.toFixed(2);
    if (ad < bd) { bd = ad; best = el; }
  }
  const cap = row.parentElement.querySelector('.cap');
  const it = best && L.item(best.dataset.copy);
  if (cap && it) cap.innerHTML = `<b>${esc(it.book.title)}</b><i>${esc(authorsText(it.book))}</i>`;
}
window.addEventListener('resize', () => document.querySelectorAll('.flow').forEach(flow));

// ---------- Rechercher ----------
function searchView() {
  if (!$('#q')) {
    $('#lh').innerHTML = `<h1>${t('lib.tab.search')}</h1>`;
    $('#lm').innerHTML = `<div class="search">${ICON.search}<input id="q" type="search" autocomplete="off" placeholder="${esc(t('lib.search.ph'))}" aria-label="${esc(t('lib.search.ph'))}" value="${esc(S.q)}"></div>
      <div class="tabs" id="tabs"></div><div id="list"></div>`;
  }
  const filters = [['all', t('lib.filter.all')], ['later', t('lib.later')], ...L.cabinets().map((c) => [c.id, c.name])];
  if (!filters.some(([k]) => k === S.filter)) S.filter = 'all';
  $('#tabs').innerHTML = filters.map(([k, l]) => `<button type="button" data-f="${esc(k)}" aria-pressed="${S.filter === k}">${esc(l)}</button>`).join('');
  const q = normalize(isbnQuery(S.q));
  const inCab = (it, cid) => L.place(it.shelfId)?.cabinet.id === cid;
  const list = L.items.filter((it) => (!q || normalize(`${it.book.title} ${authorsText(it.book)} ${isbnSearchText(it.book.isbn)}`).includes(q))
    && (S.filter === 'all' || (S.filter === 'later' ? !L.place(it.shelfId) : inCab(it, S.filter))));
  const groups = new Map();
  for (const it of list) {
    const a = it.book.authors?.[0] || t('scan.unknownAuthor');
    if (!groups.has(a)) groups.set(a, []);
    groups.get(a).push(it);
  }
  const coll = new Intl.Collator(getLang(), { sensitivity: 'base' });
  const last = (a) => a.trim().split(/\s+/).slice(-1)[0];
  const keys = [...groups.keys()].sort((x, y) => coll.compare(last(x), last(y)) || coll.compare(x, y));
  for (const k of keys) groups.get(k).sort((x, y) => coll.compare(x.book.title, y.book.title));
  $('#list').innerHTML = keys.length
    ? keys.map((a) => `<div class="au-h">${esc(a)}<i>${groups.get(a).length}</i></div>${groups.get(a).map((it) => `<button type="button" class="li" data-open="${it.copyId}">
        <div class="c">${cover(it.book, 'sm')}</div><div><b>${esc(it.book.title)}</b><i>${esc(where(it))}</i></div></button>`).join('')}`).join('')
    : `<p class="hint pad">${t(L.items.length ? 'lib.search.none' : 'lib.search.empty')}</p>`;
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
export function openPicker(title, cb) {
  pickCb = cb;
  if (!L.cabinets().length) {
    openSheet(`<h2>${esc(title)}</h2><p class="hint">${t('lib.pick.none')}</p><button type="button" class="btn wide" id="b-add">${t('lib.addCabinet')}</button>`);
    return;
  }
  openSheet(`<h2>${esc(title)}</h2><p class="hint">${t('lib.pick.help')}</p><div class="picklist">${L.cabinets().map((c) => `<div class="pm"><b>${esc((roomsOn() ? `${L.room(c.roomId)?.name} · ` : '') + c.name)}</b>${mini(c, null, true)}</div>`).join('')}</div>`);
}

export function openBook(copyId, confirmDel = false) {
  const it = L.item(copyId);
  if (!it) return closeSheet();
  const b = it.book;
  const p = L.place(it.shelfId);
  const meta = [b.pages ? t('scan.pages', { n: b.pages }) : null, b.isbn ? `ISBN ${b.isbn}${isbn13to10(b.isbn) ? ` (${isbn13to10(b.isbn)})` : ''}` : null, b.source ? t('lib.source', { name: t(`source.${b.source}`) }) : null].filter(Boolean).join(' · ');
  openSheet(`<div class="bhead"><div class="c">${cover(b, 'lg')}</div><div><h2>${esc(b.title)}</h2><div class="au">${esc(authorsText(b))}</div><div class="meta">${esc(meta)}</div><div class="meta" id="b-pub"></div></div></div>
    <div class="blurb" id="b-blurb" data-book="${esc(b.id)}">${b.isbn && !b.detailsAt ? `<p class="hint"><span class="spin" aria-hidden="true"></span>${t('lib.blurb.loading')}</p>` : ''}</div>
    ${b.isbn ? '' : `<p class="hint">${t('book.noIsbn')}</p>`}
    ${L.ownerName(it) ? `<p class="hint">${esc(t('share.bookOf', { name: L.ownerName(it) }))}</p>` : ''}
    ${it.loan ? loanBlock(it, p) : `<div class="where">${esc(where(it))}</div>${p ? `<div class="gap">${mini(p.cabinet, it.copyId)}</div>` : ''}
    <div class="row2">${p ? `<button type="button" class="btn" data-see="${it.copyId}">${t('lib.see')}</button>` : ''}
      <button type="button" class="btn${p ? ' alt' : ''}" data-place="${it.copyId}">${t(p ? 'lib.move' : 'lib.place')}</button>
      <button type="button" class="btn alt" data-lend="${it.copyId}">${t('loan.lend')}</button></div>`}
    <div class="tg"><div>${t('read.label')}${L.isRead(b.id) ? `<small>${esc(t('read.on', { date: day(L.reads.get(b.id)) }))}</small>` : ''}</div>
      <button type="button" class="sw" role="switch" data-read="${it.copyId}" aria-checked="${L.isRead(b.id)}" aria-label="${esc(t('read.label'))}"></button></div>
    <div class="tg"><div>${t('friends.hideBook')}<small>${t(p?.cabinet.hidden ? 'friends.hideBookCab' : 'friends.hideBookHelp')}</small></div>
      <button type="button" class="sw" role="switch" data-hidebook="${it.copyId}" aria-checked="${!!it.hidden}" aria-label="${esc(t('friends.hideBook'))}"></button></div>
    <div class="sec">${t('lib.more')}</div>
    ${confirmDel
    ? `<p>${esc(t('lib.remove.confirm', { title: b.title }))}</p><div class="row2"><button type="button" class="btn warn" data-del="${it.copyId}">${t('lib.remove.yes')}</button><button type="button" class="btn alt" data-open="${it.copyId}">${t('lib.no')}</button></div>`
    : `<div class="row2"><button type="button" class="btn alt" data-editbook="${it.copyId}">${t('book.edit')}</button><button type="button" class="btn alt" data-askdel="${it.copyId}">${t('lib.remove')}</button></div>`}`);
  showDetails(b);
}

// Livre prêté : à qui, depuis quand, et sa place (gardée pour le ranger au retour).
function loanBlock(it, p) {
  const l = it.loan;
  return `<div class="loanbox"><b>${esc(t('loan.lentTo', { name: l.name, date: day(l.lentOn) }))}</b>
    ${l.returnAsked ? `<small>${esc(t('loan.askedOn', { date: day(l.returnAsked) }))}</small>` : ''}
    <small>${esc(t('loan.placeKept', { place: p ? shelfPath(p.shelf.id) : t('lib.later') }))}</small></div>
    ${p ? `<div class="gap">${mini(p.cabinet)}</div>` : ''}
    <div class="row2"><button type="button" class="btn" data-giveback="${it.copyId}">${t('loan.returned')}</button>
    ${l.borrower ? `<button type="button" class="btn alt" data-askback="${l.id}">${t('loan.askBack')}</button>` : ''}</div>`;
}

// Résumé (4e de couverture), éditeur, année, collection : dans la base commune, sinon cherchés une fois.
async function showDetails(book) {
  const d = await L.completeBook(book).catch(() => book);
  const box = $('#b-blurb');
  if (!box || box.dataset.book !== book.id) return;   // fiche fermée ou autre livre entre-temps
  const pub = [d.publisher, d.year, d.collection].filter(Boolean).join(' · ');
  if (pub) $('#b-pub').textContent = pub;
  if (!d.summary) { box.innerHTML = !d.isbn ? '' : `<p class="hint">${t('lib.blurb.none')}</p>`; return; }
  const long = d.summary.length > 420;
  box.innerHTML = `<div class="sec">${t('lib.blurb')}</div><p class="txt${long ? ' clamp' : ''}">${esc(d.summary).replace(/\n\n/g, '<br><br>')}</p>
    ${long ? `<button type="button" class="link" id="b-more">${t('lib.blurb.more')}</button>` : ''}
    ${d.summarySource ? `<p class="hint src">${esc(t('lib.blurb.source', { name: t(`source.${d.summarySource}`) }))}</p>` : ''}`;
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

function openSettings() {
  const libs = ctx.libraries || [];
  const mode = installMode();
  const rooms = roomsOn() ? `<div class="sec">${t('lib.rooms')}</div>
    ${L.rooms.map((r) => `<div class="tg"><div>${esc(r.name)}<small>${esc(t(r.cabinets.length === 1 ? 'structure.count.cabinets.one' : 'structure.count.cabinets.other', { n: r.cabinets.length }))}</small></div>
      <button type="button" class="btn alt sm" data-room="${r.id}">${t('structure.edit')}</button></div>`).join('')}
    <button type="button" class="btn alt wide" id="b-addroom">+ ${t('lib.room')}</button>` : '';
  openSheet(`<h2>${t('lib.settings')}</h2>
    <div class="sec">${t('lib.set.show')}</div>
    <div class="seg"><button type="button" data-mode="cover" aria-pressed="${prefs.mode === 'cover'}">${t('lib.set.covers')}</button><button type="button" data-mode="spine" aria-pressed="${prefs.mode === 'spine'}">${t('lib.set.spines')}</button></div>
    <div class="tg"><div>${t('lib.set.captions')}<small>${t('lib.set.captionsHelp')}</small></div><button type="button" class="sw" role="switch" data-sw="captions" aria-checked="${!!prefs.captions}" aria-label="${esc(t('lib.set.captions'))}"></button></div>
    <div class="tg"><div>${t('lib.set.rooms')}<small>${t('lib.set.roomsHelp')}</small></div><button type="button" class="sw" role="switch" data-sw="rooms" aria-checked="${roomsOn()}" aria-label="${esc(t('lib.set.rooms'))}"></button></div>
    ${rooms}
    ${L.cabinets().length > 1 ? `<button type="button" class="btn alt wide" id="b-order">${t('order.open')}</button>` : ''}
    ${pushSupported() ? `<div class="tg"><div>${t('push.label')}<small id="push-help">${t('push.help')}</small></div><button type="button" class="sw" role="switch" id="b-push" aria-checked="false" aria-label="${esc(t('push.label'))}"></button></div>` : ''}
    <div class="sec">${t('lib.set.library')}</div>
    ${libs.length > 1 ? `<label class="fld">${t('home.activeLibrary')}<select id="libsel">${libs.map((l) => `<option value="${esc(l.id)}"${l.id === L.lib.id ? ' selected' : ''}>${esc(l.name)}${l.isOwner ? '' : ` (${esc(t('home.sharedBy', { name: l.ownerName }))})`}</option>`).join('')}</select></label>` : ''}
    <div class="col"><button type="button" class="btn alt wide" id="b-import">${t('import.open')}</button>
    <button type="button" class="btn alt wide" id="b-share">${t(L.lib.isOwner ? 'home.share' : 'home.members')}</button>
    ${mode === 'prompt' ? `<button type="button" class="btn alt wide" id="b-install">${t('install.button')}</button>` : mode === 'ios' ? `<p class="hint">${t('install.ios')}</p>` : ''}
    <button type="button" class="btn alt wide" id="b-shareapp">${t('about.share')}</button>
    <a class="btn alt wide" href="about.html">${t('about.open')}</a>
    <a class="btn alt wide" href="${esc(ticketUrl())}" target="_blank" rel="noopener">${t('ticket.open')}</a>
    <a class="btn alt wide" href="${esc(MESSAGES_URL)}" target="_blank" rel="noopener">${t('contact.admin')}</a>
    <label class="fld">${t('lib.set.lang')}<select id="langsel"><option value="fr"${getLang() === 'fr' ? ' selected' : ''}>Français</option><option value="en"${getLang() === 'en' ? ' selected' : ''}>English</option></select></label>
    <button type="button" class="btn alt wide" id="b-logout">${t('home.logout')}</button></div>`);
  if (pushSupported()) pushState().then(showPushState);
}

let stepN = 4;
function stepper(n) {
  stepN = n;
  return `<div class="fld"><span>${t('lib.shelves')}</span><div class="step"><button type="button" class="sq" data-n="-1" aria-label="${esc(t('lib.less'))}">−</button><b id="step-n">${n}</b><button type="button" class="sq" data-n="1" aria-label="${esc(t('lib.moreOne'))}">+</button></div></div>`;
}
// En modification, un meuble ne change de pièce qu'à l'intérieur de sa librairie (le partage le déplace ailleurs).
const roomSelect = (sel, sameLib = null) => {
  const rooms = sameLib ? L.rooms.filter((r) => r.libId === sameLib) : L.rooms;
  return roomsOn() && rooms.length ? `<label class="fld">${t('lib.room')}<select id="f-room">${rooms.map((r) => `<option value="${r.id}"${r.id === sel ? ' selected' : ''}>${esc(r.name)}${r.shared ? ` (${esc(t('share.short'))})` : ''}</option>`).join('')}</select></label>` : '';
};

function openAddCabinet() {
  openSheet(`<h2>${t('lib.addCabinet')}</h2><form id="f-add" novalidate>
    <label class="fld">${t('structure.field.name')}<input id="f-name" maxlength="100" autocomplete="off" placeholder="${esc(t('lib.cabinet.ph'))}"></label>
    ${roomSelect(L.rooms[0]?.id)}${stepper(4)}
    <div class="tg"><div>${t('friends.visible')}<small>${t('friends.visibleHelp')}</small></div>
      <button type="button" class="sw" role="switch" id="f-vis" aria-checked="true" aria-label="${esc(t('friends.visible'))}"></button></div>
    <p class="err" id="f-err" hidden></p>
    <button type="submit" class="btn wide">${t('structure.create')}</button></form>`);
  setTimeout(() => $('#f-name')?.focus(), 50);
}

function openEditCabinet(id, confirmDel = false) {
  const c = L.cabinet(id);
  if (!c) return closeSheet();
  openSheet(`<h2>${esc(c.name)}</h2><form id="f-edit" data-id="${c.id}" novalidate>
    <label class="fld">${t('structure.field.name')}<input id="f-name" maxlength="100" autocomplete="off" value="${esc(c.name)}"></label>
    ${roomSelect(c.roomId, L.room(c.roomId)?.libId)}${stepper(c.shelves.length)}<p class="err" id="f-err" hidden></p>
    <button type="submit" class="btn wide">${t('structure.save')}</button></form>
    <div class="tg"><div>${t('friends.hide')}<small>${t('friends.hideHelp')}</small></div>
      <button type="button" class="sw" role="switch" data-hide="${c.id}" aria-checked="${!!c.hidden}" aria-label="${esc(t('friends.hide'))}"></button></div>
    ${shareBlock(c)}
    <div class="sec">${t('lib.more')}</div>
    ${confirmDel
    ? `<p>${esc(t('structure.confirmDelete', { name: c.name }))}</p><div class="row2"><button type="button" class="btn warn" data-delcab="${c.id}">${t('structure.confirmYes')}</button><button type="button" class="btn alt" data-editcab="${c.id}">${t('lib.no')}</button></div>`
    : `<button type="button" class="btn alt wide" data-askdelcab="${c.id}">${t('lib.cabinet.delete')}</button>`}`);
}

// ---------- Meubles partagés (0.17.0) ----------
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function shareBlock(c) {
  const sh = L.room(c.roomId)?.shared;
  if (!sh) {
    if (!L.lib.isOwner) return '';
    return `<div class="sec">${t('share.title')}</div><p class="hint">${t('share.help')}</p>
      <button type="button" class="btn alt wide" data-sharecab="${c.id}">${PEOPLE} ${t('share.button')}</button>`;
  }
  return `<div class="sec">${t('share.title')}</div><p><b>${esc(cap(t('share.with', { names: sh.with })))}</b></p><p class="hint">${t('share.sharedHelp')}</p>
    <div class="row2"><button type="button" class="btn alt" data-sharecab="${c.id}">${t('share.more')}</button>
    <button type="button" class="btn alt" data-askunshare="${c.id}">${t('share.stop')}</button></div>`;
}

let friendsCache = null;
async function openShareCabinet(id) {
  const c = L.cabinet(id);
  if (!c) return;
  openSheet(`<h2>${esc(t('share.pickTitle', { name: c.name }))}</h2><p class="hint"><span class="spin" aria-hidden="true"></span></p>`);
  try { friendsCache = (await repo.myFriends()).filter((f) => f.state === 'friend'); } catch (err) { return toastError(err); }
  const room = L.room(c.roomId);
  const already = new Set((room?.shared?.with || '').split(', '));
  const list = friendsCache.filter((f) => !already.has(f.name));
  const whole = room && !room.shared && room.cabinets.length > 1 && roomsOn();
  openSheet(`<h2>${esc(t('share.pickTitle', { name: c.name }))}</h2>
    ${list.length ? `<p class="hint">${t('share.pickHelp')}</p>
      ${whole ? `<div class="tg"><div>${esc(t('share.wholeRoom', { room: room.name }))}<small>${esc(t('share.wholeRoomHelp', { n: room.cabinets.length }))}</small></div>
        <button type="button" class="sw" role="switch" id="sh-room" aria-checked="false" aria-label="${esc(t('share.wholeRoom', { room: room.name }))}"></button></div>` : ''}
      <div class="col">${list.map((f) => `<button type="button" class="btn alt wide" data-sharewith="${esc(f.userId)}" data-cab="${c.id}">${esc(f.name)}</button>`).join('')}</div>`
    : `<p class="hint">${t('share.noFriends')}</p><button type="button" class="btn wide" data-go="friends">${t('friends.tab')}</button>`}`);
}

// Après un partage : la liste de mes librairies change (lieu partagé créé ou supprimé) ; on recharge tout.
async function reloadSpaces() {
  ctx.libraries = await repo.loadLibraries(t('home.defaultLibraryName'));
  L.spaces = ctx.libraries.filter((x) => x.sharedSpace);
  await L.load();
}

async function doShare(btn) {
  const c = L.cabinet(btn.dataset.cab);
  const whole = $('#sh-room')?.getAttribute('aria-checked') === 'true';
  const name = btn.textContent.trim();
  return busy(btn, async () => {
    try {
      if (whole) await repo.shareRoom(c.roomId, btn.dataset.sharewith);
      else await repo.shareCabinet(c.id, btn.dataset.sharewith);
      await reloadSpaces();
    } catch (err) { return toastError(err); }
    closeSheet(); render();
    toast(t(whole ? 'share.doneRoom' : 'share.done', { name }));
  });
}

async function doUnshare(btn) {
  const c = L.cabinet(btn.dataset.unshare);
  return busy(btn, async () => {
    try { await repo.unshareCabinet(c.id); await reloadSpaces(); } catch (err) { return toastError(err); }
    closeSheet(); go('house');
    toast(t('share.stopped', { name: c.name }));
  });
}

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
async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } finally { if (btn?.isConnected) btn.disabled = false; }
}

// Interrupteur « Notifications sur ce téléphone » des réglages.
export function showPushState(st) {
  const b = $('#b-push');
  if (!b) return;
  b.setAttribute('aria-checked', String(st === 'on'));
  b.disabled = st === 'denied';
  $('#push-help').textContent = t(st === 'denied' ? 'push.denied' : 'push.help');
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
  if (d.lend) return openLend(d.lend);
  if (d.read) {
    const it = L.item(d.read);
    const on = !L.isRead(it.book.id);
    tg.setAttribute('aria-checked', String(on));
    try { await L.setRead(it.book.id, on); } catch (err) { tg.setAttribute('aria-checked', String(!on)); return toastError(err); }
    return openBook(d.read);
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
  if (d.sharecab) return openShareCabinet(d.sharecab);
  if (d.sharewith) return doShare(tg);
  if (tg.id === 'sh-room') return tg.setAttribute('aria-checked', String(tg.getAttribute('aria-checked') !== 'true'));
  if (d.askunshare) {
    const c = L.cabinet(d.askunshare);
    return openSheet(`<h2>${esc(t('share.stop'))}</h2><p>${esc(t('share.stopConfirm', { name: c.name }))}</p>
      <div class="row2"><button type="button" class="btn warn" data-unshare="${c.id}">${t('share.stopYes')}</button><button type="button" class="btn alt" data-editcab="${c.id}">${t('lib.no')}</button></div>`);
  }
  if (d.unshare) return doUnshare(tg);
  if (d.az) return sortCabinets(d.az);
  if (d.up || d.down) return moveCabinet(d.up || d.down, d.up ? -1 : 1);
  if (tg.id === 'b-import') return openImport();
  if (importClick(tg)) return;
  if (d.go) { closeSheet(); return go(d.go); }
  if (tg.id === 'n-set') return openSettings();   // 0.11.1 : Paramètres = 4e onglet (le scan est au milieu)
  if (tg.id === 'b-more') { $('#b-blurb .txt')?.classList.remove('clamp'); tg.remove(); return; }
  if (tg.id === 'b-back') return reorderDirty() ? askReorder(leaveCabinet) : leaveCabinet();
  if (tg.id === 'veil') return closeSheet();
  if (tg.id === 'b-edit') return openEditCabinet(S.cabinetId);
  if (tg.id === 'b-add') return openAddCabinet();
  if (tg.id === 'b-addroom') return openRoom(null);
  if (tg.id === 't-undo') { $('#toast').classList.remove('on'); const f = undoFn; undoFn = null; f?.(); return; }
  if (tg.id === 'b-share') { closeSheet(); document.body.classList.remove('in'); stopScan(); return ctx.openShare(L.lib); }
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
  if (d.askdel) return openBook(d.askdel, true);
  if (d.editbook) return openEditBook(d.editbook);
  if (d.invite) { document.body.classList.remove('in'); return ctx.openInvite(d.invite); }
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
    });
  }
  if (d.pick) return pickCb?.(d.pick);
  if (d.fill) return go('scan', { target: d.fill });
  if (d.mode) { prefs.mode = d.mode; savePrefs(); openSettings(); return render(); }
  if (d.sw) { prefs[d.sw] = d.sw === 'rooms' ? !roomsOn() : !prefs[d.sw]; savePrefs(); openSettings(); return render(); }
  if (d.f) { S.filter = d.f; return searchView(); }
  if (d.n) { stepN = Math.max(SHELF_COUNT.min, Math.min(SHELF_COUNT.max, stepN + Number(d.n))); $('#step-n').textContent = stepN; return; }
  if (d.room) return openRoom(d.room);
  if (d.askdelroom) return openRoom(d.askdelroom, true);
  if (d.delroom) {
    return busy(tg, async () => {
      try { await repo.deleteNode('room', d.delroom); await L.reloadTree(); } catch (err) { return formError(err.code === 'not_empty' ? { code: 'room_not_empty' } : err); }
      closeSheet(); render();
    });
  }
  if (d.editcab) return openEditCabinet(d.editcab);
  if (d.askdelcab) return openEditCabinet(d.askdelcab, true);
  if (d.delcab) {
    return busy(tg, async () => {
      try { await repo.deleteNode('cabinet', d.delcab); await L.reloadTree(); } catch (err) { return toast(errText(err.code === 'not_empty' ? 'cabinet_not_empty' : err.code)); }
      closeSheet(); go('house');
    });
  }
  if (tg.classList.contains('bk')) {
    if (Math.abs(Number(tg.dataset.d) || 0) < 0.5) return openBook(tg.dataset.copy);
    const row = tg.parentElement;
    return row.scrollTo({ left: tg.offsetLeft - row.clientWidth / 2 + tg.offsetWidth / 2, behavior: reduced() ? 'auto' : 'smooth' });
  }
  if (tg.classList.contains('spine')) return openBook(tg.dataset.copy);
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
        const name = $('#f-name').value;
        if (name.trim() !== c.name) await repo.updateNode('cabinet', c.id, { name });
        const room = $('#f-room')?.value;
        if (room && room !== c.roomId) await repo.moveCabinet(c.id, room);
        if (stepN !== c.shelves.length) await repo.setShelfCount(c.id, stepN);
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
        openSettings(); render();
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
  if (friendsInput(e) || friendsTyping(e.target)) return;
  if (e.target.id === 'q') { S.q = e.target.value; searchView(); }
}

async function onChange(e) {
  const el = e.target;
  if (friendsChange(el)) return;
  if (importChange(el)) return;
  if (el.id === 'libsel') { closeSheet(); stopScan(); L.stop(); L = null; return ctx.setActive(el.value); }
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
