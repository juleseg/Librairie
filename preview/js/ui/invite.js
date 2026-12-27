// Écran « Invitation » (0.24.0) : ouvert par un lien, avant ou après la connexion.
// Accepter sans compte : on garde l'accord, la personne crée son compte, et tout est fait à l'arrivée.
// Les anciennes invitations par e-mail (?invite=<uuid>) passent aussi par ici.
import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { app, esc } from './dom.js';
import { cover, setCoverLookup } from './cover.js';
import { isLinkCode } from '../domain/sharing.js';

let ctx = null;
let token = null;
let view = null;     // { kind: 'ask' | 'joined' | 'message', ... }

const errText = (code) => { const s = t(`err.${code}`); return s !== `err.${code}` ? s : t('err.unknown'); };
const btn = (action, label, cls = '') => `<button type="button" class="btn wide ${cls}" data-action="${action}">${label}</button>`;

// Aperçu des livres : deux étagères au plus.
function shelves(covers) {
  if (!covers?.length) return '';
  const row = (list) => `<div class="row still">${list.map((b) => `<span class="bk">${cover(b, 'sm')}</span>`).join('')}</div><div class="plank"></div>`;
  return `<div class="wall" aria-hidden="true">${row(covers.slice(0, 3))}${covers.length > 3 ? row(covers.slice(3, 6)) : ''}</div>`;
}

function draw() {
  const v = view;
  const i = v.info;
  let body;
  if (v.kind === 'ask') {
    body = `<h1>${esc(t(`invite.ask.${i.scope}`, { host: i.host, cab: i.cabinet }))}</h1>${shelves(i.covers)}
      <p>${t(i.scope === 'friend' ? 'invite.what.friend' : 'invite.what')}</p>
      <p class="err" id="i-err" role="alert" hidden></p>
      <div class="end">${btn('accept', t('friends.accept'))}${btn('decline', t('invite.no'), 'alt')}
      ${ctx.logged ? '' : `<p class="hint center">${t('invite.noAccount')}</p>`}</div>`;
  } else if (v.kind === 'joined') {
    body = `<h1>${t('invite.done')}</h1><p>${esc(t(`invite.done.${i.scope}`, { host: i.host, cab: i.cabinet }))}</p>${shelves(i.covers)}
      <div class="end">${btn('open', t(ctx.gated ? 'invite.next' : 'invite.open'))}</div>`;
  } else {
    body = `<h1>${t('invite.title')}</h1><p>${esc(v.text)}</p><div class="end">
      ${v.retry ? btn('retry', t('common.retry')) : ''}${btn('open', t('invite.continue'), v.retry ? 'alt' : '')}</div>`;
  }
  app().innerHTML = `<div class="lib inv">${body}</div>`;
  app().querySelector('.inv').onclick = onClick;
}
const message = (text, retry = false) => { view = { kind: 'message', text, retry }; draw(); };

async function accept(info) {
  if (isLinkCode(token)) await repo.acceptShareLink(token);
  else await repo.acceptInvitation(token);
  ctx.clearInvite();
  view = { kind: 'joined', info };
  draw();
}

async function onClick(e) {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const a = b.dataset.action;
  if (a === 'open') { ctx.clearInvite(); return ctx.leaveInvite(); }
  if (a === 'retry') return renderInvite(ctx, token);
  if (a === 'decline') {
    if (!isLinkCode(token)) await repo.declineInvitation(token).catch(() => {});
    ctx.clearInvite();
    return message(t('invite.refused'));
  }
  if (a === 'accept') {
    if (!ctx.logged) { ctx.acceptLater(); return ctx.go('signup'); }
    b.disabled = true;
    try { await accept(view.info); } catch (err) {
      b.disabled = false;
      const box = app().querySelector('#i-err');
      if (box) { box.textContent = errText(err.code); box.hidden = false; }
    }
  }
}

// accepted : la personne a déjà dit oui avant de se connecter.
export async function renderInvite(c, tok, { cached = false, accepted = false } = {}) {
  ctx = c;
  document.body.classList.add('in');
  if (cached && token === tok && view) return draw();
  token = tok;
  app().innerHTML = `<div class="lib inv"><p class="hint">${t('common.loading')}</p></div>`;
  try {
    const info = isLinkCode(tok) ? await repo.shareLinkInfo(tok, { anon: !ctx.logged }) : await oldInfo(tok);
    if (!info) return message(t('invite.notFound'));
    setCoverLookup((id) => info.covers.find((b) => b.id === id) || null);
    info.covers = info.covers.map((b, n) => ({ ...b, id: `i${n}`, authors: [] }));
    if (info.state === 'done') { view = { kind: 'joined', info }; ctx.clearInvite(); return draw(); }
    if (info.state !== 'pending') return message(t(`invite.state.${info.state}`, { host: info.host, email: info.email || '' }));
    if (accepted && ctx.logged) return await accept(info);
    view = { kind: 'ask', info };
    draw();
  } catch (e) { message(errText(e.code), true); }
}

async function oldInfo(tok) {
  const i = await repo.invitationInfo(tok);
  if (!i) return null;
  const state = i.state === 'member' ? 'done' : i.state !== 'pending' ? 'used' : i.emailMatches ? 'pending' : 'wrongEmail';
  return { scope: 'home', host: i.ownerName, cabinet: '', state, email: i.email, covers: [] };
}
