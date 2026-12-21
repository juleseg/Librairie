// Tests du partage (étape 8). Lancer : node --test preview/tests/sharing.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInviteToken, inviteLink, pickActive } from '../js/domain/sharing.js';

const TOK = '0b6f3c2e-8a1d-4c5e-9f7a-1234567890ab';

test('jeton lu dans l\'adresse', () => {
  assert.equal(parseInviteToken(`?invite=${TOK}`), TOK);
  assert.equal(parseInviteToken(`?lang=fr&invite=${TOK.toUpperCase()}`), TOK);
  assert.equal(parseInviteToken('?invite=pas-un-jeton'), null);
  assert.equal(parseInviteToken(''), null);
  assert.equal(parseInviteToken(null), null);
});

test('lien d\'invitation : racine ou preview, sans index.html', () => {
  const o = 'https://juleseg.github.io';
  assert.equal(inviteLink({ origin: o, pathname: '/Librairie/' }, TOK), `${o}/Librairie/?invite=${TOK}`);
  assert.equal(inviteLink({ origin: o, pathname: '/Librairie/index.html' }, TOK), `${o}/Librairie/?invite=${TOK}`);
  assert.equal(inviteLink({ origin: o, pathname: '/Librairie/preview/' }, TOK), `${o}/Librairie/preview/?invite=${TOK}`);
});

test('librairie active : mémorisée, sinon personnelle, sinon première', () => {
  const libs = [{ id: 'p', isPersonal: true }, { id: 'm', isPersonal: false }];
  assert.equal(pickActive(libs, 'm').id, 'm');
  assert.equal(pickActive(libs, 'disparue').id, 'p');
  assert.equal(pickActive(libs, null).id, 'p');
  assert.equal(pickActive([{ id: 'x', isPersonal: false }], null).id, 'x');
  assert.equal(pickActive([], 'p'), null);
  // Lieu partagé : jamais actif, même mémorisé.
  assert.equal(pickActive([{ id: 'p', isPersonal: true }, { id: 's', sharedSpace: true }], 's').id, 'p');
});
