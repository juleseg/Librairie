// Seul fichier qui connaît Neon (SDK figé dans vendor/neon.js).
import { createClient } from '../../vendor/neon.js';
import { AUTH_URL, DATA_API_URL } from '../config.js';

const client = createClient({ auth: { url: AUTH_URL }, dataApi: { url: DATA_API_URL } });
const auth = client.auth;

// Les méthodes d'auth lèvent une erreur ; les requêtes de données renvoient { data, error }.
// On unifie : tout est une promesse qui renvoie les données ou lève une erreur.
async function run(fn) {
  const res = await fn();
  if (res && typeof res === 'object' && 'error' in res && res.error) throw res.error;
  return res && typeof res === 'object' && 'data' in res ? res.data : res;
}

export const neon = {
  signUp: (email, password, name) => run(() => auth.signUp.email({ email, password, name })),
  signIn: (email, password) => run(() => auth.signIn.email({ email, password })),
  verifyEmail: (email, otp) => run(() => auth.emailOtp.verifyEmail({ email, otp })),
  sendVerificationCode: (email) => run(() => auth.emailOtp.sendVerificationOtp({ email, type: 'email-verification' })),
  sendResetCode: (email) => run(() => auth.emailOtp.sendVerificationOtp({ email, type: 'forget-password' })),
  resetPassword: (email, otp, password) => run(() => auth.emailOtp.resetPassword({ email, otp, password })),
  signOut: () => run(() => auth.signOut()),
  getSession: () => run(() => auth.getSession()),
  rpc: (fn, args) => run(() => client.rpc(fn, args)),
  selectLibraries: () => run(() =>
    client.from('libraries').select('id, name, created_at').order('created_at', { ascending: true })),

  // Rangement : pièces, armoires, étagères (la RLS ne renvoie que les lignes de mes librairies).
  selectRooms: (libraryId) => run(() =>
    client.from('rooms').select('id, name, sort_order').eq('library_id', libraryId).order('sort_order', { ascending: true })),
  selectCabinets: (roomIds) => run(() =>
    client.from('cabinets').select('id, room_id, name, sort_order, shelf_width_cm').in('room_id', roomIds).order('sort_order', { ascending: true })),
  selectShelves: (cabinetIds) => run(() =>
    client.from('shelves').select('id, cabinet_id, width_cm, sort_order').in('cabinet_id', cabinetIds).order('sort_order', { ascending: true })),
  selectCopyShelves: (shelfIds) => run(() =>
    client.from('copies').select('shelf_id, book_id, thickness_cm').in('shelf_id', shelfIds).range(0, 9999)),

  // Livres et exemplaires.
  selectBookPages: (bookIds) => run(() =>
    client.from('books').select('id, pages').in('id', bookIds).range(0, 9999)),
  selectBookByIsbn: (isbn) => run(() =>
    client.from('books').select('id, isbn, title, authors, cover_url, pages, source').eq('isbn', isbn).maybeSingle()),
  insertBook: (book) => run(() =>
    client.from('books').insert(book).select('id, isbn, title, authors, cover_url, pages, source').single()),
  countCopiesOfBook: (libraryId, bookId) => run(() =>
    client.from('copies').select('id').eq('library_id', libraryId).eq('book_id', bookId)),
  insertCopy: (copy) => run(() => client.from('copies').insert(copy).select('id').single()),
  // Mes livres (étape 7) : tous les exemplaires de la librairie, puis leurs fiches.
  selectCopies: (libraryId) => run(() =>
    client.from('copies').select('id, book_id, shelf_id, thickness_cm, created_at').eq('library_id', libraryId)
      .order('created_at', { ascending: true }).range(0, 9999)),
  selectBooks: (bookIds) => run(() =>
    client.from('books').select('id, isbn, title, authors, cover_url, pages, source').in('id', bookIds).range(0, 9999)),
  // Partage (étape 8) : invitations en attente d'une librairie (propriétaire seulement, par la RLS).
  selectPendingInvitations: (libraryId) => run(() =>
    client.from('invitations').select('id, email, token, created_at').eq('library_id', libraryId)
      .eq('status', 'pending').order('created_at', { ascending: true })),
  // Écritures : renvoient la ligne (insert) ou la liste des lignes touchées (update, delete).
  // Une liste vide = rien n'a été touché (ligne absente ou non visible par la RLS).
  insertRow: (table, row) => run(() => client.from(table).insert(row).select('id').single()),
  updateRow: (table, id, patch) => run(() => client.from(table).update(patch).eq('id', id).select('id')),
  deleteRow: (table, id) => run(() => client.from(table).delete().eq('id', id).select('id')),
};
