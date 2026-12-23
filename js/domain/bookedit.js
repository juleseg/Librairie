// Correction d'une fiche de la base commune : formulaire → champs réellement modifiés.
// Seuls ces champs partent vers la base : deux personnes peuvent corriger deux champs différents
// sans s'écraser. Pur : ni réseau, ni page (testé par tests/bookedit.test.mjs).
import { normalizeIsbn } from '../books/isbn.js';

const bad = (code) => Object.assign(new Error(code), { code });
const text = (v) => String(v ?? '').trim();

// Nombre entier entre min et max, null si vide.
function whole(v, min, max, code) {
  const s = text(v);
  if (!s) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(code);
  return n;
}

export const splitAuthors = (v) => text(v).split(/\s*[,;]\s*/).filter(Boolean).slice(0, 20);

// form : { isbn, title, authors, publisher, year, collection, pages, summary } (textes saisis).
// Renvoie les changements au format de update_book() ; objet vide = rien à enregistrer.
export function bookChanges(book, form) {
  const next = {
    title: text(form.title),
    authors: splitAuthors(form.authors),
    publisher: text(form.publisher) || null,
    published_year: whole(form.year, 1000, 2200, 'bad_year'),
    collection: text(form.collection) || null,
    pages: whole(form.pages, 1, 20000, 'bad_pages'),
    summary: text(form.summary).replace(/\r\n/g, '\n') || null,
  };
  if (!next.title) throw bad('title_empty');
  const now = {
    title: book.title, authors: book.authors || [], publisher: book.publisher || null, published_year: book.year || null,
    collection: book.collection || null, pages: book.pages || null, summary: book.summary || null,
  };
  // Auteurs : comparés au texte affiché dans le formulaire (un nom peut contenir une virgule).
  const same = (k) => (k === 'authors' ? text(form.authors) === now.authors.join(', ') : next[k] === now[k]);
  const out = {};
  for (const k of Object.keys(next)) if (!same(k)) out[k] = next[k];
  // Ancienne fiche sans ISBN : il devient obligatoire à la première correction.
  if (!book.isbn) {
    out.isbn = normalizeIsbn(form.isbn);
    if (!out.isbn) throw bad('bad_isbn');
  }
  return out;
}
