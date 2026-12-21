// Service de comptes : met la base à jour, publie la clé publique pour PostgREST, puis sert /auth/*.
import http from 'node:http';
import { writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { toNodeHandler } from 'better-auth/node';
import { createAuth } from './auth.mjs';
import { migrate } from './db.mjs';
import { importFromNeon } from './import-neon.mjs';
import { startPush } from './push.mjs';

const env = { ...process.env };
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

await waitForDb();
await migrate(adminPool, MIGRATIONS_DIR, { authenticatorPassword: env.AUTHENTICATOR_PASSWORD });
if (env.IMPORT_FROM_NEON_URL) await importFromNeon(adminPool, env.IMPORT_FROM_NEON_URL);

const auth = createAuth({ pool: authPool, publicUrl: PUBLIC_URL, extraOrigins, secret: SECRET });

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
http.createServer((req, res) => {
  if (req.url === '/healthz') { res.writeHead(200).end('ok'); return; }
  if (req.url.startsWith('/auth/')) { handler(req, res); return; }
  res.writeHead(404).end();
}).listen(PORT, () => console.log(`[auth] prêt sur le port ${PORT} pour ${PUBLIC_URL}`));
