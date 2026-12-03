// Google Books (secours). Fonctionne sans clé avec un quota limité ; une clé facultative se met dans config.js.
import { getJson } from './http.js';
import { GOOGLE_BOOKS_KEY } from '../config.js';

const positiveInt = (n) => (Number.isInteger(n) && n > 0 && n <= 20000 ? n : null);

// Vignette Google : liée à l'identifiant du volume (pas à l'ISBN), passée en https (exigé par la base).
function cover(links) {
  const url = links?.thumbnail || links?.smallThumbnail;
  if (!url) return null;
  return url.replace(/^http:\/\//, 'https://').replace(/&edge=curl/, '');
}

export async function findGoogleBooks(isbn) {
  const key = GOOGLE_BOOKS_KEY ? `&key=${encodeURIComponent(GOOGLE_BOOKS_KEY)}` : '';
  const data = await getJson(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=1${key}`);
  const v = data?.items?.[0]?.volumeInfo;
  if (!v?.title) return null;
  return {
    title: [v.title, v.subtitle].filter(Boolean).join(' : ').trim(),
    authors: (v.authors || []).map((a) => String(a).trim()).filter(Boolean),
    pages: positiveInt(v.pageCount),
    cover_url: cover(v.imageLinks),
    source: 'googlebooks',
  };
}
