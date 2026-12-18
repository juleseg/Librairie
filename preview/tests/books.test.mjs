// Tests de la page « Mes livres » (étape 7). Lancer : node --test preview/tests/books.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, buildRows, filterRows, paginate, matchesPlace, PAGE_SIZE } from '../js/domain/books.js';

const tree = {
  rooms: [
    { id: 'r1', name: 'Salon', cabinets: [{ id: 'c1', name: 'Armoire A', shelves: [{ id: 's1', number: 1 }, { id: 's2', number: 2 }] }] },
    { id: 'r2', name: 'Bureau', cabinets: [{ id: 'c2', name: 'Armoire B', shelves: [{ id: 's3', number: 1 }] }] },
  ],
};
const books = [
  { id: 'b1', title: 'Les Misérables', authors: ['Victor Hugo'], isbn: '9782070409228' },
  { id: 'b2', title: 'Émile', authors: ['Jean-Jacques Rousseau'], isbn: null },
  { id: 'b3', title: 'astérix', authors: [], isbn: '9782012101333' },
];
const copies = [
  { id: 'k1', book_id: 'b1', shelf_id: 's2', thickness_cm: null, created_at: '2026-12-01' },
  { id: 'k2', book_id: 'b2', shelf_id: null, thickness_cm: '3.5', created_at: '2026-12-02' },
  { id: 'k3', book_id: 'b3', shelf_id: 's3', thickness_cm: null, created_at: '2026-12-03' },
  { id: 'k4', book_id: 'b1', shelf_id: 's1', thickness_cm: null, created_at: '2026-12-04' },
  { id: 'k5', book_id: 'absent', shelf_id: null, thickness_cm: null, created_at: '2026-12-05' },
];
const rows = buildRows(copies, books, tree, 'fr');

test('recherche normalisée : sans accents ni majuscules', () => {
  assert.equal(normalize('  Émile  ZOLA '), 'emile zola');
});

test('une ligne par exemplaire, fiche absente ignorée, tri alphabétique sans tenir compte des accents', () => {
  assert.deepEqual(rows.map((r) => r.copyId), ['k3', 'k2', 'k1', 'k4']);
  assert.equal(rows.find((r) => r.copyId === 'k2').thicknessCm, 3.5);
});

test('emplacement en toutes lettres : pièce, armoire, numéro', () => {
  const p = rows.find((r) => r.copyId === 'k1').place;
  assert.deepEqual([p.roomName, p.cabinetName, p.number], ['Salon', 'Armoire A', 2]);
  assert.equal(rows.find((r) => r.copyId === 'k2').place, null);
});

test('recherche par titre, auteur ou ISBN ; tous les mots doivent correspondre', () => {
  assert.deepEqual(filterRows(rows, { query: 'hugo' }).map((r) => r.copyId), ['k1', 'k4']);
  assert.deepEqual(filterRows(rows, { query: 'emile' }).map((r) => r.copyId), ['k2']);
  assert.deepEqual(filterRows(rows, { query: 'ASTERIX' }).map((r) => r.copyId), ['k3']);
  assert.deepEqual(filterRows(rows, { query: '9782070409228' }).map((r) => r.copyId), ['k1', 'k4']);
  assert.deepEqual(filterRows(rows, { query: 'hugo rousseau' }), []);
  assert.equal(filterRows(rows, { query: '' }).length, 4);
});

test('filtre par pièce, armoire, étagère, ou sans emplacement', () => {
  assert.deepEqual(filterRows(rows, { place: 'r:r1' }).map((r) => r.copyId), ['k1', 'k4']);
  assert.deepEqual(filterRows(rows, { place: 'c:c2' }).map((r) => r.copyId), ['k3']);
  assert.deepEqual(filterRows(rows, { place: 's:s1' }).map((r) => r.copyId), ['k4']);
  assert.deepEqual(filterRows(rows, { place: 'none' }).map((r) => r.copyId), ['k2']);
  assert.equal(matchesPlace(rows[0], ''), true);
});

test('recherche et filtre combinés', () => {
  assert.deepEqual(filterRows(rows, { query: 'hugo', place: 's:s2' }).map((r) => r.copyId), ['k1']);
});

test('chargement progressif par 50', () => {
  const many = Array.from({ length: 120 }, (_, i) => i);
  assert.equal(PAGE_SIZE, 50);
  assert.deepEqual([paginate(many).visible.length, paginate(many).more], [50, 70]);
  assert.deepEqual([paginate(many, 100).visible.length, paginate(many, 100).more], [100, 20]);
  assert.deepEqual([paginate(many, 150).visible.length, paginate(many, 150).more], [120, 0]);
});
