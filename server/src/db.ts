import pg from 'pg';
import { config } from './config.js';

// Datum als Text zurueckgeben (kein Zeitzonen-Versatz)
pg.types.setTypeParser(1082, (v: string) => v);

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

export type Db = pg.PoolClient;

/** Fuehrt fn in einer Transaktion mit Mandantenkontext und Row-Level-Security aus. */
export async function withTenant<T>(tenantId: string, fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE isms_app');
    await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Plattform-Zugriff ohne Mandantenkontext (Login, Mandantenverwaltung, Migration). */
export async function withAdmin<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function nextRef(db: Db, tenantId: string, prefix: string): Promise<string> {
  const r = await db.query(
    `INSERT INTO ref_counter (tenant_id, prefix, last) VALUES ($1, $2, 1)
     ON CONFLICT (tenant_id, prefix) DO UPDATE SET last = ref_counter.last + 1
     RETURNING last`,
    [tenantId, prefix],
  );
  return `${prefix}-${String(r.rows[0].last).padStart(3, '0')}`;
}

export async function audit(db: Db, tenantId: string, userId: string | null, objectType: string,
  objectId: string | null, action: string, changes?: unknown) {
  await db.query(
    `INSERT INTO audit_log (tenant_id, object_type, object_id, action, changes, user_id) VALUES ($1,$2,$3,$4,$5,$6)`,
    [tenantId, objectType, objectId, action, changes === undefined ? null : JSON.stringify(changes), userId],
  );
}
