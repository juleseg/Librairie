// node --test server/auth/test : échanges avec le dashboard pour les amis communs (contrats/amis.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAmis } from '../src/amis.mjs';

const quiet = { log() {}, warn() {} };
// Fausse base (compte u1 relié à s1) et faux dashboard ; note l'ordre des appels.
function setup(answers, { apiKey = 'cle', synced = { created: 0, removed: 0 }, pairs = [{ a: 's1', b: 's2' }] } = {}) {
  const calls = [];
  const pool = { query: async (sql, args = []) => {
    if (/nuage_sync/.test(sql)) { calls.push(['sync', ...args.map((x) => JSON.parse(x))]); return { rows: [synced] }; }
    if (/nuage_pairs/.test(sql)) return { rows: pairs };
    return { rows: args[0] === 'u1' ? [{ sub: 's1' }] : [] };
  } };
  const fetchImpl = async (url, o) => {
    const key = `${o.method} ${url.slice('https://d'.length)}`;
    calls.push([key, o.body ? JSON.parse(o.body) : undefined]);
    assert.equal(o.headers.authorization, 'Bearer cle');
    const a = answers[key];
    if (!a) throw new Error('réseau');
    return new Response(JSON.stringify(a[1]), { status: a[0] });
  };
  return { calls, amis: createAmis({ pool, apiKey, endpoint: 'https://d', fetchImpl, log: quiet }) };
}
const lists = { amis: [{ a: 's1', b: 's2', depuis: '2026-12-28T07:00:00.000Z' }], retires: [] };
const me = { ...lists, sub: 's1', code: 'K7M2-9QXA', lien: 'https://dashboard.nuagepean.fr/amis.html?code=K7M2-9QXA' };

test('passage complet : lire, appliquer, puis seulement envoyer', async () => {
  const { calls, amis } = setup({ 'GET ': [200, lists], 'PUT ': [200, { ok: true }] });
  assert.equal(await amis.syncAll(), true);
  assert.deepEqual(calls.map((c) => c[0]), ['GET ', 'sync', 'PUT ']);
  assert.deepEqual(calls[1].slice(1), [lists.amis, lists.retires]);
  assert.deepEqual(calls[2][1], { amis: [{ a: 's1', b: 's2' }] });
});

test('erreur, panne ou réponse sans listes : rien appliqué, rien envoyé', async () => {
  for (const a of [{}, { 'GET ': [500, { error: 'x' }] }, { 'GET ': [401, { amis: [], retires: [] }] }, { 'GET ': [200, { amis: [] }] }]) {
    const { calls, amis } = setup(a);
    assert.equal(await amis.syncAll(), false);
    assert.deepEqual(calls.map((c) => c[0]), ['GET ']);
  }
});

test('code de profil : compte relié, gardé quelques secondes', async () => {
  const { calls, amis } = setup({ 'GET ?sub=s1': [200, me] }, { synced: { created: 1, removed: 0 } });
  assert.deepEqual(await amis.profile('u1'), { code: me.code, lien: me.lien, changed: true });
  assert.deepEqual(await amis.profile('u1'), { code: me.code, lien: me.lien, changed: false });
  assert.equal(calls.filter((c) => c[0].startsWith('GET')).length, 1);
});

test('code de profil : pas relié, pas de clé, refus ou panne → null', async () => {
  const none = { code: null, lien: null, changed: false };
  assert.deepEqual(await setup({}).amis.profile('u2'), none);
  assert.deepEqual(await setup({}, { apiKey: '' }).amis.profile('u1'), none);
  assert.deepEqual(await setup({ 'GET ?sub=s1': [404, { error: 'compte_inconnu' }] }).amis.profile('u1'), none);
  assert.deepEqual(await setup({}).amis.profile('u1'), none);
});

test('demande par code : sub du compte vérifié, états et erreurs', async () => {
  const P = 'POST /demandes';
  const { calls, amis } = setup({ [P]: [200, { etat: 'envoyee', nom: 'Marie' }] });
  assert.deepEqual(await amis.ask('u1', 'K7M29QXA'), { status: 200, body: { etat: 'envoyee', nom: 'Marie' } });
  assert.deepEqual(calls[0][1], { sub: 's1', code: 'K7M29QXA' });
  assert.equal((await amis.ask('u2', 'K7M29QXA')).body.error, 'non_relie');
  assert.equal((await amis.ask('u1', { x: 1 })).status, 400);
  assert.deepEqual(await setup({ [P]: [404, { error: 'code_inconnu' }] }).amis.ask('u1', 'K7M29QXA'), { status: 404, body: { error: 'code_inconnu' } });
  assert.deepEqual(await setup({ [P]: [429, { error: 'trop_d_essais' }] }).amis.ask('u1', 'K7M29QXA'), { status: 429, body: { error: 'trop_d_essais' } });
  assert.equal((await setup({}).amis.ask('u1', 'K7M29QXA')).status, 502);
});

test('demande croisée : amis tout de suite', async () => {
  const { calls, amis } = setup({ 'POST /demandes': [200, { etat: 'amis', nom: 'Marie' }], 'GET ?sub=s1': [200, me] });
  await amis.ask('u1', 'K7M29QXA');
  assert.deepEqual(calls.map((c) => c[0]), ['POST /demandes', 'GET ?sub=s1', 'sync']);
});
