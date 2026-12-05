import type { FastifyInstance } from 'fastify';
import { nextRef, type Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';

/**
 * Katalog-Controls (Datenmodell-Doc, Abschnitt B):
 * Anforderungen 1:1 als Controls uebernehmen, Anwendbarkeitsregeln je Schutzobjekt-Gruppe,
 * direkte Zuordnung «ISO x.y» zu einem Schutzobjekt, Erfüllungsmatrix.
 */

const TEXT_JOIN = `LEFT JOIN LATERAL (SELECT * FROM requirement_text t WHERE t.requirement_id = q.id ORDER BY (t.language = 'de') DESC LIMIT 1) t ON true`;
const CONTROL_TYPE: Record<string, string> = { preventive: 'preventive', detective: 'detective', corrective: 'corrective', präventiv: 'preventive', detektiv: 'detective', korrektiv: 'corrective' };

/** Standardregeln je Kapitel (ISO 27002:2022): 5 und 6 organisatorisch/personell, 7 physisch, 8 technologisch. */
export const DEFAULT_RULES: Record<string, string[]> = { '5': ['process'], '6': ['process'], '7': ['infrastructure'], '8': ['system', 'application'] };
const NATURE: Record<string, string> = { '5': 'organizational', '6': 'people', '7': 'physical', '8': 'technical' };

const chapterOf = (code: string) => code.split('.')[0];

/** Passende Schutzobjekte einer Regel (Gruppe, optional Klasse inkl. Unterklassen, optional Mindest-Schutzbedarf). */
const MATCH_SQL = `
  SELECT r.id AS rule_id, r.control_id, r.mode, a.id AS asset_id
    FROM control_applicability_rule r
    JOIN control c ON c.id = r.control_id AND c.archived_at IS NULL
    JOIN asset a ON a.asset_group_id = r.asset_group_id AND a.archived_at IS NULL
    LEFT JOIN v_asset_max_protection p ON p.asset_id = a.id
   WHERE r.active
     AND (r.asset_class_id IS NULL OR a.asset_class_id IN (
           WITH RECURSIVE sub(id) AS (SELECT r.asset_class_id UNION SELECT k.id FROM asset_class k JOIN sub ON k.parent_id = sub.id) SELECT id FROM sub))
     AND (r.min_protection_level IS NULL OR coalesce(p.max_level, 0) >= r.min_protection_level)`;

/** Pflicht-Regeln anwenden: fehlende Umsetzungen anlegen (auch fuer spaeter erfasste Schutzobjekte). */
export async function applyRules(db: Db, f: { assetIds?: string[]; ruleIds?: string[] } = {}) {
  const r = await db.query(`
    INSERT INTO control_implementation (tenant_id, control_id, asset_id, status, origin, rule_id)
    SELECT DISTINCT ON (m.control_id, m.asset_id) current_tenant(), m.control_id, m.asset_id, 'planned', 'rule', m.rule_id
      FROM (${MATCH_SQL}) m
     WHERE m.mode = 'mandatory' AND ($1::uuid[] IS NULL OR m.asset_id = ANY($1)) AND ($2::uuid[] IS NULL OR m.rule_id = ANY($2))
    ON CONFLICT (control_id, asset_id) DO NOTHING`, [f.assetIds ?? null, f.ruleIds ?? null]);
  return r.rowCount ?? 0;
}

/** Vorschlaege aus Regeln (Modus «Vorschlag») fuer ein Schutzobjekt, die noch nicht entschieden sind. */
export async function ruleSuggestions(db: Db, assetId: string) {
  return (await db.query(`
    SELECT DISTINCT ON (m.control_id) m.rule_id, m.control_id, m.mode, c.ref_code, c.name, c.origin,
           (SELECT string_agg(q.code, ', ' ORDER BY q.sort_order) FROM control_requirement cr JOIN requirement q ON q.id = cr.requirement_id WHERE cr.control_id = c.id) AS requirement_codes,
           ag.name AS group_name, cl.name AS class_name, ru.min_protection_level
      FROM (${MATCH_SQL}) m
      JOIN control c ON c.id = m.control_id
      JOIN control_applicability_rule ru ON ru.id = m.rule_id
      JOIN asset_group ag ON ag.id = ru.asset_group_id LEFT JOIN asset_class cl ON cl.id = ru.asset_class_id
     WHERE m.asset_id = $1 AND NOT EXISTS (SELECT 1 FROM control_implementation ci WHERE ci.control_id = m.control_id AND ci.asset_id = $1)
     ORDER BY m.control_id, m.mode`, [assetId])).rows
    .sort((a, b) => String(a.requirement_codes ?? a.ref_code).localeCompare(String(b.requirement_codes ?? b.ref_code), 'de', { numeric: true }));
}

/** Control fuer eine Katalog-Anforderung holen oder 1:1 anlegen (Text, Kontrolltyp, verantwortliche Rollen D -> R). */
export async function controlForRequirement(db: Db, tenantId: string, requirementId: string) {
  const existing = (await db.query(`SELECT c.id FROM control c WHERE c.archived_at IS NULL AND (c.source_requirement_id = $1
      OR EXISTS (SELECT 1 FROM control_requirement cr WHERE cr.control_id = c.id AND cr.requirement_id = $1)) ORDER BY c.source_requirement_id IS NULL LIMIT 1`, [requirementId])).rows[0];
  if (existing) return { id: existing.id as string, created: false };
  const q = (await db.query(`SELECT q.id, q.code, q.level, t.title, t.text, t.summary, t.description, t.purpose, t.guidance,
      (SELECT lower(value) FROM requirement_attribute a WHERE a.requirement_id = q.id AND a.dimension IN ('Control type','Controltyp','Massnahmentyp') ORDER BY value LIMIT 1) AS ctype,
      (SELECT json_agg(json_build_object('code', d.org_role_code, 'name', r.name) ORDER BY d.org_role_code) FROM requirement_role_default d
         LEFT JOIN org_role r ON r.code = d.org_role_code WHERE d.requirement_id = q.id AND d.raci_type = 'R') AS roles
    FROM requirement q ${TEXT_JOIN} WHERE q.id = $1`, [requirementId])).rows[0];
  if (!q) throw Object.assign(new Error('Anforderung nicht gefunden'), { statusCode: 404 });
  const ctype = String(q.ctype ?? '').replace(/^#/, '');
  const c = (await db.query(`INSERT INTO control (tenant_id, ref_code, name, description, control_type, nature, implementation_status, origin, source_requirement_id, custom_fields)
    VALUES (current_tenant(),$1,$2,$3,$4,$5,'planned','catalog',$6,$7) RETURNING id`,
    [await nextRef(db, tenantId, 'CTL'), `${q.code} ${q.title ?? ''}`.trim(), q.text ?? q.summary ?? q.description, CONTROL_TYPE[ctype] ?? null, NATURE[chapterOf(q.code)] ?? null, q.id,
      JSON.stringify({ responsible_roles: q.roles ?? [] })])).rows[0];
  await db.query(`INSERT INTO control_requirement (tenant_id, control_id, requirement_id, coverage) VALUES (current_tenant(),$1,$2,'full') ON CONFLICT DO NOTHING`, [c.id, q.id]);
  // RACI aus der Katalogvorlage vorbelegen (D = R)
  await db.query(`INSERT INTO control_raci (tenant_id, control_id, org_role_id, letter)
    SELECT DISTINCT current_tenant(), $1::uuid, o.id, d.raci_type FROM requirement_role_default d JOIN org_role o ON o.code = d.org_role_code
     WHERE d.requirement_id = $2 ON CONFLICT DO NOTHING`, [c.id, q.id]);
  return { id: c.id as string, created: true, code: q.code as string };
}

async function addDefaultRules(db: Db, controlId: string, code: string) {
  const groups = DEFAULT_RULES[chapterOf(code)] ?? [];
  let n = 0;
  for (const g of groups) {
    const r = await db.query(`INSERT INTO control_applicability_rule (tenant_id, control_id, asset_group_id, mode, notes)
      SELECT current_tenant(), $1, ag.id, 'suggest', 'Standardregel Kapitel ' || $3::text FROM asset_group ag WHERE ag.code = $2
        AND NOT EXISTS (SELECT 1 FROM control_applicability_rule x WHERE x.control_id = $1 AND x.asset_group_id = ag.id)`, [controlId, g, chapterOf(code)]);
    n += r.rowCount ?? 0;
  }
  return n;
}

export async function controlCatalogRoutes(app: FastifyInstance) {
  /**
   * Anforderungen eines Katalogs als Controls uebernehmen.
   * Auswahl: chapters (z.B. ["5","8"]), attribute {dimension, value}, role (org_role_code mit D/R) oder requirement_ids. Ohne Auswahl: alle.
   */
  app.post('/api/frameworks/:id/adopt', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { chapters?: string[]; attribute?: { dimension: string; value: string } | null; role?: string | null; requirement_ids?: string[]; default_rules?: boolean };
    return tx(req, async (db) => {
      const reqs = (await db.query(`SELECT q.id, q.code FROM requirement q WHERE q.framework_version_id = $1 AND q.level = 'control'
          AND ($2::text[] IS NULL OR split_part(q.code, '.', 1) = ANY($2))
          AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM requirement_attribute a WHERE a.requirement_id = q.id AND a.dimension = $3 AND a.value = $4))
          AND ($5::text IS NULL OR EXISTS (SELECT 1 FROM requirement_role_default d WHERE d.requirement_id = q.id AND d.org_role_code = $5))
          AND ($6::uuid[] IS NULL OR q.id = ANY($6))
        ORDER BY q.sort_order`,
        [id, b.chapters?.length ? b.chapters : null, b.attribute?.dimension ?? null, b.attribute?.value ?? null, b.role || null, b.requirement_ids?.length ? b.requirement_ids : null])).rows;
      let created = 0, existing = 0, rules = 0;
      for (const q of reqs) {
        const c = await controlForRequirement(db, req.session!.tenantId, q.id);
        if (c.created) created++; else existing++;
        if (b.default_rules !== false && c.created) rules += await addDefaultRules(db, c.id, q.code);
      }
      return { selected: reqs.length, created, existing, rules };
    });
  });

  // Regeln eines Controls
  app.get('/api/controls/:id/rules', { preHandler: requireAuth }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => (await db.query(`SELECT r.*, g.name AS group_name, c.name AS class_name,
        (SELECT count(*)::int FROM (${MATCH_SQL}) m WHERE m.rule_id = r.id) AS matching_assets
      FROM control_applicability_rule r JOIN asset_group g ON g.id = r.asset_group_id LEFT JOIN asset_class c ON c.id = r.asset_class_id
      WHERE r.control_id = $1 ORDER BY g.sort_order`, [id])).rows);
  });

  app.post('/api/rules/apply', { preHandler: [requireAuth, requireWrite] }, async (req) =>
    tx(req, async (db) => ({ created: await applyRules(db) })));

  // Schutzobjekt: Control direkt zuordnen (bestehendes Control oder Katalog-Anforderung, Control wird bei Bedarf angelegt)
  app.post('/api/assets/:id/controls', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as { control_id?: string; requirement_id?: string; requirement_ids?: string[]; control_ids?: string[] };
    return tx(req, async (db) => {
      const controlIds = [...(b.control_ids ?? []), ...(b.control_id ? [b.control_id] : [])];
      let createdControls = 0;
      for (const r of [...(b.requirement_ids ?? []), ...(b.requirement_id ? [b.requirement_id] : [])]) {
        const c = await controlForRequirement(db, req.session!.tenantId, r);
        if (c.created) createdControls++;
        controlIds.push(c.id);
      }
      if (!controlIds.length) return reply.code(400).send({ error: 'Kein Control oder keine Anforderung gewählt' });
      let n = 0;
      for (const c of controlIds) {
        const r = await db.query(`INSERT INTO control_implementation (tenant_id, control_id, asset_id, status, origin) VALUES (current_tenant(),$1,$2,'planned','manual')
          ON CONFLICT (control_id, asset_id) DO NOTHING`, [c, id]);
        n += r.rowCount ?? 0;
      }
      return { assigned: n, createdControls };
    });
  });

  // Regel-Vorschlag entscheiden: uebernehmen oder als nicht anwendbar festhalten (mit Begruendung)
  app.post('/api/assets/:id/suggestions', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as { control_id: string; rule_id?: string | null; decision: 'accept' | 'not_applicable'; reason?: string };
    if (b.decision === 'not_applicable' && !b.reason?.trim()) return reply.code(400).send({ error: 'Bitte begründen, warum das Control nicht anwendbar ist' });
    return tx(req, async (db) => (await db.query(`INSERT INTO control_implementation (tenant_id, control_id, asset_id, status, origin, rule_id, implementation_description)
      VALUES (current_tenant(),$1,$2,$3,'rule',$4,$5) ON CONFLICT (control_id, asset_id) DO NOTHING RETURNING *`,
      [b.control_id, id, b.decision === 'accept' ? 'planned' : 'not_applicable', b.rule_id ?? null, b.decision === 'accept' ? null : `Nicht anwendbar: ${b.reason}`])).rows[0] ?? { ok: true });
  });

  /**
   * Erfüllungsmatrix Schutzobjekte x Controls (Heatmap).
   * Filter: fw (Katalogversion), chapter, group (asset_group_id), le, only_catalog
   */
  app.get('/api/implementation-matrix', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { fw?: string; chapter?: string; group?: string; le?: string };
    return tx(req, async (db) => {
      const assets = (await db.query(`SELECT a.id, a.ref_code, a.name, g.name AS group_name, g.code AS group_code, a.asset_group_id
          FROM asset a JOIN asset_group g ON g.id = a.asset_group_id
         WHERE a.archived_at IS NULL AND ($1::uuid IS NULL OR a.asset_group_id = $1) AND ($2::uuid IS NULL OR a.legal_entity_id = $2)
         ORDER BY g.sort_order, a.ref_code`, [q.group || null, q.le || null])).rows;
      const controls = (await db.query(`SELECT c.id, c.ref_code, c.name, c.origin,
          (SELECT min(rq.code) FROM control_requirement cr JOIN requirement rq ON rq.id = cr.requirement_id
            WHERE cr.control_id = c.id AND ($1::uuid IS NULL OR rq.framework_version_id = $1)) AS req_code,
          (SELECT min(rq.sort_order) FROM control_requirement cr JOIN requirement rq ON rq.id = cr.requirement_id
            WHERE cr.control_id = c.id AND ($1::uuid IS NULL OR rq.framework_version_id = $1)) AS req_sort
        FROM control c WHERE c.archived_at IS NULL`, [q.fw || null])).rows
        .filter((c) => (!q.fw || c.req_code) && (!q.chapter || (c.req_code && chapterOf(c.req_code) === q.chapter)))
        .sort((a, b) => (a.req_sort ?? 1e9) - (b.req_sort ?? 1e9) || String(a.ref_code).localeCompare(String(b.ref_code)));
      const ids = assets.map((a) => a.id);
      const cells = ids.length ? (await db.query(`SELECT ci.control_id, ci.asset_id, ci.status, ci.fulfillment_pct, ci.origin
          FROM control_implementation ci WHERE ci.asset_id = ANY($1)`, [ids])).rows : [];
      const suggestions = ids.length ? (await db.query(`SELECT DISTINCT m.control_id, m.asset_id FROM (${MATCH_SQL}) m
          WHERE m.asset_id = ANY($1) AND NOT EXISTS (SELECT 1 FROM control_implementation ci WHERE ci.control_id = m.control_id AND ci.asset_id = m.asset_id)`, [ids])).rows : [];
      const chapters = q.fw ? (await db.query(`SELECT q.code, t.title FROM requirement q ${TEXT_JOIN} WHERE q.framework_version_id = $1 AND q.level <> 'control' AND q.parent_id IS NULL ORDER BY q.sort_order`, [q.fw])).rows : [];
      return { assets, controls, cells, suggestions, chapters };
    });
  });
}
