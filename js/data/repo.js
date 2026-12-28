// Seule porte d'accès aux données pour le reste de l'appli.
import { neon } from './neon-repo.js';
import { SHELF_COUNT, parseShelfCount } from '../domain/shelves.js';
import { normalizeIsbn } from '../books/isbn.js';
import { parseProfileCode } from '../domain/sharing.js';
import { askByNuageCode } from '../sso.js';
import { ON_SERVER } from '../config.js';

// Traduit n'importe quelle erreur en un code stable que l'interface sait afficher.
export function toCode(e) {
  const text = `${e?.code ?? ''} ${e?.message ?? ''} ${e?.status ?? ''}`.toLowerCase();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'network';
  if (e instanceof TypeError || /failed to fetch|networkerror|load failed|network request/.test(text)) return 'network';
  // Amis et prêts (0.11.0).
  if (/user_not_found/.test(text)) return 'user_not_found';
  if (/nuage_link/.test(text)) return 'nuage_link';
  if (/nuage_down/.test(text)) return 'nuage_down';
  if (/requests_off/.test(text)) return 'requests_off';
  if (/username_taken/.test(text)) return 'username_taken';
  if (/bad_username/.test(text)) return 'bad_username';
  if (/not_friend/.test(text)) return 'not_friend';
  if (/link_invalid/.test(text)) return 'link_invalid';
  if (/own_link/.test(text)) return 'own_link';
  if (/not_host/.test(text)) return 'not_host';
  if (/self_friend/.test(text)) return 'self_friend';
  if (/already_lent/.test(text)) return 'already_lent';
  if (/already_asked/.test(text)) return 'already_asked';
  if (/too_soon/.test(text)) return 'too_soon';
  if (/no_account/.test(text)) return 'no_account';
  if (/bad_date/.test(text)) return 'bad_date';
  // Partage (étape 8) : messages à préfixe stable (migration 20261218100000). Avant « forbidden ».
  if (/already_member/.test(text)) return 'already_member';
  if (/bad_email/.test(text)) return 'bad_email';
  if (/invitation_wrong_email/.test(text)) return 'invitation_wrong_email';
  if (/invitation_invalid/.test(text)) return 'invitation_invalid';
  if (/email_not_verified:/.test(text)) return 'email_not_verified';
  // Étagères (étape 6) : la base répond avec des messages à préfixe stable (migration 20261203150000).
  if (/not_empty:\s*shelves=/.test(text)) return 'shelves_not_empty';
  if (/not_last/.test(text)) return 'not_last';
  if (/max_shelves/.test(text)) return 'max_shelves';
  if (/bad_shelf_count/.test(text)) return 'bad_shelf_count';
  if (/isbn_required/.test(text)) return 'bad_isbn';
  if (/title_empty/.test(text)) return 'title_empty';
  if (/bad_width/.test(text)) return 'bad_width';
  if (/bad_name/.test(text)) return 'name_empty';
  if (/not_found|p0002/.test(text)) return 'not_found';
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
    // « not_empty: shelves=5,6 » → numéros des étagères qui contiennent des livres.
    const shelves = e?.shelves ?? (/shelves=([0-9,]+)/.exec(String(e?.message ?? ''))?.[1] || '').split(',').filter(Boolean).map(Number);
    if (shelves.length) err.shelves = shelves;
    err.__code = err.code;   // un appel imbriqué (wrap dans wrap) garde le code d'origine
    throw err;
  }
}

// Rangement : pièces et armoires se créent, se renomment et se suppriment ; les étagères n'existent que
// par le nombre choisi pour leur armoire (numérotées par la base, jamais créées ni supprimées une à une).
const KINDS = {
  room: { table: 'rooms' },
  cabinet: { table: 'cabinets' },
};
export const SHELF_WIDTH = { min: 1, max: 500, default: 80 };
export { SHELF_COUNT };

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
  // Partage (étape 8) : toutes mes librairies (la personnelle d'abord), avec mon rôle dans chacune.
  // ensure_personal_library d'abord : un nouveau compte a toujours sa librairie.
  async loadLibraries(defaultName) {
    return wrap(async () => {
      await neon.rpc('ensure_personal_library', { p_name: defaultName });
      const libs = (await neon.rpc('my_libraries', {})) || [];
      return libs.map((l) => ({
        id: l.id, name: l.name, role: l.role, isOwner: l.role === 'owner', isPersonal: !!l.is_personal,
        ownerName: l.owner_name || '', memberCount: Number(l.member_count) || 1,
        sharedSpace: !!l.shared_space, sharedWith: l.shared_with || '',
      }));
    });
  },
  listMembers: (libraryId) => wrap(async () => ((await neon.rpc('library_members_list', { p_library_id: libraryId })) || [])
    .map((m) => ({ userId: m.user_id, name: m.name, email: m.email, role: m.role, isMe: !!m.is_me }))),
  // Partage simplifié (0.24.0) : cabinetId null = toute la maison.
  mySharing: () => wrap(async () => ((await neon.rpc('my_sharing', {})) || []).map((r) => ({
    libraryId: r.library_id, cabinetId: r.cabinet_id || null, host: r.host, hostName: r.host_name, userId: r.user_id, name: r.name, whole: !!r.whole_home,
  }))),
  shareWith: (friendId, cabinetId = null) => wrap(() => neon.rpc('share_with', { p_friend: friendId, p_cabinet: cabinetId })),
  stopSharing: (userId, cabinetId = null) => wrap(() => neon.rpc('stop_sharing', { p_user: userId, p_cabinet: cabinetId })),
  leaveSharing: (hostId, cabinetId = null) => wrap(() => neon.rpc('leave_sharing', { p_host: hostId, p_cabinet: cabinetId })),
  // Liens d'invitation : scope 'friend' | 'home' | 'cabinet'. Renvoie le code.
  createShareLink: (scope, cabinetId = null) => wrap(() => neon.rpc('create_share_link', { p_scope: scope, p_cabinet: cabinetId })),
  // Ce que montre un lien, avec ou sans compte (anon) ; null si le code n'existe pas.
  shareLinkInfo: (code, { anon = false } = {}) => wrap(async () => {
    const r = ((await (anon ? neon.anonRpc : neon.rpc)('share_link_info', { p_code: code })) || [])[0];
    return r ? { scope: r.scope, host: r.host_name, cabinet: r.cabinet_name || '', state: r.state, books: Number(r.books) || 0, covers: r.covers || [] } : null;
  }),
  acceptShareLink: (code) => wrap(() => neon.rpc('accept_share_link', { p_code: code })),
  // Anciennes invitations par e-mail (encore valables 14 jours). Ce que montre un lien : null si le lien n'existe pas.
  invitationInfo: (token) => wrap(async () => {
    const r = ((await neon.rpc('invitation_info', { p_token: token })) || [])[0];
    return r ? { libraryId: r.library_id, libraryName: r.library_name, ownerName: r.owner_name, email: r.email, state: r.state, emailMatches: !!r.email_matches } : null;
  }),
  myInvitations: () => wrap(async () => ((await neon.rpc('my_invitations', {})) || [])
    .map((i) => ({ token: i.token, libraryId: i.library_id, libraryName: i.library_name, ownerName: i.owner_name }))),
  acceptInvitation: (token) => wrap(() => neon.rpc('accept_invitation', { p_token: token })),
  declineInvitation: (token) => wrap(() => neon.rpc('decline_invitation', { p_token: token })),
  // Arbre complet de la librairie : pièces > armoires > étagères (+ nombre de livres par étagère).
  async loadStructure(libraryId) {
    return wrap(async () => {
      const rooms = (await neon.selectRooms(libraryId)) || [];
      const cabinets = rooms.length ? (await neon.selectCabinets(rooms.map((r) => r.id))) || [] : [];
      const shelves = cabinets.length ? (await neon.selectShelves(cabinets.map((c) => c.id))) || [] : [];
      return {
        rooms: rooms.map((r) => ({
          id: r.id, name: r.name,
          cabinets: cabinets.filter((c) => c.room_id === r.id).map((c) => ({
            id: c.id, name: c.name, roomId: r.id, order: c.sort_order, shelfWidth: Number(c.shelf_width_cm), hidden: !!c.hidden_from_friends,
            shelves: shelves.filter((s) => s.cabinet_id === c.id).map((s) => ({
              // number = sort_order (1, 2, 3…) : le nom affiché est calculé par l'interface, jamais lu en base.
              id: s.id, number: s.sort_order, width: Number(s.width_cm),
            })),
          })),
        })),
      };
    });
  },
  // sort_order des pièces et des armoires est rempli par la base (ordre de création).
  createRoom: (libraryId, { name } = {}) => wrap(async () => {
    const res = await neon.insertRow(KINDS.room.table, { library_id: libraryId, name: cleanName(name) });
    return res.id;
  }),
  // Crée l'armoire ET ses étagères en une seule opération côté base (fonction create_cabinet) :
  // « Étagère 1 » à « Étagère N », toutes à la largeur commune.
  createCabinet: (roomId, { name, shelfCount, width } = {}) => wrap(async () => {
    const n = parseShelfCount(shelfCount);
    if (n == null) throw bad('bad_shelf_count');
    return neon.rpc('create_cabinet', { p_room_id: roomId, p_name: cleanName(name), p_shelf_count: n, p_width_cm: cleanWidth(width) });
  }),
  // Renommer une pièce ou une armoire (une étagère n'a pas de nom propre).
  updateNode: (kind, id, { name } = {}) => wrap(async () => {
    if (!KINDS[kind]) throw bad('unknown');
    touched(await neon.updateRow(KINDS[kind].table, id, { name: cleanName(name) }));
  }),
  // Seule modification possible d'une étagère : sa largeur.
  updateShelfWidth: (id, width) => wrap(async () => {
    touched(await neon.updateRow('shelves', id, { width_cm: cleanWidth(width) }));
  }),
  // Change le nombre d'étagères : ajout à la suite (largeur commune de l'armoire) ou retrait des dernières,
  // seulement si elles sont vides. Sinon l'erreur 'shelves_not_empty' porte la liste des numéros (err.shelves).
  setShelfCount: (cabinetId, count) => wrap(async () => {
    const n = parseShelfCount(count);
    if (n == null) throw bad('bad_shelf_count');
    await neon.rpc('set_shelf_count', { p_cabinet_id: cabinetId, p_count: n });
  }),
  deleteNode: (kind, id) => wrap(async () => {
    if (!KINDS[kind]) throw bad('unknown');
    touched(await neon.deleteRow(KINDS[kind].table, id));
  }),

  // ---- Amis, prêts, demandes, notifications (0.11.0) : tout passe par des fonctions de la base ----
  // Ajouter un ami par e-mail, pseudo (@facultatif) ou code ami (0.12.0), sinon par code nuagepean (0.26.0).
  // Renvoie { state, name } : sent | accepted | already, ou pour un code nuagepean envoyee | amis | deja_amis | …
  addFriend: (who) => wrap(async () => {
    const w = String(who ?? '').trim();
    if (!w) throw bad('friend_empty');
    if (/^[^@\s]+@/.test(w) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(w)) throw bad('bad_email');
    const code = parseProfileCode(w);
    try {
      // Lien nuagepean collé : seul le code compte.
      return { state: await neon.rpc('add_friend', { p_email: code && /[?&]code=/.test(w) ? code : w }), name: '' };
    } catch (e) {
      if (!code || !ON_SERVER || toCode(e) !== 'user_not_found') throw e;
      const r = await askByNuageCode(code);
      return { state: r.etat, name: r.nom || '' };
    }
  }),
  myProfile: () => wrap(async () => {
    const r = ((await neon.rpc('my_profile', {})) || [])[0] || {};
    return { code: r.friend_code || '', username: r.username || '', shareBooks: r.share_books !== false, allowRequests: r.allow_requests !== false };
  }),
  // Réglages des amis (0.15.0) : null = inchangé.
  setFriendSettings: ({ shareBooks = null, allowRequests = null } = {}) => wrap(() =>
    neon.rpc('set_friend_settings', { p_share_books: shareBooks, p_allow_requests: allowRequests })),
  setUsername: (name) => wrap(() => neon.rpc('set_username', { p_username: String(name ?? '').trim() })),
  myFriends: () => wrap(async () => ((await neon.rpc('my_friends', {})) || []).map((f) => ({
    id: f.friendship_id, userId: f.user_id, name: f.name, email: f.email, username: f.username || '', state: f.state, since: f.since, books: f.books == null ? null : Number(f.books), asksOk: f.asks_ok !== false,
  }))),
  answerFriend: (id, accept) => wrap(() => neon.rpc('answer_friend', { p_friendship_id: id, p_accept: !!accept })),
  removeFriend: (id) => wrap(() => neon.rpc('remove_friend', { p_friendship_id: id })),
  // Bibliothèque d'un ami (lecture seule) : meubles visibles et livres.
  friendLibrary: (userId) => wrap(async () => {
    const [shelves, books] = await Promise.all([neon.rpc('friend_shelves', { p_friend: userId }), neon.rpc('friend_books', { p_friend: userId })]);
    return { shelves: shelves || [], books: books || [] };
  }),
  // Ranger un exemplaire sur une étagère d'une autre de mes librairies (meuble partagé).
  moveCopyTo: (copyId, libraryId, shelfId, position) => wrap(async () => {
    touched(await neon.updateRow('copies', copyId, { library_id: libraryId, shelf_id: shelfId || null, position: shelfId ? position : null }));
  }),
  setCopyHidden: (copyId, hidden) => wrap(async () => {
    touched(await neon.updateRow('copies', copyId, { hidden_from_friends: !!hidden }));
  }),
  // Ordre des meubles (0.14.0) : [{ id, sort }] ; sort_order est modifiable par le propriétaire.
  setCabinetOrder: (list) => wrap(async () => {
    for (const { id, sort } of list) touched(await neon.updateRow('cabinets', id, { sort_order: sort }));
  }),
  setCabinetHidden: (cabinetId, hidden) => wrap(async () => {
    touched(await neon.updateRow('cabinets', cabinetId, { hidden_from_friends: !!hidden }));
  }),
  libraryLoans: (libraryId) => wrap(async () => ((await neon.rpc('library_loans', { p_library_id: libraryId })) || []).map((l) => ({
    id: l.loan_id, copyId: l.copy_id, borrower: l.borrower, name: l.borrower_name, lentOn: l.lent_on, returnAsked: l.return_asked,
    // Prêt hors appli noté par quelqu'un d'autre sur son livre (meuble partagé) : nom et note absents.
    note: l.note || null, mine: l.can_manage !== false,
  }))),
  lendCopy: (copyId, { friendId = null, name = null, date = null, note = null } = {}) => wrap(() =>
    neon.rpc('lend_copy', { p_copy_id: copyId, p_friend: friendId, p_name: name, p_date: date, p_note: note })),
  updateLoan: (loanId, { name, note = null }) => wrap(() => neon.rpc('update_loan', { p_loan_id: loanId, p_name: name, p_note: note })),
  // Noms déjà saisis pour des prêts hors appli, le plus récent d'abord.
  loanNames: () => wrap(async () => ((await neon.rpc('my_loan_names', {})) || []).map((n) => n.name)),
  returnLoan: (loanId) => wrap(() => neon.rpc('return_loan', { p_loan_id: loanId })),
  askReturn: (loanId, message = null) => wrap(() => neon.rpc('ask_return', { p_loan_id: loanId, p_message: message })),
  myBorrowed: () => wrap(async () => ((await neon.rpc('my_borrowed', {})) || []).map((l) => ({
    id: l.loan_id, lender: l.lender, lenderName: l.lender_name, lentOn: l.lent_on,
    book: { id: l.book_id, isbn: l.isbn, title: l.title, authors: l.authors || [], cover_url: l.cover_url },
  }))),
  requestLoan: (copyId, message = null) => wrap(() => neon.rpc('request_loan', { p_copy_id: copyId, p_message: message })),
  myLoanRequests: () => wrap(async () => ((await neon.rpc('my_loan_requests', {})) || []).map((q) => ({
    id: q.request_id, incoming: !!q.incoming, copyId: q.copy_id, other: q.other, otherName: q.other_name, message: q.message,
    createdAt: q.created_at, lent: !!q.lent, book: { id: q.book_id, isbn: q.isbn, title: q.title, authors: q.authors || [], cover_url: q.cover_url },
  }))),
  answerLoanRequest: (id, accept) => wrap(() => neon.rpc('answer_loan_request', { p_request_id: id, p_accept: !!accept })),
  notifications: () => wrap(async () => ((await neon.rpc('my_notifications', {})) || []).map((n) => ({
    id: n.id, kind: n.kind, actor: n.actor_name, book: n.book_title, refId: n.ref_id, message: n.message, at: n.created_at, read: !!n.read,
  }))),
  unreadCount: () => wrap(async () => Number(await neon.rpc('unread_count', {})) || 0),
  markNotificationsRead: () => wrap(() => neon.rpc('mark_notifications_read', {})),
  // Notifications sur le téléphone (0.13.0, serveur seulement).
  pushPublicKey: () => wrap(async () => (await neon.rpc('push_public_key', {})) || null),
  savePushSubscription: ({ endpoint, p256dh, auth, lang }) => wrap(() =>
    neon.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_lang: lang })),
  deletePushSubscription: (endpoint) => wrap(() => neon.rpc('delete_push_subscription', { p_endpoint: endpoint })),
  myReads: () => wrap(async () => (await neon.rpc('my_reads', {})) || []),
  setRead: (bookId, read) => wrap(() => neon.rpc('set_read', { p_book_id: bookId, p_read: !!read })),
  // Administration : comptes, chiffres, annonce.

  // Livres introuvables : signalement par l'utilisateur, liste et suivi pour l'administrateur.
  reportMissing: (isbn, note = null) => wrap(async () => { await neon.rpc('report_missing', { p_isbn: isbn, p_note: note }); }),

  // Base commune des livres (books) : une fiche par ISBN, lue avant tout catalogue extérieur (D-014, D-041).
  findBookByIsbn: (isbn) => wrap(async () => toBook(await neon.selectBookByIsbn(isbn))),
  // Enregistre la fiche si l'ISBN n'est pas encore au catalogue ; renvoie la fiche de la base.
  saveBook: (draft) => wrap(async () => {
    const row = cleanBook(draft);
    const existing = await neon.selectBookByIsbn(row.isbn);
    if (existing) return toBook(existing);
    try {
      return toBook(await neon.insertBook(row));
    } catch (e) {
      // Ajouté entre-temps par un autre compte (ISBN unique) : on relit la fiche.
      if (/23505|duplicate key|unique/i.test(`${e?.code} ${e?.message}`)) {
        const again = await neon.selectBookByIsbn(row.isbn);
        if (again) return toBook(again);
      }
      throw e;
    }
  }),
  // Corriger une fiche, pour tous les comptes : changes = seulement les champs modifiés (domain/bookedit.js).
  updateBook: (bookId, changes) => wrap(async () => toBook(await neon.rpc('update_book', { p_book_id: bookId, p_changes: changes }))),
  // Ranger dans la base ce que les catalogues ont répondu (champs vides seulement). done : tous ont répondu.
  saveBookDetails: (bookId, d, done) => wrap(async () => toBook(await neon.rpc('save_book_details', {
    p_book_id: bookId, p_publisher: d.publisher || null, p_year: Number(d.year) || null, p_collection: d.collection || null,
    p_summary: d.summary || null, p_summary_source: d.summary ? d.summarySource : null, p_done: !!done,
  }))),
  // Nombre d'exemplaires de ce livre déjà présents dans la librairie (doublon).
  countCopies: (libraryId, bookId) => wrap(async () => ((await neon.countCopiesOfBook(libraryId, bookId)) || []).length),
  // shelfId vide = livre non rangé (D-012) ; position = place sur l'étagère (0 à gauche).
  addCopy: ({ libraryId, bookId, shelfId = null, position = null }) => wrap(async () => {
    const res = await neon.insertCopy({ library_id: libraryId, book_id: bookId, shelf_id: shelfId, position: shelfId ? position : null });
    return res.id;
  }),

  // Mes livres (étape 7) : exemplaires + fiches + arbre de rangement (pour l'emplacement en toutes lettres).
  // Les fiches sont lues par paquets de 100 identifiants (URL de la Data API raisonnable).
  loadMyBooks: (libraryId) => wrap(async () => {
    const [copies, tree] = await Promise.all([neon.selectCopies(libraryId), repo.loadStructure(libraryId)]);
    const ids = [...new Set((copies || []).map((c) => c.book_id))];
    const books = [];
    for (let i = 0; i < ids.length; i += 100) books.push(...((await neon.selectBooks(ids.slice(i, i + 100))) || []));
    return { copies: copies || [], books: books.map(toBook), tree };
  }),
  // Déplacer un exemplaire : shelfId vide = sans emplacement (« ranger plus tard »).
  moveCopy: (copyId, shelfId) => wrap(async () => {
    touched(await neon.updateRow('copies', copyId, { shelf_id: shelfId || null }));
  }),
  // Ranger un exemplaire à une place précise d'une étagère (position : 0, 1, 2… de gauche à droite).
  placeCopy: (copyId, shelfId, position) => wrap(async () => {
    touched(await neon.updateRow('copies', copyId, { shelf_id: shelfId || null, position: shelfId ? position : null }));
  }),
  // Nouvel ordre d'une étagère : [{ id, position }] (seules les places qui changent sont envoyées).
  setPositions: (list) => wrap(async () => {
    for (const { id, position } of list) touched(await neon.updateRow('copies', id, { position }));
  }),
  // Déplacer un meuble dans une autre pièce (même librairie, vérifié par la base).
  moveCabinet: (cabinetId, roomId) => wrap(async () => {
    touched(await neon.updateRow('cabinets', cabinetId, { room_id: roomId }));
  }),
  // Retirer un exemplaire de la librairie. La fiche du livre reste au catalogue commun (D-014).
  removeCopy: (copyId) => wrap(async () => {
    touched(await neon.deleteRow('copies', copyId));
  }),
};

function toBook(r) {
  if (!r) return null;
  return {
    id: r.id, isbn: r.isbn, title: r.title, authors: r.authors || [], cover_url: r.cover_url, pages: r.pages, source: r.source,
    publisher: r.publisher || null, year: r.published_year || null, collection: r.collection || null,
    summary: r.summary || null, summarySource: r.summary_source || null, detailsAt: r.details_at || null,
  };
}

// Fiche propre avant envoi : mêmes règles que la base (DATABASE.md § 3).
function cleanBook(d) {
  const title = String(d?.title ?? '').trim().slice(0, 500);
  if (!title) throw bad('title_empty');
  const isbn = normalizeIsbn(d?.isbn);   // obligatoire (D-041)
  if (!isbn) throw bad('bad_isbn');
  const pages = Number.isInteger(d?.pages) && d.pages >= 1 && d.pages <= 20000 ? d.pages : null;
  const cover = /^https:\/\//.test(d?.cover_url ?? '') ? d.cover_url : null;
  const authors = (d?.authors || []).map((a) => String(a).trim()).filter(Boolean).slice(0, 20);
  const source = ['bnf', 'openlibrary', 'googlebooks', 'web', 'manual'].includes(d?.source) ? d.source : 'manual';
  return { isbn, title, authors, pages, cover_url: cover, source };
}
