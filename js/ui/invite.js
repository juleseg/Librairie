// Écran « Invitation » (étape 8) : ouvert par un lien ?invite=<jeton> (après la connexion)
// ou depuis l'accueil (invitations reçues). Rejoindre, refuser, ou expliquer pourquoi le lien ne marche pas.
import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { app, esc, busy } from './dom.js';

let ctxRef = null;
let token = null;
let info = null;

function errText(code) {
  const key = `err.${code}`;
  return t(key) !== key ? t(key) : t('err.unknown');
}

function render() {
  const i = info;
  let body;
  if (!i) {
    body = `<p>${t('invite.notFound')}</p>${continueBtn()}`;
  } else if (i.state === 'member') {
    body = `<p>${esc(t('invite.alreadyMember', { name: i.libraryName }))}</p>
      <button data-action="open" data-id="${i.libraryId}">${t('invite.open')}</button>`;
  } else if (i.state === 'pending' && i.emailMatches) {
    body = `<p class="invite-text">${esc(t('invite.text', { owner: i.ownerName, name: i.libraryName }))}</p>
      <p class="hint">${esc(t('invite.help'))}</p>
      <div class="stack"><button class="big" data-action="accept">${t('invite.accept')}</button>
      <button class="secondary" data-action="decline">${t('invite.decline')}</button></div>`;
  } else if (i.state === 'pending') {
    body = `<p>${esc(t('invite.wrongEmail', { email: i.email, name: i.libraryName }))}</p>
      <div class="stack"><button data-action="logout">${t('invite.switchAccount')}</button>
      ${continueBtn('secondary')}</div>`;
  } else {
    body = `<p>${esc(t(`invite.state.${i.state}`, { name: i.libraryName }))}</p>${continueBtn()}`;
  }
  app().innerHTML = `<div id="invite"><h1>${t('invite.title')}</h1>
    <div id="msg" class="msg" role="alert" hidden></div>${body}</div>`;
  app().querySelector('#invite').onclick = onClick;
}

const continueBtn = (cls = '') => `<button class="${cls}" data-action="continue">${t('invite.continue')}</button>`;

async function onClick(e) {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const a = b.dataset.action;
  if (a === 'continue') { ctxRef.clearInvite(); return ctxRef.reloadHome(); }
  if (a === 'open') { ctxRef.clearInvite(); return ctxRef.reloadHome(b.dataset.id); }
  if (a === 'logout') {
    // Le lien reste en attente : il sera proposé après la connexion avec le bon compte.
    try { await repo.signOut(); } catch { /* on revient à la connexion quoi qu'il arrive */ }
    return ctxRef.go('login');
  }
  if (a === 'accept') {
    return busy(b, async () => {
      const libId = await repo.acceptInvitation(token);
      ctxRef.clearInvite();
      ctxRef.flash = t('invite.joined', { name: info.libraryName });
      await ctxRef.reloadHome(libId);
    });
  }
  if (a === 'decline') {
    return busy(b, async () => {
      await repo.declineInvitation(token);
      ctxRef.clearInvite();
      ctxRef.flash = t('invite.declined');
      await ctxRef.reloadHome();
    });
  }
}

export async function renderInvite(ctx, tok, { cached = false } = {}) {
  ctxRef = ctx;
  if (cached && token === tok) return render();
  token = tok;
  info = null;
  app().innerHTML = `<p>${t('common.loading')}</p>`;
  try {
    info = await repo.invitationInfo(tok);
    render();
  } catch (e) {
    app().innerHTML = `<h1>${t('invite.title')}</h1><div class="msg error" role="alert">${esc(errText(e.code))}</div>
      <div class="stack"><button id="retry">${t('common.retry')}</button>
      <button class="secondary" id="skip">${t('invite.continue')}</button></div>`;
    app().querySelector('#retry').onclick = () => renderInvite(ctx, tok);
    app().querySelector('#skip').onclick = () => { ctx.clearInvite(); ctx.reloadHome(); };
  }
}
