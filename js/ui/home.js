import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { app, esc, showMessage } from './dom.js';
import { installMode, promptInstall, onInstallChange } from '../pwa.js';

let unsubscribe = null;

// Accueil de la librairie active. ctx.libraries : toutes mes librairies (étape 8).
export function renderHome(ctx, library) {
  const libs = ctx.libraries || [];
  const picker = libs.length > 1
    ? `<label class="libpick">${t('home.activeLibrary')}
        <select id="libsel">${libs.map((l) => `<option value="${l.id}"${l.id === library.id ? ' selected' : ''}>${esc(l.name)}${l.isOwner ? '' : ` (${esc(t('home.sharedBy', { name: l.ownerName }))})`}</option>`).join('')}</select></label>`
    : '';
  const sub = library.isOwner
    ? (library.memberCount > 1 ? t('home.sharedWith', { n: library.memberCount - 1 }) : '')
    : t('home.sharedBy', { name: library.ownerName });
  app().innerHTML = `<p>${t(library.isPersonal || library.isPersonal === undefined ? 'home.title' : 'home.sharedTitle')}</p><div class="libname">${esc(library.name)}</div>
    ${sub ? `<p class="hint">${esc(sub)}</p>` : ''}
    <div id="msg" class="msg" role="status" hidden></div>
    ${picker}
    <div id="invites"></div>
    <div class="stack"><button class="big" id="scan">${t('home.scan')}</button>
    <button class="secondary" id="books">${t('home.books')}</button>
    <button class="secondary" id="structure">${t('home.structure')}</button>
    <button class="secondary" id="share">${t(library.isOwner ? 'home.share' : 'home.members')}</button></div>
    <div id="install"></div>
    <div class="spacer"></div>
    <button class="secondary" id="logout">${t('home.logout')}</button>`;
  app().querySelector('#scan').onclick = () => ctx.openScan(library);
  app().querySelector('#books').onclick = () => ctx.openBooks(library);
  app().querySelector('#structure').onclick = () => ctx.openStructure(library);
  app().querySelector('#share').onclick = () => ctx.openShare(library);
  const sel = app().querySelector('#libsel');
  if (sel) sel.onchange = () => ctx.setActive(sel.value);
  app().querySelector('#logout').onclick = async () => {
    try { await repo.signOut(); } catch { /* on revient à la connexion quoi qu'il arrive */ }
    ctx.go('login');
  };
  if (ctx.flash) { showMessage('ok', ctx.flash); ctx.flash = null; }
  showInvitations(ctx);
  // Bouton « Installer l'appli » : seulement quand Chrome le permet (ou consigne sur iPhone).
  unsubscribe?.();
  const box = app().querySelector('#install');
  const paint = () => {
    if (!box.isConnected) { unsubscribe?.(); return; }
    const mode = installMode();
    box.innerHTML = mode === 'prompt' ? `<button class="secondary" id="install-btn">${t('install.button')}</button>`
      : mode === 'ios' ? `<p class="hint">${t('install.ios')}</p>` : '';
    const btn = box.querySelector('#install-btn');
    if (btn) btn.onclick = async () => { if (await promptInstall()) showMessage('ok', t('install.done')); };
  };
  unsubscribe = onInstallChange(paint);
  paint();
}

// Invitations reçues (même sans le lien) : chargées après l'affichage, sans bloquer l'accueil.
async function showInvitations(ctx) {
  const box = app().querySelector('#invites');
  let list = [];
  try { list = await repo.myInvitations(); } catch { return; }   // facultatif : l'accueil reste utilisable
  if (!box.isConnected || !list.length) return;
  box.innerHTML = list.map((i) => `<div class="invite-card">
      <span>${esc(t('home.invited', { owner: i.ownerName, name: i.libraryName }))}</span>
      <button data-token="${i.token}">${t('home.seeInvite')}</button></div>`).join('');
  box.onclick = (e) => {
    const b = e.target.closest('[data-token]');
    if (b) ctx.openInvite(b.dataset.token);
  };
}
