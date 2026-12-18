// Page « Mes livres » (étape 7, D-030) : logique pure, sans accès aux données ni au DOM.
// Une ligne = un exemplaire (copies) avec sa fiche (books) et son emplacement dans l'arbre de rangement.

export const PAGE_SIZE = 50;

// Texte de recherche normalisé : minuscules, sans accents, espaces réduits.
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

// Index des étagères de l'arbre : shelfId → { roomId, roomName, cabinetId, cabinetName, number }.
export function shelfIndex(tree) {
  const map = new Map();
  for (const r of tree?.rooms ?? []) {
    for (const c of r.cabinets ?? []) {
      for (const s of c.shelves ?? []) {
        map.set(s.id, { shelfId: s.id, roomId: r.id, roomName: r.name, cabinetId: c.id, cabinetName: c.name, number: s.number });
      }
    }
  }
  return map;
}

// copies : [{ id, book_id, shelf_id, thickness_cm, created_at }] ; books : [{ id, title, authors, … }].
// Renvoie les lignes triées par titre puis auteur (ordre alphabétique de la langue de l'interface).
export function buildRows(copies = [], books = [], tree = null, locale = 'fr') {
  const byId = new Map(books.map((b) => [b.id, b]));
  const places = shelfIndex(tree);
  const rows = [];
  for (const c of copies) {
    const book = byId.get(c.book_id);
    if (!book) continue;
    const place = c.shelf_id ? places.get(c.shelf_id) ?? null : null;
    rows.push({
      copyId: c.id,
      shelfId: c.shelf_id ?? null,
      thicknessCm: c.thickness_cm == null ? null : Number(c.thickness_cm),
      createdAt: c.created_at ?? null,
      book,
      place,
      search: normalize(`${book.title} ${(book.authors || []).join(' ')} ${book.isbn ?? ''}`),
    });
  }
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  rows.sort((a, b) => collator.compare(a.book.title, b.book.title)
    || collator.compare((a.book.authors || []).join(), (b.book.authors || []).join())
    || String(a.createdAt).localeCompare(String(b.createdAt)));
  return rows;
}

// Filtre d'emplacement : '' (tout), 'none' (sans emplacement), 'r:<id>', 'c:<id>', 's:<id>'.
export function matchesPlace(row, filter) {
  if (!filter) return true;
  if (filter === 'none') return !row.place;
  const [kind, id] = filter.split(':');
  if (!row.place) return false;
  if (kind === 'r') return row.place.roomId === id;
  if (kind === 'c') return row.place.cabinetId === id;
  if (kind === 's') return row.place.shelfId === id;
  return true;
}

// Recherche instantanée : tous les mots saisis doivent apparaître (titre, auteurs ou ISBN).
export function filterRows(rows = [], { query = '', place = '' } = {}) {
  const words = normalize(query).split(' ').filter(Boolean);
  return rows.filter((r) => matchesPlace(r, place) && words.every((w) => r.search.includes(w)));
}

// Chargement progressif : les `shown` premières lignes, et s'il en reste.
export function paginate(rows = [], shown = PAGE_SIZE) {
  return { visible: rows.slice(0, shown), more: Math.max(0, rows.length - shown) };
}
