import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { app, esc, showMessage } from './dom.js';
import { installMode, promptInstall, onInstallChange } from '../pwa.js';

let unsubscribe = null;

export function renderHome(ctx, library) {
  app().innerHTML = `<p>${t('home.title')}</p><div class="libname">${esc(library.name)}</div>
    <div class="stack"><button class="big" id="scan">${t('home.scan')}</button>
    <button class="secondary" id="books">${t('home.books')}</button>
    <button class="secondary" id="structure">${t('home.structure')}</button></div>
    <div id="msg" class="msg" role="status" hidden></div>
    <div id="install"></div>
    <div class="spacer"></div>
    <button class="secondary" id="logout">${t('home.logout')}</button>`;
  app().querySelector('#scan').onclick = () => ctx.openScan(library);
  app().querySelector('#books').onclick = () => ctx.openBooks(library);
  app().querySelector('#structure').onclick = () => ctx.openStructure(library);
  app().querySelector('#logout').onclick = async () => {
    try { await repo.signOut(); } catch { /* on revient à la connexion quoi qu'il arrive */ }
    ctx.go('login');
  };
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
