// Suggestion « premier emplacement libre » (D-005, D-009).
// Étagères parcourues dans l'ordre pièce > armoire > étagère (sort_order).
// Place restante = largeur − somme des épaisseurs des exemplaires posés.
import { effectiveThickness } from './thickness.js';

const EPSILON = 1e-9;

// copies : [{ thickness_cm, pages }] posés sur l'étagère.
export function usedWidth(copies = []) {
  return copies.reduce((sum, c) => sum + effectiveThickness({ manual: c.thickness_cm, pages: c.pages }), 0);
}

export function freeSpace(shelf) {
  return Number(shelf.width) - usedWidth(shelf.copies);
}

// Arbre (rooms > cabinets > shelves, déjà triés par sort_order) → liste plate dans l'ordre de parcours.
export function orderedShelves(tree) {
  const out = [];
  for (const r of tree?.rooms ?? []) {
    for (const c of r.cabinets ?? []) {
      for (const s of c.shelves ?? []) {
        // path : pièce et armoire ; le nom de l'étagère est calculé par l'interface à partir de number.
        out.push({ id: s.id, path: [r.name, c.name], number: s.number, width: Number(s.width), free: freeSpace(s) });
      }
    }
  }
  return out;
}

export const fits = (shelf, thickness) => shelf.free + EPSILON >= thickness;

// Résultat : { status: 'ok', shelf } | { status: 'no_shelves' } | { status: 'no_room' }.
export function suggestShelf(tree, thickness) {
  const shelves = orderedShelves(tree);
  if (shelves.length === 0) return { status: 'no_shelves' };
  const shelf = shelves.find((s) => fits(s, thickness));
  return shelf ? { status: 'ok', shelf } : { status: 'no_room' };
}
