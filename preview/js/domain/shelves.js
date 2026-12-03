// Règles sur le nombre d'étagères d'une armoire (étape 6, D-027).
// Les étagères sont numérotées 1, 2, 3… sans trou ; le nom affiché est calculé par l'interface.
// La base applique les mêmes règles (migration 20261203150000) : ce fichier sert à prévenir avant l'appel.

export const SHELF_COUNT = { min: 1, max: 30, default: 5 };

// Nombre d'étagères saisi → entier entre 1 et 30, sinon null.
export function parseShelfCount(value) {
  const text = String(value ?? '').trim();
  if (!/^[0-9]{1,3}$/.test(text)) return null;
  const n = Number(text);
  return n >= SHELF_COUNT.min && n <= SHELF_COUNT.max ? n : null;
}

// Numéros des étagères à retirer (au-delà de newCount) qui contiennent des livres, du plus petit au plus grand.
// shelves : [{ number, books }]. Liste vide = le retrait est possible.
export function blockingShelves(shelves = [], newCount) {
  return shelves
    .filter((s) => s.number > newCount && s.books > 0)
    .map((s) => s.number)
    .sort((a, b) => a - b);
}

// Numéros 1…n sans trou ?
export function isContinuous(numbers = []) {
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted.every((n, i) => n === i + 1);
}
