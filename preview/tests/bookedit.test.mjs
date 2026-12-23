// Tests de la correction d'une fiche (node --test preview/tests/bookedit.test.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookChanges } from '../js/domain/bookedit.js';

const book = { isbn: '9782818909775', title: 'Les Profs 1', authors: ['Pica', 'Erroc'], publisher: 'Bamboo', year: 2000, collection: null, pages: 48, summary: null };
const form = { title: 'Les Profs 1', authors: 'Pica, Erroc', publisher: 'Bamboo', year: '2000', collection: '', pages: '48', summary: '' };

test('rien de modifié : aucun champ envoyé', () => assert.deepEqual(bookChanges(book, form), {}));
test('seuls les champs modifiés sont envoyés', () => {
  assert.deepEqual(bookChanges(book, { ...form, title: ' Les Profs, tome 1 ', year: '', authors: 'Pica ; Erroc; Sti' }),
    { title: 'Les Profs, tome 1', published_year: null, authors: ['Pica', 'Erroc', 'Sti'] });
});
test('auteur avec une virgule : intact si on n’y touche pas', () => {
  assert.deepEqual(bookChanges({ ...book, authors: ['King, Jr.'] }, { ...form, authors: 'King, Jr.' }), {});
});
test('saisies refusées', () => {
  assert.throws(() => bookChanges(book, { ...form, title: ' ' }), { code: 'title_empty' });
  assert.throws(() => bookChanges(book, { ...form, pages: '0' }), { code: 'bad_pages' });
  assert.throws(() => bookChanges(book, { ...form, year: 'mai 68' }), { code: 'bad_year' });
});
test('ancienne fiche sans ISBN : ISBN obligatoire, ISBN-10 converti', () => {
  const old = { ...book, isbn: null };
  assert.throws(() => bookChanges(old, { ...form, isbn: '' }), { code: 'bad_isbn' });
  assert.throws(() => bookChanges(old, { ...form, isbn: '9782818909776' }), { code: 'bad_isbn' });
  assert.deepEqual(bookChanges(old, { ...form, isbn: '2-07-036822-X' }), { isbn: '9782070368228' });
});
