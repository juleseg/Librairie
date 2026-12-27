// Ce que l'interface sait de la librairie ouverte : meubles, étagères et livres, gardés en mémoire.
// Chargé une fois à l'ouverture, puis tenu à jour après chaque écriture (qui passe toujours par repo.js).
import { repo } from './repo.js';
import { fetchDetails } from '../books/details.js';
import { shareInfo } from '../domain/sharing.js';

export const DEFAULT_SHELF_WIDTH = 80;   // la largeur n'est plus utilisée (épaisseur abandonnée), mais la base la demande

// spaces : toutes les autres librairies où je range (meubles partagés à part, maisons d'amis), affichées
// avec la mienne : leurs pièces suivent les miennes dans L.rooms. Qui partage quoi : L.sharing.
export function createLibrary(lib, spaces = []) {
  const libs = () => [lib, ...L.spaces];
  const pending = new Map();   // bookId → recherche en cours dans les catalogues
  let stopped = false;
  const tag = (rooms, sp) => rooms.map((r) => ({ ...r, libId: sp ? sp.id : lib.id }));
  const L = {
    lib,
    spaces,
    rooms: [],       // [{ id, name, libId, cabinets: [{ id, name, roomId, shelves: [{ id, number }] }] }]
    items: [],       // [{ copyId, libraryId, shelfId, position, createdAt, book, loan, hidden, addedBy }]  loan : prêt en cours ou null
    reads: new Map(), // bookId → date de lecture (« Lu », propre au compte)
    people: new Map(), // userId → nom, pour ceux avec qui je range (« À Oriane » sur la fiche)
    sharing: [],     // lignes de my_sharing()
    me: null,

    async load() {
      const all = libs();
      const [parts, loans, reads, members, sharing] = await Promise.all([
        Promise.all(all.map((l) => repo.loadMyBooks(l.id))),
        // Prêts et « Lu » : facultatifs (une base pas encore à jour ne bloque pas l'appli).
        Promise.all(all.map((l) => repo.libraryLoans(l.id).catch(() => []))).then((x) => x.flat()),
        repo.myReads().catch(() => []),
        Promise.all(all.map((l) => repo.listMembers(l.id).catch(() => []))).then((x) => x.flat()),
        repo.mySharing().catch(() => []),
      ]);
      const loanOf = new Map(loans.map((l) => [l.copyId, l]));
      L.people = new Map(members.map((m) => [m.userId, m.name]));
      L.me = members.find((m) => m.isMe)?.userId || L.me;
      L.sharing = sharing;
      L.rooms = parts.flatMap((p, i) => tag(p.tree.rooms, i ? L.spaces[i - 1] : null));
      L.items = parts.flatMap((p, i) => {
        const byId = new Map(p.books.map((b) => [b.id, b]));
        return p.copies.filter((c) => byId.has(c.book_id)).map((c) => ({
          copyId: c.id, libraryId: all[i].id, shelfId: c.shelf_id ?? null, position: c.position ?? null, createdAt: c.created_at,
          book: byId.get(c.book_id), loan: loanOf.get(c.id) || null, hidden: !!c.hidden_from_friends, addedBy: c.added_by || null,
        }));
      });
      L.reads = new Map(reads.map((r) => [r.book_id, r.read_on]));
    },
    async reloadLoans() {
      const loans = (await Promise.all(libs().map((l) => repo.libraryLoans(l.id)))).flat();
      const loanOf = new Map(loans.map((l) => [l.copyId, l]));
      for (const it of L.items) it.loan = loanOf.get(it.copyId) || null;
    },
    async reloadTree() {
      const trees = await Promise.all(libs().map((l) => repo.loadStructure(l.id)));
      L.rooms = trees.flatMap((tr, i) => tag(tr.rooms, i ? L.spaces[i - 1] : null));
    },
    // Librairie d'une étagère (la mienne ou un lieu partagé).
    libOfShelf(shelfId) { return (shelfId && L.place(shelfId)?.room.libId) || lib.id; },
    // Livre ajouté par quelqu'un d'autre (meuble partagé) : son nom, sinon null.
    ownerName(it) { return it?.addedBy && L.me && it.addedBy !== L.me ? (L.people.get(it.addedBy) || null) : null; },

    // Partage d'un meuble, ou de ma maison (sans argument) : voir shareInfo. null si rien n'est partagé.
    shareOf(c) { return shareInfo(L.sharing, L.me, L.room(c.roomId)?.libId, c.id); },
    homeShare() { return shareInfo(L.sharing, L.me, lib.id); },
    isMine(c) { return L.shareOf(c)?.mine ?? L.room(c.roomId)?.libId === lib.id; },
    // Un livre de quelqu'un d'autre ne se range que là où cette personne le voit aussi.
    canHold(c, it) {
      if (!it || !L.ownerName(it)) return true;
      const sh = L.shareOf(c);
      return !!sh && sh.others.some((p) => p.userId === it.addedBy);
    },

    cabinets() { return L.rooms.flatMap((r) => r.cabinets); },
    cabinet(id) { return L.cabinets().find((c) => c.id === id) || null; },
    room(id) { return L.rooms.find((r) => r.id === id) || null; },
    // shelfId → { room, cabinet, shelf }
    place(shelfId) {
      for (const room of L.rooms) for (const cabinet of room.cabinets) {
        const shelf = cabinet.shelves.find((s) => s.id === shelfId);
        if (shelf) return { room, cabinet, shelf };
      }
      return null;
    },
    item(copyId) { return L.items.find((i) => i.copyId === copyId) || null; },
    findByIsbn(isbn) { return L.items.find((i) => i.book.isbn === isbn) || null; },
    // Livres d'une étagère, de gauche à droite : position, puis ordre d'ajout.
    // Un livre prêté garde sa place mais n'est pas sur l'étagère (il est chez quelqu'un).
    onShelf(shelfId) {
      const big = Number.MAX_SAFE_INTEGER;
      return L.items.filter((i) => i.shelfId === shelfId && !i.loan)
        .sort((a, b) => (a.position ?? big) - (b.position ?? big) || String(a.createdAt).localeCompare(String(b.createdAt)));
    },
    inCabinet(cabinetId) {
      const ids = new Set(L.cabinet(cabinetId)?.shelves.map((s) => s.id));
      return L.items.filter((i) => ids.has(i.shelfId) && !i.loan).length;
    },
    unplaced() { return L.items.filter((i) => !i.loan && (!i.shelfId || !L.place(i.shelfId))); },
    lent() { return L.items.filter((i) => i.loan).sort((a, b) => String(a.loan.lentOn).localeCompare(String(b.loan.lentOn))); },
    isRead(bookId) { return L.reads.has(bookId); },
    nextPosition(shelfId) {
      return L.onShelf(shelfId).reduce((m, i) => Math.max(m, i.position ?? -1), -1) + 1;
    },

    // ---- Écritures ----
    async addBook(book, shelfId = null) {
      const position = shelfId ? L.nextPosition(shelfId) : null;
      const libraryId = L.libOfShelf(shelfId);
      const copyId = await repo.addCopy({ libraryId, bookId: book.id, shelfId, position });
      const it = { copyId, libraryId, shelfId, position, createdAt: new Date().toISOString(), book, addedBy: L.me };
      L.items.push(it);
      return it;
    },
    // Vers une étagère d'une autre librairie (meuble partagé ou retour chez moi) : le livre change de librairie.
    async move(copyId, shelfId) {
      const it = L.item(copyId);
      const position = shelfId ? L.nextPosition(shelfId) : null;
      const libraryId = shelfId ? L.libOfShelf(shelfId) : it.libraryId;
      if (libraryId !== it.libraryId) await repo.moveCopyTo(copyId, libraryId, shelfId, position);
      else await repo.placeCopy(copyId, shelfId, position);
      Object.assign(it, { shelfId, position, libraryId });
    },
    async restore(copyId, shelfId, position) {
      const it = L.item(copyId);
      const libraryId = shelfId ? L.libOfShelf(shelfId) : it.libraryId;
      if (libraryId !== it.libraryId) await repo.moveCopyTo(copyId, libraryId, shelfId, position);
      else await repo.placeCopy(copyId, shelfId, position);
      Object.assign(it, { shelfId, position, libraryId });
    },
    async remove(copyId) {
      await repo.removeCopy(copyId);
      L.items = L.items.filter((i) => i.copyId !== copyId);
    },
    // Nouvel ordre d'une étagère (liste des copyId de gauche à droite) : on n'écrit que ce qui change.
    async reorder(shelfId, copyIds) {
      const changes = [];
      copyIds.forEach((id, position) => {
        const it = L.item(id);
        if (it && it.position !== position) { changes.push({ id, position }); it.position = position; }
      });
      if (changes.length) await repo.setPositions(changes);
    },
    // ---- Prêts ----
    async lend(copyId, who) {
      await repo.lendCopy(copyId, who);
      await L.reloadLoans();
    },
    // Corriger le nom ou la note d'un prêt hors appli.
    async updateLoan(copyId, who) {
      await repo.updateLoan(L.item(copyId).loan.id, who);
      await L.reloadLoans();
    },
    async giveBack(copyId) {
      const it = L.item(copyId);
      await repo.returnLoan(it.loan.id);
      it.loan = null;
    },
    // ---- Base commune des livres (0.22.0) ----
    // Fiche relue de la base : même livre mis à jour partout à l'écran.
    applyBook(oldId, fresh) {
      for (const it of L.items) if (it.book.id === oldId) it.book = fresh;
      if (fresh.id !== oldId && L.reads.has(oldId)) {   // ancienne fiche sans ISBN fondue dans la fiche commune
        if (!L.reads.has(fresh.id)) L.reads.set(fresh.id, L.reads.get(oldId));
        L.reads.delete(oldId);
      }
      return fresh;
    },
    async updateBook(bookId, changes) {
      return L.applyBook(bookId, await repo.updateBook(bookId, changes));
    },
    // Résumé, éditeur, année, collection : dans la base s'ils y sont déjà, sinon cherchés une fois
    // dans les catalogues puis enregistrés pour tout le monde. Un seul appel à la fois par livre.
    completeBook(book) {
      if (book.detailsAt || !book.isbn) return Promise.resolve(book);
      if (!pending.has(book.id)) {
        pending.set(book.id, (async () => {
          const { details, done } = await fetchDetails(book.isbn);
          return L.applyBook(book.id, await repo.saveBookDetails(book.id, details, done));
        })().finally(() => pending.delete(book.id)));
      }
      return pending.get(book.id);
    },
    // Livres déjà là mais jamais complétés : quelques-uns à chaque ouverture, l'un après l'autre.
    async completeSome(max = 40, pause = 1500) {
      const todo = [...new Map(L.items.map((i) => [i.book.id, i.book])).values()].filter((b) => b.isbn && !b.detailsAt).slice(0, max);
      let failed = 0;
      for (const b of todo) {
        if (stopped || failed >= 3 || navigator.onLine === false) return;
        try { if (!(await L.completeBook(b)).detailsAt) failed++; } catch { failed++; }
        await new Promise((r) => setTimeout(r, pause));
      }
    },
    stop() { stopped = true; },
    async setRead(bookId, read) {
      await repo.setRead(bookId, read);
      if (read) L.reads.set(bookId, new Date().toISOString().slice(0, 10)); else L.reads.delete(bookId);
    },
    // Livre caché à mes amis (0.14.0), même dans un meuble visible.
    async setBookHidden(copyId, hidden) {
      await repo.setCopyHidden(copyId, hidden);
      const it = L.item(copyId);
      if (it) it.hidden = !!hidden;
    },
    // Ordre des meubles d'une pièce (liste des id dans l'ordre voulu) : on n'écrit que ce qui change.
    async orderCabinets(roomId, ids) {
      const room = L.room(roomId);
      if (!room) return;
      const byId = new Map(room.cabinets.map((c) => [c.id, c]));
      const changes = [];
      ids.forEach((id, i) => { const c = byId.get(id); if (c && c.order !== i + 1) changes.push({ id, sort: i + 1 }); });
      room.cabinets = ids.map((id) => byId.get(id)).filter(Boolean);
      room.cabinets.forEach((c, i) => { c.order = i + 1; });
      if (changes.length) await repo.setCabinetOrder(changes);
    },
    async setHidden(cabinetId, hidden) {
      await repo.setCabinetHidden(cabinetId, hidden);
      const c = L.cabinet(cabinetId);
      if (c) c.hidden = !!hidden;
    },
    // Pièce où créer un meuble quand les pièces sont masquées : la première, créée au besoin.
    async defaultRoom(name) {
      const own = L.rooms.find((r) => r.libId === lib.id);
      if (own) return own.id;
      const id = await repo.createRoom(lib.id, { name });
      await L.reloadTree();
      return id;
    },
    // Renvoie le meuble créé (pour le cacher tout de suite si demandé à la création).
    async createCabinet(roomId, name, shelfCount) {
      const id = await repo.createCabinet(roomId, { name, shelfCount, width: DEFAULT_SHELF_WIDTH });
      await L.reloadTree();
      const room = L.room(roomId);
      return (typeof id === 'string' && L.cabinet(id)) || room?.cabinets.filter((c) => c.name === name.trim()).pop() || null;
    },
  };
  return L;
}
