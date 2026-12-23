// ISBN : validation et conversion. Un ISBN-13 est un EAN-13 qui commence par 978 ou 979.

const digits = (s) => String(s ?? '').replace(/[\s.\u00ad\u2010-\u2015\u2212-]/g, '').toUpperCase();

export function isIsbn13(s) {
  const d = digits(s);
  if (!/^97[89]\d{10}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(d[12]);
}

export function isIsbn10(s) {
  const d = digits(s);
  if (!/^\d{9}[\dX]$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (d[i] === 'X' ? 10 : Number(d[i])) * (10 - i);
  return sum % 11 === 0;
}

// ISBN-10 → ISBN-13 : préfixe 978, nouvelle clé de contrôle.
export function isbn10to13(s) {
  const base = '978' + digits(s).slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(base[i]) * (i % 2 ? 3 : 1);
  return base + ((10 - (sum % 10)) % 10);
}

// ISBN-13 en 978 → ISBN-10 du même livre (les 979 n'en ont pas : null).
export function isbn13to10(s) {
  const d = digits(s);
  if (!isIsbn13(d) || !d.startsWith('978')) return null;
  const core = d.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (10 - i) * Number(core[i]);
  const c = (11 - (sum % 11)) % 11;
  return core + (c === 10 ? 'X' : c);
}

// Saisie libre → ISBN-13 valide, ou null. « ISBN », « ISBN-10 : », « ISBN-13 » devant le numéro sont acceptés.
// Un livre n'a qu'un ISBN dans l'appli : toujours le 13, même lu ou saisi en 10.
export function normalizeIsbn(input) {
  const d = digits(input).replace(/^E?ISBN:?/, '');
  for (const c of [d, d.replace(/^1[03]:?/, '')]) {
    if (isIsbn13(c)) return c;
    if (isIsbn10(c)) return isbn10to13(c);
  }
  return null;
}

// Contenu d'un code lu (code-barres du livre, QR code, étiquette) → ISBN-13, ou null.
// Un ISBN-10 n'est pris que s'il est annoncé (« isbn ») ou écrit avec ses tirets : un numéro de
// 10 chiffres quelconque (étiquette, téléphone) ne doit pas ajouter un mauvais livre.
export function isbnFromCode(raw) {
  const s = String(raw ?? '');
  if (isIsbn13(s)) return digits(s);
  const gs1 = s.match(/^(?:\][A-Za-z]\d)?\(?01\)?0(97[89]\d{10})/);   // étiquette GS1 : 01 + 0 + EAN-13
  if (gs1 && isIsbn13(gs1[1])) return gs1[1];
  for (const m of s.matchAll(/(?:^|\D)(97[89](?:[\s-]?\d){10})(?!\d)/g)) if (isIsbn13(m[1])) return digits(m[1]);
  const m10 = s.match(/isbn(?:[\s-]?10)?[\s:=/]*((?:\d[\s-]?){9}[\dX])(?![\dA-Z])/i)
    || s.match(/^\s*(\d{1,5}-\d{1,7}-\d{1,7}-[\dX])\s*$/i);
  return m10 && isIsbn10(m10[1]) ? isbn10to13(m10[1]) : null;
}

// Texte où chercher un livre par son ISBN (les deux formes), et recherche saisie : un ISBN tapé
// avec des tirets ou des espaces est ramené à ses chiffres.
export const isbnSearchText = (isbn) => [isbn, isbn13to10(isbn)].filter(Boolean).join(' ').toLowerCase();
export function isbnQuery(q) {
  const s = String(q ?? '').trim();
  const d = digits(s.replace(/^isbn[\s:]*/i, ''));
  return /^\d{8,13}$|^\d{9}X$/.test(d) ? d.toLowerCase() : s;
}
