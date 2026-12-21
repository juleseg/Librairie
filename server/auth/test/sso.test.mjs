// node --test server/auth/test : contrôle des identités venues du dashboard nuagepean.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkNuageProfile } from '../src/auth.mjs';

const ok = { email: 'a@b.fr', email_verified: true, nuage_apps: ['librairie', 'vocab'] };

test('accès accordé : e-mail vérifié et librairie dans nuage_apps', () => {
  assert.equal(checkNuageProfile(ok), null);
  assert.equal(checkNuageProfile({ ...ok, email_verified: 'true' }), null);
});

test('e-mail non vérifié : refusé', () => {
  assert.equal(checkNuageProfile({ ...ok, email_verified: false }).error, 'email_not_verified');
  assert.equal(checkNuageProfile({ ...ok, email_verified: undefined }).error, 'email_not_verified');
});

test('pas d\'accès à la Librairie : refusé avec le message pour Jules', () => {
  const r = checkNuageProfile({ ...ok, nuage_apps: ['vocab'] });
  assert.equal(r.error, 'no_librairie_access');
  assert.match(r.errorDescription, /demande à Jules/);
  assert.equal(checkNuageProfile({ ...ok, nuage_apps: undefined }).error, 'no_librairie_access');
  assert.equal(checkNuageProfile({ ...ok, nuage_apps: 'librairie' }).error, 'no_librairie_access');
});
