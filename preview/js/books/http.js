// Lecture JSON d'une API publique avec délai maximum et erreurs typées :
// code 'network' (pas de réseau), 'api_unavailable' (le service ne répond pas ou refuse).
const TIMEOUT_MS = 8000;

const fail = (code, detail) => Object.assign(new Error(code), { code, detail });

export async function getJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
  } catch (e) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw fail('network', e);
    throw fail('api_unavailable', e);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw fail('api_unavailable', `HTTP ${res.status} ${url.split('?')[0]}`);
  try { return await res.json(); } catch (e) { throw fail('api_unavailable', e); }
}
