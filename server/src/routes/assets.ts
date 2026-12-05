import type { FastifyInstance } from 'fastify';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { levelColor } from './risks.js';
import { applyRules, ruleSuggestions } from './controls-catalog.js';

export async function assetRoutes(app: FastifyInstance) {
  // Liste mit wirksamem Schutzbedarf je Dimension (Sicht v_asset_protection_need, Maximumprinzip)
  app.get('/api/assets', { preHandler: requireAuth }, async (req) => {
    const { le, group } = req.query as { le?: string; group?: string };
    return tx(req, async (db) => {
      const rows = (await db.query(`
        SELECT a.*, g.name AS group_name, g.code AS group_code, c.name AS class_name, u.display_name AS owner_name, le.name AS legal_entity_name,
               (SELECT count(*) FROM risk_asset ra JOIN risk r ON r.id = ra.risk_id AND r.archived_at IS NULL WHERE ra.asset_id = a.id)::int AS risk_count
          FROM asset a
          JOIN asset_group g ON g.id = a.asset_group_id
          LEFT JOIN asset_class c ON c.id = a.asset_class_id
          LEFT JOIN app_user u ON u.id = a.owner_id
          LEFT JOIN legal_entity le ON le.id = a.legal_entity_id
         WHERE a.archived_at IS NULL AND ($1::uuid IS NULL OR a.legal_entity_id = $1) AND ($2::uuid IS NULL OR a.asset_group_id = $2)
         ORDER BY g.sort_order, a.ref_code`, [le || null, group || null])).rows;
      const eff = (await db.query('SELECT asset_id, dimension_id, own_level, effective_level FROM v_asset_protection_need')).rows;
      const byAsset = new Map<string, Record<string, { own: number | null; effective: number; inherited: boolean }>>();
      for (const e of eff) {
        if (!byAsset.has(e.asset_id)) byAsset.set(e.asset_id, {});
        byAsset.get(e.asset_id)![e.dimension_id] = { own: e.own_level, effective: e.effective_level, inherited: (e.own_level ?? 0) < e.effective_level };
      }
      return rows.map((r) => ({ ...r, protection: byAsset.get(r.id) ?? {} }));
    });
  });

  app.get('/api/assets/:id/full', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const asset = (await db.query(`SELECT a.*, g.name AS group_name, g.code AS group_code FROM asset a JOIN asset_group g ON g.id = a.asset_group_id WHERE a.id = $1`, [id])).rows[0];
      if (!asset) return reply.code(404).send({ error: 'Nicht gefunden' });
      // Zusatzfelder der Gruppe und der Klasse (inkl. uebergeordneter Klassen)
      const fields = (await db.query(`
        WITH RECURSIVE cls(id) AS (SELECT $2::uuid UNION SELECT c.parent_id FROM asset_class c JOIN cls ON c.id = cls.id WHERE c.parent_id IS NOT NULL)
        SELECT * FROM asset_field_definition WHERE asset_group_id = $1 OR asset_class_id IN (SELECT id FROM cls WHERE id IS NOT NULL)
        ORDER BY asset_class_id NULLS FIRST, sort_order, label`, [asset.asset_group_id, asset.asset_class_id])).rows;
      const classification = (await db.query(`
        SELECT d.id AS dimension_id, d.name, d.code, d.inherits_via_dependency AS inherits, d.scale_id,
               own.value AS own_value, ac.adjustment, adj.value AS adjusted_value, ac.adjustment_reason,
               v.inherited_level, v.effective_level AS effective_value, v.inherited_from_asset_id AS source_asset_id, src.name AS source_name, src.ref_code AS source_ref
          FROM classification_dimension d
          LEFT JOIN asset_classification ac ON ac.dimension_id = d.id AND ac.asset_id = $1
          LEFT JOIN scale_level own ON own.id = ac.own_level_id
          LEFT JOIN scale_level adj ON adj.id = ac.adjusted_level_id
          LEFT JOIN v_asset_protection_need v ON v.dimension_id = d.id AND v.asset_id = $1
          LEFT JOIN asset src ON src.id = v.inherited_from_asset_id AND (v.inherited_level > coalesce(own.value, 0))
         ORDER BY d.sort_order`, [id])).rows;
      for (const c of classification) if (!c.source_ref) c.source_asset_id = null;
      const outgoing = (await db.query(`SELECT r.*, t.name AS type_name, t.propagates_protection_need AS inherits_protection, a.name, a.ref_code, g.name AS group_name
        FROM asset_relation r JOIN asset_relation_type t ON t.id = r.relation_type_id JOIN asset a ON a.id = r.target_asset_id JOIN asset_group g ON g.id = a.asset_group_id
        WHERE r.source_asset_id = $1 AND a.archived_at IS NULL ORDER BY g.sort_order, a.name`, [id])).rows;
      const incoming = (await db.query(`SELECT r.*, coalesce(t.reverse_name, t.name) AS type_name, t.propagates_protection_need AS inherits_protection, a.name, a.ref_code, g.name AS group_name
        FROM asset_relation r JOIN asset_relation_type t ON t.id = r.relation_type_id JOIN asset a ON a.id = r.source_asset_id JOIN asset_group g ON g.id = a.asset_group_id
        WHERE r.target_asset_id = $1 AND a.archived_at IS NULL ORDER BY g.sort_order, a.name`, [id])).rows;
      const risks = (await db.query(`SELECT r.id, r.ref_code, r.title, r.status,
          (SELECT row_to_json(x) FROM (SELECT a.score, a.risk_level AS level_label FROM risk_assessment a JOIN risk_analysis an ON an.id = a.risk_analysis_id
             WHERE a.risk_id = r.id AND a.type = 'net' ORDER BY an.period_start DESC NULLS LAST LIMIT 1) x) AS net
        FROM risk_asset ra JOIN risk r ON r.id = ra.risk_id WHERE ra.asset_id = $1 AND r.archived_at IS NULL ORDER BY r.ref_code`, [id])).rows;
      for (const r of risks) if (r.net) r.net.level_color = levelColor(r.net.level_label);
      const controls = (await db.query(`SELECT ci.*, c.name, c.ref_code, c.origin AS control_origin, u.display_name AS responsible_name,
          (SELECT string_agg(q.code, ', ' ORDER BY q.sort_order) FROM control_requirement cr JOIN requirement q ON q.id = cr.requirement_id WHERE cr.control_id = c.id) AS requirement_codes,
          (SELECT string_agg(ac.text, E'\n') FROM acceptance_criterion ac WHERE ac.control_id = c.id) AS acceptance_criteria
        FROM control_implementation ci JOIN control c ON c.id = ci.control_id LEFT JOIN app_user u ON u.id = ci.responsible_id
        WHERE ci.asset_id = $1 AND c.archived_at IS NULL ORDER BY c.ref_code`, [id])).rows;
      // Controls wirken nach oben: von tragenden Schutzobjekten (z.B. Rechenzentrum) entlang Beziehungen mit propagates_controls
      const inheritedControls = (await db.query(`
        WITH RECURSIVE down(asset_id, depth) AS (
          SELECT r.target_asset_id, 1 FROM asset_relation r JOIN asset_relation_type t ON t.id = r.relation_type_id AND t.propagates_controls WHERE r.source_asset_id = $1
          UNION SELECT r.target_asset_id, d.depth + 1 FROM asset_relation r JOIN asset_relation_type t ON t.id = r.relation_type_id AND t.propagates_controls
            JOIN down d ON r.source_asset_id = d.asset_id WHERE d.depth < 10)
        SELECT DISTINCT ci.*, c.name, c.ref_code, a.name AS from_asset_name, a.ref_code AS from_asset_ref
          FROM down d JOIN control_implementation ci ON ci.asset_id = d.asset_id JOIN control c ON c.id = ci.control_id JOIN asset a ON a.id = d.asset_id
         WHERE c.archived_at IS NULL ORDER BY c.ref_code`, [id])).rows;
      const measures = (await db.query(`SELECT DISTINCT m.* FROM risk_asset ra JOIN risk_measure rm ON rm.risk_id = ra.risk_id JOIN measure m ON m.id = rm.measure_id
        WHERE ra.asset_id = $1 AND m.archived_at IS NULL ORDER BY m.ref_code`, [id])).rows;
      const suggestions = await ruleSuggestions(db, id);
      return { asset, fields, classification, outgoing, incoming, risks, controls, inheritedControls, measures, suggestions };
    });
  });

  // Eigene Bewertung je Dimension; optional begruendete Kumulation/Verteilung (Anpassung des vererbten Werts)
  app.put('/api/assets/:id/classification', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as { dimension_id: string; level_value: number | null; adjustment?: string | null; adjusted_value?: number | null; adjustment_reason?: string | null };
    return tx(req, async (db) => {
      const level = async (v: number | null | undefined) => (v === null || v === undefined ? null : (await db.query(
        `SELECT sl.id FROM classification_dimension d JOIN scale_level sl ON sl.scale_id = d.scale_id AND sl.value = $2 WHERE d.id = $1`, [b.dimension_id, v])).rows[0]?.id ?? null);
      const adjustment = b.adjustment && b.adjustment !== 'none' ? b.adjustment : 'none';
      if (adjustment !== 'none' && (!b.adjustment_reason?.trim() || b.adjusted_value == null)) {
        return reply.code(400).send({ error: 'Eine Anpassung (Kumulation/Verteilung) braucht einen Wert und eine Begründung' });
      }
      const own = await level(b.level_value);
      if (!own && adjustment === 'none') {
        await db.query('DELETE FROM asset_classification WHERE asset_id = $1 AND dimension_id = $2', [id, b.dimension_id]);
        return { ok: true };
      }
      await db.query(`INSERT INTO asset_classification (tenant_id, asset_id, dimension_id, own_level_id, adjustment, adjusted_level_id, adjustment_reason, assessed_at)
        VALUES (current_tenant(),$1,$2,$3,$4,$5,$6, now())
        ON CONFLICT (asset_id, dimension_id) DO UPDATE SET own_level_id = EXCLUDED.own_level_id, adjustment = EXCLUDED.adjustment,
          adjusted_level_id = EXCLUDED.adjusted_level_id, adjustment_reason = EXCLUDED.adjustment_reason, assessed_at = now()`,
        [id, b.dimension_id, own, adjustment, adjustment === 'none' ? null : await level(b.adjusted_value), adjustment === 'none' ? null : b.adjustment_reason]);
      // Schutzbedarf fliesst weiter: Pflicht-Regeln mit Mindest-Schutzbedarf neu pruefen
      await applyRules(db);
      return { ok: true };
    });
  });
}
