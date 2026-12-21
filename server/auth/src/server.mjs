// Service de comptes : met la base à jour, publie la clé publique pour PostgREST, puis sert /auth/*.
import http from 'node:http';
import { writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';
import pg from 'pg';
import { toNodeHandler } from 'better-auth/node';
import { createAuth } from './auth.mjs';
import { migrate } from './db.mjs';
import { importFromNeon } from './import-neon.mjs';
import { startPush } from './push.mjs';
import { configureJournal, journal, flush as flushJournal } from './journal.mjs';

const env = { ...process.env };
// Fichier facultatif du dossier secrets : son contenu, ou '' s'il est absent ou vide.
const readOptional = (f) => {
  if (!env.SECRETS_DIR) return '';
  try { return readFileSync(path.join(env.SECRETS_DIR, f), 'utf8').trim(); } catch { return ''; }
};
// Secrets créés sur le serveur par le service « secrets » (compose.yaml), jamais écrits dans le YAML.
if (env.SECRETS_DIR) {
  const read = (f) => readFileSync(path.join(env.SECRETS_DIR, f), 'utf8').trim();
  env.DATABASE_URL ||= `postgres://postgres:${read('pg_password')}@${env.DB_HOST || 'db'}:5432/librairie`;
  env.AUTHENTICATOR_PASSWORD ||= read('authenticator_password');
  env.BETTER_AUTH_SECRET ||= read('auth_secret');
}
const need = (k) => { if (!env[k]) { console.error(`variable ${k} manquante`); process.exit(1); } return env[k]; };

const DATABASE_URL = need('DATABASE_URL');
const PUBLIC_URL = need('PUBLIC_URL');
const SECRET = need('BETTER_AUTH_SECRET');
const MIGRATIONS_DIR = env.MIGRATIONS_DIR || path.resolve('../../db/migrations');
const JWKS_FILE = env.JWKS_FILE || '/shared/jwks.json';
const PORT = Number(env.PORT || 3000);
const extraOrigins = (env.EXTRA_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);

// Better Auth lit et écrit ses tables dans le schéma neon_auth (comme Neon Auth).
const authPool = new pg.Pool({ connectionString: DATABASE_URL, options: '-c search_path=neon_auth' });
const adminPool = new pg.Pool({ connectionString: DATABASE_URL });

async function waitForDb() {
  for (let i = 1; ; i++) {
    try { await adminPool.query('select 1'); return; } catch (e) {
      if (i >= 60) throw e;
      console.log(`[db] en attente de Postgres (${e.code || e.message})`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

// Journal du dashboard (D-librairie-6) : clé d'API de la Librairie, fichier facultatif.
const journalOn = configureJournal({ apiKey: readOptional('dashboard_api_key') });
console.log(`[auth] journal du dashboard : ${journalOn ? 'activé' : 'désactivé (fichier dashboard_api_key absent)'}`);
process.on('unhandledRejection', (e) => {
  console.error('[auth] erreur non gérée', e);
  journal('error', 'erreur', `Service de comptes : ${e?.message || e}`);
});

await waitForDb();
await migrate(adminPool, MIGRATIONS_DIR, {
  authenticatorPassword: env.AUTHENTICATOR_PASSWORD,
  log: (line) => {
    console.log(line);
    const f = /^\[migrations\] (.+)$/.exec(line)?.[1];
    if (f) journal('info', 'migration', `Migration appliquée au démarrage : ${f}`, { details: { fichier: f } });
  },
});
if (env.IMPORT_FROM_NEON_URL) await importFromNeon(adminPool, env.IMPORT_FROM_NEON_URL);

// Connexion unique via le dashboard nuagepean : seulement si les deux fichiers du client sont posés.
const oidc = { clientId: readOptional('nuage_oidc_client_id'), clientSecret: readOptional('nuage_oidc_client_secret') };
const ssoOn = !!(oidc.clientId && oidc.clientSecret);
// Clé Google Books du navigateur (fichier secrets/google_books_key, facultatif) : lue au démarrage.
const GOOGLE_BOOKS_KEY = readOptional('google_books_key');
console.log(`[auth] clé Google Books : ${GOOGLE_BOOKS_KEY ? 'présente' : 'absente (quota anonyme)'}`);
console.log(`[auth] connexion via nuagepean : ${ssoOn ? 'activée' : 'désactivée (fichiers nuage_oidc_* absents)'}`);
const auth = createAuth({
  pool: authPool, publicUrl: PUBLIC_URL, extraOrigins, secret: SECRET,
  oidc: ssoOn ? oidc : null, discoveryUrl: env.NUAGE_DISCOVERY_URL || undefined,
});

// Clé de signature : créée au premier démarrage ; la clé publique (JWKS) va dans un fichier lu par PostgREST.
const jwks = await auth.api.getJwks();
if (!jwks.keys?.length) {
  await auth.api.signJWT({ body: { payload: { sub: 'init' } } });
}
const keys = await auth.api.getJwks();
await mkdir(path.dirname(JWKS_FILE), { recursive: true });
await writeFile(JWKS_FILE, JSON.stringify(keys));
console.log(`[auth] JWKS écrit dans ${JWKS_FILE} (${keys.keys.length} clé(s))`);

// Notifications sur le téléphone : une panne ici ne doit jamais empêcher la connexion.
if (env.PUSH !== 'off') {
  startPush({ databaseUrl: DATABASE_URL, pool: adminPool, publicUrl: PUBLIC_URL })
    .catch((e) => console.warn(`[push] désactivé : ${e.message}`));
}

const handler = toNodeHandler(auth);

// Jeton admin pour le dashboard (POST /auth/admin-token) : le dashboard appelle les RPC admin au nom
// d'un admin ou d'un modérateur de la Librairie. Protégé par un secret partagé ; ni le secret ni le jeton ne sont journalisés.
const ADMIN_SECRET = readOptional('dashboard_admin_secret');
const digest = (v) => createHash('sha256').update(String(v)).digest();
const sameSecret = (given) => timingSafeEqual(digest(given), digest(ADMIN_SECRET));
const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));

function readBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function adminToken(req, res) {
  if (!ADMIN_SECRET) { res.writeHead(404).end(); return; }
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }).end(); return; }
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!m || !sameSecret(m[1].trim())) { json(res, 401, { error: 'unauthorized' }); return; }
  let email;
  try { email = JSON.parse(await readBody(req))?.email; } catch { json(res, 400, { error: 'bad_request' }); return; }
  if (typeof email !== 'string' || !email.includes('@')) { json(res, 400, { error: 'bad_request' }); return; }
  const { rows } = await adminPool.query(
    `select u.id, u.email, u.name,
            case when exists (select 1 from private.admins a where a.user_id = u.id) then 'admin'
                 when exists (select 1 from private.moderators m where m.user_id = u.id) then 'moderator' end as staff_role
       from neon_auth."user" u
      where lower(u.email) = lower($1) limit 1`, [email.trim()]);
  // Administrateurs et modérateurs (0.20.0) ; chaque RPC vérifie ensuite ce que le rôle permet.
  if (!rows.length || !rows[0].staff_role) { json(res, 403, { error: 'not_admin' }); return; }
  const u = rows[0];
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = 5 * 60;
  // Même charge utile que les jetons de connexion (definePayload), même clé RS256, même iss/aud.
  const { token } = await auth.api.signJWT({ body: { payload: {
    sub: u.id, role: 'authenticated', email: u.email, name: u.name, iat: now, exp: now + expiresIn,
  } } });
  json(res, 200, { token, expires_in: expiresIn, role: u.staff_role });
}

http.createServer((req, res) => {
  if (req.url === '/healthz') { res.writeHead(200).end('ok'); return; }
  // Le front demande s'il doit montrer « Se connecter avec nuagepean ».
  if (req.url === '/auth/sso-providers') { json(res, 200, { providers: ssoOn ? ['nuagepean'] : [] }); return; }
  // Réglages publics du front (0.18.1) : clé de navigateur Google Books, restreinte chez Google à ce site.
  if (req.url === '/auth/client-config') { json(res, 200, { google_books_key: GOOGLE_BOOKS_KEY || null }); return; }
  if (req.url === '/auth/admin-token' || req.url.startsWith('/auth/admin-token?')) {
    adminToken(req, res).catch((e) => { console.error(`[admin-token] erreur : ${e.message}`); journal('error', 'erreur', `Jeton admin : ${e.message}`); if (!res.headersSent) json(res, 500, { error: 'server_error' }); });
    return;
  }
  if (req.url.startsWith('/auth/')) { handler(req, res); return; }
  res.writeHead(404).end();
}).listen(PORT, () => console.log(`[auth] prêt sur le port ${PORT} pour ${PUBLIC_URL}`));

// Arrêt (Redémarrer sur TrueNAS) : envoyer les derniers événements du journal avant de quitter.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, () => { flushJournal().finally(() => process.exit(0)); });
}
