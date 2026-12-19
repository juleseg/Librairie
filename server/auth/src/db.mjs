// Mise à jour de la base au démarrage : environnement de base (bootstrap.sql), puis chaque fichier
// de db/migrations/ pas encore appliqué, dans l'ordre, chacun dans sa transaction.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

export async function migrate(pool, migrationsDir, { authenticatorPassword, log = console.log } = {}) {
  const client = await pool.connect();
  try {
    await client.query(await readFile(new URL('./bootstrap.sql', import.meta.url), 'utf8'));
    if (authenticatorPassword) {
      await client.query(`alter role authenticator password ${client.escapeLiteral(authenticatorPassword)}`);
    }
    const done = new Set((await client.query('select name from ops.schema_migrations')).rows.map((r) => r.name));
    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      log(`[migrations] ${f}`);
      await client.query('begin');
      try {
        await client.query(await readFile(path.join(migrationsDir, f), 'utf8'));
        await client.query('insert into ops.schema_migrations (name) values ($1)', [f]);
        await client.query('commit');
      } catch (e) {
        await client.query('rollback');
        throw new Error(`migration ${f} : ${e.message}`);
      }
    }
    // PostgREST relit le schéma (nouvelles tables, fonctions).
    await client.query("notify pgrst, 'reload schema'");
  } finally {
    client.release();
  }
}
