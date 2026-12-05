// Verwaltung › KI: Verbindungen (plattformweit) und Einstellung je Mandant
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireAuth, tx } from '../auth.js';
import { withAdmin } from '../db.js';
import { config } from '../config.js';
import { encryptSecret, keyHint } from './secret.js';
import { providerFor, resolveProvider, type ConnectionRow } from './providers.js';

const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
  if (req.session?.role !== 'admin') return reply.code(403).send({ error: 'Nur für Administratoren' });
};

const ADAPTERS = ['anthropic', 'openai_compatible'];
const fail = (msg: string, code = 400) => Object.assign(new Error(msg), { statusCode: code });
const send = (reply: FastifyReply) => (e: Error & { statusCode?: number }) => reply.code(e.statusCode ?? 500).send({ error: e.message });

/** Verbindung ohne Schluessel fuer den Browser */
const pub = (c: Record<string, any>) => {
  const { api_key_enc, ...rest } = c;
  return { ...rest, has_key: !!api_key_enc };
};

interface ConnBody { name?: string; adapter_type?: string; base_url?: string | null; model?: string; api_key?: string; clear_key?: boolean; hosting?: string; enabled?: boolean }

function validate(b: ConnBody, existing?: Record<string, any>) {
  const name = (b.name ?? existing?.name ?? '').trim();
  const adapter = b.adapter_type ?? existing?.adapter_type;
  const model = (b.model ?? existing?.model ?? '').trim();
  const base = (b.base_url !== undefined ? b.base_url : existing?.base_url)?.trim() || null;
  if (!name) throw fail('Bitte einen Namen angeben');
  if (!ADAPTERS.includes(adapter)) throw fail('Unbekannter Anbieter');
  if (!model) throw fail('Bitte ein Modell angeben');
  if (adapter === 'openai_compatible') {
    if (!base) throw fail('Bitte die Adresse (Base URL) angeben, z.B. http://host.docker.internal:11434/v1');
    try { const u = new URL(base); if (!['http:', 'https:'].includes(u.protocol)) throw new Error(); } catch { throw fail('Die Adresse muss mit http:// oder https:// beginnen'); }
  }
  const hosting = b.hosting ?? existing?.hosting ?? (adapter === 'anthropic' ? 'external' : 'local');
  if (!['external', 'local'].includes(hosting)) throw fail('Ungültiger Betrieb');
  if (adapter === 'anthropic' && hosting === 'local') throw fail('Anthropic ist ein externer Dienst');
  return { name, adapter, model, base: adapter === 'anthropic' ? null : base, hosting };
}

async function runTest(c: ConnectionRow) {
  const started = Date.now();
  try {
    const p = providerFor(c);
    const r = await p.generateJson<{ ok: boolean; antwort: string }>({
      system: 'Du prüfst eine technische Verbindung. Antworte knapp auf Deutsch (Schweiz, ohne ß).',
      user: 'Bestätige mit ok=true und einem kurzen Satz, dass du erreichbar bist.',
      schema: { type: 'object', additionalProperties: false, required: ['ok', 'antwort'], properties: { ok: { type: 'boolean' }, antwort: { type: 'string' } } },
      maxTokens: 2000,
    });
    return { ok: true, message: `Verbunden mit ${r.model} in ${((Date.now() - started) / 1000).toFixed(1)} s. Antwort: «${String(r.data.antwort ?? '').slice(0, 160)}»` };
  } catch (e) {
    const err = e as Error & { status?: number };
    let msg = err.message || 'Unbekannter Fehler';
    if (err.status === 401 || /401|authentication|invalid x-api-key/i.test(msg)) msg = 'Der API-Schlüssel wurde abgelehnt (401). Bitte prüfen.';
    else if (err.status === 404 || /not_found|404/.test(msg)) msg = `Modell oder Adresse nicht gefunden: ${msg.slice(0, 200)}`;
    else if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(msg)) msg = `Dienst nicht erreichbar: ${msg.slice(0, 200)}. Läuft der Dienst, und stimmt die Adresse?`;
    return { ok: false, message: msg.slice(0, 500) };
  }
}

export async function aiSettingsRoutes(app: FastifyInstance) {
  // Uebersicht: Verbindungen, Einstellung dieses Mandanten, wirksame KI
  app.get('/api/ai/settings', { preHandler: [requireAuth, requireAdmin] }, async (req) => {
    const tenantId = req.session!.tenantId;
    const connections = await withAdmin(async (db) => (await db.query(`SELECT * FROM isms.ai_connection ORDER BY is_default DESC, name`)).rows.map(pub));
    const setting = await tx(req, async (db) => (await db.query(`SELECT * FROM tenant_ai_setting`)).rows[0] ?? { mode: 'default', connection_id: null, local_only: false, note: null });
    const eff = await resolveProvider(tenantId);
    const recent = await tx(req, async (db) => (await db.query(`SELECT l.created_at, l.use_case_code, l.model_name, l.status, l.error, l.input_tokens, l.output_tokens, l.latency_ms, u.display_name AS user_name
      FROM ai_request_log l LEFT JOIN app_user u ON u.id = l.user_id ORDER BY l.created_at DESC LIMIT 20`)).rows);
    return {
      connections, setting, recent,
      env: { provider: config.ai.provider, model: config.ai.model, baseUrl: config.ai.baseUrl || null },
      effective: { enabled: !!eff.provider, source: eff.source, name: eff.connection?.name ?? (eff.source === 'env' ? `.env (${eff.provider?.name} / ${eff.provider?.model})` : null),
        model: eff.provider?.model ?? null, reason: eff.reason ?? null },
    };
  });

  app.post('/api/ai/connections', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const b = (req.body ?? {}) as ConnBody;
    try {
      const v = validate(b);
      const key = b.api_key?.trim() || null;
      return await withAdmin(async (db) => {
        if ((await db.query(`SELECT 1 FROM isms.ai_connection WHERE lower(name) = lower($1)`, [v.name])).rowCount) throw fail('Eine Verbindung mit diesem Namen gibt es schon');
        const first = !(await db.query(`SELECT 1 FROM isms.ai_connection`)).rowCount;
        const r = (await db.query(`INSERT INTO isms.ai_connection (name, adapter_type, base_url, model, api_key_enc, api_key_hint, hosting, is_default, enabled, updated_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
          [v.name, v.adapter, v.base, v.model, key ? encryptSecret(key) : null, key ? keyHint(key) : null, v.hosting, first, b.enabled ?? true, req.session!.identityId])).rows[0];
        return pub(r);
      });
    } catch (e) { return send(reply)(e as Error); }
  });

  app.put('/api/ai/connections/:id', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as ConnBody;
    try {
      return await withAdmin(async (db) => {
        const cur = (await db.query(`SELECT * FROM isms.ai_connection WHERE id = $1`, [id])).rows[0];
        if (!cur) throw fail('Verbindung nicht gefunden', 404);
        const v = validate(b, cur);
        if ((await db.query(`SELECT 1 FROM isms.ai_connection WHERE lower(name) = lower($1) AND id <> $2`, [v.name, id])).rowCount) throw fail('Eine Verbindung mit diesem Namen gibt es schon');
        const key = b.api_key?.trim();
        let enc = cur.api_key_enc, hint = cur.api_key_hint;
        if (key) { enc = encryptSecret(key); hint = keyHint(key); } else if (b.clear_key) { enc = null; hint = null; }
        const changed = enc !== cur.api_key_enc || v.adapter !== cur.adapter_type || v.base !== cur.base_url || v.model !== cur.model;
        const r = (await db.query(`UPDATE isms.ai_connection SET name = $2, adapter_type = $3, base_url = $4, model = $5, api_key_enc = $6, api_key_hint = $7, hosting = $8,
            enabled = $9, updated_at = now(), updated_by = $10 ${changed ? ', last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL' : ''} WHERE id = $1 RETURNING *`,
          [id, v.name, v.adapter, v.base, v.model, enc, hint, v.hosting, b.enabled ?? cur.enabled, req.session!.identityId])).rows[0];
        return pub(r);
      });
    } catch (e) { return send(reply)(e as Error); }
  });

  app.delete('/api/ai/connections/:id', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    try {
      return await withAdmin(async (db) => {
        const used = (await db.query(`SELECT count(*)::int AS n FROM isms.tenant_ai_setting WHERE connection_id = $1 AND mode = 'connection'`, [id])).rows[0].n;
        if (used) throw fail(`Die Verbindung ist ${used} Mandant(en) fest zugeordnet. Bitte zuerst dort eine andere wählen.`);
        await db.query(`DELETE FROM isms.ai_connection WHERE id = $1`, [id]);
        return { ok: true };
      });
    } catch (e) { return send(reply)(e as Error); }
  });

  app.post('/api/ai/connections/:id/default', { preHandler: [requireAuth, requireAdmin] }, async (req) => {
    const { id } = req.params as { id: string };
    return withAdmin(async (db) => {
      await db.query(`UPDATE isms.ai_connection SET is_default = false WHERE is_default AND id <> $1`, [id]);
      await db.query(`UPDATE isms.ai_connection SET is_default = true, updated_at = now(), updated_by = $2 WHERE id = $1`, [id, req.session!.identityId]);
      return { ok: true };
    });
  });

  // Verbindung testen: kurze Anfrage an das Modell, Ergebnis wird gespeichert
  app.post('/api/ai/connections/:id/test', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const c = await withAdmin(async (db) => (await db.query(`SELECT * FROM isms.ai_connection WHERE id = $1`, [id])).rows[0]);
    if (!c) return reply.code(404).send({ error: 'Verbindung nicht gefunden' });
    const r = await runTest(c);
    await withAdmin((db) => db.query(`UPDATE isms.ai_connection SET last_test_at = now(), last_test_ok = $2, last_test_message = $3 WHERE id = $1`, [id, r.ok, r.message]));
    return r;
  });

  // Verfuegbare Modelle beim Anbieter abfragen
  app.get('/api/ai/connections/:id/models', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const c = await withAdmin(async (db) => (await db.query(`SELECT * FROM isms.ai_connection WHERE id = $1`, [id])).rows[0]);
    if (!c) return reply.code(404).send({ error: 'Verbindung nicht gefunden' });
    try {
      return { models: (await providerFor(c).listModels()).sort() };
    } catch (e) {
      return reply.code(502).send({ error: `Modelle konnten nicht abgefragt werden: ${(e as Error).message.slice(0, 200)}` });
    }
  });

  // Einstellung dieses Mandanten
  app.put('/api/ai/tenant-setting', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const b = (req.body ?? {}) as { mode?: string; connection_id?: string | null; local_only?: boolean; note?: string | null };
    if (!['default', 'connection', 'off'].includes(b.mode ?? '')) return reply.code(400).send({ error: 'Ungültige Einstellung' });
    if (b.mode === 'connection' && !b.connection_id) return reply.code(400).send({ error: 'Bitte eine Verbindung wählen' });
    if (b.connection_id && !(await withAdmin(async (db) => (await db.query(`SELECT 1 FROM isms.ai_connection WHERE id = $1`, [b.connection_id])).rowCount)))
      return reply.code(400).send({ error: 'Verbindung nicht gefunden' });
    return tx(req, async (db) => (await db.query(`INSERT INTO tenant_ai_setting (tenant_id, mode, connection_id, local_only, note, updated_by)
      VALUES (current_tenant(), $1, $2, $3, $4, $5)
      ON CONFLICT (tenant_id) DO UPDATE SET mode = EXCLUDED.mode, connection_id = EXCLUDED.connection_id, local_only = EXCLUDED.local_only, note = EXCLUDED.note,
        updated_at = now(), updated_by = EXCLUDED.updated_by RETURNING *`,
      [b.mode, b.mode === 'connection' ? b.connection_id : null, !!b.local_only, b.note?.trim() || null, req.session!.userId])).rows[0]);
  });
}
