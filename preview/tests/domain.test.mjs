// Tests simples de la logique métier. Lancer : node --test preview/tests/domain.test.mjs
import { mobilePlatform, mustInstall, isSsoReturn } from '../js/domain/install.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseShelfCount, blockingShelves, isContinuous, SHELF_COUNT } from '../js/domain/shelves.js';
import { normalizeIsbn, isIsbn13 } from '../js/books/isbn.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

// Une étagère n'a pas de nom : seulement un numéro (sort_order), calculé en nom par l'interface.
const shelf = (id, width, copies = [], number = 1) => ({ id, number, width, copies });
const tree = (...shelvesPerCabinet) => ({
  rooms: [{ name: 'Salon', cabinets: shelvesPerCabinet.map((shelves, i) => ({ name: `Armoire ${i + 1}`, shelves })) }],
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

test('installation : téléphones et tablettes reconnus, ordinateurs non', () => {
  assert.equal(mobilePlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140 Mobile' }), 'android');
  assert.equal(mobilePlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari' }), 'ios');
  assert.equal(mobilePlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', maxTouchPoints: 5 }), 'ios');
  assert.equal(mobilePlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', maxTouchPoints: 0 }), null);
  assert.equal(mobilePlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140', maxTouchPoints: 10 }), null);
});

test('installation : demandée seulement dans un navigateur de téléphone', () => {
  assert.equal(mustInstall({ platform: 'android', standalone: false, ssoReturn: false }), true);
  assert.equal(mustInstall({ platform: 'ios', standalone: true, ssoReturn: false }), false);
  assert.equal(mustInstall({ platform: 'ios', standalone: false, ssoReturn: true }), false);
  assert.equal(mustInstall({ platform: null, standalone: false, ssoReturn: false }), false);
});

test('installation : retour de connexion nuagepean reconnu, réussi ou refusé', () => {
  assert.equal(isSsoReturn('?nuage=1'), true);
  assert.equal(isSsoReturn('?error=email_not_verified'), true);
  assert.equal(isSsoReturn('?invite=abc'), false);
  assert.equal(isSsoReturn(''), false);
});
