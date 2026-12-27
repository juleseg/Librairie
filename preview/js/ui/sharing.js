// Partager (0.24.0, D-042) : un seul panneau pour un meuble ou toute la maison, un interrupteur par ami,
// et un lien à envoyer à quelqu'un d'autre.
import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { esc } from './dom.js';
import { LINK_DAYS, shareLink } from '../domain/sharing.js';
import { ON_SERVER } from '../config.js';
import { L, S, render, go, openSheet, closeSheet, toast, toastError, busy, ICON, avatar, reloadSpaces } from './lib.js';

let scope = null;     // id du meuble réglé, null pour toute la maison
let friends = [];
let link = null;      // { url, text }
const $ = (s) => document.querySelector(s);

const info = () => (scope ? L.shareOf(L.cabinet(scope)) : L.homeShare());
const cabName = () => L.cabinet(scope)?.name || '';

// cabinetId : un meuble ; null : toute ma maison.
export async function openShare(cabinetId) {
  scope = cabinetId;
  if (cabinetId && !L.isMine(L.cabinet(cabinetId))) return guestSheet();
  openSheet(`<h2>${esc(title())}</h2><p class="hint"><span class="spin" aria-hidden="true"></span></p>`);
  try { friends = (await repo.myFriends()).filter((f) => f.state === 'friend'); } catch (e) { closeSheet(); return toastError(e); }
  if ($('#sheet.open')) shareSheet();
}
const title = () => (scope ? t('share.title', { name: cabName() }) : t('share.titleHome'));

function shareSheet() {
  const guests = info()?.guests || [];
  const of = (id) => guests.find((g) => g.userId === id);
  // Les amis, et toute personne qui partage encore sans être (ou plus) dans mes amis.
  const people = [...friends.map((f) => ({ userId: f.userId, name: f.name })), ...guests.filter((g) => !friends.some((f) => f.userId === g.userId))];
  const state = (g) => t(!g ? 'share.looks' : scope && g.whole ? 'share.wholeHome' : 'share.sorts');
  openSheet(`<h2>${esc(title())}</h2><p>${t('share.what')}</p>
    ${people.length ? `<div class="grp">${people.map((p) => {
    const g = of(p.userId);
    return `<button type="button" class="rw" role="switch" aria-checked="${!!g}" data-shtog="${esc(p.userId)}">${avatar(p.name)}<span class="tx"><b>${esc(p.name)}</b><i>${state(g)}</i></span><span class="sw"></span></button>`;
  }).join('')}</div>` : ''}
    <button type="button" class="btn wide" data-mklink="${scope ? 'cabinet' : 'home'}">${ICON.link} ${t(people.length ? 'share.linkElse' : 'share.link')}</button>`);
}

// Meuble (ou maison) d'un ami : je ne règle rien, je peux seulement partir.
function guestSheet() {
  const c = L.cabinet(scope);
  const sh = info();
  if (!sh) return;
  openSheet(`<h2>${esc(t(sh.whole ? 'share.guestHome' : 'share.guest', { name: sh.hostName, cab: c.name }))}</h2><p>${t('share.what')}</p>
    <div class="grp">${sh.others.map((p) => `<div class="rw">${avatar(p.name)}<span class="tx"><b>${esc(p.name)}</b>${p.userId === sh.host ? `<i>${t('share.host')}</i>` : ''}</span></div>`).join('')}</div>
    <button type="button" class="btn alt wide" id="sh-leave">${t('share.leave')}</button>`);
}

function askStop(userId) {
  const g = info().guests.find((p) => p.userId === userId);
  const home = !scope || g.whole;
  openSheet(`<h2>${esc(t(home ? 'share.stopHome' : 'share.stop', { name: g.name }))}</h2><p>${esc(t('share.stopWhat', { name: g.name }))}</p>
    <div class="col"><button type="button" class="btn warn wide" data-shstop="${esc(userId)}"${home ? ' data-home="1"' : ''}>${t('share.stopYes')}</button>
    <button type="button" class="btn alt wide" id="sh-back">${t('share.keep')}</button></div>`);
}

// Panneau « Ton lien est prêt ». kind : 'friend' (devenir amis) | 'home' | 'cabinet'.
export async function openLink(kind, cabinetId = null) {
  openSheet(`<h2>${t('link.making')}</h2><p class="hint"><span class="spin" aria-hidden="true"></span></p>`);
  try {
    const code = await repo.createShareLink(kind, cabinetId);
    link = { url: shareLink(location, code, ON_SERVER), text: t(`link.msg.${kind}`, { name: L.cabinet(cabinetId)?.name || '' }) };
  } catch (e) { closeSheet(); return toastError(e); }
  if (!$('#sheet.open')) return;
  openSheet(`<h2>${t('link.ready')}</h2><div class="grp msgb">« ${esc(link.text)} »<b>${esc(link.url.replace(/^https?:\/\//, ''))}</b></div>
    <p class="hint">${t('link.help', { days: LINK_DAYS })}</p>
    <div class="col">${navigator.share ? `<button type="button" class="btn wide" id="lk-send">${t('link.send')}</button>` : ''}
    <button type="button" class="btn ${navigator.share ? 'alt ' : ''}wide" id="lk-copy">${t('link.copy')}</button></div>`);
}

async function change(btn, fn, msg, after) {
  await busy(btn, async () => {
    try { await fn(); await reloadSpaces(); } catch (e) { return toastError(e); }
    const open = !!$('#sheet.open');   // panneau fermé pendant l'enregistrement : on ne le rouvre pas
    render();
    if (open) after();
    toast(msg);
  });
}

export function shareClick(tg) {
  const d = tg.dataset;
  if (d.shtog) {
    if (tg.getAttribute('aria-checked') === 'true') { askStop(d.shtog); return true; }
    const name = friends.find((f) => f.userId === d.shtog)?.name || '';
    tg.setAttribute('aria-checked', 'true');
    change(tg, () => repo.shareWith(d.shtog, scope), t(scope ? 'share.done' : 'share.doneHome', { name }), shareSheet)
      .then(() => { if (tg.isConnected) tg.setAttribute('aria-checked', 'false'); });   // refusé : l'interrupteur revient
    return true;
  }
  if (d.shstop) {
    const name = info().guests.find((p) => p.userId === d.shstop)?.name || '';
    change(tg, () => repo.stopSharing(d.shstop, d.home ? null : scope), t('share.stopped', { name }), shareSheet);
    return true;
  }
  if (tg.id === 'sh-back') { shareSheet(); return true; }
  if (tg.id === 'sh-leave') {
    const sh = info();
    openSheet(`<h2>${esc(t('share.leaveAsk', { name: sh.hostName }))}</h2><p>${esc(t('share.leaveWhat', { name: sh.hostName }))}</p>
      <div class="col"><button type="button" class="btn warn wide" id="sh-leaveyes">${t('share.leave')}</button><button type="button" class="btn alt wide" id="sh-backg">${t('share.keep')}</button></div>`);
    return true;
  }
  if (tg.id === 'sh-backg') { guestSheet(); return true; }
  if (tg.id === 'sh-leaveyes') {
    const sh = info();
    change(tg, () => repo.leaveSharing(sh.host, sh.whole ? null : scope), t('share.left', { name: sh.hostName }), () => { closeSheet(); if (S.view !== 'house') go('house'); });
    return true;
  }
  if (d.mklink) { openLink(d.mklink, d.mklink === 'cabinet' ? scope : null); return true; }
  if (tg.id === 'lk-send') {
    navigator.share({ title: t('app.title'), text: link.text, url: link.url }).then(() => { closeSheet(); toast(t('link.sent')); }, (e) => { if (e?.name !== 'AbortError') copy(); });
    return true;
  }
  if (tg.id === 'lk-copy') { copy(); return true; }
  return false;
}
async function copy() {
  try { await navigator.clipboard.writeText(`${link.text} ${link.url}`); toast(t('link.copied')); } catch { toast(link.url); }
}
