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

// ---- BnF et fusion des catalogues (0.9.0) ----
import { parseRecord, cleanCreator, isbn10 } from '../js/books/bnf.js';

test('BnF : notice Dublin Core → fiche', () => {
  const xml = `<srw:record><oai_dc:dc>
    <dc:identifier>http://catalogue.bnf.fr/ark:/12148/cb427613515</dc:identifier>
    <dc:title>En vacances / Pica &amp; Erroc ; couleurs, J. Guénard</dc:title>
    <dc:creator>Pica (1953-....). Auteur du texte</dc:creator>
    <dc:creator>Erroc (1951-....). Auteur du texte</dc:creator>
    <dc:creator>Guénard, Jérôme. Coloriste</dc:creator>
    <dc:publisher>Bamboo éd. (Charnay-lès-Mâcon)</dc:publisher>
    <dc:format>1 vol. (42 p.) : ill. en coul. ; 30 cm</dc:format>
    <dc:identifier>ISBN 9782818909775</dc:identifier></oai_dc:dc></srw:record>`;
  const b = parseRecord(xml);
  assert.equal(b.title, 'En vacances');
  assert.deepEqual(b.authors, ['Pica', 'Erroc']);
  assert.equal(b.pages, 42);
  assert.equal(b.publisher, 'Bamboo éd.');
  assert.equal(b.source, 'bnf');
  assert.match(b.cover_url, /^https:\/\/catalogue\.bnf\.fr\/couverture\?.*cb427613515/);
});

test('BnF : auteur collé après la parenthèse du titre', () => {
  const title = (t, c) => parseRecord(`<dc:title>${t}</dc:title><dc:creator>${c}. Auteur du texte</dc:creator>`).title;
  assert.equal(title('Minecraft : redstone : le guide officiel (Nouvelle éd. mise à jour) Mojang', 'Mojang'), 'Minecraft : redstone : le guide officiel (Nouvelle éd. mise à jour)');
  assert.equal(title('Poésies (Éd. illustrée) Paul Verlaine', 'Verlaine, Paul (1844-1896)'), 'Poésies (Éd. illustrée)');
  assert.equal(title('Vie de Molière', 'Molière (1622-1673)'), 'Vie de Molière');
  assert.equal(title('Le guide (presque) complet', 'Mojang'), 'Le guide (presque) complet');
  assert.equal(title('Le (vrai) Mojangues', 'Mojang'), 'Le (vrai) Mojangues');
});

test('BnF : titre sans « / », auteurs inversés, ISBN-10', () => {
  const b = parseRecord('<dc:title>La révélation. Chapitre 1 ([Coffret collector]) Alex Alice, scénario, storyboard... ; Xavier Dorison, concept original</dc:title><dc:format>1 volume/191 pages</dc:format>');
  assert.equal(b.title, 'La révélation. Chapitre 1 ([Coffret collector])');
  assert.equal(b.pages, 191);
  assert.equal(cleanCreator('Camus, Albert (1913-1960). Auteur du texte / Autrice du texte'), 'Albert Camus');
  assert.equal(cleanCreator('Oda, Eiichirō (1975-....). Auteur du texte. Illustrateur'), 'Eiichirō Oda');
  assert.equal(isbn10('9782070360024'), '2070360024');
  assert.equal(isbn10('9791032705384'), null);
  assert.equal(parseRecord('<dc:creator>x</dc:creator>'), null);
});

import { merge, order } from '../js/books/sources.js';
test('Fusion : BnF en premier pour un livre français, compléments des autres', async () => {
  assert.deepEqual(order('9782818909775'), ['bnf', 'openlibrary', 'googlebooks']);
  assert.deepEqual(order('9780141036144'), ['openlibrary', 'googlebooks', 'bnf']);
  const b = await merge('9782818909775', {
    bnf: { title: 'En vacances', authors: [], pages: null, cover_url: null, source: 'bnf' },
    openlibrary: null,
    googlebooks: { title: 'Les profs - tome 17', authors: ['Erroc'], pages: 48, cover_url: 'https://books.google.com/x', source: 'googlebooks' },
  });
  assert.deepEqual(b, { title: 'En vacances', authors: ['Erroc'], pages: 48, cover_url: 'https://books.google.com/x', source: 'bnf', isbn: '9782818909775' });
  assert.equal(await merge('9782818909775', { bnf: null }), null);
});

import { parseUnimarc } from '../js/books/details.js';
test('Détail : notice UNIMARC BnF → résumé, éditeur, année, collection', () => {
  const f = (tag, subs) => `<mxc:datafield tag="${tag}" ind1=" " ind2=" ">${subs.map(([c, v]) => `<mxc:subfield code="${c}">${v}</mxc:subfield>`).join('')}</mxc:datafield>`;
  const xml = `<mxc:record>${f('210', [['a', 'Paris'], ['c', 'Gallimard'], ['d', 'DL 1971']])}${f('225', [['a', 'Folio'], ['v', '2']])}${f('330', [['a', 'Un homme tue un Arabe &amp; ne pleure pas.'], ['2', 'Electre']])}</mxc:record>`;
  assert.deepEqual(parseUnimarc(xml), { summary: 'Un homme tue un Arabe & ne pleure pas.', publisher: 'Gallimard', year: '1971', collection: 'Folio, n° 2' });
  assert.deepEqual(parseUnimarc('<mxc:record></mxc:record>'), { summary: null, publisher: null, year: null, collection: null });
});

// ---- Import d'un export (0.14.0) ----
import { readExport, parseCsv } from '../js/books/importfile.js';

test('CSV : guillemets, retour à la ligne dans une cellule, point-virgule', () => {
  assert.deepEqual(parseCsv('a,"b ""c""\nd",e\r\n1,2,3\n'), [['a', 'b "c"\nd', 'e'], ['1', '2', '3']]);
  assert.deepEqual(parseCsv('\uFEFFTitre;Auteur\nX;Y'), [['Titre', 'Auteur'], ['X', 'Y']]);
});

test('Goodreads : ISBN13 au format ="…", livres possédés', () => {
  const csv = `Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,Bookshelves,Exclusive Shelf,Owned Copies
1,"L'Étranger",Albert Camus,"Camus, Albert",,="2070360024",="9782070360024",,read,1
2,"Dune, tome 1",Frank Herbert,"Herbert, Frank",,="",="",to-read,to-read,0
3,Circé,Madeline Miller,"Miller, Madeline",,="",="",owned,read,0`;
  const r = readExport(csv);
  assert.equal(r.kind, 'goodreads');
  assert.equal(r.hasOwned, true);
  assert.deepEqual(r.books.map((b) => [b.title, b.isbn, b.owned]), [
    ["L'Étranger", '9782070360024', true], ['Dune, tome 1', null, false], ['Circé', null, true]]);
  assert.deepEqual(r.books[0].authors, ['Albert Camus']);
});

test('The StoryGraph : ISBN/UID et Owned?', () => {
  const r = readExport('Title,Authors,Contributors,ISBN/UID,Format,Read Status,Owned?\r\nCirce,Madeline Miller,,9781526622419,paperback,read,Yes\r\nX,"A, B",,abc,ebook,to-read,No\r\n');
  assert.equal(r.kind, 'storygraph');
  assert.deepEqual(r.books.map((b) => [b.title, b.isbn, b.owned]), [['Circe', '9781526622419', true], ['X', null, false]]);
  assert.deepEqual(r.books[1].authors, ['A', 'B']);
});

test('Tableur quelconque : colonnes Titre / Auteur / ISBN, ISBN-10 converti', () => {
  const r = readExport('Titre;Auteur(s);ISBN\nLe Petit Prince;Saint-Exupéry;978-2-07-061275-8\nL\'Étranger;Camus;2070360024\n');
  assert.equal(r.kind, 'csv');
  assert.equal(r.hasOwned, false);
  assert.deepEqual(r.books.map((b) => b.isbn), ['9782070612758', '9782070360024']);
  assert.equal(readExport('a,b\n1,2').kind, 'unknown');
  assert.equal(readExport('').kind, 'empty');
});
