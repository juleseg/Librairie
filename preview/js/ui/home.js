import { repo } from '../data/repo.js';
import { t } from '../i18n.js';
import { app, esc } from './dom.js';

export function renderHome(ctx, library) {
  app().innerHTML = `<p>${t('home.title')}</p><div class="libname">${esc(library.name)}</div>
    <div class="stack"><button class="big" id="scan">${t('home.scan')}</button>
    <button class="secondary" id="structure">${t('home.structure')}</button></div>
    <div class="empty">${t('home.empty')}</div>
    <button class="secondary" id="logout">${t('home.logout')}</button>`;
  app().querySelector('#scan').onclick = () => ctx.openScan(library);
  app().querySelector('#structure').onclick = () => ctx.openStructure(library);
  app().querySelector('#logout').onclick = async () => {
    try { await repo.signOut(); } catch { /* on revient à la connexion quoi qu'il arrive */ }
    ctx.go('login');
  };
}
