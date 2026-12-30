// Connexion unique via le dashboard nuagepean (0.15.0) et lien vers les tickets du dashboard.
// Serveur TrueNAS seulement : le service de comptes dit s'il a un client déclaré (GET /auth/sso-providers).
import { AUTH_URL, ON_SERVER } from './config.js';
import { SSO_RETURN, isSsoReturn } from './domain/install.js';

export const NUAGE = 'nuagepean';
export const DASHBOARD = 'https://dashboard.nuagepean.fr';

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

// Amis communs (0.26.0) : code de profil nuagepean { code, lien, changed }, ou null si le compte n'est pas relié
// ou si le dashboard ne répond pas. changed : des amis viennent d'être ajoutés ou retirés.
export async function nuageProfile() {
  if (!ON_SERVER) return null;
  try {
    const res = await fetch(`${AUTH_URL}/amis`, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}
// Demande d'ami par code nuagepean : { etat, nom }, ou une erreur avec un code de l'appli.
export async function askByNuageCode(code) {
  let res;
  try {
    res = await fetch(`${AUTH_URL}/amis/demandes`, {
      method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
    });
  } catch { throw Object.assign(new Error('network'), { code: 'network' }); }
  const body = await res.json().catch(() => ({}));
  if (res.ok) return body;
  const known = { code_inconnu: 'user_not_found', soi_meme: 'self_friend', trop_d_essais: 'too_many', non_relie: 'nuage_link', unauthorized: 'session_expired' };
  throw Object.assign(new Error('amis'), { code: known[body.error] || 'nuage_down' });
}

// Page d'accueil de l'appli (garde /preview/), où le dashboard nous ramène.
const homeUrl = () => new URL('./', location.href).href;

// Contrat contrats/connexion.md du dépôt dashboard : aucun client Google ici, tout passe par nuagepean.
export const googleUrl = (suite) => `${DASHBOARD}/avec-google?suite=${encodeURIComponent(suite)}`;

// Demande l'adresse de connexion au service de comptes (même origine, cookie d'état posé ici), puis y va.
// Pas de fenêtre surgissante : la page entière part vers le dashboard et revient, ce qui marche dans la PWA.
// google : même connexion nuagepean, mais le dashboard passe par Google au lieu de montrer sa page (D-librairie-13).
export async function startSso({ google = false } = {}) {
  const res = await fetch(`${AUTH_URL}/sign-in/social`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: NUAGE, callbackURL: `${homeUrl()}?${SSO_RETURN}=1`, errorCallbackURL: homeUrl(), disableRedirect: true }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.url) throw Object.assign(new Error('sso'), { code: res.status === 0 ? 'network' : 'unknown' });
  location.assign(google ? googleUrl(body.url) : body.url);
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
// « Régler mes notifications » : quoi recevoir, par e-mail ou dans l'appli (D-librairie-12).
export const NOTIFS_URL = `${DASHBOARD}/notifications.html`;
export const ticketUrl = (page = location.href) =>
  `${DASHBOARD}/tickets/nouveau?app=librairie&page=${encodeURIComponent(page)}`;
