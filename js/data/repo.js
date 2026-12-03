// Seule porte d'accès aux données pour le reste de l'appli.
import { neon } from './neon-repo.js';

// Traduit n'importe quelle erreur en un code stable que l'interface sait afficher.
export function toCode(e) {
  const text = `${e?.code ?? ''} ${e?.message ?? ''} ${e?.status ?? ''}`.toLowerCase();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'network';
  if (e instanceof TypeError || /failed to fetch|networkerror|load failed|network request/.test(text)) return 'network';
  if (/not_empty/.test(text)) return 'not_empty';
  if (/42501|permission denied|row-level security|violates row-level/.test(text)) return 'forbidden';
  if (/23514|check constraint/.test(text)) return 'bad_input';
  if (/already_exists|already exists|already registered|user_already|email.*(taken|in use)/.test(text)) return 'email_taken';
  if (/\bjwt\b/.test(text)) return 'session_expired';
  if (/expired/.test(text)) return 'code_expired';
  if (/too_many|too many|rate.?limit|429/.test(text)) return 'too_many';
  if (/invalid_otp|invalid otp|invalid code|otp.*(invalid|incorrect|wrong)|wrong code/.test(text)) return 'bad_code';
  if (/not_verified|not verified|unverified|email_not_verified/.test(text)) return 'email_not_verified';
  if (/invalid_credentials|invalid_email_or_password|invalid email or password|invalid password/.test(text)) return 'bad_credentials';
  if (/password.*(short|weak|length|least)|too_short/.test(text)) return 'weak_password';
  if (/\b401\b/.test(text)) return 'session_expired';
  return 'unknown';
}

async function wrap(fn) {
  try {
    return await fn();
  } catch (e) {
    console.error('[repo]', e);
    const err = new Error(e?.message || 'error');
    err.code = e?.__code || toCode(e);
    throw err;
  }
}

// Rangement : un seul jeu de fonctions pour les trois niveaux.
const KINDS = {
  room: { table: 'rooms', parent: 'library_id' },
  cabinet: { table: 'cabinets', parent: 'room_id' },
  shelf: { table: 'shelves', parent: 'cabinet_id' },
};
export const SHELF_WIDTH = { min: 1, max: 500, default: 80 };

const bad = (code) => Object.assign(new Error(code), { __code: code });

function cleanName(name) {
  const n = String(name ?? '').trim();
  if (!n) throw bad('name_empty');
  if (n.length > 100) throw bad('name_too_long');
  return n;
}

// Largeur en cm : nombre entre 1 et 500, arrondi à 0,1 (la base stocke 1 décimale).
function cleanWidth(value) {
  const w = Math.round(Number(String(value ?? '').trim().replace(',', '.')) * 10) / 10;
  if (!Number.isFinite(w) || String(value ?? '').trim() === '' || w < SHELF_WIDTH.min || w > SHELF_WIDTH.max) throw bad('bad_width');
  return w;
}

// Une écriture qui ne touche aucune ligne = élément absent ou hors de mes droits.
const touched = (rows) => { if (!rows || rows.length === 0) throw bad('not_found'); };

export const repo = {
  signUp: (email, password) => wrap(() => neon.signUp(email, password, email.split('@')[0])),
  signIn: (email, password) => wrap(() => neon.signIn(email, password)),
  verifyEmail: (email, code) => wrap(() => neon.verifyEmail(email, code)),
  resendCode: (email) => wrap(() => neon.sendVerificationCode(email)),
  sendResetCode: (email) => wrap(() => neon.sendResetCode(email)),
  resetPassword: (email, code, password) => wrap(() => neon.resetPassword(email, code, password)),
  signOut: () => wrap(() => neon.signOut()),
  async hasSession() {
    try {
      const s = await neon.getSession();
      return !!(s && (s.session || s.user));
    } catch { return false; }
  },
  // Après chaque connexion : crée la librairie personnelle si besoin, puis la lit.
  async loadPersonalLibrary(defaultName) {
    return wrap(async () => {
      const id = await neon.rpc('ensure_personal_library', { p_name: defaultName });
      if (!id) throw Object.assign(new Error('ensure_personal_library a renvoyé une valeur vide'), { __code: 'unknown' });
      const libs = await neon.selectLibraries();
      return (libs || []).find((l) => l.id === id) || (libs || [])[0] || null;
    });
  },

  // Arbre complet de la librairie : pièces > armoires > étagères (+ nombre de livres par étagère).
  async loadStructure(libraryId) {
    return wrap(async () => {
      const rooms = (await neon.selectRooms(libraryId)) || [];
      const cabinets = rooms.length ? (await neon.selectCabinets(rooms.map((r) => r.id))) || [] : [];
      const shelves = cabinets.length ? (await neon.selectShelves(cabinets.map((c) => c.id))) || [] : [];
      const copies = shelves.length ? (await neon.selectCopyShelves(shelves.map((s) => s.id))) || [] : [];
      // Pages des livres posés : sert à estimer la place occupée quand l'épaisseur n'a pas été saisie.
      const bookIds = [...new Set(copies.map((c) => c.book_id))];
      const pages = new Map(((bookIds.length ? await neon.selectBookPages(bookIds) : []) || []).map((b) => [b.id, b.pages]));
      const onShelf = new Map();
      copies.forEach((c) => {
        const list = onShelf.get(c.shelf_id) || [];
        list.push({ thickness_cm: c.thickness_cm == null ? null : Number(c.thickness_cm), pages: pages.get(c.book_id) ?? null });
        onShelf.set(c.shelf_id, list);
      });
      return {
        rooms: rooms.map((r) => ({
          id: r.id, name: r.name,
          cabinets: cabinets.filter((c) => c.room_id === r.id).map((c) => ({
            id: c.id, name: c.name,
            shelves: shelves.filter((s) => s.cabinet_id === c.id).map((s) => ({
              id: s.id, name: s.name, width: Number(s.width_cm),
              books: (onShelf.get(s.id) || []).length, copies: onShelf.get(s.id) || [],
            })),
          })),
        })),
      };
    });
  },
  // kind : 'room' | 'cabinet' | 'shelf'. sort_order est rempli par la base (ordre de création).
  createNode: (kind, parentId, { name, width } = {}) => wrap(async () => {
    const k = KINDS[kind];
    const row = { [k.parent]: parentId, name: cleanName(name) };
    if (kind === 'shelf') row.width_cm = cleanWidth(width);
    const res = await neon.insertRow(k.table, row);
    return res.id;
  }),
  updateNode: (kind, id, { name, width } = {}) => wrap(async () => {
    const patch = { name: cleanName(name) };
    if (kind === 'shelf') patch.width_cm = cleanWidth(width);
    touched(await neon.updateRow(KINDS[kind].table, id, patch));
  }),
  deleteNode: (kind, id) => wrap(async () => {
    touched(await neon.deleteRow(KINDS[kind].table, id));
  }),

  // Catalogue commun (books) : lecture par ISBN, ajout (D-014). Les fiches existantes ne sont jamais modifiées.
  findBookByIsbn: (isbn) => wrap(async () => toBook(await neon.selectBookByIsbn(isbn))),
  // Enregistre la fiche si l'ISBN n'est pas encore au catalogue ; renvoie la fiche de la base.
  saveBook: (draft) => wrap(async () => {
    const row = cleanBook(draft);
    if (row.isbn) {
      const existing = await neon.selectBookByIsbn(row.isbn);
      if (existing) return toBook(existing);
    }
    try {
      return toBook(await neon.insertBook(row));
    } catch (e) {
      // Ajouté entre-temps par un autre compte (ISBN unique) : on relit la fiche.
      if (row.isbn && /23505|duplicate key|unique/i.test(`${e?.code} ${e?.message}`)) {
        const again = await neon.selectBookByIsbn(row.isbn);
        if (again) return toBook(again);
      }
      throw e;
    }
  }),
  // Nombre d'exemplaires de ce livre déjà présents dans la librairie (doublon).
  countCopies: (libraryId, bookId) => wrap(async () => ((await neon.countCopiesOfBook(libraryId, bookId)) || []).length),
  // shelfId vide = livre non rangé (D-012). thicknessCm : seulement une épaisseur saisie à la main (D-008).
  addCopy: ({ libraryId, bookId, shelfId = null, thicknessCm = null }) => wrap(async () => {
    const res = await neon.insertCopy({ library_id: libraryId, book_id: bookId, shelf_id: shelfId, thickness_cm: thicknessCm });
    return res.id;
  }),
};

function toBook(r) {
  if (!r) return null;
  return { id: r.id, isbn: r.isbn, title: r.title, authors: r.authors || [], cover_url: r.cover_url, pages: r.pages, source: r.source };
}

// Fiche propre avant envoi : mêmes règles que la base (DATABASE.md § 3).
function cleanBook(d) {
  const title = String(d?.title ?? '').trim().slice(0, 500);
  if (!title) throw bad('title_empty');
  const isbn = /^[0-9]{13}$/.test(d?.isbn ?? '') ? d.isbn : null;
  const pages = Number.isInteger(d?.pages) && d.pages >= 1 && d.pages <= 20000 ? d.pages : null;
  const cover = /^https:\/\//.test(d?.cover_url ?? '') ? d.cover_url : null;
  const authors = (d?.authors || []).map((a) => String(a).trim()).filter(Boolean).slice(0, 20);
  const source = ['openlibrary', 'googlebooks', 'manual'].includes(d?.source) ? d.source : 'manual';
  return { isbn, title, authors, pages, cover_url: cover, source };
}
