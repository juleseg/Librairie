// Règles du partage (0.24.0), sans réseau ni écran : testées par tests/sharing.test.mjs.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-HJ-NP-Z2-9]{10}$/;

export const LINK_DAYS = 7;   // validité d'un lien (comme la base)

// Code d'un lien d'invitation (10 caractères, sans 0, O, 1 ni I), tel quel ou dans un lien collé ; sinon null.
export function parseLinkCode(text) {
  const s = String(text ?? '').trim();
  const code = (/(?:\/i\/|[?&]i=)([A-Za-z0-9]+)/.exec(s)?.[1] ?? s.replace(/[\s-]/g, '')).toUpperCase();
  return CODE.test(code) ? code : null;
}

// Code de profil (8 caractères) : code ami de la Librairie ou code nuagepean, avec ou sans tiret, ou lien nuagepean
// (…/amis.html?code=K7M2-9QXA) collé ; sinon null (un pseudo, un e-mail).
const PROFILE = /^[2-9A-HJ-NP-Z]{8}$/;
export function parseProfileCode(text) {
  const s = String(text ?? '').trim();
  const code = (/[?&]code=([A-Za-z0-9-]+)/.exec(s)?.[1] ?? s).replace(/[\s-]/g, '').toUpperCase();
  return PROFILE.test(code) ? code : null;
}

// Invitation dans l'adresse de la page : ?i=<code> (lien) ou ?invite=<uuid> (ancienne invitation par e-mail).
export function parseInvite(search) {
  const q = new URLSearchParams(search ?? '');
  const old = q.get('invite') || '';
  return parseLinkCode(q.get('i')) || (UUID.test(old) ? old.toLowerCase() : null);
}
export const isLinkCode = (token) => CODE.test(token || '');

// Lien à envoyer. Sur le serveur : /i/CODE (raccourci du Caddyfile) ; ailleurs, ou dans /preview/ : ?i=CODE.
export function shareLink({ origin, pathname }, code, short = true) {
  const base = pathname.replace(/index\.html$/, '');
  return short && base === '/' ? `${origin}/i/${code}` : `${origin}${base}?i=${code}`;
}

// Personnes d'un meuble (cabinet : { id, libId }) ou d'une maison (cabinet null), d'après my_sharing().
// null si ce n'est pas partagé. guests : tout le monde sauf le propriétaire ; others : tout le monde sauf moi.
export function shareInfo(rows, me, libId, cabinetId = null) {
  const own = rows.filter((r) => r.libraryId === libId && r.cabinetId === cabinetId);
  const list = own.length ? own : rows.filter((r) => r.libraryId === libId && !r.cabinetId);
  if (!list.length) return null;
  const { host, hostName } = list[0];
  const people = list.map((r) => ({ userId: r.userId, name: r.name, whole: r.whole }));
  return {
    host, hostName, mine: host === me, whole: people.some((p) => p.userId === me && p.whole),
    guests: people.filter((p) => p.userId !== host),
    others: people.filter((p) => p.userId !== me).sort((a, b) => (b.userId === host) - (a.userId === host)),
  };
}
