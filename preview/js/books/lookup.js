// Recherche d'un livre par ISBN : catalogue de la base (cache), puis plusieurs catalogues interrogés
// en même temps : BnF (dépôt légal français), Open Library, Google Books.
// La fiche vient du catalogue le plus fiable pour l'ISBN (BnF d'abord pour un livre français),
// complétée par les autres (auteurs, pages, couverture).
// Résultat : { book, from } où from = 'cache' | 'bnf' | 'openlibrary' | 'googlebooks',
// ou { book: null, apiError } si rien n'a été trouvé (apiError = 'network' | 'api_unavailable' | 'api_partial' | null).
import { repo } from '../data/repo.js';
import { SOURCES, askAll, merge } from './sources.js';

export async function lookupBook(isbn) {
  const cached = await repo.findBookByIsbn(isbn);   // erreur réseau → remonte à l'écran
  if (cached) return { book: cached, from: 'cache' };

  const { results, errors } = await askAll(isbn);
  const book = await merge(isbn, results);
  if (book) return { book, from: book.source };
  // Rien trouvé. Tous en échec : catalogues injoignables. Certains : le livre n'a pas pu être vérifié partout.
  const codes = Object.values(errors);
  let apiError = null;
  if (codes.length === Object.keys(SOURCES).length) apiError = codes.includes('network') ? 'network' : 'api_unavailable';
  else if (codes.length) apiError = 'api_partial';
  return { book: null, apiError };
}
