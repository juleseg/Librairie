// Tests simples de la logique métier. Lancer : node --test preview/tests/domain.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateThickness, effectiveThickness, parseThickness, DEFAULT_THICKNESS_CM } from '../js/domain/thickness.js';
import { suggestShelf, freeSpace, orderedShelves } from '../js/domain/placement.js';
import { parseShelfCount, blockingShelves, isContinuous, SHELF_COUNT } from '../js/domain/shelves.js';
import { normalizeIsbn, isIsbn13 } from '../js/books/isbn.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

// Une étagère n'a pas de nom : seulement un numéro (sort_order), calculé en nom par l'interface.
const shelf = (id, width, copies = [], number = 1) => ({ id, number, width, copies });
const tree = (...shelvesPerCabinet) => ({
  rooms: [{ name: 'Salon', cabinets: shelvesPerCabinet.map((shelves, i) => ({ name: `Armoire ${i + 1}`, shelves })) }],
});

test('épaisseur : pages × 0,006 cm', () => {
  near(estimateThickness(300), 1.8);
  near(estimateThickness(400), 2.4);
});

test('épaisseur : pages inconnues → 2,5 cm', () => {
  for (const p of [null, undefined, 0, -5, 'abc']) near(estimateThickness(p), DEFAULT_THICKNESS_CM);
});

test('épaisseur : la saisie manuelle prime', () => {
  near(effectiveThickness({ manual: 4, pages: 300 }), 4);
  near(effectiveThickness({ manual: null, pages: 300 }), 1.8);
  near(effectiveThickness({ manual: '3.5', pages: null }), 3.5);
});

test('épaisseur : saisie contrôlée', () => {
  assert.equal(parseThickness('2,5'), 2.5);
  assert.equal(parseThickness(''), null);
  assert.equal(parseThickness('0'), null);
  assert.equal(parseThickness('101'), null);
  assert.equal(parseThickness('abc'), null);
});

test('place restante = largeur − épaisseurs posées (manuelle prioritaire, défaut si pages inconnues)', () => {
  const s = shelf('a', 10, [{ thickness_cm: 3, pages: 300 }, { thickness_cm: null, pages: 300 }, { thickness_cm: null, pages: null }]);
  near(freeSpace(s), 10 - 3 - 1.8 - 2.5);
});

test('aucune étagère → no_shelves', () => {
  assert.deepEqual(suggestShelf({ rooms: [] }, 2), { status: 'no_shelves' });
  assert.deepEqual(suggestShelf(tree([]), 2), { status: 'no_shelves' });
});

test('étagère pleine → on passe à la suivante', () => {
  const full = shelf('pleine', 5, [{ thickness_cm: 5 }]);
  const r = suggestShelf(tree([full, shelf('vide', 80)]), 2);
  assert.equal(r.status, 'ok');
  assert.equal(r.shelf.id, 'vide');
  assert.deepEqual(r.shelf.path, ['Salon', 'Armoire 1']);
});

test('ordre de parcours : armoire 1 avant armoire 2', () => {
  const r = suggestShelf(tree([shelf('a1', 80)], [shelf('b1', 80)]), 2);
  assert.equal(r.shelf.id, 'a1');
  assert.deepEqual(orderedShelves(tree([shelf('a1', 1)], [shelf('b1', 1)])).map((s) => s.id), ['a1', 'b1']);
});

test('livre trop épais pour toutes les étagères → no_room', () => {
  assert.deepEqual(suggestShelf(tree([shelf('a', 3), shelf('b', 4)]), 5), { status: 'no_room' });
});

test('livre qui tient pile', () => {
  assert.equal(suggestShelf(tree([shelf('a', 1.8)]), estimateThickness(300)).status, 'ok');
});

test('ISBN : clé de contrôle, préfixe, ISBN-10 converti', () => {
  assert.equal(isIsbn13('9782070612758'), true);
  assert.equal(isIsbn13('9782070612759'), false);       // mauvaise clé
  assert.equal(isIsbn13('4006381333931'), false);       // EAN-13 valide mais pas un livre
  assert.equal(normalizeIsbn('2-07-061275-9'), '9782070612758');
  assert.equal(normalizeIsbn('080442957X'), '9780804429573');
  assert.equal(normalizeIsbn('978-2-07-061275-8'), '9782070612758');
  assert.equal(normalizeIsbn('2-07-061275-1'), null);   // ISBN-10 à mauvaise clé
  assert.equal(normalizeIsbn('123'), null);
});

test('suggestion : le numéro de l\'étagère est renvoyé (le nom est calculé par l\'interface)', () => {
  const r = suggestShelf(tree([shelf('a', 1, [{ thickness_cm: 1 }], 1), shelf('b', 80, [], 2)]), 2);
  assert.equal(r.shelf.id, 'b');
  assert.equal(r.shelf.number, 2);
  assert.equal('name' in r.shelf, false);
});

test('nombre d\'étagères : entier de 1 à 30, défaut 5', () => {
  assert.equal(SHELF_COUNT.default, 5);
  assert.equal(parseShelfCount('1'), 1);
  assert.equal(parseShelfCount(' 30 '), 30);
  assert.equal(parseShelfCount(5), 5);
  for (const bad of ['', '0', '31', '-1', '2.5', '2,5', 'abc', null, undefined, '1000']) assert.equal(parseShelfCount(bad), null, String(bad));
});

test('retrait : seules les dernières étagères comptent, avec des livres elles bloquent', () => {
  const shelves = [
    { number: 1, books: 3 }, { number: 2, books: 0 }, { number: 3, books: 0 }, { number: 4, books: 2 }, { number: 5, books: 1 },
  ];
  assert.deepEqual(blockingShelves(shelves, 5), []);        // rien à retirer
  assert.deepEqual(blockingShelves(shelves, 4), [5]);       // l'étagère 5 contient un livre
  assert.deepEqual(blockingShelves(shelves, 3), [4, 5]);    // dans l'ordre des numéros
  assert.deepEqual(blockingShelves(shelves, 1), [4, 5]);    // l'étagère 1 reste, 2 et 3 sont vides
  assert.deepEqual(blockingShelves([{ number: 1, books: 0 }, { number: 2, books: 0 }], 1), []);
});

test('numérotation continue', () => {
  assert.equal(isContinuous([1, 2, 3]), true);
  assert.equal(isContinuous([3, 1, 2]), true);
  assert.equal(isContinuous([]), true);
  assert.equal(isContinuous([1, 3]), false);
  assert.equal(isContinuous([2, 3]), false);
});
