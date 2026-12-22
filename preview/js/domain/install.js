// Règle d'usage (D-040) : sur ordinateur, le site ; sur téléphone et tablette, l'appli installée. Logique pure, sans DOM.

// 'android', 'ios' ou null (ordinateur).
export function mobilePlatform({ userAgent = '', maxTouchPoints = 0 } = {}) {
  if (/android/i.test(userAgent)) return 'android';
  // Un iPad se présente comme un Mac, mais avec un écran tactile.
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1)) return 'ios';
  return null;
}

// Paramètre ajouté à l'adresse de retour du dashboard nuagepean (js/sso.js).
export const SSO_RETURN = 'nuage';

// Retour de connexion nuagepean, réussi (?nuage=1) ou refusé (?error=…) : il peut arriver hors de la fenêtre de l'appli.
export function isSsoReturn(search) {
  const q = new URLSearchParams(String(search ?? ''));
  return q.has(SSO_RETURN) || q.has('error');
}

// Faut-il demander l'installation au lieu d'ouvrir l'appli ?
export const mustInstall = ({ platform, standalone, ssoReturn }) => !!platform && !standalone && !ssoReturn;
