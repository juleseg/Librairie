// Appli installable (D-031) : enregistre le service worker et gère le bouton « Installer l'appli ».
// Chrome (Android, ordinateur) envoie « beforeinstallprompt » quand l'installation est possible ;
// on garde l'événement pour l'ouvrir au clic. iPhone : pas d'événement, seulement une consigne.

import { mobilePlatform } from './domain/install.js';

let deferred = null;
let installed = false;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

export function initPwa() {
  if ('serviceWorker' in navigator) {
    // Chemin relatif : sw.js de la racine pour l'appli publiée, celui de preview/ pour la version de test.
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('[pwa]', e));
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    notify();
  });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; notify(); });
}

export const isStandalone = () =>
  window.navigator.standalone === true
  || ['standalone', 'fullscreen', 'minimal-ui'].some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches);

export const platform = () => mobilePlatform(navigator);
export const canPrompt = () => !!deferred;       // Chrome propose l'installation
export const isInstalled = () => installed;      // installée depuis cette page

// 'prompt' : bouton Installer ; 'ios' : consigne iPhone ; null : rien à afficher.
export function installMode() {
  if (isStandalone()) return null;
  if (deferred) return 'prompt';
  if (platform() === 'ios') return 'ios';
  return null;
}

// Ouvre la fenêtre d'installation de Chrome. Renvoie true si la personne accepte.
export async function promptInstall() {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  e.prompt();
  const choice = await e.userChoice.catch(() => null);
  notify();
  return choice?.outcome === 'accepted';
}

// L'accueil s'abonne pour afficher ou cacher le bouton quand Chrome le permet.
export function onInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
