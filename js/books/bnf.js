// Catalogue général de la BnF (API SRU, sans clé, CORS ouvert). Le dépôt légal y fait entrer
// presque tout ce qui est publié en France : BD, mangas, petits éditeurs, autoédition.
// Couverture : service « couverture » de la BnF, lié à l'identifiant ARK de la notice.
import { getText } from './http.js';

const SRU = 'https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=dublincore&maximumRecords=3&query=';
const positiveInt = (n) => (Number.isInteger(n) && n > 0 && n <= 20000 ? n : null);

const decode = (s) => String(s ?? '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');

// ISBN-13 978… → ISBN-10 (les notices anciennes ne portent souvent que celui-ci).
export function isbn10(isbn13) {
  if (!/^978\d{10}$/.test(isbn13)) return null;
  const core = isbn13.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (10 - i) * +core[i];
  const c = (11 - (sum % 11)) % 11;
  return core + (c === 10 ? 'X' : String(c));
}

// « Camus, Albert (1913-1960). Auteur du texte » → « Albert Camus » ; « Pica (1953-....). Auteur du texte » → « Pica ».
export function cleanCreator(raw) {
  let s = decode(raw).split(/\.\s+(?=[A-ZÉ][a-zé]+ (du|de|des|d')\b|[A-ZÉ][a-zé]+$)/)[0];   // retire le rôle
  s = s.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\.\s*$/, '').trim();                      // retire les dates
  const m = s.match(/^([^,]+),\s*(.+)$/);
  return (m ? `${m[2]} ${m[1]}` : s).replace(/\s+/g, ' ').trim();
}

// Notice sans « / » : « Titre (Nouvelle éd.) Mojang » → « Titre (Nouvelle éd.) ». Seulement après une parenthèse
// fermée : ailleurs, le nom de l'auteur peut faire partie du titre (« Vie de Molière »).
function dropAuthor(title, names) {
  const m = title.match(/^(.*\)) ([^()]+)$/);
  if (!m) return title;
  const rest = m[2].toLowerCase();
  return names.some((n) => n && `${rest} `.startsWith(`${n.toLowerCase()} `)) ? m[1] : title;
}

// Une notice Dublin Core (texte XML) → fiche, ou null.
export function parseRecord(xml) {
  const all = (tag) => [...xml.matchAll(new RegExp(`<dc:${tag}[^>]*>([\\s\\S]*?)</dc:${tag}>`, 'g'))].map((m) => decode(m[1]).trim());
  const rawTitle = all('title')[0];
  if (!rawTitle) return null;
  // « Titre / mentions de responsabilité » ; « Titre : sous-titre » gardé.
  let title = rawTitle.split(' / ')[0];
  // Notice sans « / » : la mention « Prénom Nom, scénario ; … » suit directement le titre.
  if (!rawTitle.includes(' / ')) title = title.split(' ; ')[0].replace(/\s+\p{Lu}[\p{L}.'-]*(?:\s+\p{Lu}[\p{L}.'-]*)*,\s*\p{Ll}.*$/u, '');
  title = title.replace(/\s+/g, ' ').trim();
  const roles = all('creator');
  if (!rawTitle.includes(' / ')) title = dropAuthor(title, roles.map(cleanCreator));
  // Auteurs du texte d'abord ; sinon tous les créateurs (dessinateurs, etc.).
  const main = roles.filter((r) => /auteur|autrice/i.test(r));
  const authors = [...new Set((main.length ? main : roles).map(cleanCreator).filter(Boolean))].slice(0, 4);
  const fmt = all('format').join(' ');
  const pages = positiveInt(+((fmt.match(/(\d+)\s*(?:p\.|pages)/) || [])[1]));
  const ark = (all('identifier').join(' ').match(/ark:\/12148\/(cb[0-9a-z]+)/) || [])[1];
  return {
    title: title.slice(0, 500),
    authors,
    pages,
    cover_url: ark ? `https://catalogue.bnf.fr/couverture?&appName=NE&idArk=ark:/12148/${ark}&couverture=1` : null,
    publisher: (all('publisher')[0] || '').replace(/\s*\([^)]*\)\s*$/, '') || null,
    source: 'bnf',
  };
}

async function search(isbn) {
  const xml = await getText(SRU + encodeURIComponent(`bib.isbn all "${isbn}"`));
  const rec = (xml || '').match(/<srw:record>[\s\S]*?<\/srw:record>/);
  return rec ? parseRecord(rec[0]) : null;
}

export async function findBnf(isbn) {
  const book = await search(isbn);
  if (book) return book;
  const old = isbn10(isbn);
  return old ? search(old) : null;
}
