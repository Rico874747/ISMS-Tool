import type { FastifyInstance } from 'fastify';
import { withTenant, audit } from '../db.js';
import { requireAuth, requireWrite } from '../auth.js';

export async function assetRoutes(app: FastifyInstance) {
  // Liste mit wirksamem (vererbtem) Schutzbedarf je Dimension
  app.get('/api/assets', { preHandler: requireAuth }, async (req) => {
    const { le, group } = req.query as { le?: string; group?: string };
    return withTenant(req.session!.tenantId, async (db) => {
      const rows = (await db.query(`
        SELECT a.*, g.name AS group_name, g.code AS group_code, c.name AS class_name, p.name AS owner_name, le.short_name AS legal_entity_name,
               (SELECT count(*) FROM risk_asset ra JOIN risk r ON r.id = ra.risk_id AND r.archived_at IS NULL WHERE ra.asset_id = a.id)::int AS risk_count
          FROM asset a
          JOIN asset_group g ON g.id = a.group_id
          LEFT JOIN asset_class c ON c.id = a.class_id
          LEFT JOIN person p ON p.id = a.owner_id
          LEFT JOIN legal_entity le ON le.id = a.legal_entity_id
         WHERE a.archived_at IS NULL AND ($1::uuid IS NULL OR a.legal_entity_id = $1) AND ($2::uuid IS NULL OR a.group_id = $2)
         ORDER BY g.sort_order, a.ref_code`, [le || null, group || null])).rows;
      const eff = (await db.query('SELECT * FROM effective_classification()')).rows;
      const byAsset = new Map<string, Record<string, { own: number | null; effective: number; inherited: boolean }>>();
      for (const e of eff) {
        if (!byAsset.has(e.asset_id)) byAsset.set(e.asset_id, {});
        byAsset.get(e.asset_id)![e.dimension_id] = { own: e.own_value, effective: e.effective_value, inherited: !!e.source_asset_id };
      }
      return rows.map((r) => ({ ...r, protection: byAsset.get(r.id) ?? {} }));
    });
  });

  app.get('/api/assets/:id/full', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return withTenant(req.session!.tenantId, async (db) => {
      const asset = (await db.query(`SELECT a.*, g.name AS group_name, g.field_schema AS group_fields, c.field_schema AS class_fields
        FROM asset a JOIN asset_group g ON g.id = a.group_id LEFT JOIN asset_class c ON c.id = a.class_id WHERE a.id = $1`, [id])).rows[0];
      if (!asset) return reply.code(404).send({ error: 'Nicht gefunden' });
      const classification = (await db.query(`
        SELECT d.id AS dimension_id, d.name, d.code, d.inherits, ac.level_value AS own_value, ac.rationale,
               e.effective_value, e.source_asset_id, src.name AS source_name, src.ref_code AS source_ref
          FROM classification_dimension d
          LEFT JOIN asset_classification ac ON ac.dimension_id = d.id AND ac.asset_id = $1
          LEFT JOIN effective_classification() e ON e.dimension_id = d.id AND e.asset_id = $1
          LEFT JOIN asset src ON src.id = e.source_asset_id
         ORDER BY d.sort_order`, [id])).rows;
      const outgoing = (await db.query(`SELECT r.*, t.name AS type_name, t.inherits_protection, a.name, a.ref_code, g.name AS group_name
        FROM asset_relation r JOIN asset_relation_type t ON t.id = r.relation_type_id JOIN asset a ON a.id = r.target_asset_id JOIN asset_group g ON g.id = a.group_id
        WHERE r.source_asset_id = $1 AND a.archived_at IS NULL ORDER BY g.sort_order, a.name`, [id])).rows;
      const incoming = (await db.query(`SELECT r.*, coalesce(t.inverse_name, t.name) AS type_name, t.inherits_protection, a.name, a.ref_code, g.name AS group_name
        FROM asset_relation r JOIN asset_relation_type t ON t.id = r.relation_type_id JOIN asset a ON a.id = r.source_asset_id JOIN asset_group g ON g.id = a.group_id
        WHERE r.target_asset_id = $1 AND a.archived_at IS NULL ORDER BY g.sort_order, a.name`, [id])).rows;
      const risks = (await db.query(`SELECT r.id, r.ref_code, r.title, r.status,
          (SELECT row_to_json(x) FROM (SELECT score, level_label, level_color FROM risk_assessment a WHERE a.risk_id = r.id AND a.kind = 'net' ORDER BY assessed_at DESC LIMIT 1) x) AS net
        FROM risk_asset ra JOIN risk r ON r.id = ra.risk_id WHERE ra.asset_id = $1 AND r.archived_at IS NULL ORDER BY r.ref_code`, [id])).rows;
      const controls = (await db.query(`SELECT ci.*, c.name, c.ref_code, c.acceptance_criteria, p.name AS responsible_name
        FROM control_implementation ci JOIN control c ON c.id = ci.control_id LEFT JOIN person p ON p.id = ci.responsible_id
        WHERE ci.asset_id = $1 AND c.archived_at IS NULL ORDER BY c.ref_code`, [id])).rows;
      // Controls, die ueber tragende Schutzobjekte (z.B. Rechenzentrum) mitwirken
      const inheritedControls = (await db.query(`
        WITH RECURSIVE down(asset_id, depth) AS (
          SELECT target_asset_id, 1 FROM asset_relation WHERE source_asset_id = $1
          UNION SELECT r.target_asset_id, d.depth + 1 FROM asset_relation r JOIN down d ON r.source_asset_id = d.asset_id WHERE d.depth < 10)
        SELECT DISTINCT ci.*, c.name, c.ref_code, a.name AS from_asset_name, a.ref_code AS from_asset_ref
          FROM down d JOIN control_implementation ci ON ci.asset_id = d.asset_id JOIN control c ON c.id = ci.control_id JOIN asset a ON a.id = d.asset_id
         WHERE c.archived_at IS NULL ORDER BY c.ref_code`, [id])).rows;
      const measures = (await db.query(`SELECT * FROM measure WHERE asset_id = $1 AND archived_at IS NULL ORDER BY ref_code`, [id])).rows;
      return { asset, classification, outgoing, incoming, risks, controls, inheritedControls, measures };
    });
  });

  app.put('/api/assets/:id/classification', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    const b = req.body as { dimension_id: string; level_value: number | null; rationale?: string };
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      if (b.level_value === null || b.level_value === undefined) {
        await db.query('DELETE FROM asset_classification WHERE asset_id = $1 AND dimension_id = $2', [id, b.dimension_id]);
      } else {
        await db.query(`INSERT INTO asset_classification (tenant_id, asset_id, dimension_id, level_value, rationale) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (asset_id, dimension_id) DO UPDATE SET level_value = EXCLUDED.level_value, rationale = EXCLUDED.rationale`,
          [s.tenantId, id, b.dimension_id, b.level_value, b.rationale ?? null]);
      }
      await audit(db, s.tenantId, s.userId, 'asset', id, 'classification', b);
      return { ok: true };
    });
  });
}
