// Détail d'un livre pour sa fiche : résumé (4e de couverture), éditeur, année, collection.
// Cherché à l'ouverture de la fiche, jamais enregistré en base ; gardé dans le navigateur (localStorage).
// Ordre : BnF (notice UNIMARC, zone 330 = résumé de l'éditeur, souvent fourni par Electre),
// puis Open Library (description de l'œuvre), puis Google Books.
import { getJson, getText } from './http.js';
import * as config from '../config.js';
import { isbn10 } from './bnf.js';

const SRU = 'https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=unimarcXchange&maximumRecords=1&query=';
const KEY = 'bookdetail:';
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const decode = (s) => String(s ?? '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');

// Notice UNIMARC (XML) → { summary, publisher, year, collection }.
export function parseUnimarc(xml) {
  const fields = (tag) => [...xml.matchAll(new RegExp(`<mxc:datafield tag="${tag}"[^>]*>([\\s\\S]*?)</mxc:datafield>`, 'g'))].map((m) => m[1]);
  const sub = (field, code) => {
    const m = (field || '').match(new RegExp(`<mxc:subfield code="${code}">([\\s\\S]*?)</mxc:subfield>`));
    return m ? clean(decode(m[1])) : '';
  };
  const pub = fields('214')[0] || fields('210')[0];
  const coll = fields('225')[0];
  const summary = fields('330').map((f) => sub(f, 'a')).filter(Boolean).join('\n\n');
  const vol = sub(coll, 'v');
  return {
    summary: summary || null,
    publisher: sub(pub, 'c') || null,
    year: (sub(pub, 'd').match(/\d{4}/) || [])[0] || null,
    collection: coll ? [sub(coll, 'a'), vol && `n° ${vol}`].filter(Boolean).join(', ') : null,
  };
}

async function fromBnf(isbn) {
  for (const id of [isbn, isbn10(isbn)].filter(Boolean)) {
    const xml = await getText(SRU + encodeURIComponent(`bib.isbn all "${id}"`));
    if (xml && /<mxc:record/.test(xml)) return { ...parseUnimarc(xml), summarySource: 'bnf' };
  }
  return null;
}

async function fromOpenLibrary(isbn) {
  const s = await getJson(`https://openlibrary.org/search.json?isbn=${isbn}&fields=key&limit=1`);
  const key = s?.docs?.[0]?.key;
  if (!key) return null;
  const w = await getJson(`https://openlibrary.org${key}.json`);
  const d = typeof w?.description === 'string' ? w.description : w?.description?.value;
  return d ? { summary: clean(d.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*{1,2}([^*]+)\*{1,2}/g, '$1').split(/\n-{3,}/)[0]), summarySource: 'openlibrary' } : null;
}

async function fromGoogle(isbn) {
  const k = config.GOOGLE_BOOKS_KEY ? `&key=${encodeURIComponent(config.GOOGLE_BOOKS_KEY)}` : '';
  const data = await getJson(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=1${k}`);
  const v = data?.items?.[0]?.volumeInfo;
  if (!v) return null;
  return { summary: v.description ? clean(v.description.replace(/<[^>]+>/g, ' ')) : null, summarySource: 'googlebooks', publisher: v.publisher || null, year: (v.publishedDate || '').slice(0, 4) || null };
}

const mem = new Map();
// Renvoie { summary, summarySource, publisher, year, collection } (champs à null si inconnus).
export async function bookDetails(isbn) {
  if (!isbn) return {};
  if (mem.has(isbn)) return mem.get(isbn);
  try { const c = JSON.parse(localStorage.getItem(KEY + isbn)); if (c) { mem.set(isbn, c); return c; } } catch { /* rien en cache */ }
  const out = { summary: null, summarySource: null, publisher: null, year: null, collection: null };
  let failed = 0;
  for (const f of [fromBnf, fromOpenLibrary, fromGoogle]) {
    let r = null;
    try { r = await f(isbn); } catch { failed++; }
    if (!r) continue;
    for (const k of ['publisher', 'year', 'collection']) if (!out[k] && r[k]) out[k] = r[k];
    if (!out.summary && r.summary) { out.summary = r.summary; out.summarySource = r.summarySource; }
    if (out.summary && out.publisher) break;
  }
  mem.set(isbn, out);
  // Pas gardé si un catalogue n'a pas répondu et qu'il manque le résumé : on réessaiera.
  if (out.summary || !failed) { try { localStorage.setItem(KEY + isbn, JSON.stringify(out)); } catch { /* plein */ } }
  return out;
}
