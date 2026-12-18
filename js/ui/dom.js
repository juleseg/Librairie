import { t } from '../i18n.js';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const app = () => document.getElementById('app');

export function showMessage(kind, text) {
  const box = app().querySelector('#msg');
  if (!box) return;
  box.className = `msg ${kind}`;
  box.textContent = text;
  box.hidden = false;
  box.scrollIntoView?.({ block: 'nearest' });
}
// Nom affiché d'une étagère : calculé à partir de son numéro et de la langue de l'interface (étape 6, D-027).
export const shelfName = (n) => t('shelf.name', { n });

// info : l'erreur levée par repo.js ; info.shelves = numéros d'étagères à citer dans le message.
export function showError(code, info = {}) {
  let key = `err.${code}`;
  const vars = {};
  if (code === 'shelves_not_empty' && info.shelves?.length) {
    key += info.shelves.length === 1 ? '.one' : '.other';
    vars.list = info.shelves.map(shelfName).join(', ');
  }
  const text = t(key, vars);
  showMessage('error', text !== key ? text : t('err.unknown'));
}
export function clearMessage() {
  const box = app().querySelector('#msg');
  if (box) { box.hidden = true; box.textContent = ''; }
}

// Désactive le bouton pendant l'appel ; affiche l'erreur claire en cas d'échec.
export async function busy(button, fn) {
  button.disabled = true;
  clearMessage();
  try { return await fn(); }
  catch (e) { showError(e.code || 'unknown', e); }
  finally { button.disabled = false; }
}
