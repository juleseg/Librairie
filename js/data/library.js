// Ce que l'interface sait de la librairie ouverte : meubles, étagères et livres, gardés en mémoire.
// Chargé une fois à l'ouverture, puis tenu à jour après chaque écriture (qui passe toujours par repo.js).
import { repo } from './repo.js';

export const DEFAULT_SHELF_WIDTH = 80;   // la largeur n'est plus utilisée (épaisseur abandonnée), mais la base la demande

export function createLibrary(lib) {
  const L = {
    lib,
    rooms: [],       // [{ id, name, cabinets: [{ id, name, roomId, shelves: [{ id, number }] }] }]
    items: [],       // [{ copyId, shelfId, position, createdAt, book }]

    async load() {
      const { copies, books, tree } = await repo.loadMyBooks(lib.id);
      const byId = new Map(books.map((b) => [b.id, b]));
      L.rooms = tree.rooms;
      L.items = copies.filter((c) => byId.has(c.book_id)).map((c) => ({
        copyId: c.id, shelfId: c.shelf_id ?? null, position: c.position ?? null, createdAt: c.created_at, book: byId.get(c.book_id),
      }));
    },
    async reloadTree() { L.rooms = (await repo.loadStructure(lib.id)).rooms; },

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
    onShelf(shelfId) {
      const big = Number.MAX_SAFE_INTEGER;
      return L.items.filter((i) => i.shelfId === shelfId)
        .sort((a, b) => (a.position ?? big) - (b.position ?? big) || String(a.createdAt).localeCompare(String(b.createdAt)));
    },
    inCabinet(cabinetId) {
      const ids = new Set(L.cabinet(cabinetId)?.shelves.map((s) => s.id));
      return L.items.filter((i) => ids.has(i.shelfId)).length;
    },
    unplaced() { return L.items.filter((i) => !i.shelfId || !L.place(i.shelfId)); },
    nextPosition(shelfId) {
      return L.onShelf(shelfId).reduce((m, i) => Math.max(m, i.position ?? -1), -1) + 1;
    },

    // ---- Écritures ----
    async addBook(book, shelfId = null) {
      const position = shelfId ? L.nextPosition(shelfId) : null;
      const copyId = await repo.addCopy({ libraryId: lib.id, bookId: book.id, shelfId, position });
      const it = { copyId, shelfId, position, createdAt: new Date().toISOString(), book };
      L.items.push(it);
      return it;
    },
    async move(copyId, shelfId) {
      const it = L.item(copyId);
      const position = shelfId ? L.nextPosition(shelfId) : null;
      await repo.placeCopy(copyId, shelfId, position);
      Object.assign(it, { shelfId, position });
    },
    async restore(copyId, shelfId, position) {
      await repo.placeCopy(copyId, shelfId, position);
      Object.assign(L.item(copyId), { shelfId, position });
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
    // Pièce où créer un meuble quand les pièces sont masquées : la première, créée au besoin.
    async defaultRoom(name) {
      if (L.rooms.length) return L.rooms[0].id;
      const id = await repo.createRoom(lib.id, { name });
      await L.reloadTree();
      return id;
    },
    async createCabinet(roomId, name, shelfCount) {
      await repo.createCabinet(roomId, { name, shelfCount, width: DEFAULT_SHELF_WIDTH });
      await L.reloadTree();
    },
  };
  return L;
}
