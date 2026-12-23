// Tests simples de la logique métier. Lancer : node --test preview/tests/domain.test.mjs
import { mobilePlatform, mustInstall, isSsoReturn } from '../js/domain/install.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseShelfCount, blockingShelves, isContinuous, SHELF_COUNT } from '../js/domain/shelves.js';
import { normalizeIsbn, isIsbn13, isbn13to10, isbnFromCode, isbnQuery, isbnSearchText } from '../js/books/isbn.js';
import { cameraControls, visibleRect } from '../js/scan/scanner.js';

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

test('ISBN-10 et ISBN-13 : un seul livre, quelle que soit l\'écriture', () => {
  for (const v of ['207061275-9', 'ISBN 2-07-061275-9', 'ISBN-10 : 2 07 061275 9', 'ISBN-13: 978-2-07-061275-8', '978\u20112\u201107\u2011061275\u20118']) {
    assert.equal(normalizeIsbn(v), '9782070612758', v);
  }
  assert.equal(isbn13to10('9782070612758'), '2070612759');
  assert.equal(isbn13to10('9780804429573'), '080442957X');
  assert.equal(isbn13to10('9791032705384'), null);
});

test('codes lus : code-barres, QR code et étiquettes ; jamais un numéro quelconque', () => {
  const isbn = '9782070612758';
  for (const v of [isbn, `https://exemple.fr/livre/${isbn}?x=1`, 'urn:isbn:2070612759', 'ISBN 2-07-061275-9', '2-07-061275-9', `010${isbn}21ABC`]) {
    assert.equal(isbnFromCode(v), isbn, v);
  }
  for (const v of ['4006381333931', '2070612759', '0612345678', `1${isbn}`, 'https://exemple.fr/2070612759', '9782070612759', '', null]) assert.equal(isbnFromCode(v), null, String(v));
});

test('recherche par ISBN : tirets, 10 ou 13 chiffres', () => {
  const text = isbnSearchText('9782070612758');
  for (const q of ['978-2-07-061275-8', '2-07-061275-9', '2070612759', 'ISBN 9782070612758']) assert.ok(text.includes(isbnQuery(q)), q);
  assert.equal(isbnQuery('20 000 lieues'), '20 000 lieues');
  assert.equal(isbnQuery('1984'), '1984');
  assert.equal(isbnSearchText(null), '');
});

test('partie visible de la vidéo (cadre plus large que la vidéo en portrait)', () => {
  assert.deepEqual(visibleRect(1080, 1920, 360, 260), { x: 0, y: 570, w: 1080, h: 780 });
  assert.deepEqual(visibleRect(1920, 1080, 960, 540), { x: 0, y: 0, w: 1920, h: 1080 });
});

const fakeTrack = (caps, settings = {}) => ({ calls: [], readyState: 'live', getCapabilities: () => caps, getSettings: () => settings, async applyConstraints(c) { this.calls.push(c.advanced); } });

test('flash et mise au point : tout l\'état dans un seul bloc', async () => {
  const tr = fakeTrack({ torch: true, focusMode: ['continuous', 'single-shot', 'manual'] });
  const c = cameraControls(tr);
  assert.deepEqual(c.can(), { torch: true, focus: true });
  await c.setTorch(true);
  await c.focusAt(0.5, 0.25);
  await c.setLock(true);
  await c.setTorch(false);
  await c.setLock(false);
  c.stop();
  const point = [{ x: 0.5, y: 0.25 }];
  assert.deepEqual(tr.calls, [
    [{ torch: true, focusMode: 'continuous' }],
    [{ torch: true, focusMode: 'single-shot', pointsOfInterest: point }],
    [{ torch: true, focusMode: 'single-shot', pointsOfInterest: point }],
    [{ torch: false, focusMode: 'single-shot', pointsOfInterest: point }],
    [{ torch: false, focusMode: 'continuous' }],
  ]);
});

test('iPhone : flash seul ; sans rien : aucun réglage envoyé ; manuel : distance actuelle gardée', async () => {
  const ios = fakeTrack({ torch: true });
  assert.deepEqual(cameraControls(ios).can(), { torch: true, focus: false });
  await cameraControls(ios).setTorch(true);
  assert.deepEqual(ios.calls, [[{ torch: true }]]);
  const none = fakeTrack({});
  await cameraControls(none).apply();
  assert.deepEqual(none.calls, []);
  const man = fakeTrack({ focusMode: ['manual', 'continuous'], focusDistance: { min: 0, max: 1 } }, { focusDistance: 0.12 });
  await cameraControls(man).setLock(true);
  assert.deepEqual(man.calls, [[{ focusMode: 'manual', focusDistance: 0.12 }]]);
});
