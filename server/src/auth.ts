import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from './config.js';
import { resolveProvider } from './ai/providers.js';
import { withAdmin, withTenant, type Db } from './db.js';
import { addMember, createTenant, ensureIdentity, type MainEntity, type NewTenantOptions, type Subsidiary } from './seed.js';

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

export interface Session { identityId: string; userId: string; tenantId: string; role: string; exp: number }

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
  return s.exp > Date.now() && s.identityId ? s : null;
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

/** Mitgliedschaften einer Identitaet mit Mandantentyp und Rolle. */
async function memberships(db: Db, identityId: string) {
  const rows = (await db.query(`SELECT t.id, t.name, t.type, t.structure, m.app_user_id AS user_id FROM tenant_membership m JOIN tenant t ON t.id = m.tenant_id
     JOIN app_user u ON u.id = m.app_user_id AND u.archived_at IS NULL AND u.active
    WHERE m.identity_id = $1 AND t.status = 'active'
      AND (m.valid_from IS NULL OR m.valid_from <= current_date) AND (m.valid_until IS NULL OR m.valid_until >= current_date)
    ORDER BY t.type = 'template', t.name`, [identityId])).rows;
  for (const t of rows) t.role = (await db.query(ROLE_SQL, [t.user_id])).rows[0]?.name;
  return rows.filter((t) => t.role);
}

const ROLES = ['admin', 'ciso', 'editor', 'reader'];

export async function authRoutes(app: FastifyInstance) {
  app.post('/api/auth/login', async (req, reply) => {
    const { email, password } = req.body as { email: string; password: string };
    const row = await withAdmin(async (db) => {
      const i = (await db.query(`SELECT id, password_hash, last_tenant_id FROM identity WHERE email = $1`, [String(email ?? '').toLowerCase().trim()])).rows[0];
      if (!i?.password_hash || !(await verifyPassword(String(password ?? ''), i.password_hash))) return null;
      const ms = await memberships(db, i.id);
      // zuletzt genutzter Mandant, sonst der erste
      const m = ms.find((t) => t.id === i.last_tenant_id) ?? ms[0];
      return m ? { session: { identityId: i.id as string, userId: m.user_id as string, tenantId: m.id as string, role: m.role as string },
        tenants: ms.map((t) => ({ id: t.id, name: t.name, type: t.type, structure: t.structure, role: t.role })) } : null;
    });
    if (!row) return reply.code(401).send({ error: 'E-Mail oder Passwort falsch' });
    setSession(reply, row.session);
    // Mandantenliste fuer die Auswahl im Login (vorgewaehlt: zuletzt genutzter Mandant)
    return { ok: true, tenantId: row.session.tenantId, tenants: row.tenants };
  });

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req) => {
    const s = req.session!;
    const ai = await resolveProvider(s.tenantId);
    return withAdmin(async (db) => {
      const user = (await db.query('SELECT u.id, u.email, u.display_name FROM app_user u WHERE u.id = $1', [s.userId])).rows[0];
      const tenants = await memberships(db, s.identityId);
      const tenant = tenants.find((t) => t.id === s.tenantId);
      return { user, tenantId: s.tenantId, tenant, role: s.role, tenants, aiEnabled: !!ai.provider, aiReason: ai.reason ?? null };
    });
  });

  app.post('/api/auth/tenant', { preHandler: requireAuth }, async (req, reply) => {
    const { tenantId } = req.body as { tenantId: string };
    const m = await withAdmin(async (db) => {
      const m = (await memberships(db, req.session!.identityId)).find((t) => t.id === tenantId);
      if (m) await db.query('UPDATE identity SET last_tenant_id = $1 WHERE id = $2', [tenantId, req.session!.identityId]);
      return m;
    });
    if (!m) return reply.code(403).send({ error: 'Kein Zugriff auf diesen Mandanten' });
    setSession(reply, { identityId: req.session!.identityId, userId: m.user_id, tenantId, role: m.role });
    return { ok: true };
  });

  app.post('/api/auth/password', { preHandler: requireAuth }, async (req, reply) => {
    const { oldPassword, newPassword } = req.body as { oldPassword: string; newPassword: string };
    if (!newPassword || newPassword.length < 8) return reply.code(400).send({ error: 'Das neue Passwort braucht mindestens 8 Zeichen' });
    const ok = await withAdmin(async (db) => {
      const i = (await db.query('SELECT password_hash FROM identity WHERE id = $1', [req.session!.identityId])).rows[0];
      if (!i?.password_hash || !(await verifyPassword(oldPassword ?? '', i.password_hash))) return false;
      await db.query('UPDATE identity SET password_hash = $1 WHERE id = $2', [await hashPassword(newPassword), req.session!.identityId]);
      return true;
    });
    if (!ok) return reply.code(400).send({ error: 'Bisheriges Passwort falsch' });
    return { ok: true };
  });

  // Mandanten- und Benutzerverwaltung (nur Rolle admin)
  const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.session?.role !== 'admin') return reply.code(403).send({ error: 'Nur für Administratoren' });
  };

  /** Mandanten, die als Vorlage dienen koennen (alle eigenen Mitgliedschaften), mit ihren Katalogen. */
  app.get('/api/admin/templates', { preHandler: [requireAuth, requireAdmin] }, async (req) =>
    withAdmin(async (db) => {
      const ts = await memberships(db, req.session!.identityId);
      for (const t of ts) {
        t.catalogs = (await db.query(`SELECT fv.id, f.name, fv.version, fv.source, (SELECT count(*)::int FROM requirement r WHERE r.framework_version_id = fv.id AND r.level = 'control') AS controls
          FROM framework_version fv JOIN framework f ON f.id = fv.framework_id WHERE fv.tenant_id = $1 ORDER BY f.name`, [t.id])).rows;
        t.controls = (await db.query(`SELECT count(*)::int AS n FROM control WHERE tenant_id = $1 AND archived_at IS NULL`, [t.id])).rows[0].n;
      }
      return ts;
    }));

  /**
   * Neuer Mandant (Assistent): Typ, Vorlage, Kataloge mit Lizenzbestaetigung, Gesellschaften, Einladungen.
   * Kataloge stammen aus der Vorlage bzw. dem aktuellen Mandanten; die Lizenzquelle wird am Mandanten festgehalten.
   */
  app.post('/api/admin/tenants', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const b = req.body as {
      name: string; type?: string; templateTenantId?: string | null; catalogVersionIds?: string[]; copyControls?: boolean;
      licenseConfirmed?: boolean; licenseNote?: string; legalEntities?: string[];
      structure?: 'group' | 'single'; industry?: string | null; main?: MainEntity | null; subsidiaries?: Subsidiary[];
      engagement?: NewTenantOptions['engagement']; contacts?: NewTenantOptions['contacts'];
      invites?: { email: string; displayName?: string; role?: string }[];
    };
    if (!b.name?.trim()) return reply.code(400).send({ error: 'Name fehlt' });
    const type = (b.type ?? 'customer') as 'customer' | 'consulting' | 'demo' | 'template';
    if (!['customer', 'consulting', 'template', 'demo'].includes(type)) return reply.code(400).send({ error: 'Unbekannter Mandantentyp' });
    const structure = b.structure ?? 'group';
    if (!['group', 'single'].includes(structure)) return reply.code(400).send({ error: 'Struktur: Konzerngruppe oder Einzelfirma' });
    if (b.main && !b.main.name?.trim()) return reply.code(400).send({ error: structure === 'single' ? 'Firmenname fehlt' : 'Name der Holding fehlt' });
    if (structure === 'group' && b.main && !(b.subsidiaries ?? []).some((x) => x.name?.trim())) return reply.code(400).send({ error: 'Eine Gruppe braucht mindestens eine Tochtergesellschaft' });
    if (type === 'consulting' && b.engagement !== undefined && !b.engagement?.title?.trim()) return reply.code(400).send({ error: 'Auftrag des Beratungsmandats fehlt' });
    for (const x of b.subsidiaries ?? []) {
      if (x.ownership_pct != null && (x.ownership_pct < 0 || x.ownership_pct > 100)) return reply.code(400).send({ error: `Beteiligung ${x.name}: 0 bis 100 %` });
      if (x.group_importance != null && ![1, 2, 3].includes(Number(x.group_importance))) return reply.code(400).send({ error: `Bedeutung ${x.name}: 1 bis 3` });
    }
    const catalogs = b.catalogVersionIds ?? [];
    if ((catalogs.length || b.copyControls) && !b.licenseConfirmed) return reply.code(400).send({ error: 'Bitte bestätigen, dass die Lizenz die Nutzung der Kataloge für diesen Mandanten abdeckt' });
    const S = req.session!;
    const source = b.templateTenantId || S.tenantId;
    const allowed = await withAdmin(async (db) => (await memberships(db, S.identityId)).some((t) => t.id === source));
    if (!allowed) return reply.code(403).send({ error: 'Kein Zugriff auf die Vorlage' });
    for (const inv of b.invites ?? []) {
      if (!/^\S+@\S+\.\S+$/.test(inv.email ?? '')) return reply.code(400).send({ error: `Ungültige E-Mail: ${inv.email}` });
      if (inv.role && !ROLES.includes(inv.role)) return reply.code(400).send({ error: 'Unbekannte Rolle' });
    }
    const licenseNote = catalogs.length || b.copyControls
      ? `${b.licenseNote?.trim() || 'Lizenz bestätigt'} (bestätigt am ${new Date().toISOString().slice(0, 10)}, Quelle Mandant ${source})` : null;
    const t = await createTenant(b.name.trim(), S.identityId, {
      type, templateTenantId: b.templateTenantId || null, catalogSourceTenantId: source, catalogVersionIds: catalogs,
      copyControls: !!b.copyControls, licenseNote, legalEntities: b.legalEntities, ownerIdentityId: S.identityId,
      structure, industry: b.industry ?? null, main: b.main ? { ...b.main, name: b.main.name.trim() } : null, subsidiaries: b.subsidiaries,
      engagement: type === 'consulting' ? b.engagement ?? null : null, contacts: b.contacts,
    });
    // Einladungen: Konto anlegen (Startpasswort) oder bestehende Identitaet aufnehmen
    const invited = await withAdmin(async (db) => {
      const out: { email: string; role: string; initialPassword?: string }[] = [];
      for (const inv of b.invites ?? []) {
        const pw = crypto.randomBytes(9).toString('base64url');
        const i = await ensureIdentity(db, inv.email, inv.displayName ?? inv.email, await hashPassword(pw));
        await addMember(db, t.tenantId, i.id, inv.role ?? 'editor', S.identityId);
        out.push({ email: inv.email.toLowerCase(), role: inv.role ?? 'editor', ...(i.created ? { initialPassword: pw } : {}) });
      }
      return out;
    });
    return { id: t.tenantId, copied: t.copied, invited };
  });

  /** Aktuellen Mandanten umbenennen, Typ aendern (z.B. zur Vorlage machen). */
  app.patch('/api/admin/tenant', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { name, type } = req.body as { name?: string; type?: string };
    if (type && !['customer', 'consulting', 'template', 'demo'].includes(type)) return reply.code(400).send({ error: 'Unbekannter Mandantentyp' });
    await withAdmin((db) => db.query(`UPDATE tenant SET name = coalesce($1, name), type = coalesce($2, type) WHERE id = $3`, [name?.trim() || null, type ?? null, req.session!.tenantId]));
    return { ok: true };
  });

  app.get('/api/admin/users', { preHandler: [requireAuth, requireAdmin] }, async (req) =>
    withAdmin(async (db) => (await db.query(
      `SELECT u.id, u.email, u.display_name, (m.identity_id IS NOT NULL) AS can_login,
              (SELECT r.name FROM role_assignment ra JOIN role r ON r.id = ra.role_id WHERE ra.user_id = u.id
                ORDER BY array_position(ARRAY['admin','ciso','editor','reader'], r.name) LIMIT 1) AS role
         FROM app_user u LEFT JOIN tenant_membership m ON m.app_user_id = u.id
        WHERE u.tenant_id = $1 AND u.archived_at IS NULL ORDER BY u.display_name`, [req.session!.tenantId])).rows));

  app.post('/api/admin/users', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { email, displayName, password, role } = req.body as { email: string; displayName: string; password?: string; role: string };
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) return reply.code(400).send({ error: 'Gültige E-Mail nötig' });
    if (password && password.length < 8) return reply.code(400).send({ error: 'Passwort braucht mindestens 8 Zeichen' });
    if (!ROLES.includes(role || 'editor')) return reply.code(400).send({ error: 'Unbekannte Rolle' });
    const S = req.session!;
    return withAdmin(async (db) => {
      const existing = (await db.query('SELECT id FROM identity WHERE email = $1', [email.toLowerCase().trim()])).rows[0];
      if (!existing && !password) return reply.code(400).send({ error: 'Für ein neues Konto ist ein Passwort nötig' });
      // bestehende Konten behalten ihr Passwort (gilt fuer alle Mandanten)
      const i = await ensureIdentity(db, email, displayName || email, existing ? null : await hashPassword(password!));
      const id = await addMember(db, S.tenantId, i.id, role || 'editor', S.identityId);
      return { id, existingAccount: !i.created };
    });
  });
}

/** Transaktion im Mandanten- und Benutzerkontext der Anfrage (RLS, Audit-Trail). */
export function tx<T>(req: FastifyRequest, fn: (db: Db) => Promise<T>): Promise<T> {
  return withTenant(req.session!.tenantId, fn, req.session!.userId);
}
