// Recherche d'un livre par ISBN : catalogue de la base (cache) → Open Library → Google Books.
// Résultat : { book, from } où from = 'cache' | 'openlibrary' | 'googlebooks',
// ou { book: null, apiError } si rien n'a été trouvé (apiError = 'network' | 'api_unavailable' | 'api_partial' | null).
import { repo } from '../data/repo.js';
import { findOpenLibrary } from './openlibrary.js';
import { findGoogleBooks } from './googlebooks.js';

export async function lookupBook(isbn) {
  const cached = await repo.findBookByIsbn(isbn);   // erreur réseau → remonte à l'écran
  if (cached) return { book: cached, from: 'cache' };

  const errors = [];
  for (const find of [findOpenLibrary, findGoogleBooks]) {
    try {
      const book = await find(isbn);
      if (book) {
        // Fiche trouvée sans couverture : on tente la couverture de l'autre catalogue.
        if (!book.cover_url && find === findOpenLibrary) {
          try { book.cover_url = (await findGoogleBooks(isbn))?.cover_url || null; } catch { /* facultatif */ }
        }
        return { book: { ...book, isbn }, from: book.source };
      }
    } catch (e) {
      console.error('[lookup]', e.code, e.detail ?? e);
      errors.push(e.code || 'api_unavailable');
    }
  }
  // Rien trouvé. Deux échecs : catalogues injoignables. Un seul : le livre n'a pas pu être vérifié partout.
  let apiError = null;
  if (errors.length === 2) apiError = errors.includes('network') ? 'network' : 'api_unavailable';
  else if (errors.length === 1) apiError = 'api_partial';
  return { book: null, apiError };
}
