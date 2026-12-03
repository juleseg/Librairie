// Open Library (sans clé). Couverture : URL construite avec l'identifiant de couverture, jamais avec l'ISBN (D-014).
import { getJson } from './http.js';

const coverUrl = (id) => (id ? `https://covers.openlibrary.org/b/id/${id}-M.jpg` : null);
const coverIdFrom = (url) => (String(url ?? '').match(/\/b\/id\/(\d+)-/) || [])[1] || null;
const positiveInt = (n) => (Number.isInteger(n) && n > 0 && n <= 20000 ? n : null);

// Renvoie { title, authors, pages, cover_url, source } ou null si inconnu.
export async function findOpenLibrary(isbn) {
  const data = await getJson(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`);
  const ed = data?.[`ISBN:${isbn}`];
  if (!ed?.title) return null;
  const book = {
    title: String(ed.title).trim(),
    authors: (ed.authors || []).map((a) => String(a?.name ?? '').trim()).filter(Boolean),
    pages: positiveInt(ed.number_of_pages),
    cover_url: coverUrl(coverIdFrom(ed.cover?.medium || ed.cover?.large || ed.cover?.small)),
    source: 'openlibrary',
  };
  // Couverture ou pages manquantes sur l'édition : on complète avec la recherche (cover_i, médiane des pages).
  if (!book.cover_url || !book.pages) {
    try {
      const s = await getJson(`https://openlibrary.org/search.json?isbn=${isbn}&fields=cover_i,number_of_pages_median&limit=1`);
      const doc = s?.docs?.[0];
      if (!book.cover_url) book.cover_url = coverUrl(doc?.cover_i);
      if (!book.pages) book.pages = positiveInt(doc?.number_of_pages_median);
    } catch { /* complément facultatif */ }
  }
  return book;
}
