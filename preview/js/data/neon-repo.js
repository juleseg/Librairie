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

// Fiche complète de la base commune (0.22.0).
const BOOK = 'id, isbn, title, authors, cover_url, pages, source, publisher, published_year, collection, summary, summary_source, details_at';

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
  // Sans compte (lien d'invitation ouvert avant la connexion) : appel direct, le SDK exige une session.
  async anonRpc(fn, args) {
    const res = await fetch(`${DATA_API_URL}/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw Object.assign(new Error(body?.message || 'rpc'), { status: res.status, code: body?.code });
    return body;
  },

  // Rangement : pièces, armoires, étagères (la RLS ne renvoie que les lignes de mes librairies).
  selectRooms: (libraryId) => run(() =>
    client.from('rooms').select('id, name, sort_order').eq('library_id', libraryId).order('sort_order', { ascending: true })),
  // hidden_from_friends (0.11.0) : relu sans cette colonne si la base n'est pas encore à jour.
  selectCabinets: (roomIds) => run(() =>
    client.from('cabinets').select('id, room_id, name, sort_order, shelf_width_cm, hidden_from_friends').in('room_id', roomIds).order('sort_order', { ascending: true }))
    .catch(() => run(() => client.from('cabinets').select('id, room_id, name, sort_order, shelf_width_cm').in('room_id', roomIds).order('sort_order', { ascending: true }))),
  selectShelves: (cabinetIds) => run(() =>
    client.from('shelves').select('id, cabinet_id, width_cm, sort_order').in('cabinet_id', cabinetIds).order('sort_order', { ascending: true })),

  // Livres et exemplaires.
  selectBookByIsbn: (isbn) => run(() =>
    client.from('books').select(BOOK).eq('isbn', isbn).maybeSingle()),
  insertBook: (book) => run(() =>
    client.from('books').insert(book).select(BOOK).single()),
  countCopiesOfBook: (libraryId, bookId) => run(() =>
    client.from('copies').select('id').eq('library_id', libraryId).eq('book_id', bookId)),
  insertCopy: (copy) => run(() => client.from('copies').insert(copy).select('id').single()),
  // Mes livres (étape 7) : tous les exemplaires de la librairie, puis leurs fiches.
  // hidden_from_friends (0.14.0) : relu sans la colonne si la base n'est pas encore à jour.
  selectCopies: (libraryId) => run(() =>
    client.from('copies').select('id, book_id, shelf_id, position, created_at, hidden_from_friends, added_by').eq('library_id', libraryId)
      .order('created_at', { ascending: true }).range(0, 9999))
    .catch(() => run(() => client.from('copies').select('id, book_id, shelf_id, position, created_at').eq('library_id', libraryId)
      .order('created_at', { ascending: true }).range(0, 9999))),
  selectBooks: (bookIds) => run(() =>
    client.from('books').select(BOOK).in('id', bookIds).range(0, 9999)),
  // Écritures : renvoient la ligne (insert) ou la liste des lignes touchées (update, delete).
  // Une liste vide = rien n'a été touché (ligne absente ou non visible par la RLS).
  insertRow: (table, row) => run(() => client.from(table).insert(row).select('id').single()),
  updateRow: (table, id, patch) => run(() => client.from(table).update(patch).eq('id', id).select('id')),
  deleteRow: (table, id) => run(() => client.from(table).delete().eq('id', id).select('id')),
};
