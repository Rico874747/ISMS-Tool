import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from './config.js';
import { withAdmin, withTenant, type Db } from './db.js';
import { createTenant } from './seed.js';

const scrypt = promisify(crypto.scrypt) as (pw: string, salt: string, len: number) => Promise<Buffer>;

export async function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt}$${key.toString('hex')}`;
}

export async function verifyPassword(pw: string, stored: string) {
  const [, salt, hex] = stored.split('$');
  if (!salt || !hex) return false;
  const key = await scrypt(pw, salt, 64);
  return crypto.timingSafeEqual(key, Buffer.from(hex, 'hex'));
}

export interface Session { userId: string; tenantId: string; role: string; exp: number }

declare module 'fastify' {
  interface FastifyRequest { session?: Session }
}

const COOKIE = 'isms_session';

function sign(s: Session) {
  const body = Buffer.from(JSON.stringify(s)).toString('base64url');
  const mac = crypto.createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function unsign(token: string | undefined): Session | null {
  if (!token) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', config.sessionSecret).update(body).digest('base64url');
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  const s = JSON.parse(Buffer.from(body, 'base64url').toString()) as Session;
  return s.exp > Date.now() ? s : null;
}

function setSession(reply: FastifyReply, s: Omit<Session, 'exp'>) {
  const session = { ...s, exp: Date.now() + 12 * 3600 * 1000 };
  reply.setCookie(COOKIE, sign(session), { path: '/', httpOnly: true, sameSite: 'lax' });
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const s = unsign(req.cookies[COOKIE]);
  if (!s) return reply.code(401).send({ error: 'Nicht angemeldet' });
  req.session = s;
}

export function canWrite(req: FastifyRequest) {
  return req.session && req.session.role !== 'reader';
}

export async function requireWrite(req: FastifyRequest, reply: FastifyReply) {
  if (!canWrite(req)) return reply.code(403).send({ error: 'Keine Schreibberechtigung' });
}

/** Rolle eines Benutzers im Mandanten (Systemrollen admin, ciso, editor, reader). */
const ROLE_SQL = `SELECT r.name FROM role_assignment ra JOIN role r ON r.id = ra.role_id
  WHERE ra.user_id = $1 AND (ra.valid_to IS NULL OR ra.valid_to >= current_date)
  ORDER BY array_position(ARRAY['admin','ciso','editor','reader'], r.name) LIMIT 1`;

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (req, reply) => {
    const { email, password } = req.body as { email: string; password: string };
    const row = await withAdmin(async (db) => {
      // Eine E-Mail kann in mehreren Mandanten vorkommen; erster Treffer mit passendem Passwort und Rolle
      const users = (await db.query(`SELECT u.id, u.tenant_id, c.password_hash FROM app_user u JOIN local_credential c ON c.user_id = u.id
        JOIN tenant t ON t.id = u.tenant_id AND t.status = 'active'
        WHERE lower(u.email) = $1 AND u.archived_at IS NULL AND coalesce(u.active, true) ORDER BY t.created_at`, [String(email ?? '').toLowerCase().trim()])).rows;
      for (const u of users) {
        if (!(await verifyPassword(String(password ?? ''), u.password_hash))) continue;
        const r = (await db.query(ROLE_SQL, [u.id])).rows[0];
        if (r) return { userId: u.id as string, tenantId: u.tenant_id as string, role: r.name as string };
      }
      return null;
    });
    if (!row) return reply.code(401).send({ error: 'E-Mail oder Passwort falsch' });
    setSession(reply, row);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req) => {
    const s = req.session!;
    return withAdmin(async (db) => {
      const user = (await db.query('SELECT id, email, display_name FROM app_user WHERE id = $1', [s.userId])).rows[0];
      const tenants = (await db.query(`SELECT t.id, t.name, u.id AS user_id FROM app_user u JOIN tenant t ON t.id = u.tenant_id
        WHERE lower(u.email) = lower($1) AND u.archived_at IS NULL AND EXISTS (SELECT 1 FROM role_assignment ra WHERE ra.user_id = u.id) ORDER BY t.name`, [user.email])).rows;
      for (const t of tenants) t.role = (await db.query(ROLE_SQL, [t.user_id])).rows[0]?.name;
      return { user, tenantId: s.tenantId, role: s.role, tenants, aiEnabled: config.ai.provider !== 'none' };
    });
  });

  app.post('/api/auth/tenant', { preHandler: requireAuth }, async (req, reply) => {
    const { tenantId } = req.body as { tenantId: string };
    const t = await withAdmin(async (db) => {
      const u = (await db.query(`SELECT u2.id FROM app_user u1 JOIN app_user u2 ON lower(u2.email) = lower(u1.email) AND u2.tenant_id = $2 AND u2.archived_at IS NULL
        WHERE u1.id = $1`, [req.session!.userId, tenantId])).rows[0];
      if (!u) return null;
      const r = (await db.query(ROLE_SQL, [u.id])).rows[0];
      return r ? { userId: u.id as string, role: r.name as string } : null;
    });
    if (!t) return reply.code(403).send({ error: 'Kein Zugriff auf diesen Mandanten' });
    setSession(reply, { userId: t.userId, tenantId, role: t.role });
    return { ok: true };
  });

  app.post('/api/auth/password', { preHandler: requireAuth }, async (req, reply) => {
    const { oldPassword, newPassword } = req.body as { oldPassword: string; newPassword: string };
    if (!newPassword || newPassword.length < 8) return reply.code(400).send({ error: 'Das neue Passwort braucht mindestens 8 Zeichen' });
    const ok = await withAdmin(async (db) => {
      const u = (await db.query('SELECT password_hash FROM local_credential WHERE user_id = $1', [req.session!.userId])).rows[0];
      if (!u || !(await verifyPassword(oldPassword ?? '', u.password_hash))) return false;
      // gleiches Passwort fuer alle Mandanten derselben E-Mail
      await db.query(`UPDATE local_credential SET password_hash = $1 WHERE user_id IN (
        SELECT u2.id FROM app_user u1 JOIN app_user u2 ON lower(u2.email) = lower(u1.email) WHERE u1.id = $2)`, [await hashPassword(newPassword), req.session!.userId]);
      return true;
    });
    if (!ok) return reply.code(400).send({ error: 'Bisheriges Passwort falsch' });
    return { ok: true };
  });

  // Mandanten- und Benutzerverwaltung (nur Rolle admin)
  const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.session?.role !== 'admin') return reply.code(403).send({ error: 'Nur für Administratoren' });
  };

  app.post('/api/admin/tenants', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { name } = req.body as { name: string };
    if (!name?.trim()) return reply.code(400).send({ error: 'Name fehlt' });
    const me = await withAdmin(async (db) => (await db.query(
      'SELECT u.email, u.display_name, c.password_hash FROM app_user u JOIN local_credential c ON c.user_id = u.id WHERE u.id = $1', [req.session!.userId])).rows[0]);
    const t = await createTenant(name.trim(), { email: me.email, displayName: me.display_name, passwordHash: me.password_hash });
    return { id: t.tenantId };
  });

  app.get('/api/admin/users', { preHandler: [requireAuth, requireAdmin] }, async (req) =>
    withAdmin(async (db) => (await db.query(
      `SELECT u.id, u.email, u.display_name, (c.user_id IS NOT NULL) AS can_login,
              (SELECT r.name FROM role_assignment ra JOIN role r ON r.id = ra.role_id WHERE ra.user_id = u.id
                ORDER BY array_position(ARRAY['admin','ciso','editor','reader'], r.name) LIMIT 1) AS role
         FROM app_user u LEFT JOIN local_credential c ON c.user_id = u.id
        WHERE u.tenant_id = $1 AND u.archived_at IS NULL ORDER BY u.display_name`, [req.session!.tenantId])).rows));

  app.post('/api/admin/users', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { email, displayName, password, role } = req.body as { email: string; displayName: string; password: string; role: string };
    if (!email || !password || password.length < 8) return reply.code(400).send({ error: 'E-Mail und Passwort (mind. 8 Zeichen) nötig' });
    if (!['admin', 'ciso', 'editor', 'reader'].includes(role || 'editor')) return reply.code(400).send({ error: 'Unbekannte Rolle' });
    const T = req.session!.tenantId;
    const u = await withTenant(T, async (db) => (await db.query(
      `INSERT INTO app_user (tenant_id, email, display_name) VALUES ($1,$2,$3)
       ON CONFLICT (tenant_id, email) DO UPDATE SET display_name = EXCLUDED.display_name, archived_at = NULL RETURNING id`,
      [T, email.toLowerCase().trim(), displayName || email])).rows[0], req.session!.userId);
    await withAdmin(async (db) => {
      await db.query(`INSERT INTO local_credential (user_id, password_hash) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
        [u.id, await hashPassword(password)]);
      await db.query('DELETE FROM role_assignment WHERE user_id = $1', [u.id]);
      await db.query(`INSERT INTO role_assignment (tenant_id, user_id, role_id) VALUES ($1,$2,(SELECT id FROM role WHERE name = $3 AND tenant_id IS NULL))`, [T, u.id, role || 'editor']);
    });
    return { id: u.id };
  });
}

/** Transaktion im Mandanten- und Benutzerkontext der Anfrage (RLS, Audit-Trail). */
export function tx<T>(req: FastifyRequest, fn: (db: Db) => Promise<T>): Promise<T> {
  return withTenant(req.session!.tenantId, fn, req.session!.userId);
}
