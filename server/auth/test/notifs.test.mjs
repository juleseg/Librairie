// node --test server/auth/test/*.test.mjs : notifications réglées dans le dashboard (contrats/notifications.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createNotifs, SUJETS, sujetDe } from '../src/notifs.mjs';
import { deliver, forDashboard } from '../src/push.mjs';

const quiet = { log() {}, warn() {} };
function setup(answer, { apiKey = 'cle' } = {}) {
  const calls = [];
  const fetchImpl = async (url, o) => {
    assert.equal(o.headers.authorization, 'Bearer cle');
    calls.push([o.method, url, JSON.parse(o.body)]);
    if (!answer) throw new Error('réseau');
    return new Response(JSON.stringify(answer[1]), { status: answer[0] });
  };
  const notifs = createNotifs({ apiKey, endpoint: 'https://d/n', publicUrl: 'https://l', fetchImpl, log: quiet });
  return { calls, notifs };
}
const N = { kind: 'friend_request', compte: 's1', titre: 'T' };

test('sujets : conformes au contrat, appli oui et e-mail non', async () => {
  for (const s of SUJETS) {
    assert.match(s.id, /^[a-z0-9_-]{1,40}$/);
    assert.ok(s.titre.length <= 60 && s.detail.length <= 200);
    assert.deepEqual([s.appli, s.mail], [true, false]);
  }
  const { calls, notifs } = setup([200, { ok: true, sujets: 5 }]);
  assert.equal(await notifs.declare(), true);
  assert.deepEqual(calls, [['PUT', 'https://d/n/sujets', { sujets: SUJETS }]]);
  const down = setup(null).notifs;
  assert.equal(await down.declare(), false);
  down.stop();
});

test('chaque genre de notification de la base a un sujet déclaré', () => {
  const sql = readFileSync(new URL('../../../db/migrations/20261227100000_simple_sharing.sql', import.meta.url), 'utf8');
  const kinds = [.../notifications_kind_check\s+check \(kind in \(([^)]+)\)/.exec(sql)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  assert.ok(kinds.length >= 13);
  for (const k of kinds) {
    assert.ok(SUJETS.some((s) => s.id === sujetDe(k)));
    assert.equal(sujetDe(k) === 'annonces', k === 'announcement', k);
  }
});

test('réponse du dashboard : oui, non, inconnu', async () => {
  const yes = setup([200, { resultats: [{ compte: 's1', appli: true, mail: false }] }]);
  assert.equal(await yes.notifs.ask(N), true);
  assert.deepEqual(yes.calls, [['POST', 'https://d/n', { sujet: 'amis', titre: 'T', texte: '', url: 'https://l/?tab=friends', comptes: ['s1'] }]]);
  assert.equal(await setup([200, { resultats: [{ compte: 's1', appli: false, mail: true }] }]).notifs.ask(N), false);
  assert.equal(await setup([200, { resultats: [{ compte: 's1', inconnu: true, appli: true, mail: false }] }]).notifs.ask(N), true);
});

test('panne ou erreur : comme avant, un seul appel ; sans clé ou sans compte : aucun', async () => {
  for (const a of [null, [500, { error: 'x' }], [404, { error: 'sujet_inconnu' }], [200, {}]]) {
    const { calls, notifs } = setup(a);
    assert.equal(await notifs.ask(N), true);
    assert.equal(calls.length, 1);
  }
  const off = setup(null, { apiKey: '' });
  assert.equal(await off.notifs.ask(N), true);
  assert.equal(await off.notifs.declare(), false);
  const none = setup(null);
  assert.equal(await none.notifs.ask({ ...N, compte: null }), true);
  assert.equal(off.calls.length + none.calls.length, 0);
});

test('texte donné au dashboard : ni petit mot, ni nom d\'une personne hors appli', () => {
  const base = { actor_name: 'Marie', book_title: 'Dune' };
  assert.deepEqual(forDashboard({ ...base, kind: 'borrow_request', message: 'SECRET' }, 'fr'), { titre: "Marie aimerait t'emprunter « Dune ».", texte: '' });
  for (const lang of ['fr', 'en', undefined]) {
    const r = forDashboard({ ...base, kind: 'lent_your_book', message: 'SECRET' }, lang);
    assert.ok(!JSON.stringify(r).includes('SECRET') && r.titre.includes('Dune'));
  }
  assert.equal(forDashboard({ ...base, kind: 'shared_with_you', message: 'Salon' }, 'fr').titre, 'Marie partage « Salon » avec toi.');
  assert.deepEqual(forDashboard({ kind: 'announcement', message: 'Bonjour' }, 'fr'), { titre: 'Nouveau message', texte: 'Bonjour' });
});

test('envoi : demandé une fois même sans appareil, rien si le dashboard dit non', async () => {
  const run = async (subs, answer) => {
    const sent = []; const asked = [];
    const pool = { query: async (sql) => ({ rows: /push_subscriptions/.test(sql) ? subs : [{ user_id: 'u', kind: 'loan_new', actor_name: 'M', book_title: 'B', message: null, compte: 's1' }] }) };
    await deliver(pool, 'n1', async (s, p) => { sent.push(JSON.parse(p)); }, { ask: async (x) => { asked.push(x); return answer; } });
    return { sent, asked };
  };
  const two = [{ endpoint: 'a', lang: 'fr' }, { endpoint: 'b', lang: 'en' }];
  let r = await run(two, true);
  assert.equal(r.asked.length, 1); assert.equal(r.sent.length, 2); assert.equal(r.asked[0].compte, 's1');
  r = await run(two, false);
  assert.equal(r.asked.length, 1); assert.equal(r.sent.length, 0);
  r = await run([], true);
  assert.equal(r.asked.length, 1); assert.equal(r.sent.length, 0);
});
