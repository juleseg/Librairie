// ISBN : validation et conversion. Un ISBN-13 est un EAN-13 qui commence par 978 ou 979.

const digits = (s) => String(s ?? '').replace(/[\s-]/g, '').toUpperCase();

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

// Saisie libre → ISBN-13 valide, ou null.
export function normalizeIsbn(input) {
  const d = digits(input);
  if (isIsbn13(d)) return d;
  if (isIsbn10(d)) return isbn10to13(d);
  return null;
}
