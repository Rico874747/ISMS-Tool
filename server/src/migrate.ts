import fs from 'node:fs';
import path from 'node:path';
import { pool } from './db.js';

const dir = new URL('../migrations', import.meta.url).pathname;

export async function migrate() {
  const client = await pool.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS public.schema_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())`);
    const done = new Set((await client.query('SELECT name FROM public.schema_migrations')).rows.map((r) => r.name));
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      // eigene BEGIN/COMMIT der Datei entfernen, die Migration laeuft als Ganzes in einer Transaktion
      const sql = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\s*(BEGIN|COMMIT);\s*$/gm, '');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO public.schema_migrations (name) VALUES ($1)', [f]);
        await client.query('COMMIT');
        console.log(`Migration ausgefuehrt: ${f}`);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${f} fehlgeschlagen: ${(e as Error).message}`);
      }
    }
  } finally {
    client.release();
  }
}

if (process.argv[1] && process.argv[1].endsWith('migrate.ts')) {
  migrate().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}
