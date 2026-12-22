// Écran « Installe l'appli » (D-040) : remplace l'appli dans un navigateur de téléphone ou de tablette.
import { t } from '../i18n.js';
import { app } from './dom.js';
import { canPrompt, isInstalled, onInstallChange, platform, promptInstall } from '../pwa.js';

let subscribed = false;

export function renderInstall(ctx, { invited = false } = {}) {
  const os = platform() || 'android';
  const steps = [1, 2, 3, 4].map((n) => `<li>${t(`gate.${os}.${n}`)}</li>`).join('');
  const how = isInstalled() ? `<p class="msg ok" role="status">${t('gate.done')}</p>`
    : canPrompt() ? `<button type="button" class="big" id="install">${t('gate.button')}</button>`
      : `<ol class="steps">${steps}</ol>`;
  app().innerHTML = `<div class="gate"><img src="icons/icon-192.png" alt="" width="88" height="88">
    <h1>${t('gate.title')}</h1><p>${t('gate.text')}</p>
    ${invited ? `<p class="msg ok">${t('gate.invited')}</p>` : ''}
    ${how}
    <p class="hint">${t('gate.already')}</p>
    <p class="hint">${t('gate.desktop')}</p>
    <a class="aboutlink" href="about.html">${t('about.link')}</a></div>`;
  const b = app().querySelector('#install');
  if (b) b.onclick = () => { b.disabled = true; promptInstall(); };
  // Chrome peut proposer l'installation après l'affichage ; une proposition refusée laisse place aux étapes.
  if (!subscribed) { subscribed = true; onInstallChange(() => renderInstall(ctx, { invited })); }
}
