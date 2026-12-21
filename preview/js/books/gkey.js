// Clé d'API Google Books (0.18.1). Sur le serveur TrueNAS, elle est lue une fois dans
// GET /auth/client-config (fichier secrets/google_books_key du NAS, jamais dans Git) ;
// sinon la valeur de config.js (vide = sans clé, quota Google souvent épuisé).
// Clé de navigateur, restreinte chez Google à librairie.nuagepean.fr et à l'API Books.
import * as config from '../config.js';

let pending = null;

export function googleKey() {
  if (!pending) {
    pending = (async () => {
      if (config.ON_SERVER && typeof fetch === 'function' && config.AUTH_URL) {
        try {
          const r = await fetch(`${config.AUTH_URL}/client-config`, { cache: 'no-store' });
          if (r.ok) {
            const k = (await r.json())?.google_books_key;
            if (typeof k === 'string' && k) return k;
          }
        } catch { /* hors ligne : sans clé */ }
      }
      return config.GOOGLE_BOOKS_KEY || '';
    })();
  }
  return pending;
}

// Paramètre « &key=… » à ajouter à une URL de l'API Books ('' sans clé).
export async function googleKeyParam() {
  const k = await googleKey();
  return k ? `&key=${encodeURIComponent(k)}` : '';
}
