// Onglet Amis : demandes à traiter, amis et leurs livres (lecture seule), prêts.
// Volontairement simple (choix de Jules) : pas de profil, pas d'étoiles, pas de recommandations.
import { isbnQuery, isbnSearchText } from '../books/isbn.js';
import { repo } from '../data/repo.js';
import { t, getLang } from '../i18n.js';
import { esc } from './dom.js';
import { pushSupported, pushState, pushDismissed, dismissPush, enablePush } from '../push.js';
import { cover } from './cover.js';
import { LINK_DAYS, parseLinkCode, shareLink } from '../domain/sharing.js';
import { nuageProfile } from '../sso.js';
import { ON_SERVER } from '../config.js';
import QR from './qrcode.js';
import { openLink } from './sharing.js';
import { L, S, go, render, openSheet, closeSheet, toast, toastError, errText, authorsText, shelfPath, where, ICON, avatar, count, names, rowSwitch, rowBtn, setTitle, reloadSpaces, refreshQuietly, openInvite, openBook } from './lib.js';

const $ = (s) => document.querySelector(s);
// Ce que montre l'onglet : rechargé à chaque ouverture, gardé pour les vues suivantes.
const F = { loaded: false, error: null, friends: [], requests: [], borrowed: [], notes: [] };
let profile = null;
// Code de profil affiché en haut de l'onglet : { code, link } ; link seulement pour un code nuagepean.
let myCode = null;
// Livres de l'ami ouvert : { userId, name, books: [] | null pendant le chargement, error }
let FL = null;

export const PEOPLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M16 14.2c2.9.3 5 2.6 5 5.8"/></svg>';
export const day = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'short' }) : '');
const today = () => new Date().toISOString().slice(0, 10);

// ---------- Pastille de l'onglet ----------
let badgeTimer = null;
let lastUnread = null;
export async function refreshBadge() {
  let n = 0;
  try { n = await repo.unreadCount(); } catch { return; }
  const b = $('#n-friends .dot');
  if (!b) return;
  if (lastUnread !== null && n > lastUnread) refreshQuietly();   // peut-être un partage de plus
  lastUnread = n;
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
    const [friends, requests, borrowed, notes] = await Promise.all([repo.myFriends(), repo.myLoanRequests(), repo.myBorrowed(), repo.notifications()]);
    Object.assign(F, { loaded: true, error: null, friends, requests, borrowed, notes });
  } catch (e) {
    Object.assign(F, { loaded: true, error: e.code || 'unknown' });
  }
}

// ---------- Mon code de profil (0.26.0, D-librairie-11) ----------
// Compte relié à nuagepean : le code nuagepean, valable dans toutes les applis. Sinon : le code ami de la Librairie.
async function loadCode() {
  const [nuage, mine] = await Promise.all([nuageProfile(), profile ? null : repo.myProfile().catch(() => null)]);
  if (mine) profile = mine;
  if (nuage?.code) myCode = { code: nuage.code, link: nuage.lien };
  else if (!myCode && profile?.code) myCode = { code: fmtCode(profile.code), link: null };
  return !!nuage?.changed;
}
const codeCard = () => {
  const off = myCode ? '' : ' disabled';
  return `<section class="fbox mycode" id="f-code"${myCode ? '' : ' aria-busy="true"'}><span>${t('friends.profileCode')}</span><b>${myCode ? esc(myCode.code) : '&nbsp;'}</b>
    <div class="ac"><button type="button" class="btn alt" id="f-codecopy"${off}>${t('friends.codeCopy')}</button><button type="button" class="btn alt" id="f-sharecode"${off}>${t('friends.codeSend')}</button><button type="button" class="btn alt" id="f-codeqr"${off}>${t('friends.codeQr')}</button></div></section>`;
};
// Remplit la carte dès que le code est connu ; si le dashboard a changé des amitiés, recharge la liste.
async function refreshCode() {
  const changed = await loadCode();
  if (S.view !== 'friends') { if (changed) F.loaded = false; return; }
  const card = $('#f-code');
  if (card) { if (myCode) card.outerHTML = codeCard(); else card.remove(); }
  if (!changed) return;
  await reloadSpaces().catch(() => {});
  if (S.view === 'friends') friendsView({ reload: true });
}
async function copyCode() {
  try { await navigator.clipboard.writeText(myCode.code); toast(t('friends.codeCopied')); } catch { toast(myCode.code); }
}
// Code nuagepean : son lien. Code de la Librairie, qui n'a pas de lien : un lien d'invitation, valable une fois.
async function openQr() {
  let url = myCode.link;
  if (!url) {
    openSheet(`<h2>${t('friends.qrTitle')}</h2><p class="hint"><span class="spin" aria-hidden="true"></span></p>`);
    try { url = shareLink(location, await repo.createShareLink('friend', null), ON_SERVER); } catch (e) { closeSheet(); return toastError(e); }
    if (!$('#sheet.open')) return;
  }
  openSheet(`<h2>${t('friends.qrTitle')}</h2><div class="qr" id="f-qr"></div>
    <p class="hint">${myCode.link ? t('friends.qrHelp') : t('friends.qrOnce', { days: LINK_DAYS })}</p>
    <button type="button" class="btn alt wide" id="f-close">${t('friends.qrClose')}</button>`);
  const svg = QR.svg(url, 260);
  svg?.setAttribute('aria-label', t('friends.qrTitle'));
  if (svg) $('#f-qr').append(svg);
}

// ---------- L'onglet Amis ----------
// Messages à lire (le reste se voit déjà : demandes, prêts, meubles partagés).
const TO_READ = ['announcement', 'return_request', 'book_found', 'lent_your_book'];
export async function friendsView(opts = {}) {
  $('#lh').innerHTML = `<h1>${t('friends.title')}</h1>`;
  const lm = $('#lm');
  if (!F.loaded || opts.reload) {
    if (!F.loaded) lm.innerHTML = `<p class="hint pad"><span class="spin" aria-hidden="true"></span></p>`;
    await loadAll();
    if (S.view !== 'friends') return;
    const fresh = F.notes.filter((n) => !n.read);
    // Tout est vu : la pastille s'éteint.
    if (fresh.length) repo.markNotificationsRead().then(refreshBadge, () => {});
    else refreshBadge();
    if (fresh.some((n) => ['shared_with_you', 'link_accepted'].includes(n.kind))) {
      await reloadSpaces().catch(() => {});
      if (S.view !== 'friends') return;
    }
  }
  refreshCode();
  if (F.error) { lm.innerHTML = `<p class="err pad">${esc(errText(F.error))}</p><div class="pad"><button type="button" class="btn alt" id="f-retry">${t('common.retry')}</button></div>`; return; }

  const friends = F.friends.filter((f) => f.state === 'friend');
  const incoming = F.friends.filter((f) => f.state === 'incoming');
  const outgoing = F.friends.filter((f) => f.state === 'outgoing');
  const askIn = F.requests.filter((q) => q.incoming);
  const askOut = F.requests.filter((q) => !q.incoming);
  const lent = L.lent();

  // Mon code, puis ce qui est à traiter.
  let h = codeCard();
  h += F.notes.filter((n) => !n.read && TO_READ.includes(n.kind)).map((n) => `<section class="fbox note"><b>${n.kind === 'announcement' ? t('note.announcement')
    : esc(t(`note.${n.kind}`, { name: n.actor || '?', book: n.book || '', who: n.message || '' }))}</b>${n.message && n.kind !== 'lent_your_book' ? `<p>${esc(n.message)}</p>` : ''}</section>`).join('');
  h += askIn.map((q) => `<section class="fbox hl ask"><div class="c">${cover(q.book, 'sm')}</div><div class="tx">
      <span>${t('friends.asksBook', { name: `<b>${esc(q.otherName)}</b>`, book: `<b>${esc(q.book.title)}</b>` })}</span>
      ${q.message ? `<i>« ${esc(q.message)} »</i>` : ''}${q.lent ? `<i class="warnx">${t('friends.currentlyLent')}</i>` : ''}
      <div class="ac"><button type="button" class="btn" data-qyes="${q.id}"${q.lent ? ' disabled' : ''}>${t('friends.lendIt')}</button><button type="button" class="btn alt" data-qno="${q.id}">${t('lib.no')}</button></div></div></section>`).join('');
  h += incoming.map((f) => `<section class="fbox hl ask">${avatar(f.name)}<div class="tx">
      <span>${t('friends.wantsYou', { name: `<b>${esc(f.name)}</b>` })}</span>${f.username ? `<i>@${esc(f.username)}</i>` : ''}
      <div class="ac"><button type="button" class="btn" data-fyes="${f.id}">${t('friends.accept')}</button><button type="button" class="btn alt" data-fno="${f.id}">${t('lib.no')}</button></div></div></section>`).join('');

  if (friends.length || outgoing.length) {
    h += `<div class="grp out">${friends.map((f) => `<button type="button" class="rw" data-friend="${f.userId}">${avatar(f.name)}<span class="tx"><b>${esc(f.name)}</b><i>${esc(friendSub(f))}</i></span>${ICON.go}</button>`).join('')}
      ${outgoing.map((f) => `<div class="rw"><span class="av ghost">?</span><span class="tx"><b>${esc(f.email || (f.username ? `@${f.username}` : f.name))}</b><i>${t('friends.waiting')}</i></span>
        <button type="button" class="btn alt sm" data-fdel="${f.id}">${t('friends.cancel')}</button></div>`).join('')}</div>`;
  } else h += `<p class="hint pad">${t('friends.none')}</p>`;
  h += `<div class="pad col"><button type="button" class="btn wide" id="f-invite">${ICON.link} ${t('friends.invite')}</button>
    <button type="button" class="lnk ctr" id="f-addfriend">${t('friends.haveCode')}</button></div>`;

  // Prêts : ce que j'ai prêté, puis ce qu'on m'a prêté et ce que j'ai demandé.
  const row = (b, sub, btn = '') => `<div class="rw"><span class="c">${cover(b, 'sm')}</span><span class="tx"><b>${esc(b.title)}</b><i>${esc(sub)}</i></span>${btn}</div>`;
  if (lent.length) {
    h += `<h3 class="ttl">${t('friends.lent')}</h3><div class="grp out">${lent.map((it) => `<div class="rw"><button type="button" class="in" data-open="${it.copyId}"><span class="c">${cover(it.book, 'sm')}</span><span class="tx"><b>${esc(it.book.title)}</b><i>${esc(it.loan.name ? t('loan.at', { name: it.loan.name, date: day(it.loan.lentOn) }) : where(it))}</i></span></button>
      ${it.loan.mine ? `<button type="button" class="btn alt sm" data-giveback="${it.copyId}">${t('loan.returned')}</button>` : ''}</div>`).join('')}</div>`;
  }
  if (F.borrowed.length || askOut.length) {
    h += `<h3 class="ttl">${t('friends.borrowed')}</h3><div class="grp out">${F.borrowed.map((b) => row(b.book, t('loan.borrowedFrom', { name: b.lenderName, date: day(b.lentOn) }))).join('')}
      ${askOut.map((q) => row(q.book, t('loan.askedTo', { name: q.otherName }), `<button type="button" class="btn alt sm" data-qno="${q.id}">${t('friends.cancel')}</button>`)).join('')}</div>`;
  }
  lm.innerHTML = h;
  pushInvite();
}

// Sous le nom d'un ami : ce qu'on range ensemble, sinon ses livres à regarder.
function friendSub(f) {
  const home = L.homeShare();
  if (home?.guests.some((p) => p.userId === f.userId)) return t('friends.sub.home');
  if (L.cabinets().some((c) => { const s = L.shareOf(c); return s && s.host === f.userId && s.whole; })) return t('friends.sub.theirHome', { name: f.name });
  const cabs = L.cabinets().filter((c) => L.shareOf(c)?.others.some((p) => p.userId === f.userId));
  if (cabs.length) return t('friends.sub.cabs', { names: names(cabs) });
  return t(f.books === 1 ? 'friends.sub.books.one' : 'friends.sub.books.other', { n: f.books ?? 0 });
}

// Petite carte « Être prévenu sur ce téléphone » en haut de l'onglet, tant qu'on n'a ni accepté ni fermé.
function pushInvite() {
  if (!pushSupported() || pushDismissed()) return;
  pushState().then((st) => {
    if (st !== 'off' || S.view !== 'friends' || $('#f-push')) return;
    ($('#f-code') ? (x) => $('#f-code').insertAdjacentHTML('afterend', x) : (x) => $('#lm').insertAdjacentHTML('afterbegin', x))(`<section class="fbox push" id="f-push"><div class="tx"><b>${t('push.cardTitle')}</b><i>${t('push.cardText')}</i></div>
      <div class="ac"><button type="button" class="btn sm" id="f-pushon">${t('push.enable')}</button><button type="button" class="btn alt sm" id="f-pushno">${t('push.later')}</button></div></section>`);
  });
}
// Mon profil : pseudo et code ami, à donner pour qu'on m'ajoute.
const fmtCode = (c) => (c && c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c || '');
// Réglages > Mon profil.
export async function openProfile() {
  openSheet(`${setTitle(t('set.me'))}<p class="hint"><span class="spin" aria-hidden="true"></span></p>`);
  try { profile = await repo.myProfile(); await loadCode(); } catch (e) { return toastError(e); }
  if (!$('#sheet #b-setback')) return;   // panneau fermé entre-temps
  openSheet(`${setTitle(t('set.me'))}
    <div class="grp"><button type="button" class="rw" id="f-setname"><span class="tx"><b>${t('friends.myName')}</b><i>${profile.username ? `@${esc(profile.username)}` : t('friends.noName')}</i></span>${ICON.go}</button>
      <button type="button" class="rw" id="f-sharecode"><span class="tx"><b>${t('friends.profileCode')}</b><i>${esc(myCode.code)}</i></span>${ICON.link}</button>
      ${rowSwitch('data-fset="requests"', profile.allowRequests, t('fset.requests'))}</div>
    <p class="hint">${t('friends.codeHelp')}</p>`);
}
function openUsername() {
  openSheet(`<h2>${t('friends.myName')}</h2><form id="f-username" novalidate>
    <p class="hint">${t('friends.nameHelp')}</p>
    <label class="fld">${t('friends.myName')}<input id="fu-name" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="21" value="${esc(profile?.username || '')}" placeholder="marie.l"></label>
    <p class="err" id="f-err" hidden></p><button type="submit" class="btn wide">${t('structure.save')}</button></form>`);
  setTimeout(() => $('#fu-name')?.focus(), 50);
}
async function shareCode() {
  if (!myCode) return;
  const { code, link } = myCode;
  const who = profile?.username ? `@${profile.username}` : code;
  const text = link ? t('friends.shareNuage', { code }) : t('friends.shareText', { code, who });
  const url = link || new URL('about.html', location.href).href;
  if (navigator.share) { try { await navigator.share({ title: 'Librairie', text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast(t('about.copied')); } catch { toast(code); }
}

function openAddFriend() {
  openSheet(`<h2>${t('friends.haveCode')}</h2><form id="f-friend" novalidate>
    <p class="hint">${t('friends.addHelp')}</p>
    <label class="fld">${t('friends.addField')}<input id="ff-email" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="254" placeholder="${esc(t('friends.addPh'))}"></label>
    <p class="err" id="f-err" hidden></p><button type="submit" class="btn wide">${t('friends.send')}</button></form>`);
  setTimeout(() => $('#ff-email')?.focus(), 50);
}

// ---------- Chez un ami : ses livres en couvertures ----------
async function openFriend(userId) {
  const f = F.friends.find((x) => x.userId === userId);
  FL = { userId, name: f?.name || '', books: null };
  go('friend');
  try {
    const { books } = await repo.friendLibrary(userId);
    FL.books = books.map((b) => ({
      copyId: b.copy_id, lent: !!b.lent, asked: !!b.asked,
      book: { id: b.book_id, isbn: b.isbn, title: b.title, authors: b.authors || [], cover_url: b.cover_url, pages: b.pages, source: b.source },
    }));
  } catch (e) { FL.books = []; FL.error = e.code || 'unknown'; }
  if (S.view === 'friend') render();
}

export function friendView() {
  if (!FL) return go('friends');
  $('#lh').innerHTML = `<button type="button" class="ib" id="f-back" aria-label="${esc(t('lib.back'))}">${ICON.back}</button>
    <h1 class="sm">${esc(t('friends.at', { name: FL.name }))}</h1>
    <button type="button" class="ib" id="f-fmore" aria-label="${esc(t('friends.options'))}">${ICON.more}</button>`;
  const lm = $('#lm');
  if (!FL.books) { lm.innerHTML = `<p class="hint pad"><span class="spin" aria-hidden="true"></span></p>`; return; }
  if (FL.error) { lm.innerHTML = `<p class="err pad">${esc(errText(FL.error))}</p>`; return; }
  if (!FL.books.length) { lm.innerHTML = `<p class="hint pad">${t('friends.emptyLib', { name: esc(FL.name) })}</p>`; return; }
  const ph = esc(t('friends.searchIn', { name: FL.name }));
  lm.innerHTML = `${FL.books.length > 9 ? `<div class="search">${ICON.search}<input id="fq" type="search" autocomplete="off" placeholder="${ph}" aria-label="${ph}" value="${esc(S.fq || '')}"></div>` : ''}
    ${friendAsksOk() ? `<p class="hint pad">${t('friends.touch')}</p>` : ''}<div id="fres"></div>`;
  friendSearch();
}

function friendSearch() {
  const box = $('#fres');
  if (!box) return;
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = norm(isbnQuery(S.fq || ''));
  const list = FL.books.filter((b) => !q || norm(`${b.book.title} ${(b.book.authors || []).join(' ')} ${isbnSearchText(b.book.isbn)}`).includes(q));
  const tag = (b) => (b.asked ? `<span class="tagb">${t('friends.askedShort')}</span>` : b.lent ? `<span class="tagb off">${t('loan.pill')}</span>` : '');
  box.innerHTML = list.length
    ? `<div class="grid3">${list.map((b) => `<button type="button" class="gb${b.lent ? ' out' : ''}" data-fbook="${b.copyId}" aria-label="${esc(`${b.book.title}, ${authorsText(b.book)}`)}">${cover(b.book, 'md')}${tag(b)}</button>`).join('')}</div>`
    : `<p class="hint pad">${t('lib.search.none')}</p>`;
}

function openFriendBook(copyId) {
  const it = FL?.books.find((b) => b.copyId === copyId);
  if (!it) return;
  const b = it.book;
  const mine = b.isbn ? L.findByIsbn(b.isbn) : L.items.find((x) => x.book.id === b.id);
  let act;
  if (it.asked) act = `<button type="button" class="btn alt wide" data-unask="${it.copyId}">${t('friends.unask')}</button>`;
  else if (!friendAsksOk()) act = `<p class="hint">${esc(t('fset.noRequests', { name: FL.name }))}</p>`;
  else act = `<button type="button" class="btn wide" data-fask="${it.copyId}">${esc(t('friends.askBorrow', { name: FL.name }))}</button>`;
  openSheet(`<div class="bhead"><div class="c">${cover(b, 'lg')}</div><div><h2>${esc(b.title)}</h2><div class="au">${esc(authorsText(b))}</div>
    ${it.asked ? `<div class="where">${t('friends.asked')}</div>` : it.lent ? `<div class="where">${t('friends.lentNow')}</div>` : ''}
    ${mine ? `<div class="meta">${t('friends.youHaveIt')}</div>` : ''}</div></div>${act}`);
}
const friendAsksOk = () => F.friends.find((x) => x.userId === FL?.userId)?.asksOk !== false;

async function toggleFriendSetting(tg) {
  const on = tg.getAttribute('aria-checked') !== 'true';
  const key = tg.dataset.fset === 'share' ? 'shareBooks' : 'allowRequests';
  tg.setAttribute('aria-checked', String(on));
  try {
    await repo.setFriendSettings({ [key]: on });
    if (profile) profile[key] = on;
    toast(t(`fset.${tg.dataset.fset}.${on ? 'on' : 'off'}`));
  } catch (err) { tg.setAttribute('aria-checked', String(!on)); toastError(err); }
}

function openFriendOptions() {
  const f = F.friends.find((x) => x.userId === FL?.userId);
  if (!f) return;
  openSheet(`<h2>${esc(f.name)}</h2>${f.username ? `<p class="hint">@${esc(f.username)}</p>` : ''}
    <div class="grp">${rowBtn(`data-fdelask="${f.id}"`, t('friends.remove'), 'red')}</div>`);
}

// ---------- Prêter un de mes livres ----------
export async function openLend(copyId, other = false) {
  const it = L.item(copyId);
  if (!it) return;
  if (!F.loaded) await loadAll();
  const friends = F.friends.filter((f) => f.state === 'friend');
  if (friends.length && !other) {
    openSheet(`<h2>${t('loan.who')}</h2><div class="grp">${friends.map((f) => `<button type="button" class="rw" data-lendto="${esc(f.userId)}" data-copyid="${copyId}">${avatar(f.name)}<span class="tx"><b>${esc(f.name)}</b></span></button>`).join('')}</div>
      <button type="button" class="btn alt wide" data-lendother="${copyId}">${t('loan.other')}</button>`);
    return;
  }
  openSheet(`<h2>${t('loan.who')}</h2><p class="hint">${t('loan.otherHelp')}</p><form id="f-lend" data-copy="${copyId}" novalidate>
    ${nameField()}
    <label class="fld">${t('loan.date')}<input id="fl-date" type="date" value="${today()}" max="${today()}"></label>
    ${noteField()}
    <p class="err" id="f-err" hidden></p><button type="submit" class="btn wide">${t('loan.submit')}</button></form>`);
  fillLoanNames();
  setTimeout(() => $('#fl-name')?.focus(), 50);
}
// Prêt hors appli : la personne n'a pas de compte et ne reçoit rien ; son nom et la note restent privés.
const nameField = (name = '') => `<label class="fld">${t('loan.name')}<input id="fl-name" maxlength="100" autocomplete="off" list="fl-names" placeholder="${esc(t('loan.namePh'))}" value="${esc(name)}"></label><datalist id="fl-names"></datalist>`;
const noteField = (note = '') => `<label class="fld">${t('loan.note')}<textarea id="fl-note" rows="2" maxlength="500">${esc(note)}</textarea></label>`;
// Noms déjà saisis, proposés pendant la saisie. Sans réseau : pas de suggestion, le formulaire reste utilisable.
function fillLoanNames() {
  repo.loanNames().then((list) => {
    const box = $('#fl-names');
    if (box) box.innerHTML = list.map((n) => `<option value="${esc(n)}"></option>`).join('');
  }, () => {});
}
function openEditLoan(copyId) {
  const it = L.item(copyId);
  if (!it?.loan) return;
  openSheet(`<h2>${t('loan.edit')}</h2><form id="f-loan" data-copy="${copyId}" novalidate>
    ${nameField(it.loan.name || '')}
    ${noteField(it.loan.note || '')}
    <p class="err" id="f-err" hidden></p><div class="row2"><button type="submit" class="btn">${t('structure.save')}</button><button type="button" class="btn alt" data-open="${copyId}">${t('book.cancel')}</button></div></form>`);
  fillLoanNames();
}
function lend(copyId, who, onError) {
  const it = L.item(copyId);
  return L.lend(copyId, who).then(() => {
    closeSheet();
    F.loaded = false;
    toast(t('loan.lentToast', { name: it.loan?.name || who.name || '' }));
    render();
  }, onError);
}

// ---------- Événements ----------
export function friendsClick(tg) {
  const d = tg.dataset;
  if (tg.id === 'f-addfriend') { openAddFriend(); return true; }
  if (tg.id === 'f-invite') { openLink('friend'); return true; }
  if (tg.id === 'f-sharecode') { shareCode(); return true; }
  if (tg.id === 'f-codecopy') { copyCode(); return true; }
  if (tg.id === 'f-codeqr') { openQr(); return true; }
  if (tg.id === 'f-setname') { openUsername(); return true; }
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
    else go('friends');
    return true;
  }
  if (tg.id === 'f-fmore') { openFriendOptions(); return true; }
  if (d.friend) { S.fq = ''; openFriend(d.friend); return true; }
  if (d.fbook) { openFriendBook(d.fbook); return true; }
  if (d.fask) {
    tg.disabled = true;
    repo.requestLoan(d.fask).then(() => {
      const it = FL?.books.find((b) => b.copyId === d.fask);
      if (it) it.asked = true;
      closeSheet(); friendSearch();
      toast(t('friends.askSent', { name: FL?.name || '' }));
    }, (e) => { tg.disabled = false; toastError(e); });
    return true;
  }
  if (d.unask) {
    tg.disabled = true;
    repo.myLoanRequests().then(async (list) => {
      const q = list.find((x) => !x.incoming && x.copyId === d.unask);
      if (q) await repo.answerLoanRequest(q.id, false);
      const it = FL?.books.find((b) => b.copyId === d.unask);
      if (it) it.asked = false;
      closeSheet(); friendSearch();
      toast(t('friends.unasked'));
    }).catch((e) => { tg.disabled = false; toastError(e); });
    return true;
  }
  if (d.lendto) { tg.disabled = true; lend(d.copyid, { friendId: d.lendto }, (e) => { tg.disabled = false; toastError(e); }); return true; }
  if (d.lendother) { openLend(d.lendother, true); return true; }
  if (d.editloan) { openEditLoan(d.editloan); return true; }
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
    act(tg, async () => { await repo.removeFriend(d.fdelyes); FL = null; closeSheet(); S.view = 'friends'; await reloadSpaces(); });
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
      if (p && S.view !== 'friends') go('cabinet', { cabinetId: p.cabinet.id, focus: it.copyId }); else render();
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
    // Un lien d'invitation collé ici marche aussi (utile sur iPhone, où un lien s'ouvre dans Safari).
    const code = parseLinkCode($('#ff-email').value);
    if (code) { openInvite(code); return true; }
    btn.disabled = true;
    repo.addFriend($('#ff-email').value).then((r) => {
      closeSheet();
      toast(t({
        accepted: 'friends.nowFriends', amis: 'friends.nowFriends', already: 'friends.already', deja_amis: 'friends.already',
        envoyee: 'friends.sentNuage', deja_refusee: 'friends.refusedNuage', trop_de_demandes: 'friends.fullNuage',
      }[r.state] || 'friends.sent', { name: r.name }));
      F.loaded = false;
      if (S.view === 'friends') friendsView({ reload: true });
    }, (e) => { btn.disabled = false; err(e); });
    return true;
  }
  if (form.id === 'f-username') {
    btn.disabled = true;
    repo.setUsername($('#fu-name').value).then((name) => {
      toast(t(name ? 'friends.nameSaved' : 'friends.nameRemoved'));
      openProfile();
    }, (e) => { btn.disabled = false; err(e); });
    return true;
  }
  if (form.id === 'f-lend') {
    const name = $('#fl-name').value.trim();
    if (!name) { err({ code: 'lend_who' }); return true; }
    btn.disabled = true;
    lend(form.dataset.copy, { name, date: $('#fl-date').value || null, note: $('#fl-note').value.trim() || null }, (e) => { btn.disabled = false; err(e); });
    return true;
  }
  if (form.id === 'f-loan') {
    const name = $('#fl-name').value.trim();
    if (!name) { err({ code: 'lend_who' }); return true; }
    btn.disabled = true;
    L.updateLoan(form.dataset.copy, { name, note: $('#fl-note').value.trim() || null }).then(() => {
      render();
      openBook(form.dataset.copy);
      toast(t('loan.edited'));
    }, (e) => { btn.disabled = false; err(e); });
    return true;
  }
  return false;
}

export function resetFriends() { F.loaded = false; FL = null; profile = null; myCode = null; lastUnread = null; }
// Fiches affichées par l'onglet Amis (pour redessiner une couverture qui ne charge pas).
export function knownBook(id) {
  return FL?.books?.find((b) => b.book.id === id)?.book
    || F.borrowed.find((b) => b.book.id === id)?.book
    || F.requests.find((q) => q.book.id === id)?.book || null;
}
