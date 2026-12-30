// Notifications réglées dans le dashboard nuagepean (D-librairie-12, contrat contrats/notifications.md du dépôt
// juleseg/dashboard). L'appli envoie elle-même ses notifications, mais demande avant chaque envoi : le dashboard
// connaît les réglages de la personne et le maximum par jour, et envoie l'e-mail lui-même s'il en faut un.
// Clé : secrets/dashboard_api_key (la même que le journal et les amis). Absente = tout part comme avant.
export const NOTIFS_URL = 'https://dashboard.nuagepean.fr/api/v1/notifications';
const TIMEOUT_MS = 5000;
const RETRY_MS = 5 * 60_000;

// Réglage de départ choisi par Jules (décision n° 7, 29/12/2026) : appli seulement, pas d'e-mail.
// Un id ne change jamais : les choix des personnes y sont attachés.
const sujet = (id, titre, detail) => ({ id, titre, detail, appli: true, mail: false });
export const SUJETS = [
  sujet('prets', 'Prêts et demandes de livres', "Quand un ami te demande, te prête, te rend ou aimerait récupérer un livre, ou qu'un de tes livres est prêté."),
  sujet('amis', 'Amis', "Quand on te demande en ami, ou qu'on accepte ta demande."),
  sujet('partage', 'Partage', "Quand on partage sa maison ou un meuble avec toi, ou qu'on accepte ton invitation."),
  sujet('livres_trouves', 'Livres retrouvés', "Quand un livre introuvable que tu avais signalé est retrouvé."),
  sujet('annonces', 'Annonces', 'Les messages importants sur la Librairie.'),
];
const SUJET_DE = {
  borrow_request: 'prets', borrow_accepted: 'prets', borrow_declined: 'prets', return_request: 'prets',
  loan_new: 'prets', loan_returned: 'prets', lent_your_book: 'prets',
  friend_request: 'amis', friend_accepted: 'amis',
  shared_with_you: 'partage', link_accepted: 'partage',
  book_found: 'livres_trouves',
  announcement: 'annonces',
};
export const sujetDe = (kind) => SUJET_DE[kind] ?? 'annonces';

export function createNotifs({ apiKey = '', endpoint = NOTIFS_URL, publicUrl, fetchImpl = (...a) => globalThis.fetch(...a), log = console }) {
  let timer = null;

  async function call(path, method, body) {
    const r = await fetchImpl(endpoint + path, {
      method,
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw new Error(`HTTP ${r.status}${typeof data?.error === 'string' ? ` ${data.error}` : ''}`);
    return data;
  }

  // Liste des sujets, au démarrage ; nouvel essai toutes les 5 minutes tant qu'elle n'est pas passée.
  async function declare() {
    if (!apiKey) return false;
    clearTimeout(timer);
    try {
      await call('/sujets', 'PUT', { sujets: SUJETS });
      log.log(`[notifs] ${SUJETS.length} sujets déclarés au dashboard`);
      return true;
    } catch (e) {
      log.warn(`[notifs] sujets non déclarés (${e.message}), nouvel essai dans 5 minutes`);
      timer = setTimeout(declare, RETRY_MS);
      timer.unref?.();
      return false;
    }
  }

  // Faut-il envoyer la notification de l'appli à cette personne ? Un appel = une notification comptée : jamais
  // réessayé. Pas de réponse, erreur, compte inconnu du dashboard : on envoie comme avant.
  // compte : sub nuagepean, sinon e-mail vérifié, sinon null.
  async function ask({ kind, compte, titre, texte = '' }) {
    if (!apiKey || !compte) return true;
    try {
      const d = await call('', 'POST', { sujet: sujetDe(kind), titre, texte, url: `${publicUrl}/?tab=friends`, comptes: [compte] });
      const r = Array.isArray(d.resultats) ? d.resultats.find((x) => x?.compte === compte) : null;
      return r ? r.appli === true : true;
    } catch (e) {
      log.warn(`[notifs] réglages indisponibles (${e.message}), notification envoyée comme avant`);
      return true;
    }
  }
  return { declare, ask, stop: () => clearTimeout(timer) };
}
