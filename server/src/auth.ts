import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from './config.js';
import { withAdmin, withTenant } from './db.js';
import { seedTenantDefaults } from './seed.js';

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

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (req, reply) => {
    const { email, password } = req.body as { email: string; password: string };
    const row = await withAdmin(async (db) => {
      const u = (await db.query('SELECT * FROM app_user WHERE email = $1', [String(email ?? '').toLowerCase()])).rows[0];
      if (!u || !(await verifyPassword(String(password ?? ''), u.password_hash))) return null;
      const t = (await db.query('SELECT tenant_id, role FROM user_tenant WHERE user_id = $1 ORDER BY role LIMIT 1', [u.id])).rows[0];
      return t ? { userId: u.id, tenantId: t.tenant_id, role: t.role } : null;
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
      const tenants = (await db.query(
        `SELECT t.id, t.name, ut.role FROM user_tenant ut JOIN tenant t ON t.id = ut.tenant_id WHERE ut.user_id = $1 ORDER BY t.name`, [s.userId])).rows;
      return { user, tenantId: s.tenantId, role: s.role, tenants, aiEnabled: config.ai.provider !== 'none' };
    });
  });

  app.post('/api/auth/tenant', { preHandler: requireAuth }, async (req, reply) => {
    const { tenantId } = req.body as { tenantId: string };
    const t = await withAdmin(async (db) =>
      (await db.query('SELECT role FROM user_tenant WHERE user_id = $1 AND tenant_id = $2', [req.session!.userId, tenantId])).rows[0]);
    if (!t) return reply.code(403).send({ error: 'Kein Zugriff auf diesen Mandanten' });
    setSession(reply, { userId: req.session!.userId, tenantId, role: t.role });
    return { ok: true };
  });

  app.post('/api/auth/password', { preHandler: requireAuth }, async (req, reply) => {
    const { oldPassword, newPassword } = req.body as { oldPassword: string; newPassword: string };
    if (!newPassword || newPassword.length < 8) return reply.code(400).send({ error: 'Das neue Passwort braucht mindestens 8 Zeichen' });
    const ok = await withAdmin(async (db) => {
      const u = (await db.query('SELECT password_hash FROM app_user WHERE id = $1', [req.session!.userId])).rows[0];
      if (!(await verifyPassword(oldPassword ?? '', u.password_hash))) return false;
      await db.query('UPDATE app_user SET password_hash = $1 WHERE id = $2', [await hashPassword(newPassword), req.session!.userId]);
      return true;
    });
    if (!ok) return reply.code(400).send({ error: 'Bisheriges Passwort falsch' });
    return { ok: true };
  });

  // Mandanten- und Benutzerverwaltung (nur Rolle admin)
  const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.session?.role !== 'admin') return reply.code(403).send({ error: 'Nur für Administratoren' });
  };

  app.post('/api/admin/tenants', { preHandler: [requireAuth, requireAdmin] }, async (req) => {
    const { name } = req.body as { name: string };
    const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + crypto.randomBytes(3).toString('hex');
    const id = await withAdmin(async (db) => {
      const t = (await db.query('INSERT INTO tenant (name, slug) VALUES ($1,$2) RETURNING id', [name, slug])).rows[0];
      await db.query(`INSERT INTO user_tenant (user_id, tenant_id, role) VALUES ($1,$2,'admin')`, [req.session!.userId, t.id]);
      return t.id as string;
    });
    await withTenant(id, (db) => seedTenantDefaults(db, id));
    return { id };
  });

  app.get('/api/admin/users', { preHandler: [requireAuth, requireAdmin] }, async (req) =>
    withAdmin(async (db) => (await db.query(
      `SELECT u.id, u.email, u.display_name, ut.role FROM user_tenant ut JOIN app_user u ON u.id = ut.user_id WHERE ut.tenant_id = $1 ORDER BY u.display_name`,
      [req.session!.tenantId])).rows));

  app.post('/api/admin/users', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { email, displayName, password, role } = req.body as { email: string; displayName: string; password: string; role: string };
    if (!email || !password || password.length < 8) return reply.code(400).send({ error: 'E-Mail und Passwort (mind. 8 Zeichen) nötig' });
    return withAdmin(async (db) => {
      const u = (await db.query(
        `INSERT INTO app_user (email, display_name, password_hash) VALUES ($1,$2,$3)
         ON CONFLICT (email) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
        [email.toLowerCase(), displayName || email, await hashPassword(password)])).rows[0];
      await db.query(`INSERT INTO user_tenant (user_id, tenant_id, role) VALUES ($1,$2,$3)
        ON CONFLICT (user_id, tenant_id) DO UPDATE SET role = EXCLUDED.role`, [u.id, req.session!.tenantId, role || 'editor']);
      return { id: u.id };
    });
  });
}
