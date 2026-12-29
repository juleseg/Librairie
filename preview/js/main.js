import { detectLang, setLang, getLang, t } from './i18n.js';
import { repo } from './data/repo.js';
import { app, esc } from './ui/dom.js';
import { renderLogin, renderSignup, renderVerify, renderForgot, renderReset } from './ui/auth.js';
import { renderLib } from './ui/lib.js';
import { renderInvite } from './ui/invite.js';
import { renderInstall } from './ui/install.js';
import { initPwa, isStandalone, platform } from './pwa.js';
import { mustInstall } from './domain/install.js';
import { isLinkCode, parseInvite } from './domain/sharing.js';
import { takeSsoError, takeSsoReturn } from './sso.js';

const screens = { login: renderLogin, signup: renderSignup, verify: renderVerify, forgot: renderForgot, reset: renderReset, install: renderInstall };
let current = { name: 'login', data: {} };

// Invitation en attente (lien ouvert avant la connexion), et si la personne a déjà dit oui.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* stockage indisponible */ } },
};
const INVITE = 'pendingInvite';
const ACCEPTED = 'pendingInviteAccepted';

const ctx = {
  libraries: [],
  logged: false,
  gated: false,      // téléphone sans l'appli installée : seule l'invitation s'ouvre dans le navigateur (D-040, D-042)
  clearInvite() { store.set(INVITE, null); store.set(ACCEPTED, null); },
  acceptLater() { store.set(ACCEPTED, '1'); },
  // Fin de l'écran d'invitation : ma maison, l'installation sur téléphone, ou la connexion.
  leaveInvite() {
    if (ctx.gated) return ctx.go('install');
    return ctx.logged ? showHome() : ctx.go('login');
  },
  go(name, data = {}) {
    if (name === 'login') ctx.logged = false;
    document.body.classList.remove('in'); current = { name, data }; screens[name](ctx, data);
  },
  async onLoggedIn() { ctx.logged = true; await showHome(); },
  openInvite(token, opts) { store.set(INVITE, token); current = { name: 'invite', data: token }; return renderInvite(ctx, token, opts); },
};

async function showHome() {
  document.body.classList.remove('in');
  app().innerHTML = `<p>${t('common.loading')}</p>`;
  try {
    // Après chaque connexion : ensure_personal_library(nom) puis la liste de mes librairies.
    ctx.libraries = await repo.loadLibraries(t('home.defaultLibraryName'));
    // Ma librairie ; celles où je range avec des amis s'affichent dans « Ma maison ».
    const lib = ctx.libraries.find((l) => l.isPersonal) || ctx.libraries[0];
    if (!lib) throw Object.assign(new Error('aucune librairie'), { code: 'unknown' });
    const token = store.get(INVITE);
    if (token) return await ctx.openInvite(token, { accepted: store.get(ACCEPTED) === '1' });
    if (ctx.gated) return ctx.go('install');
    current = { name: 'home', data: lib };
    await renderLib(ctx, lib, { reload: true });
  } catch (e) {
    console.error(e);
    const key = ['network', 'too_many'].includes(e.code) ? `err.${e.code}` : 'err.unknown';
    app().innerHTML = `<div class="msg error" role="alert">${esc(t(key))}</div>
      <div class="stack"><button id="retry">${t('common.retry')}</button>
      <button class="secondary" id="out">${t('home.logout')}</button></div>`;
    app().querySelector('#retry').onclick = showHome;
    app().querySelector('#out').onclick = async () => { try { await repo.signOut(); } catch {} ctx.go('login'); };
  }
}

// En-tête des écrans hors connexion : nom de l'appli et logo nuagepean (retour au dashboard, D-librairie-14).
function drawBar() {
  document.title = t('app.title');
  document.getElementById('brand').textContent = t('app.title');
  document.getElementById('nuage').setAttribute('aria-label', t('nuage.back'));
}

function rerender() {
  showPreviewBanner();
  drawBar();
  if (current.name === 'home') renderLib(ctx, current.data);
  else if (current.name === 'invite') renderInvite(ctx, current.data, { cached: true });
  else screens[current.name](ctx, current.data);
}

// Bandeau « Version de test » : affiché seulement sous /preview/ (disparaît tout seul une fois recopié à la racine).
const IS_PREVIEW = /\/preview\//.test(location.pathname);
function showPreviewBanner() {
  if (!IS_PREVIEW) return;
  let b = document.getElementById('preview-banner');
  if (!b) {
    b = document.createElement('div');
    b.id = 'preview-banner';
    b.className = 'preview-banner';
    b.setAttribute('role', 'note');
    document.body.prepend(b);
  }
  b.textContent = t('preview.banner');
}

async function start() {
  initPwa();
  // Lien d'invitation : on garde le jeton jusqu'à la connexion, et on le retire de l'adresse.
  const token = parseInvite(location.search);
  if (token) {
    if (token !== store.get(INVITE)) store.set(ACCEPTED, null);
    store.set(INVITE, token);
    history.replaceState(null, '', location.pathname + location.hash);
  }
  const ssoReturn = takeSsoReturn();
  // Retour du dashboard nuagepean en échec : ?error=… dans l'adresse.
  const ssoError = takeSsoError();
  await setLang(detectLang());
  showPreviewBanner();
  const sel = document.getElementById('lang');
  sel.value = getLang();
  sel.onchange = async () => { await setLang(sel.value, { remember: true }); rerender(); };
  drawBar();
  // Téléphone ou tablette : l'appli installée seulement (D-040), sauf pour répondre à un lien d'invitation.
  ctx.gated = mustInstall({ platform: platform(), standalone: isStandalone(), ssoReturn });
  const pending = store.get(INVITE);
  if (ctx.gated && !isLinkCode(pending)) return ctx.go('install', { invited: !!pending });
  ctx.logged = await repo.hasSession();
  if (ctx.logged) await showHome();
  else if (isLinkCode(pending) && store.get(ACCEPTED) !== '1' && !ssoError) await ctx.openInvite(pending);
  else ctx.go('login', ssoError ? { ssoError } : {});
}

start().catch((e) => {
  console.error(e);
  app().textContent = 'Erreur de chargement / Loading error';
});
