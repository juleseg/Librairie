// Amis communs avec le dashboard nuagepean (D-librairie-11, contrat contrats/amis.md du dépôt juleseg/dashboard).
//  - toutes les 5 minutes : lit les amitiés du dashboard, les applique ici (private.nuage_sync), puis envoie la
//    liste des amitiés de la Librairie ;
//  - à l'ouverture de l'onglet Amis : code de profil de la personne, et ses amitiés à jour tout de suite.
// Clé : secrets/dashboard_api_key (la même que le journal). Absente = rien n'est appelé.
// Une panne ou une réponse en erreur ne change rien ici : on réessaie au passage suivant.
export const AMIS_URL = 'https://dashboard.nuagepean.fr/api/v1/amis';
const EVERY_MS = 5 * 60_000;
const TIMEOUT_MS = 6000;
const PROFILE_TTL_MS = 5_000;   // l'onglet se redessine souvent : pas un appel au dashboard à chaque fois
const MAX_PAIRS = 20_000;

export function createAmis({ pool, apiKey = '', endpoint = AMIS_URL, fetchImpl = (...a) => globalThis.fetch(...a), log = console }) {
  const profiles = new Map();   // sub → { at, data }
  let failing = false;
  let timer = null;

  async function call(path, { method = 'GET', body } = {}) {
    const r = await fetchImpl(endpoint + path, {
      method,
      headers: { authorization: `Bearer ${apiKey}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status, code: typeof data?.error === 'string' ? data.error : null });
    return data;
  }

  // Une réponse sans les deux listes n'est pas une liste vide : on n'applique rien.
  async function apply(data) {
    if (!Array.isArray(data.amis) || !Array.isArray(data.retires)) throw new Error('réponse inattendue');
    const { rows: [r] } = await pool.query('select created, removed from private.nuage_sync($1::jsonb, $2::jsonb)',
      [JSON.stringify(data.amis), JSON.stringify(data.retires)]);
    return r.created + r.removed > 0;
  }

  async function subOf(userId) {
    const { rows } = await pool.query(
      `select "accountId" as sub from neon_auth.account where "providerId" = 'nuagepean' and "userId" = $1 order by "createdAt" limit 1`, [userId]);
    return rows[0]?.sub ?? null;
  }

  async function syncAll() {
    if (!apiKey) return false;
    try {
      await apply(await call(''));
      const { rows } = await pool.query('select a, b from private.nuage_pairs()');
      if (rows.length > MAX_PAIRS) throw new Error(`trop d'amitiés à envoyer (${rows.length})`);
      await call('', { method: 'PUT', body: { amis: rows } });
      if (failing) log.log('[amis] synchronisation rétablie');
      failing = false;
      return true;
    } catch (e) {
      if (!failing) log.warn(`[amis] synchronisation impossible (${e.message}), nouvel essai toutes les 5 minutes`);
      failing = true;
      return false;
    }
  }

  // Code de profil nuagepean, et amitiés de cette personne mises à jour. { code: null } : compte pas relié, appli
  // fermée au compte ou dashboard en panne ; l'appli montre alors le code ami de la Librairie.
  async function profile(userId, { fresh = false } = {}) {
    const none = { code: null, lien: null, changed: false };
    if (!apiKey) return none;
    try {
      const sub = await subOf(userId);
      if (!sub) return none;
      const hit = profiles.get(sub);
      if (!fresh && hit && Date.now() - hit.at < PROFILE_TTL_MS) return { ...hit.data, changed: false };
      const d = await call(`?sub=${encodeURIComponent(sub)}`);
      const changed = await apply(d);
      if (typeof d.code !== 'string' || !/^https:\/\//.test(d.lien || '')) return { ...none, changed };
      if (profiles.size > 1000) profiles.clear();
      profiles.set(sub, { at: Date.now(), data: { code: d.code, lien: d.lien } });
      return { code: d.code, lien: d.lien, changed };
    } catch (e) {
      if (e.code !== 'compte_inconnu') log.warn(`[amis] code de profil indisponible (${e.message})`);
      return none;
    }
  }

  // Code nuagepean saisi dans la Librairie. Renvoie { status, body } pour le navigateur.
  async function ask(userId, code) {
    if (typeof code !== 'string' || !code.trim() || code.length > 20) return { status: 400, body: { error: 'code_inconnu' } };
    const sub = apiKey ? await subOf(userId) : null;
    if (!sub) return { status: 409, body: { error: 'non_relie' } };
    try {
      const d = await call('/demandes', { method: 'POST', body: { sub, code } });
      // L'autre personne m'avait déjà demandé : l'amitié arrive tout de suite.
      if (d.etat === 'amis' || d.etat === 'deja_amis') await profile(userId, { fresh: true });
      return { status: 200, body: { etat: d.etat, nom: d.nom } };
    } catch (e) {
      const known = { code_inconnu: 404, soi_meme: 400, trop_d_essais: 429 }[e.code];
      if (known) return { status: known, body: { error: e.code } };
      if (e.code === 'compte_inconnu') return { status: 409, body: { error: 'non_relie' } };
      log.warn(`[amis] demande impossible (${e.message})`);
      return { status: 502, body: { error: 'dashboard' } };
    }
  }

  function start({ firstMs = 15_000, everyMs = EVERY_MS } = {}) {
    if (!apiKey) return false;
    const pass = async () => { await syncAll(); timer = setTimeout(pass, everyMs); timer.unref?.(); };
    timer = setTimeout(pass, firstMs);
    timer.unref?.();
    return true;
  }
  return { start, stop: () => clearTimeout(timer), syncAll, profile, ask };
}
