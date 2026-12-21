// Journal du dashboard nuagepean (D-librairie-6, contrat contrats/librairie.md du dépôt juleseg/dashboard).
// POST https://dashboard.nuagepean.fr/api/v1/journal avec la clé d'API de la Librairie (fichier
// secrets/dashboard_api_key, facultatif : absent = rien n'est envoyé). Envois groupés (50 au plus),
// jamais bloquants : un échec fait au plus une ligne dans les logs. Jamais de mot de passe, code ou jeton.
const URL_JOURNAL = 'https://dashboard.nuagepean.fr/api/v1/journal';
const MAX_BATCH = 50;
const MAX_QUEUE = 500;
const SECRETISH = /pass|token|code|key|secret|otp|cookie|authorization/i;

let key = '';
let url = URL_JOURNAL;
let fetchFn = (...a) => globalThis.fetch(...a);
let queue = [];
let timer = null;
let lastFail = 0;

export function configureJournal({ apiKey = '', endpoint = URL_JOURNAL, fetchImpl = null, flushMs = 3000 } = {}) {
  key = apiKey || '';
  url = endpoint;
  if (fetchImpl) fetchFn = fetchImpl;
  if (timer) clearInterval(timer);
  timer = key ? setInterval(() => { flush().catch(() => {}); }, flushMs) : null;
  timer?.unref?.();
  return !!key;
}

const clean = (details) => {
  if (!details || typeof details !== 'object') return undefined;
  const out = {};
  for (const [k, v] of Object.entries(details)) {
    if (SECRETISH.test(k)) continue;
    out[k] = typeof v === 'string' ? v.slice(0, 500) : v;
  }
  return out;
};

// level : info | warn | error ; action : code court (inscription, sso_refus, erreur…).
export function journal(level, action, message, { user_email = undefined, details = undefined } = {}) {
  if (!key) return;
  if (queue.length >= MAX_QUEUE) queue.shift();
  queue.push({ level, action, message: String(message).slice(0, 500), user_email, details: clean(details) });
  if (queue.length >= MAX_BATCH) flush().catch(() => {});
}

export async function flush() {
  if (!key || !queue.length) return 0;
  const events = queue.splice(0, MAX_BATCH);
  try {
    const r = await fetchFn(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ events }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return events.length;
  } catch (e) {
    // Une ligne de log au plus par minute ; les événements perdus ne sont pas renvoyés.
    if (Date.now() - lastFail > 60000) { lastFail = Date.now(); console.warn(`[journal] envoi au dashboard impossible (${e.message})`); }
    return 0;
  }
}

export const _queueForTests = () => queue;
