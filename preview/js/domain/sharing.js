// Partage (étape 8) : logique pure, sans accès aux données ni au DOM.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// « ?invite=<jeton> » dans l'adresse → jeton (uuid en minuscules), sinon null.
export function parseInviteToken(search) {
  const raw = new URLSearchParams(String(search ?? '')).get('invite');
  return raw && UUID.test(raw.trim()) ? raw.trim().toLowerCase() : null;
}

// Lien à partager : même adresse que l'appli ouverte (racine ou preview/), sans index.html ni paramètres.
export function inviteLink({ origin, pathname }, token) {
  const dir = String(pathname || '/').replace(/[^/]*$/, '');
  return `${origin}${dir}?invite=${encodeURIComponent(token)}`;
}

// Librairie active : celle mémorisée si elle est encore dans la liste, sinon la personnelle, sinon la première.
// Les lieux partagés (meubles partagés, 0.16.0) ne sont jamais la librairie active : ils s'affichent avec elle.
export function pickActive(libraries = [], savedId = null) {
  const own = libraries.filter((l) => !l.sharedSpace);
  const list = own.length ? own : libraries;
  return list.find((l) => l.id === savedId)
    || list.find((l) => l.isPersonal)
    || list[0]
    || null;
}
