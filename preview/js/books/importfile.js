// Lecture d'un export de bibliothèque (0.14.0, demande de Biboune) : Goodreads, The StoryGraph,
// ou tout tableur CSV avec des colonnes titre / auteur / ISBN (Booknode n'a pas d'export officiel).
// Pur : pas d'accès au réseau ni à la page (testé par tests/books.test.mjs).
import { normalizeIsbn } from './isbn.js';

// CSV → lignes de cellules. Guillemets ("" = guillemet), retours à la ligne dans une cellule,
// séparateur deviné sur la première ligne (virgule, point-virgule ou tabulation).
export function parseCsv(text) {
  const src = String(text ?? '').replace(/^\uFEFF/, '');
  const first = src.slice(0, src.search(/\r?\n|$/));
  const sep = [',', ';', '\t'].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = []; let cell = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// Goodreads écrit l'ISBN sous la forme ="9782070368228".
const cleanIsbn = (s) => normalizeIsbn(String(s ?? '').replace(/^="?|"$/g, ''));
const splitAuthors = (s) => String(s ?? '').split(/\s*[;,&]\s*|\s+et\s+|\s+and\s+/).map((a) => a.trim()).filter(Boolean);
const YES = /^(yes|oui|true|vrai|1|x)$/;

// Texte d'un export → { kind, books: [{ title, authors, isbn, owned }], hasOwned }.
// owned : true / false selon la colonne « possédé » du fichier, null s'il n'y en a pas.
export function readExport(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { kind: 'empty', books: [], hasOwned: false };
  const head = rows[0].map(norm);
  const col = (...names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
  const find = (re) => head.findIndex((h) => re.test(h));
  let kind = 'csv';
  let iTitle; let iAuth; let iMore = -1; let iIsbn; let iIsbn13 = -1; let owned = () => null;
  if (col('book id') >= 0 && col('exclusive shelf') >= 0) {
    kind = 'goodreads';
    iTitle = col('title'); iAuth = col('author'); iMore = col('additional authors');
    iIsbn = col('isbn'); iIsbn13 = col('isbn13');
    const iOwn = col('owned copies'); const iShelves = col('bookshelves');
    if (iOwn >= 0 || iShelves >= 0) {
      owned = (r) => Number(r[iOwn]) > 0 || /(^|[\s,])(owned|own|possedes?|a moi)([\s,]|$)/.test(norm(r[iShelves]));
    }
  } else if (col('isbn/uid') >= 0) {
    kind = 'storygraph';
    iTitle = col('title'); iAuth = col('authors'); iIsbn = col('isbn/uid');
    const iOwn = col('owned?');
    if (iOwn >= 0) owned = (r) => YES.test(norm(r[iOwn]));
  } else {
    iTitle = find(/^(titre|title|nom du livre|livre|book)/);
    iAuth = find(/^(auteur|author|auteurs|authors|ecrivain)/);
    iIsbn = find(/(isbn|ean|code.?barre)/);
    const iOwn = find(/(possede|owned|a moi|dans ma bibliotheque)/);
    if (iOwn >= 0) owned = (r) => YES.test(norm(r[iOwn])) || Number(r[iOwn]) > 0;
    if (iTitle < 0 && iIsbn < 0) return { kind: 'unknown', books: [], hasOwned: false };
  }
  const books = rows.slice(1).map((r) => {
    const title = String(r[iTitle] ?? '').trim();
    const authors = [...splitAuthors(r[iAuth]), ...(iMore >= 0 ? splitAuthors(r[iMore]) : [])];
    const isbn = (iIsbn13 >= 0 && cleanIsbn(r[iIsbn13])) || cleanIsbn(r[iIsbn]);
    return { title, authors: [...new Set(authors)].slice(0, 20), isbn, owned: owned(r) };
  }).filter((b) => b.title || b.isbn);
  return { kind, books, hasOwned: books.some((b) => b.owned !== null) };
}
