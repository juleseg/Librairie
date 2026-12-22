// Connexion unique via le dashboard nuagepean (0.15.0) et lien vers les tickets du dashboard.
// Serveur TrueNAS seulement : le service de comptes dit s'il a un client déclaré (GET /auth/sso-providers).
import { AUTH_URL, ON_SERVER } from './config.js';
import { SSO_RETURN, isSsoReturn } from './domain/install.js';

export const NUAGE = 'nuagepean';
const DASHBOARD = 'https://dashboard.nuagepean.fr';

// Codes d'erreur renvoyés dans l'adresse au retour du dashboard (?error=…), traduits par l'écran de connexion.
const KNOWN = ['no_librairie_access', 'email_not_verified', 'account_not_linked'];

export async function ssoAvailable() {
  if (!ON_SERVER) return false;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    const res = await fetch(`${AUTH_URL}/sso-providers`, { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return false;
    const body = await res.json();
    return Array.isArray(body?.providers) && body.providers.includes(NUAGE);
  } catch { return false; }
}

// Page d'accueil de l'appli (garde /preview/), où le dashboard nous ramène.
const homeUrl = () => new URL('./', location.href).href;

// Demande l'adresse de connexion au service de comptes (même origine, cookie d'état posé ici), puis y va.
// Pas de fenêtre surgissante : la page entière part vers le dashboard et revient, ce qui marche dans la PWA.
export async function startSso() {
  const res = await fetch(`${AUTH_URL}/sign-in/social`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: NUAGE, callbackURL: `${homeUrl()}?${SSO_RETURN}=1`, errorCallbackURL: homeUrl(), disableRedirect: true }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.url) throw Object.assign(new Error('sso'), { code: res.status === 0 ? 'network' : 'unknown' });
  location.assign(body.url);
}

// Retour du dashboard : à lire avant takeSsoError. Retenu le temps de l'onglet, pour qu'un rechargement ne bloque pas.
export function takeSsoReturn() {
  const KEY = 'ssoReturn';
  if (isSsoReturn(location.search)) {
    try { sessionStorage.setItem(KEY, '1'); } catch { /* stockage indisponible */ }
    const q = new URLSearchParams(location.search);
    q.delete(SSO_RETURN);
    const rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
    return true;
  }
  try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; }
}

// Erreur de retour du dashboard dans l'adresse : renvoie la clé de traduction et nettoie l'adresse.
export function takeSsoError() {
  const q = new URLSearchParams(location.search);
  const code = q.get('error');
  if (!code) return null;
  q.delete('error'); q.delete('error_description');
  const rest = q.toString();
  history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
  return `sso.err.${KNOWN.includes(code) ? code : 'other'}`;
}

// « Signaler un bug / proposer une idée » : les tickets vivent dans le dashboard.
// « Écrire à l'admin » : messagerie du dashboard (D-librairie-7).
export const MESSAGES_URL = `${DASHBOARD}/messages.html`;
export const ticketUrl = (page = location.href) =>
  `${DASHBOARD}/tickets/nouveau?app=librairie&page=${encodeURIComponent(page)}`;
