// Tests du partage. Lancer : node --test preview/tests/sharing.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLinkCode, parseInvite, parseProfileCode, isLinkCode, shareLink, shareInfo } from '../js/domain/sharing.js';

const TOK = '0b6f3c2e-8a1d-4c5e-9f7a-1234567890ab';
const CODE = 'WWPUJHW7H7';

test('code d\'un lien : seul, en minuscules, espacé, ou dans un lien collé', () => {
  for (const s of [CODE, CODE.toLowerCase(), ' WWPUJ HW7H7 ', 'WWPUJ-HW7H7',
    `https://librairie.nuagepean.fr/i/${CODE}`, `Viens ranger avec moi. https://librairie.nuagepean.fr/i/${CODE}`,
    `https://librairie.nuagepean.fr/?i=${CODE}&lang=fr`]) assert.equal(parseLinkCode(s), CODE, s);
  for (const s of ['', null, undefined, 'HFSJ-QFAB', 'WWPUJHW7H', 'WWPUJHW7H0', 'jules@example.org']) assert.equal(parseLinkCode(s), null, String(s));
});

test('invitation dans l\'adresse : lien, ou ancienne invitation par e-mail', () => {
  assert.equal(parseInvite(`?i=${CODE}`), CODE);
  assert.equal(parseInvite(`?lang=fr&invite=${TOK.toUpperCase()}`), TOK);
  for (const s of ['?invite=pas-un-jeton', '?i=court', '', null]) assert.equal(parseInvite(s), null);
  assert.equal(isLinkCode(CODE), true);
  assert.equal(isLinkCode(TOK), false);
  assert.equal(isLinkCode(null), false);
});

test('lien à envoyer : court à la racine, sinon ?i=', () => {
  const o = 'https://librairie.nuagepean.fr';
  assert.equal(shareLink({ origin: o, pathname: '/' }, CODE), `${o}/i/${CODE}`);
  assert.equal(shareLink({ origin: o, pathname: '/index.html' }, CODE), `${o}/i/${CODE}`);
  assert.equal(shareLink({ origin: o, pathname: '/preview/' }, CODE), `${o}/preview/?i=${CODE}`);
  assert.equal(shareLink({ origin: o, pathname: '/' }, CODE, false), `${o}/?i=${CODE}`);
});

test('qui partage un meuble : à part, sinon par la maison', () => {
  const row = (userId, cabinetId, whole) => ({ libraryId: 'L', cabinetId, host: 'j', hostName: 'Jules', userId, name: userId, whole });
  const rows = [row('j', null, true), row('p', null, true)];
  const home = shareInfo(rows, 'j', 'L');
  assert.equal(home.mine, true);
  assert.deepEqual(home.guests.map((p) => p.userId), ['p']);
  assert.deepEqual(shareInfo(rows, 'j', 'L', 'billy').guests.map((p) => p.userId), ['p']);   // toute la maison
  const guest = shareInfo([row('l', 'billy', false), row('j', 'billy', false), row('p', 'billy', false)], 'p', 'L', 'billy');
  assert.equal(guest.mine, false);
  assert.deepEqual(guest.others.map((p) => p.userId), ['j', 'l']);   // le propriétaire d'abord
  assert.equal(shareInfo(rows, 'j', 'autre'), null);
  assert.equal(shareInfo([row('p', 'billy', false)], 'j', 'L', 'bureau'), null);
});

test('code de profil : tapé, ou dans un lien nuagepean collé', () => {
  for (const s of ['K7M2-9QXA', 'k7m29qxa', ' K7M2 9QXA ', 'https://dashboard.nuagepean.fr/amis.html?code=K7M2-9QXA',
    'Mon code est K7M2-9QXA. https://dashboard.nuagepean.fr/amis.html?code=K7M2-9QXA']) assert.equal(parseProfileCode(s), 'K7M29QXA', s);
  for (const s of ['', null, '@marie', 'jules@example.org', 'K7M29QX0', CODE]) assert.equal(parseProfileCode(s), null, String(s));
});
