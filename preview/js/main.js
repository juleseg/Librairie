import { detectLang, setLang, getLang, t } from './i18n.js';
import { repo } from './data/repo.js';
import { app, esc } from './ui/dom.js';
import { renderLogin, renderSignup, renderVerify, renderForgot, renderReset } from './ui/auth.js';
import { renderLib } from './ui/lib.js';
import { renderShare } from './ui/share.js';
import { renderInvite } from './ui/invite.js';
import { renderInstall } from './ui/install.js';
import { initPwa, isStandalone, platform } from './pwa.js';
import { mustInstall } from './domain/install.js';
import { parseInviteToken, pickActive } from './domain/sharing.js';
import { takeSsoError, takeSsoReturn } from './sso.js';

const screens = { login: renderLogin, signup: renderSignup, verify: renderVerify, forgot: renderForgot, reset: renderReset, install: renderInstall };
let current = { name: 'login', data: {} };

// Librairie active (étape 8) et invitation en attente (lien ouvert avant la connexion).
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* stockage indisponible */ } },
};
const ACTIVE = 'activeLibrary';
const INVITE = 'pendingInvite';

const ctx = {
  libraries: [],
  pendingInvite: () => store.get(INVITE),
  clearInvite() { store.set(INVITE, null); },
  go(name, data = {}) { document.body.classList.remove('in'); current = { name, data }; screens[name](ctx, data); },
  async onLoggedIn() { await showHome(); },
  // Recharge la liste des librairies et ouvre l'accueil (après avoir rejoint ou quitté une librairie).
  async reloadHome(activeId) { if (activeId) store.set(ACTIVE, activeId); await showHome(); },
  setActive(id) {
    const lib = ctx.libraries.find((l) => l.id === id);
    if (!lib) return;
    store.set(ACTIVE, id);
    ctx.openHome(lib);
  },
  openHome(lib, opts) { current = { name: 'home', data: lib }; return renderLib(ctx, lib, opts); },
  openShare(lib) { document.body.classList.remove('in'); current = { name: 'share', data: lib }; return renderShare(ctx, lib); },
  openInvite(token) { document.body.classList.remove('in'); current = { name: 'invite', data: token }; return renderInvite(ctx, token); },
};

async function showHome() {
  app().innerHTML = `<p>${t('common.loading')}</p>`;
  try {
    // Après chaque connexion : ensure_personal_library(nom) puis la liste de mes librairies.
    ctx.libraries = await repo.loadLibraries(t('home.defaultLibraryName'));
    const lib = pickActive(ctx.libraries, store.get(ACTIVE));
    if (!lib) throw Object.assign(new Error('aucune librairie'), { code: 'unknown' });
    store.set(ACTIVE, lib.id);
    const token = store.get(INVITE);
    if (token) return ctx.openInvite(token);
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

function rerender() {
  showPreviewBanner();
  document.title = t('app.title');
  document.getElementById('brand').textContent = t('app.title');
  if (current.name === 'home') renderLib(ctx, current.data);
  else if (current.name === 'share') renderShare(ctx, current.data, { cached: true });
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
  const token = parseInviteToken(location.search);
  if (token) {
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
  document.title = t('app.title');
  document.getElementById('brand').textContent = t('app.title');
  // Téléphone ou tablette : l'appli installée seulement (D-040).
  if (mustInstall({ platform: platform(), standalone: isStandalone(), ssoReturn })) {
    ctx.go('install', { invited: !!store.get(INVITE) });
    return;
  }
  if (await repo.hasSession()) await showHome();
  else ctx.go('login', ssoError ? { ssoError } : {});
}

start().catch((e) => {
  console.error(e);
  app().textContent = 'Erreur de chargement / Loading error';
});
