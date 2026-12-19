// Copie unique des données de Neon vers la base du serveur (bascule, MIGRATION-SERVEUR.md § 6).
// Ne fait rien si la base du serveur contient déjà une librairie. Mêmes identifiants partout :
// comptes, mots de passe (même hachage Better Auth), librairies, livres.
import pg from 'pg';

const AUTH_TABLES = [
  ['neon_auth', 'user', ['id', 'name', 'email', 'emailVerified', 'image', 'createdAt', 'updatedAt']],
  ['neon_auth', 'account', ['id', 'accountId', 'providerId', 'userId', 'password', 'createdAt', 'updatedAt']],
];
const PUBLIC_ORDER = ['libraries', 'library_members', 'rooms', 'cabinets', 'shelves', 'books', 'copies', 'invitations'];

export async function importFromNeon(targetPool, neonUrl, { log = console.log } = {}) {
  const target = await targetPool.connect();
  // Neon exige TLS ; « sslmode=disable » dans l'adresse sert aux essais sur un Postgres local.
  const plain = /sslmode=disable/.test(neonUrl);
  const source = new pg.Client({ connectionString: neonUrl.replace(/[?&]sslmode=[^&]*/, ''), ssl: plain ? false : { rejectUnauthorized: true } });
  try {
    const { rows: [{ n }] } = await target.query('select count(*)::int n from public.libraries');
    if (n > 0) { log('[import] base déjà remplie : rien à importer'); return; }
    await source.connect();
    const tables = [...AUTH_TABLES];
    for (const t of PUBLIC_ORDER) {
      const { rows } = await target.query(
        `select array_agg(column_name::text order by ordinal_position) cols from information_schema.columns
         where table_schema = 'public' and table_name = $1 and is_generated = 'NEVER'`, [t]);
      tables.push(['public', t, rows[0].cols]);
    }
    await target.query('begin');
    // Ni triggers ni contrôles de clés étrangères pendant la copie : on recopie un état déjà valide.
    await target.query("set local session_replication_role = 'replica'");
    for (const [schema, table, cols] of tables) {
      const name = `"${schema}"."${table}"`;
      const list = cols.map((c) => `"${c}"`).join(', ');
      const { rows } = await source.query(`select ${list} from ${name}`);
      for (const r of rows) {
        await target.query(
          `insert into ${name} (${list}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
          cols.map((c) => r[c]),
        );
      }
      log(`[import] ${schema}.${table} : ${rows.length} ligne(s)`);
    }
    await target.query('commit');
    log('[import] terminé');
  } catch (e) {
    await target.query('rollback').catch(() => {});
    throw new Error(`import depuis Neon : ${e.message}`);
  } finally {
    target.release();
    await source.end().catch(() => {});
  }
}
