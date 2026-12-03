// Recherche d'un livre par ISBN : catalogue de la base (cache) → Open Library → Google Books.
// Résultat : { book, from } où from = 'cache' | 'openlibrary' | 'googlebooks',
// ou { book: null, apiError } si rien n'a été trouvé (apiError = 'network' | 'api_unavailable' | null).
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
      if (book) return { book: { ...book, isbn }, from: book.source };
    } catch (e) {
      console.error('[lookup]', e.code, e.detail ?? e);
      errors.push(e.code || 'api_unavailable');
    }
  }
  // Rien trouvé : on n'affiche une erreur que si les deux catalogues ont échoué.
  const apiError = errors.length === 2 ? (errors.includes('network') ? 'network' : 'api_unavailable') : null;
  return { book: null, apiError };
}
