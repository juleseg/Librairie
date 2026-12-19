// Catalogues interrogés pour un ISBN, dans l'ordre de fiabilité, et fusion de leurs fiches.
// Pas d'accès à la base ici (testable sous Node).
import { findOpenLibrary } from './openlibrary.js';
import { findGoogleBooks } from './googlebooks.js';
import { findBnf } from './bnf.js';

export const SOURCES = { bnf: findBnf, openlibrary: findOpenLibrary, googlebooks: findGoogleBooks };

// Livre édité en France (préfixes 978-2 et 979-10) : la BnF passe en premier.
export const isFrench = (isbn) => /^(9782|97910)/.test(isbn);
export const order = (isbn) => (isFrench(isbn) ? ['bnf', 'openlibrary', 'googlebooks'] : ['openlibrary', 'googlebooks', 'bnf']);

// Interroge tous les catalogues. Renvoie { results: {source: fiche|null}, errors: {source: code} }.
export async function askAll(isbn) {
  const names = order(isbn);
  const settled = await Promise.allSettled(names.map((n) => SOURCES[n](isbn)));
  const results = {}; const errors = {};
  settled.forEach((s, i) => {
    if (s.status === 'fulfilled') results[names[i]] = s.value || null;
    else { console.error('[lookup]', names[i], s.reason?.code, s.reason?.detail ?? s.reason); errors[names[i]] = s.reason?.code || 'api_unavailable'; }
  });
  return { results, errors };
}

// Une image se charge-t-elle vraiment (pas d'erreur, pas une image vide) ? Hors navigateur : oui.
function imageLoads(url, ms = 5000) {
  if (typeof Image === 'undefined') return Promise.resolve(true);
  return new Promise((resolve) => {
    const img = new Image();
    const done = (ok) => { clearTimeout(timer); img.onload = img.onerror = null; resolve(ok); };
    const timer = setTimeout(() => done(false), ms);
    img.onload = () => done(img.naturalWidth > 2 && img.naturalHeight > 2);
    img.onerror = () => done(false);
    img.src = url;
  });
}

// Fusionne les fiches trouvées, dans l'ordre de fiabilité.
export async function merge(isbn, results) {
  const found = order(isbn).map((n) => results[n]).filter(Boolean);
  if (!found.length) return null;
  const [main] = found;
  const book = {
    title: main.title,
    authors: found.find((b) => b.authors?.length)?.authors || [],
    pages: found.find((b) => b.pages)?.pages || null,
    cover_url: null,
    source: main.source,
    isbn,
  };
  for (const b of found) {
    if (b.cover_url && await imageLoads(b.cover_url)) { book.cover_url = b.cover_url; break; }
  }
  return book;
}
