import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { withAdmin } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';

/**
 * Filter fuer Controls: Attribute aus dem Katalog (schreibgeschuetzt), aus dem Modell abgeleitet und eigene Dimensionen
 * (plattformweit fuer alle Mandanten gleich). Je Control koennen beliebig viele Werte je Dimension gelten.
 */
type Facet = { key: string; label: string; group: 'catalog' | 'model' | 'custom'; values: Map<string, { label: string; count: number }> };

const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
  if (req.session?.role !== 'admin') return reply.code(403).send({ error: 'Nur für Administratoren' });
};

export async function controlAttributeRoutes(app: FastifyInstance) {
  // Attribute je Control und Filter-Dimensionen mit Anzahl
  app.get('/api/controls/attributes', { preHandler: requireAuth }, async (req) => tx(req, async (db) => {
    const facets = new Map<string, Facet>();
    const controls: Record<string, Record<string, string[]>> = {};
    const add = (cid: string, key: string, label: string, group: Facet['group'], value: string | null, valueLabel?: string | null) => {
      if (value == null || value === '') return;
      let f = facets.get(key);
      if (!f) { f = { key, label, group, values: new Map() }; facets.set(key, f); }
      const c = (controls[cid] ??= {});
      const list = (c[key] ??= []);
      if (list.includes(value)) return;
      list.push(value);
      const v = f.values.get(value) ?? { label: valueLabel ?? value, count: 0 };
      v.count++;
      f.values.set(value, v);
    };
    const ids = (await db.query(`SELECT c.id, c.origin, c.implementation_status, c.control_type, c.nature, c.owner_id, u.display_name AS owner
      FROM control c LEFT JOIN app_user u ON u.id = c.owner_id WHERE c.archived_at IS NULL`)).rows;
    for (const c of ids) {
      add(c.id, 'origin', 'Herkunft', 'model', c.origin);
      add(c.id, 'status', 'Umsetzungsstand', 'model', c.implementation_status);
      add(c.id, 'type', 'Control-Typ (eigen)', 'model', c.control_type);
      add(c.id, 'nature', 'Art', 'model', c.nature);
      add(c.id, 'owner', 'Owner', 'model', c.owner_id ?? '-', c.owner ?? 'ohne Owner');
    }
    // Katalog: Attribute und Kapitel der gemappten Anforderungen
    const reqs = `SELECT cr.control_id, cr.requirement_id FROM control_requirement cr JOIN control c ON c.id = cr.control_id AND c.archived_at IS NULL
      UNION SELECT c.id, c.source_requirement_id FROM control c WHERE c.archived_at IS NULL AND c.source_requirement_id IS NOT NULL`;
    for (const r of (await db.query(`SELECT DISTINCT x.control_id, a.dimension, a.value FROM (${reqs}) x JOIN requirement_attribute a ON a.requirement_id = x.requirement_id`)).rows) {
      add(r.control_id, `iso:${r.dimension}`, r.dimension, 'catalog', r.value);
    }
    for (const r of (await db.query(`SELECT DISTINCT x.control_id, p.id AS chapter_id, p.code, t.title, f.name AS framework
      FROM (${reqs}) x JOIN requirement q ON q.id = x.requirement_id
      JOIN framework_version v ON v.id = q.framework_version_id JOIN framework f ON f.id = v.framework_id
      LEFT JOIN requirement p ON p.id = q.parent_id
      LEFT JOIN LATERAL (SELECT title FROM requirement_text t WHERE t.requirement_id = p.id ORDER BY (t.language = 'de') DESC LIMIT 1) t ON true`)).rows) {
      add(r.control_id, 'framework', 'Norm / Regelwerk', 'catalog', r.framework);
      if (r.chapter_id) add(r.control_id, 'chapter', 'Kapitel / Thema', 'catalog', r.chapter_id, `${r.code} ${r.title ?? ''}`.trim());
    }
    // Modell: RACI-Rollen, Schutzobjekt-Gruppen, Gefaehrdungen, Risiken
    for (const r of (await db.query(`SELECT x.control_id, o.code, o.name, x.letter FROM control_raci x JOIN org_role o ON o.id = x.org_role_id ORDER BY o.code, x.letter`)).rows) {
      add(r.control_id, 'raci', 'Rolle (RACI)', 'model', `${r.code}:${r.letter}`, `${r.name} · ${r.letter}`);
      add(r.control_id, 'role', 'Rolle (alle Buchstaben)', 'model', r.code, r.name);
    }
    for (const r of (await db.query(`SELECT DISTINCT ci.control_id, g.code, g.name FROM control_implementation ci JOIN asset a ON a.id = ci.asset_id AND a.archived_at IS NULL
        JOIN asset_group g ON g.id = a.asset_group_id
      UNION SELECT r.control_id, g.code, g.name FROM control_applicability_rule r JOIN asset_group g ON g.id = r.asset_group_id`)).rows) {
      add(r.control_id, 'asset_group', 'Schutzobjekt-Gruppe', 'model', r.code, r.name);
    }
    for (const r of (await db.query(`SELECT DISTINCT coalesce(ch.control_id, x.control_id) AS control_id, h.id, h.code, h.name
      FROM control_hazard ch JOIN hazard h ON h.id = ch.hazard_id
      LEFT JOIN (${reqs}) x ON x.requirement_id = ch.requirement_id
      WHERE coalesce(ch.control_id, x.control_id) IS NOT NULL AND (ch.origin <> 'best_practice' OR ch.confirmed_at IS NOT NULL)`)).rows) {
      add(r.control_id, 'hazard', 'Gefährdung', 'model', r.id, `${r.code ?? ''} ${r.name}`.trim());
    }
    const withRisk = new Set((await db.query(`SELECT DISTINCT rc.control_id FROM risk_control rc JOIN risk r ON r.id = rc.risk_id AND r.archived_at IS NULL`)).rows.map((r) => r.control_id));
    for (const c of ids) add(c.id, 'risk', 'Risikobezug', 'model', withRisk.has(c.id) ? 'yes' : 'no', withRisk.has(c.id) ? 'mit Risiko verknüpft' : 'ohne Risiko');
    // Eigene Dimensionen (fuer alle Mandanten gleich)
    const dims = (await db.query(`SELECT * FROM attribute_dimension WHERE archived_at IS NULL AND 'control' = ANY(applies_to) ORDER BY sort_order, name`)).rows;
    for (const d of dims) facets.set(`custom:${d.id}`, { key: `custom:${d.id}`, label: d.name, group: 'custom', values: new Map((d.options as string[]).map((o) => [o, { label: o, count: 0 }])) });
    for (const r of (await db.query(`SELECT a.control_id, a.dimension_id, a.value, d.name FROM control_attribute a JOIN attribute_dimension d ON d.id = a.dimension_id AND d.archived_at IS NULL AND 'control' = ANY(d.applies_to)`)).rows) {
      add(r.control_id, `custom:${r.dimension_id}`, r.name, 'custom', r.value);
    }
    return {
      controls,
      dimensions: dims,
      facets: [...facets.values()].map((f) => ({ key: f.key, label: f.label, group: f.group,
        values: [...f.values.entries()].map(([value, v]) => ({ value, label: v.label, count: v.count })) })),
    };
  }));

  // Eigene Werte eines Controls bzw. einer Massnahme fuer eine Dimension ersetzen
  for (const [path, kind, table, col] of [['controls', 'control', 'control_attribute', 'control_id'], ['measures', 'measure', 'measure_attribute', 'measure_id']] as const) {
    app.put(`/api/${path}/:id/attributes/:dimensionId`, { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
      const { id, dimensionId } = req.params as { id: string; dimensionId: string };
      const values = ((req.body as { values?: string[] })?.values ?? []).map((v) => String(v).trim()).filter(Boolean);
      return tx(req, async (db) => {
        const d = (await db.query('SELECT * FROM attribute_dimension WHERE id = $1 AND archived_at IS NULL AND $2 = ANY(applies_to)', [dimensionId, kind])).rows[0];
        if (!d) return reply.code(404).send({ error: 'Attribut nicht gefunden' });
        if (!d.multi && values.length > 1) return reply.code(400).send({ error: `«${d.name}» erlaubt nur einen Wert` });
        const bad = d.options.length ? values.filter((v) => !d.options.includes(v)) : [];
        if (bad.length) return reply.code(400).send({ error: `Ungültiger Wert für «${d.name}»: ${bad.join(', ')}` });
        await db.query(`DELETE FROM ${table} WHERE ${col} = $1 AND dimension_id = $2`, [id, dimensionId]);
        for (const v of [...new Set(values)]) {
          await db.query(`INSERT INTO ${table} (tenant_id, ${col}, dimension_id, value) VALUES (current_tenant(), $1, $2, $3)`, [id, dimensionId, v]);
        }
        return { ok: true };
      });
    });
  }

  app.get('/api/measures/:id/attributes', { preHandler: requireAuth }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => ({ catalog: [], custom: (await db.query(`SELECT d.*, coalesce((SELECT array_agg(value ORDER BY value) FROM measure_attribute WHERE measure_id = $1 AND dimension_id = d.id), '{}') AS values
      FROM attribute_dimension d WHERE d.archived_at IS NULL AND 'measure' = ANY(d.applies_to) ORDER BY d.sort_order, d.name`, [id])).rows }));
  });

  // Attribute eines Controls: Katalog (schreibgeschuetzt) und eigene
  app.get('/api/controls/:id/attributes', { preHandler: requireAuth }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const catalog = (await db.query(`SELECT a.dimension, array_agg(DISTINCT a.value ORDER BY a.value) AS values FROM requirement_attribute a
        WHERE a.requirement_id IN (SELECT requirement_id FROM control_requirement WHERE control_id = $1 UNION SELECT source_requirement_id FROM control WHERE id = $1)
        GROUP BY a.dimension ORDER BY a.dimension`, [id])).rows;
      const dims = (await db.query(`SELECT d.*, coalesce((SELECT array_agg(value ORDER BY value) FROM control_attribute WHERE control_id = $1 AND dimension_id = d.id), '{}') AS values
        FROM attribute_dimension d WHERE d.archived_at IS NULL AND 'control' = ANY(d.applies_to) ORDER BY d.sort_order, d.name`, [id])).rows;
      return { catalog, custom: dims };
    });
  });

  // Plattformweite Dimensionen pflegen (Rolle admin; gilt fuer alle Mandanten)
  app.get('/api/attribute-dimensions', { preHandler: requireAuth }, async (req) =>
    tx(req, async (db) => (await db.query(`SELECT * FROM attribute_dimension WHERE archived_at IS NULL ORDER BY sort_order, name`)).rows));

  const clean = (b: any) => ({
    name: String(b.name ?? '').trim(), description: b.description ? String(b.description) : null,
    options: (Array.isArray(b.options) ? b.options : String(b.options ?? '').split(',')).map((x: unknown) => String(x).trim()).filter(Boolean),
    multi: b.multi !== false, sort_order: Number(b.sort_order) || 0,
    applies_to: (Array.isArray(b.applies_to) && b.applies_to.length ? b.applies_to : ['control']).filter((x: string) => ['control', 'measure'].includes(x)),
  });
  app.post('/api/attribute-dimensions', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const d = clean(req.body);
    if (!d.name) return reply.code(400).send({ error: 'Bitte einen Namen angeben' });
    const code = d.name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') + '_' + Math.random().toString(36).slice(2, 5);
    return withAdmin(async (db) => (await db.query(`INSERT INTO isms.attribute_dimension (code, name, description, options, multi, sort_order, applies_to) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [code, d.name, d.description, d.options, d.multi, d.sort_order, d.applies_to])).rows[0]);
  });
  app.put('/api/attribute-dimensions/:id', { preHandler: [requireAuth, requireAdmin] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const d = clean(req.body);
    if (!d.name) return reply.code(400).send({ error: 'Bitte einen Namen angeben' });
    return withAdmin(async (db) => (await db.query(`UPDATE isms.attribute_dimension SET name = $2, description = $3, options = $4, multi = $5, sort_order = $6, applies_to = $7, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, d.name, d.description, d.options, d.multi, d.sort_order, d.applies_to])).rows[0]);
  });
  app.delete('/api/attribute-dimensions/:id', { preHandler: [requireAuth, requireAdmin] }, async (req) => {
    const { id } = req.params as { id: string };
    return withAdmin(async (db) => { await db.query('UPDATE isms.attribute_dimension SET archived_at = now() WHERE id = $1', [id]); return { ok: true }; });
  });
}
