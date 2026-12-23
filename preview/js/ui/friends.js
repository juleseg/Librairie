// Onglet Amis (0.11.0) : amis, bibliothèques des amis (lecture seule), prêts, demandes, notifications.
// Volontairement simple (choix de Jules) : pas de profil, pas d'étoiles, pas de recommandations.
import { isbnQuery, isbnSearchText } from '../books/isbn.js';
import { repo } from '../data/repo.js';
import { t, getLang } from '../i18n.js';
import { esc } from './dom.js';
import { pushSupported, pushState, pushDismissed, dismissPush, enablePush } from '../push.js';
import { cover, colorFor, hash } from './cover.js';
import { L, S, go, render, openSheet, closeSheet, toast, toastError, errText, authorsText, shelfPath, ICON, showPushState } from './lib.js';

const $ = (s) => document.querySelector(s);
// Ce que montre l'onglet : rechargé à chaque ouverture, gardé pour les vues suivantes.
const F = { loaded: false, error: null, friends: [], requests: [], borrowed: [], notes: [], profile: null };
// Bibliothèque de l'ami ouvert : { userId, name, cabinets: [{ id, name, room, library, shelves: [{ id, number }] }], books: [] }
let FL = null;

export const PEOPLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M16 14.2c2.9.3 5 2.6 5 5.8"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

export const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'short' }) : '');
const today = () => new Date().toISOString().slice(0, 10);

// ---------- Pastille de l'onglet ----------
let badgeTimer = null;
export async function refreshBadge() {
  let n = 0;
  try { n = await repo.unreadCount(); } catch { return; }
  const b = $('#n-friends .dot');
  if (!b) return;
  b.hidden = n === 0;
  b.textContent = n > 9 ? '9+' : String(n);
  $('#n-friends')?.setAttribute('aria-label', n ? t('friends.tabUnread', { n }) : t('friends.tab'));
}
// Vérifie toutes les 2 minutes tant que l'appli est à l'écran, et au retour sur l'appli.
export function startBadge() {
  clearInterval(badgeTimer);
  refreshBadge();
  badgeTimer = setInterval(() => { if (document.visibilityState === 'visible') refreshBadge(); }, 120000);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && $('#n-friends')) refreshBadge(); });

async function loadAll() {
  try {
    const [friends, requests, borrowed, notes, profile] = await Promise.all([repo.myFriends(), repo.myLoanRequests(), repo.myBorrowed(), repo.notifications(),
      repo.myProfile().catch(() => null)]);
    Object.assign(F, { loaded: true, error: null, friends, requests, borrowed, notes, profile });
  } catch (e) {
    Object.assign(F, { loaded: true, error: e.code || 'unknown' });
  }
}

// ---------- L'onglet Amis ----------
export async function friendsView(opts = {}) {
  $('#lh').innerHTML = `<h1>${t('friends.title')}</h1>
    <button type="button" class="ib" id="f-settings" aria-label="${esc(t('fset.title'))}">${ICON.gear}</button>
    <button type="button" class="ib" id="f-addfriend" aria-label="${esc(t('friends.add'))}">${PLUS}</button>`;
  const lm = $('#lm');
  if (!F.loaded || opts.reload) {
    if (!F.loaded) lm.innerHTML = `<p class="hint pad"><span class="spin" aria-hidden="true"></span></p>`;
    await loadAll();
    if (S.view !== 'friends') return;
    // Tout est vu : la pastille s'éteint (les nouveautés restent surlignées sur cet écran).
    if (F.notes.some((n) => !n.read)) repo.markNotificationsRead().then(refreshBadge, () => {});
    else refreshBadge();
  }
  if (F.error) { lm.innerHTML = `<p class="err pad">${esc(errText(F.error))}</p><div class="pad"><button type="button" class="btn alt" id="f-retry">${t('common.retry')}</button></div>`; return; }

  const friends = F.friends.filter((f) => f.state === 'friend');
  const incoming = F.friends.filter((f) => f.state === 'incoming');
  const outgoing = F.friends.filter((f) => f.state === 'outgoing');
  const askIn = F.requests.filter((q) => q.incoming);
  const askOut = F.requests.filter((q) => !q.incoming);
  const lent = L.lent();
  let h = '';

  // Demandes à traiter : en haut, bien visibles.
  const todo = [
    ...incoming.map((f) => `<div class="fq"><div class="av" style="background:${colorFor(f.name)}">${esc(initial(f.name))}</div>
      <div class="tx"><b>${esc(f.name)}${f.username ? ` <small>@${esc(f.username)}</small>` : ''}</b><i>${t('friends.wantsYou')}</i></div>
      <div class="ac"><button type="button" class="btn sm" data-fyes="${f.id}">${t('friends.accept')}</button><button type="button" class="btn alt sm" data-fno="${f.id}">${t('friends.decline')}</button></div></div>`),
    ...askIn.map((q) => `<div class="fq"><div class="c">${cover(q.book, 'sm')}</div>
      <div class="tx"><b>${esc(t('friends.asksBook', { name: q.otherName }))}</b><i>${esc(q.book.title)}</i>${q.message ? `<i>« ${esc(q.message)} »</i>` : ''}${q.lent ? `<i class="warnx">${t('friends.currentlyLent')}</i>` : ''}</div>
      <div class="ac"><button type="button" class="btn sm" data-qyes="${q.id}"${q.lent ? ' disabled' : ''}>${t('friends.lendIt')}</button><button type="button" class="btn alt sm" data-qno="${q.id}">${t('friends.notNow')}</button></div></div>`),
  ];
  if (todo.length) h += `<section class="fbox hl"><div class="hd">${t('friends.todo')}</div>${todo.join('')}</section>`;

  // Nouveautés (les 8 dernières).
  const notes = F.notes.slice(0, 8);
  if (notes.length) {
    h += `<section class="fbox"><div class="hd">${t('friends.news')}</div><ul class="nl">${notes.map((n) => `<li class="${n.read ? '' : 'new'}">
      ${n.kind === 'announcement' ? `<b>${t('note.announcement')}</b> ${esc(n.message || '')}` : esc(t(`note.${n.kind}`, { name: n.actor || '?', book: n.book || '', who: n.message || '' }))}
      ${n.message && !['announcement', 'shared_with_you', 'lent_your_book'].includes(n.kind) ? `<i>« ${esc(n.message)} »</i>` : ''}<small>${esc(day(n.at))}</small></li>`).join('')}</ul></section>`;
  }

  // Mes prêts : ce que j'ai prêté, ce qu'on m'a prêté, ce que j'ai demandé.
  if (lent.length || F.borrowed.length || askOut.length) {
    h += `<section class="fbox"><div class="hd">${t('friends.loans')}</div>`;
    h += lent.map((it) => `<button type="button" class="li" data-open="${it.copyId}"><div class="c">${cover(it.book, 'sm')}</div>
      <div><b>${esc(it.book.title)}</b><i>${esc(t('loan.lentTo', { name: it.loan.name, date: day(it.loan.lentOn) }))}</i></div></button>`).join('');
    h += F.borrowed.map((b) => `<div class="li"><div class="c">${cover(b.book, 'sm')}</div>
      <div><b>${esc(b.book.title)}</b><i>${esc(t('loan.borrowedFrom', { name: b.lenderName, date: day(b.lentOn) }))}</i></div></div>`).join('');
    h += askOut.map((q) => `<div class="li"><div class="c">${cover(q.book, 'sm')}</div>
      <div><b>${esc(q.book.title)}</b><i>${esc(t('loan.askedTo', { name: q.otherName }))}</i></div>
      <button type="button" class="btn alt sm" data-qno="${q.id}">${t('friends.cancel')}</button></div>`).join('');
    h += '</section>';
  }

  // Mes amis.
  h += `<section class="fbox"><div class="hd">${t('friends.mine')}<span class="hint">${friends.length || ''}</span></div>`;
  if (!friends.length && !outgoing.length) {
    h += `<p class="hint">${t('friends.none')}</p><button type="button" class="btn wide" id="f-addfriend2">${t('friends.add')}</button>`;
  }
  h += friends.map((f) => `<button type="button" class="li" data-friend="${f.userId}"><div class="av" style="background:${colorFor(f.name)}">${esc(initial(f.name))}</div>
    <div><b>${esc(f.name)}</b><i>${f.username ? `@${esc(f.username)} · ` : ''}${esc(t(f.books === 1 ? 'lib.count.one' : 'lib.count.other', { n: f.books ?? 0 }))}</i></div></button>`).join('');
  h += outgoing.map((f) => `<div class="li"><div class="av ghost">?</div><div><b>${esc(f.email || (f.username ? `@${f.username}` : f.name))}</b><i>${t('friends.waiting')}</i></div>
    <button type="button" class="btn alt sm" data-fdel="${f.id}">${t('friends.cancel')}</button></div>`).join('');
  h += '</section>';
  h += profileCard();
  if (friends.length) h += `<p class="hint center">${t('friends.hideTip')}</p>`;
  lm.innerHTML = h;
  pushInvite();
}

// Petite carte « Être prévenu sur ce téléphone » en haut de l'onglet, tant qu'on n'a ni accepté ni fermé.
function pushInvite() {
  if (!pushSupported() || pushDismissed()) return;
  pushState().then((st) => {
    if (st !== 'off' || S.view !== 'friends' || $('#f-push')) return;
    $('#lm').insertAdjacentHTML('afterbegin', `<section class="fbox push" id="f-push"><div class="tx"><b>${t('push.cardTitle')}</b><i>${t('push.cardText')}</i></div>
      <div class="ac"><button type="button" class="btn sm" id="f-pushon">${t('push.enable')}</button><button type="button" class="btn alt sm" id="f-pushno">${t('push.later')}</button></div></section>`);
  });
}
// Mon profil : pseudo et code ami, à donner pour qu'on m'ajoute.
const fmtCode = (c) => (c && c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c || '');
function profileCard() {
  const p = F.profile;
  if (!p) return '';
  return `<section class="fbox me"><div class="hd">${t('friends.me')}</div>
    <div class="code"><span>${t('friends.myCode')}</span><b>${esc(fmtCode(p.code))}</b></div>
    <div class="code"><span>${t('friends.myName')}</span>${p.username ? `<b>@${esc(p.username)}</b>` : `<i>${t('friends.noName')}</i>`}</div>
    <p class="hint">${t('friends.codeHelp')}</p>
    ${p.shareBooks === false ? `<p class="hint warnx">${t('fset.share.off')}</p>` : ''}
    <div class="row2"><button type="button" class="btn sm" id="f-sharecode">${t('friends.shareCode')}</button>
    <button type="button" class="btn alt sm" id="f-setname">${t(p.username ? 'friends.editName' : 'friends.chooseName')}</button></div></section>`;
}
function openUsername() {
  openSheet(`<h2>${t('friends.myName')}</h2><form id="f-username" novalidate>
    <p class="hint">${t('friends.nameHelp')}</p>
    <label class="fld">${t('friends.myName')}<input id="fu-name" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="21" value="${esc(F.profile?.username || '')}" placeholder="marie.l"></label>
    <p class="err" id="f-err" hidden></p><button type="submit" class="btn wide">${t('structure.save')}</button></form>`);
  setTimeout(() => $('#fu-name')?.focus(), 50);
}
async function shareCode() {
  const p = F.profile;
  if (!p) return;
  const who = p.username ? `@${p.username}` : fmtCode(p.code);
  const text = t('friends.shareText', { code: fmtCode(p.code), who });
  const url = new URL('about.html', location.href).href;
  if (navigator.share) { try { await navigator.share({ title: 'Librairie', text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast(t('about.copied')); } catch { toast(fmtCode(p.code)); }
}

const initial = (name) => (String(name || '?').trim().charAt(0) || '?').toUpperCase();

function openAddFriend() {
  openSheet(`<h2>${t('friends.add')}</h2><form id="f-friend" novalidate>
    <p class="hint">${t('friends.addHelp')}</p>
    <label class="fld">${t('friends.addField')}<input id="ff-email" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="254" placeholder="${esc(t('friends.addPh'))}"></label>
    <p class="err" id="f-err" hidden></p><button type="submit" class="btn wide">${t('friends.send')}</button></form>`);
  setTimeout(() => $('#ff-email')?.focus(), 50);
}

// ---------- Bibliothèque d'un ami ----------
async function openFriend(userId) {
  const f = F.friends.find((x) => x.userId === userId);
  FL = { userId, name: f?.name || '', cabinets: null, books: [] };
  go('friend');
  try {
    const { shelves, books } = await repo.friendLibrary(userId);
    const cabs = new Map();
    for (const s of shelves) {
      if (!cabs.has(s.cabinet_id)) cabs.set(s.cabinet_id, { id: s.cabinet_id, name: s.cabinet_name, room: s.room_name, library: s.library_name, shelves: [] });
      cabs.get(s.cabinet_id).shelves.push({ id: s.shelf_id, number: s.shelf_number });
    }
    FL.cabinets = [...cabs.values()];
    FL.books = books.map((b) => ({
      copyId: b.copy_id, shelfId: b.shelf_id, position: b.position, createdAt: b.created_at, lent: !!b.lent, asked: !!b.asked,
      book: { id: b.book_id, isbn: b.isbn, title: b.title, authors: b.authors || [], cover_url: b.cover_url, pages: b.pages, source: b.source },
    }));
  } catch (e) { FL.cabinets = []; FL.error = e.code || 'unknown'; }
  if (S.view === 'friend' || S.view === 'fcabinet') render();
}
const fOnShelf = (shelfId) => FL.books.filter((b) => b.shelfId === shelfId)
  .sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || String(a.createdAt).localeCompare(String(b.createdAt)));
const fPlaced = () => new Set(FL.cabinets.flatMap((c) => c.shelves.map((s) => s.id)));
const fCount = (c) => c.shelves.reduce((n, s) => n + fOnShelf(s.id).length, 0);
function fMini(c) {
  return `<div class="mini">${c.shelves.map((s) => `<div class="r">${fOnShelf(s.id).slice(0, 40).map((i) => `<i style="height:${60 + (hash(i.book.title) % 40)}%;background:${colorFor(i.book.title)}${i.lent ? ';opacity:.3' : ''}"></i>`).join('')}</div>`).join('')}</div>`;
}

export function friendView() {
  if (!FL) return go('friends');
  $('#lh').innerHTML = `<button type="button" class="ib" id="f-back" aria-label="${esc(t('lib.back'))}">${ICON.back}</button>
    <h1>${esc(FL.name)}<span class="sub">${FL.cabinets ? esc(t(FL.books.length === 1 ? 'lib.count.one' : 'lib.count.other', { n: FL.books.length })) : ''}</span></h1>
    <button type="button" class="ib" id="f-fmore" aria-label="${esc(t('friends.options'))}">${ICON.more}</button>`;
  const lm = $('#lm');
  if (!FL.cabinets) { lm.innerHTML = `<p class="hint pad"><span class="spin" aria-hidden="true"></span></p>`; return; }
  if (FL.error) { lm.innerHTML = `<p class="err pad">${esc(errText(FL.error))}</p>`; return; }
  const placed = fPlaced();
  const loose = FL.books.filter((b) => !b.shelfId || !placed.has(b.shelfId));
  const search = `<div class="search">${ICON.search}<input id="fq" type="search" autocomplete="off" placeholder="${esc(t('friends.searchIn', { name: FL.name }))}" aria-label="${esc(t('friends.searchIn', { name: FL.name }))}" value="${esc(S.fq || '')}"></div><div id="fres"></div>`;
  const libs = [...new Set(FL.cabinets.map((c) => c.library))];
  const cards = FL.cabinets.map((c) => `<button type="button" class="card" data-fcab="${c.id}">${fMini(c)}<b>${esc(c.name)}</b>
    <i>${esc(t(fCount(c) === 1 ? 'lib.count.one' : 'lib.count.other', { n: fCount(c) }))}${libs.length > 1 ? ` · ${esc(c.library)}` : ''}</i></button>`).join('');
  const later = loose.length ? `<section class="later"><div class="hd"><span>${t('friends.unshelved')}</span><span class="hint">${loose.length}</span></div>
    <div class="strip">${loose.map((i) => `<button type="button" data-fbook="${i.copyId}" aria-label="${esc(i.book.title)}">${cover(i.book, 'sm')}</button>`).join('')}</div></section>` : '';
  lm.innerHTML = FL.books.length
    ? `${search}${later}<div class="cards">${cards}</div>`
    : `<p class="hint pad">${t('friends.emptyLib', { name: FL.name })}</p>`;
  if (S.fq) friendSearch();
}

function friendSearch() {
  const box = $('#fres');
  if (!box) return;
  const q = isbnQuery(S.fq).toLowerCase();
  if (!q) { box.innerHTML = ''; document.querySelectorAll('#lm .cards,#lm .later').forEach((e) => { e.hidden = false; }); return; }
  document.querySelectorAll('#lm .cards,#lm .later').forEach((e) => { e.hidden = true; });
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const nq = norm(q);
  const list = FL.books.filter((b) => norm(`${b.book.title} ${(b.book.authors || []).join(' ')} ${isbnSearchText(b.book.isbn)}`).includes(nq));
  box.innerHTML = list.length
    ? list.map((b) => `<button type="button" class="li" data-fbook="${b.copyId}"><div class="c">${cover(b.book, 'sm')}</div><div><b>${esc(b.book.title)}</b><i>${esc(authorsText(b.book))}</i></div></button>`).join('')
    : `<p class="hint pad">${t('lib.search.none')}</p>`;
}

function fPath(shelfId) {
  for (const c of FL.cabinets) {
    const s = c.shelves.find((x) => x.id === shelfId);
    if (s) return [c.name, t('shelf.name', { n: s.number })].join(' · ');
  }
  return t('friends.unshelved');
}

export function friendCabinetView() {
  const c = FL?.cabinets?.find((x) => x.id === S.fcab);
  if (!c) return friendView();
  $('#lh').innerHTML = `<button type="button" class="ib" id="f-back" aria-label="${esc(t('lib.back'))}">${ICON.back}</button>
    <h1>${esc(c.name)}<span class="sub">${esc(t('friends.at', { name: FL.name }))}</span></h1>`;
  $('#lm').innerHTML = `<div class="wall">${c.shelves.map((s) => {
    const list = fOnShelf(s.id);
    return `<section class="shelf" aria-label="${esc(t('shelf.name', { n: s.number }))}"><span class="num">${s.number}</span>
      ${list.length ? `<div class="fflow">${list.map((i) => `<button type="button" class="fb${i.lent ? ' out' : ''}" data-fbook="${i.copyId}" aria-label="${esc(`${i.book.title}, ${authorsText(i.book)}`)}">${cover(i.book, 'md')}</button>`).join('')}</div>`
    : `<div class="emptyshelf">${t('friends.emptyShelf')}</div>`}<div class="plank"></div></section>`;
  }).join('')}</div><p class="hint center">${t('friends.readOnly')}</p>`;
}

function openFriendBook(copyId) {
  const it = FL?.books.find((b) => b.copyId === copyId);
  if (!it) return;
  const b = it.book;
  const mine = b.isbn ? L.findByIsbn(b.isbn) : L.items.find((x) => x.book.id === b.id);
  const state = it.lent ? `<p class="pillrow"><span class="pill">${t('friends.lentNow')}</span></p>`
    : it.asked ? `<p class="pillrow"><span class="pill ok">${t('friends.asked')}</span></p>` : '';
  openSheet(`<div class="bhead"><div class="c">${cover(b, 'lg')}</div><div><h2>${esc(b.title)}</h2><div class="au">${esc(authorsText(b))}</div>
    <div class="meta">${esc(t('friends.at', { name: FL.name }))} · ${esc(fPath(it.shelfId))}</div></div></div>
    ${state}${mine ? `<p class="hint">${t('friends.youHaveIt')}</p>` : ''}
    ${it.asked ? '' : !friendAsksOk() ? `<p class="hint">${esc(t('fset.noRequests', { name: FL.name }))}</p>` : `<form id="f-ask" data-copy="${it.copyId}" novalidate>
      <label class="fld">${t('friends.askMsg')}<input id="fa-msg" maxlength="300" autocomplete="off" placeholder="${esc(t('friends.askPh'))}"></label>
      <button type="submit" class="btn wide">${t('friends.askBorrow', { name: FL.name })}</button></form>`}`);
}

const friendAsksOk = () => F.friends.find((x) => x.userId === FL?.userId)?.asksOk !== false;

// Réglages des amis (0.15.0) : deux interrupteurs simples, plus les notifications de ce téléphone.
async function openFriendSettings() {
  if (!F.profile) F.profile = await repo.myProfile().catch(() => null);
  const p = F.profile || { shareBooks: true, allowRequests: true };
  const sw = (key, on, label, help) => `<div class="tg"><div>${label}<small>${help}</small></div>
    <button type="button" class="sw" role="switch" data-fset="${key}" aria-checked="${on}" aria-label="${esc(label)}"></button></div>`;
  openSheet(`<h2>${t('fset.title')}</h2>
    ${sw('share', p.shareBooks, t('fset.share'), t('fset.shareHelp'))}
    ${sw('requests', p.allowRequests, t('fset.requests'), t('fset.requestsHelp'))}
    ${pushSupported() ? `<div class="tg"><div>${t('push.label')}<small id="push-help">${t('push.help')}</small></div><button type="button" class="sw" role="switch" id="b-push" aria-checked="false" aria-label="${esc(t('push.label'))}"></button></div>` : ''}
    <p class="hint">${t('fset.hideTip')}</p>`);
  if (pushSupported()) pushState().then(showPushState);
}

async function toggleFriendSetting(tg) {
  const on = tg.getAttribute('aria-checked') !== 'true';
  const key = tg.dataset.fset === 'share' ? 'shareBooks' : 'allowRequests';
  tg.setAttribute('aria-checked', String(on));
  try {
    await repo.setFriendSettings({ [key]: on });
    if (F.profile) F.profile[key] = on;
    toast(t(`fset.${tg.dataset.fset}.${on ? 'on' : 'off'}`));
  } catch (err) { tg.setAttribute('aria-checked', String(!on)); toastError(err); }
}

function openFriendOptions() {
  const f = F.friends.find((x) => x.userId === FL?.userId);
  if (!f) return;
  openSheet(`<h2>${esc(f.name)}</h2><p class="hint">${esc(f.username ? `@${f.username}` : (f.email || ''))}</p>
    <div class="col"><button type="button" class="btn alt wide" data-fdelask="${f.id}">${t('friends.remove')}</button></div>`);
}

// ---------- Prêter un de mes livres ----------
export async function openLend(copyId) {
  const it = L.item(copyId);
  if (!it) return;
  if (!F.loaded) await loadAll();
  const friends = F.friends.filter((f) => f.state === 'friend');
  openSheet(`<h2>${esc(t('loan.title', { title: it.book.title }))}</h2>
    <form id="f-lend" data-copy="${copyId}" novalidate>
    ${friends.length ? `<div class="sec">${t('loan.toFriend')}</div><div class="chips">${friends.map((f) => `<label class="chipr"><input type="radio" name="who" value="${esc(f.userId)}"><span>${esc(f.name)}</span></label>`).join('')}</div>` : ''}
    <label class="fld">${t(friends.length ? 'loan.orName' : 'loan.name')}<input id="fl-name" maxlength="100" autocomplete="off" placeholder="${esc(t('loan.namePh'))}"></label>
    <label class="fld">${t('loan.date')}<input id="fl-date" type="date" value="${today()}" max="${today()}"></label>
    <p class="hint">${esc(t('loan.keepPlace', { place: it.shelfId && L.place(it.shelfId) ? shelfPath(it.shelfId) : t('lib.later') }))}</p>
    <p class="err" id="f-err" hidden></p><button type="submit" class="btn wide">${t('loan.submit')}</button></form>`);
}

// ---------- Événements ----------
export function friendsClick(tg) {
  const d = tg.dataset;
  if (tg.id === 'f-addfriend' || tg.id === 'f-addfriend2') { openAddFriend(); return true; }
  if (tg.id === 'f-sharecode') { shareCode(); return true; }
  if (tg.id === 'f-setname') { openUsername(); return true; }
  if (tg.id === 'f-settings') { openFriendSettings(); return true; }
  if (d.fset) { toggleFriendSetting(tg); return true; }
  if (tg.id === 'f-pushno') { dismissPush(); $('#f-push')?.remove(); return true; }
  if (tg.id === 'f-pushon') {
    tg.disabled = true;
    enablePush().then((st) => {
      if (st === 'off') { tg.disabled = false; return; }   // fenêtre d'autorisation fermée sans choisir
      $('#f-push')?.remove();
      toast(t(st === 'on' ? 'push.on' : 'push.denied'));
    }, (err) => { tg.disabled = false; toastError(err); });
    return true;
  }
  if (tg.id === 'f-retry') { F.loaded = false; friendsView(); return true; }
  if (tg.id === 'f-back') {
    if (history.state?.lib === S.view) history.back();   // le bouton Retour du téléphone fait pareil (lib.js)
    else go(S.view === 'fcabinet' ? 'friend' : 'friends');
    return true;
  }
  if (tg.id === 'f-fmore') { openFriendOptions(); return true; }
  if (d.friend) { S.fq = ''; openFriend(d.friend); return true; }
  if (d.fcab) { go('fcabinet', { fcab: d.fcab }); return true; }
  if (d.fbook) { openFriendBook(d.fbook); return true; }
  if (d.fyes || d.fno) {
    act(tg, () => repo.answerFriend(d.fyes || d.fno, !!d.fyes), d.fyes ? t('friends.accepted') : null);
    return true;
  }
  if (d.fdel) { act(tg, () => repo.removeFriend(d.fdel)); return true; }
  if (d.fdelask) {
    openSheet(`<h2>${t('friends.remove')}</h2><p>${esc(t('friends.removeConfirm', { name: FL?.name || '' }))}</p>
      <div class="row2"><button type="button" class="btn warn" data-fdelyes="${d.fdelask}">${t('friends.removeYes')}</button><button type="button" class="btn alt" id="f-close">${t('lib.no')}</button></div>`);
    return true;
  }
  if (d.fdelyes) {
    act(tg, async () => { await repo.removeFriend(d.fdelyes); FL = null; closeSheet(); S.view = 'friends'; });
    return true;
  }
  if (tg.id === 'f-close') { closeSheet(); return true; }
  if (d.qyes || d.qno) {
    act(tg, async () => {
      await repo.answerLoanRequest(d.qyes || d.qno, !!d.qyes);
      if (d.qyes) await L.reloadLoans();
    }, d.qyes ? t('loan.done') : null);
    return true;
  }
  if (d.giveback) {
    const it = L.item(d.giveback);
    tg.disabled = true;
    L.giveBack(d.giveback).then(() => {
      closeSheet();
      F.loaded = false;
      const p = it.shelfId ? L.place(it.shelfId) : null;
      toast(p ? t('loan.backTo', { place: shelfPath(it.shelfId) }) : t('loan.back'));
      if (p) go('cabinet', { cabinetId: p.cabinet.id, focus: it.copyId }); else render();
    }, (e) => { tg.disabled = false; toastError(e); });
    return true;
  }
  if (d.askback) {
    tg.disabled = true;
    repo.askReturn(d.askback).then(() => { toast(t('loan.askedBack')); tg.textContent = t('loan.askedBackShort'); L.reloadLoans().catch(() => {}); },
      (e) => { tg.disabled = false; toastError(e); });
    return true;
  }
  return false;
}

// Bouton occupé, action, puis l'onglet Amis rechargé.
function act(btn, fn, okMsg = null) {
  btn.disabled = true;
  Promise.resolve().then(fn).then(async () => {
    if (okMsg) toast(okMsg);
    F.loaded = false;
    if (S.view === 'friends') await friendsView({ reload: true }); else render();
    refreshBadge();
  }, (e) => { if (btn.isConnected) btn.disabled = false; toastError(e); });
}

export function friendsInput(e) {
  if (e.target.id === 'fq') { S.fq = e.target.value; friendSearch(); return true; }
  return false;
}

export function friendsSubmit(form) {
  const btn = form.querySelector('[type=submit]');
  const err = (e) => { const box = $('#f-err'); if (box) { box.textContent = errText(e.code || 'unknown'); box.hidden = false; } else toastError(e); };
  if (form.id === 'f-friend') {
    btn.disabled = true;
    repo.addFriend($('#ff-email').value).then((r) => {
      closeSheet();
      toast(t(r === 'accepted' ? 'friends.nowFriends' : r === 'already' ? 'friends.already' : 'friends.sent'));
      F.loaded = false;
      if (S.view === 'friends') friendsView({ reload: true });
    }, (e) => { btn.disabled = false; err(e); });
    return true;
  }
  if (form.id === 'f-username') {
    btn.disabled = true;
    repo.setUsername($('#fu-name').value).then((name) => {
      if (F.profile) F.profile.username = name || '';
      closeSheet(); toast(t(name ? 'friends.nameSaved' : 'friends.nameRemoved'));
      if (S.view === 'friends') friendsView();
    }, (e) => { btn.disabled = false; err(e); });
    return true;
  }
  if (form.id === 'f-ask') {
    btn.disabled = true;
    repo.requestLoan(form.dataset.copy, $('#fa-msg').value.trim() || null).then(() => {
      const it = FL?.books.find((b) => b.copyId === form.dataset.copy);
      if (it) it.asked = true;
      closeSheet();
      toast(t('friends.askSent', { name: FL?.name || '' }));
      F.loaded = false;
    }, (e) => { btn.disabled = false; err(e); });
    return true;
  }
  if (form.id === 'f-lend') {
    const friendId = form.querySelector('input[name=who]:checked')?.value || null;
    const name = $('#fl-name').value.trim();
    if (!friendId && !name) { err({ code: 'lend_who' }); return true; }
    btn.disabled = true;
    const date = $('#fl-date').value || null;
    const it = L.item(form.dataset.copy);
    L.lend(form.dataset.copy, { friendId, name: friendId ? null : name, date }).then(() => {
      closeSheet();
      F.loaded = false;
      toast(t('loan.lentToast', { name: it.loan?.name || name }));
      render();
    }, (e) => { btn.disabled = false; err(e); });
    return true;
  }
  return false;
}

// Un nom tapé décoche l'ami choisi, et inversement.
export function friendsChange(el) {
  if (el.name === 'who') { const n = $('#fl-name'); if (n) n.value = ''; return true; }
  return false;
}
export function friendsTyping(el) {
  if (el.id === 'fl-name' && el.value) { document.querySelectorAll('input[name=who]').forEach((r) => { r.checked = false; }); return true; }
  return false;
}
export function resetFriends() { F.loaded = false; FL = null; }
// Fiches affichées par l'onglet Amis (pour redessiner une couverture qui ne charge pas).
export function knownBook(id) {
  return FL?.books.find((b) => b.book.id === id)?.book
    || F.borrowed.find((b) => b.book.id === id)?.book
    || F.requests.find((q) => q.book.id === id)?.book || null;
}
