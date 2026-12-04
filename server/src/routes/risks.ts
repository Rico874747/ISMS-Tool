import type { FastifyInstance } from 'fastify';
import { withTenant, audit, type Db } from '../db.js';
import { requireAuth, requireWrite } from '../auth.js';

export interface ModelInfo {
  id: string;
  thresholds: { min_score: number; label: string; color: string }[];
  appetite: number | null;
  likelihood: { value: number; label: string; color: string; description: string }[];
  impact: { value: number; label: string; color: string; description: string }[];
}

export async function activeModel(db: Db): Promise<ModelInfo> {
  const m = (await db.query('SELECT * FROM risk_model WHERE active ORDER BY name LIMIT 1')).rows[0];
  if (!m) throw new Error('Kein aktives Risikomodell definiert');
  const levels = async (scaleId: string) =>
    (await db.query('SELECT value, label, color, description FROM scale_level WHERE scale_id = $1 ORDER BY value', [scaleId])).rows;
  return {
    id: m.id,
    thresholds: [...m.level_thresholds].sort((a, b) => a.min_score - b.min_score),
    appetite: m.appetite_score,
    likelihood: await levels(m.likelihood_scale_id),
    impact: await levels(m.impact_scale_id),
  };
}

export function levelFor(model: ModelInfo, score: number) {
  let hit = model.thresholds[0] ?? { label: '-', color: '#868e96', min_score: 0 };
  for (const t of model.thresholds) if (score >= t.min_score) hit = t;
  return hit;
}

const STATUS_FACTOR: Record<string, number> = { umgesetzt: 1, teilweise: 0.5, geplant: 0, 'nicht anwendbar': 0 };

/** Rechnerischer Netto-Vorschlag: Brutto minus Wirkung der Controls, gewichtet mit dem Erfuellungsgrad. */
export async function netProposal(db: Db, riskId: string, model: ModelInfo) {
  const gross = (await db.query(`SELECT * FROM risk_assessment WHERE risk_id = $1 AND kind = 'gross' ORDER BY assessed_at DESC LIMIT 1`, [riskId])).rows[0];
  const controls = (await db.query(`
    SELECT rc.*, c.name, c.ref_code, c.implementation_status,
           (SELECT avg(ci.fulfillment_pct) FROM control_implementation ci
             WHERE ci.control_id = rc.control_id AND ci.asset_id IN (SELECT asset_id FROM risk_asset WHERE risk_id = rc.risk_id)) AS avg_fulfillment,
           (SELECT count(*) FROM control_implementation ci
             WHERE ci.control_id = rc.control_id AND ci.asset_id IN (SELECT asset_id FROM risk_asset WHERE risk_id = rc.risk_id))::int AS impl_count
      FROM risk_control rc JOIN control c ON c.id = rc.control_id
     WHERE rc.risk_id = $1 ORDER BY c.ref_code`, [riskId])).rows;
  let redL = 0, redI = 0;
  for (const c of controls) {
    const factor = c.avg_fulfillment !== null ? Number(c.avg_fulfillment) / 100 : (STATUS_FACTOR[c.implementation_status] ?? 0);
    c.factor = Math.round(factor * 100);
    c.effective_reduction = Math.round(c.reduction * factor * 100) / 100;
    if (c.effect === 'likelihood') redL += c.reduction * factor; else redI += c.reduction * factor;
  }
  if (!gross) return { controls, proposal: null };
  const minL = model.likelihood[0]?.value ?? 1;
  const minI = model.impact[0]?.value ?? 1;
  const likelihood = Math.max(minL, Math.round(gross.likelihood - redL));
  const impact = Math.max(minI, Math.round(gross.impact - redI));
  const score = likelihood * impact;
  const lvl = levelFor(model, score);
  return {
    controls,
    proposal: { likelihood, impact, score, level_label: lvl.label, level_color: lvl.color,
      reduction_likelihood: Math.round(redL * 100) / 100, reduction_impact: Math.round(redI * 100) / 100 },
  };
}

export async function riskRoutes(app: FastifyInstance) {
  app.get('/api/risk-model', { preHandler: requireAuth }, async (req) =>
    withTenant(req.session!.tenantId, (db) => activeModel(db)));

  app.get('/api/risks', { preHandler: requireAuth }, async (req) => {
    const { le } = req.query as { le?: string };
    return withTenant(req.session!.tenantId, async (db) => (await db.query(`
      SELECT r.*, p.name AS owner_name, le.short_name AS legal_entity_name, st.name AS scenario_name,
             g.likelihood AS gross_l, g.impact AS gross_i, g.score AS gross_score, g.level_label AS gross_level, g.level_color AS gross_color,
             n.likelihood AS net_l, n.impact AS net_i, n.score AS net_score, n.level_label AS net_level, n.level_color AS net_color,
             t.score AS target_score, t.level_label AS target_level, t.level_color AS target_color,
             (SELECT count(*) FROM measure m WHERE m.risk_id = r.id AND m.archived_at IS NULL AND m.status NOT IN ('erledigt','verworfen'))::int AS open_measures
        FROM risk r
        LEFT JOIN person p ON p.id = r.risk_owner_id
        LEFT JOIN legal_entity le ON le.id = r.legal_entity_id
        LEFT JOIN scenario_template st ON st.id = r.scenario_template_id
        LEFT JOIN LATERAL (SELECT * FROM risk_assessment a WHERE a.risk_id = r.id AND a.kind = 'gross' ORDER BY assessed_at DESC LIMIT 1) g ON true
        LEFT JOIN LATERAL (SELECT * FROM risk_assessment a WHERE a.risk_id = r.id AND a.kind = 'net' ORDER BY assessed_at DESC LIMIT 1) n ON true
        LEFT JOIN LATERAL (SELECT * FROM risk_assessment a WHERE a.risk_id = r.id AND a.kind = 'target' ORDER BY assessed_at DESC LIMIT 1) t ON true
       WHERE r.archived_at IS NULL AND ($1::uuid IS NULL OR r.legal_entity_id = $1)
       ORDER BY coalesce(n.score, g.score, 0) DESC, r.ref_code`, [le || null])).rows);
  });

  app.get('/api/risks/:id/full', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return withTenant(req.session!.tenantId, async (db) => {
      const risk = (await db.query('SELECT * FROM risk WHERE id = $1', [id])).rows[0];
      if (!risk) return reply.code(404).send({ error: 'Nicht gefunden' });
      const model = await activeModel(db);
      const assets = (await db.query(`SELECT ra.*, a.name, a.ref_code, g.name AS group_name FROM risk_asset ra JOIN asset a ON a.id = ra.asset_id JOIN asset_group g ON g.id = a.group_id WHERE ra.risk_id = $1 ORDER BY a.ref_code`, [id])).rows;
      const hazards = (await db.query(`SELECT rh.*, h.code, h.name, h.category FROM risk_hazard rh JOIN hazard h ON h.id = rh.hazard_id WHERE rh.risk_id = $1 ORDER BY h.code`, [id])).rows;
      const impacts = (await db.query(`SELECT ic.id AS impact_category_id, ic.name, ri.id, ri.level_value, ri.description, ri.origin
        FROM impact_category ic LEFT JOIN risk_impact ri ON ri.impact_category_id = ic.id AND ri.risk_id = $1 ORDER BY ic.sort_order`, [id])).rows;
      const assessments = (await db.query(`SELECT * FROM risk_assessment WHERE risk_id = $1 ORDER BY assessed_at DESC`, [id])).rows;
      const acceptances = (await db.query(`SELECT ra.*, p.name AS accepted_by_name FROM risk_acceptance ra LEFT JOIN person p ON p.id = ra.accepted_by_id WHERE ra.risk_id = $1 ORDER BY accepted_at DESC`, [id])).rows;
      const measures = (await db.query(`SELECT m.*, p.name AS responsible_name FROM measure m LEFT JOIN person p ON p.id = m.responsible_id WHERE m.risk_id = $1 AND m.archived_at IS NULL ORDER BY m.ref_code`, [id])).rows;
      const suggestions = (await db.query(`SELECT * FROM ai_suggestion WHERE risk_id = $1 AND status = 'vorgeschlagen' ORDER BY created_at`, [id])).rows;
      const { controls, proposal } = await netProposal(db, id, model);
      const maxImpact = impacts.reduce((m: number, i: { level_value: number | null }) => Math.max(m, i.level_value ?? 0), 0) || null;
      return { risk, model, assets, hazards, impacts, controls, assessments, acceptances, measures, suggestions, netProposal: proposal, grossImpactProposal: maxImpact };
    });
  });

  app.post('/api/risks/:id/assessments', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as { kind: string; likelihood: number; impact: number; rationale?: string };
    if (!['gross', 'net', 'target'].includes(b.kind)) return reply.code(400).send({ error: 'Ungültige Bewertungsart' });
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      const model = await activeModel(db);
      const score = Number(b.likelihood) * Number(b.impact);
      const lvl = levelFor(model, score);
      const user = (await db.query('SELECT display_name FROM app_user WHERE id = $1', [s.userId])).rows[0];
      let proposed: { likelihood: number; impact: number } | null = null;
      if (b.kind === 'net') proposed = (await netProposal(db, id, model)).proposal;
      const row = (await db.query(`INSERT INTO risk_assessment (tenant_id, risk_id, kind, likelihood, impact, score, level_label, level_color, proposed_likelihood, proposed_impact, rationale, assessed_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [s.tenantId, id, b.kind, b.likelihood, b.impact, score, lvl.label, lvl.color, proposed?.likelihood ?? null, proposed?.impact ?? null, b.rationale ?? null, user?.display_name ?? null])).rows[0];
      await db.query('UPDATE risk SET updated_at = now() WHERE id = $1', [id]);
      await audit(db, s.tenantId, s.userId, 'risk', id, `assessment_${b.kind}`, { likelihood: b.likelihood, impact: b.impact, score });
      return row;
    });
  });

  // Auswirkung je Kategorie setzen (upsert); level_value null loescht
  app.put('/api/risks/:id/impacts', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    const b = req.body as { impact_category_id: string; level_value: number | null; description?: string; origin?: string };
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      if (b.level_value === null || b.level_value === undefined) {
        await db.query('DELETE FROM risk_impact WHERE risk_id = $1 AND impact_category_id = $2', [id, b.impact_category_id]);
        return { ok: true };
      }
      return (await db.query(`INSERT INTO risk_impact (tenant_id, risk_id, impact_category_id, level_value, description, origin) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (risk_id, impact_category_id) DO UPDATE SET level_value = EXCLUDED.level_value, description = EXCLUDED.description, origin = EXCLUDED.origin RETURNING *`,
        [s.tenantId, id, b.impact_category_id, b.level_value, b.description ?? null, b.origin ?? 'manuell'])).rows[0];
    });
  });

  app.get('/api/dashboard', { preHandler: requireAuth }, async (req) => {
    const { le } = req.query as { le?: string };
    const leId = le || null;
    return withTenant(req.session!.tenantId, async (db) => {
      const model = await activeModel(db);
      const latest = (await db.query(`
        SELECT r.id, r.ref_code, r.title, a.kind, a.likelihood, a.impact, a.score, a.level_label, a.level_color
          FROM risk r
          JOIN LATERAL (SELECT * FROM risk_assessment x WHERE x.risk_id = r.id AND x.kind IN ('net','gross')
                        ORDER BY (x.kind = 'net') DESC, x.assessed_at DESC LIMIT 1) a ON true
         WHERE r.archived_at IS NULL AND ($1::uuid IS NULL OR r.legal_entity_id = $1)`, [leId])).rows;
      const counts = (await db.query(`SELECT
          (SELECT count(*) FROM asset WHERE archived_at IS NULL AND ($1::uuid IS NULL OR legal_entity_id = $1))::int AS assets,
          (SELECT count(*) FROM risk WHERE archived_at IS NULL AND ($1::uuid IS NULL OR legal_entity_id = $1))::int AS risks,
          (SELECT count(*) FROM control WHERE archived_at IS NULL)::int AS controls,
          (SELECT count(*) FROM measure WHERE archived_at IS NULL AND status NOT IN ('erledigt','verworfen') AND ($1::uuid IS NULL OR legal_entity_id = $1))::int AS open_measures,
          (SELECT count(*) FROM measure WHERE archived_at IS NULL AND status NOT IN ('erledigt','verworfen') AND due_date < current_date AND ($1::uuid IS NULL OR legal_entity_id = $1))::int AS overdue_measures,
          (SELECT count(*) FROM risk r WHERE archived_at IS NULL AND ($1::uuid IS NULL OR legal_entity_id = $1)
             AND NOT EXISTS (SELECT 1 FROM risk_assessment a WHERE a.risk_id = r.id))::int AS unassessed_risks`, [leId])).rows[0];
      const trend = (await db.query(`
        SELECT extract(year FROM a.assessed_at)::int AS year, a.kind, round(avg(a.score)::numeric, 1)::float AS avg_score, count(DISTINCT a.risk_id)::int AS risks
          FROM risk_assessment a JOIN risk r ON r.id = a.risk_id
         WHERE r.archived_at IS NULL AND ($1::uuid IS NULL OR r.legal_entity_id = $1)
         GROUP BY 1, 2 ORDER BY 1, 2`, [leId])).rows;
      const overdue = (await db.query(`SELECT m.id, m.ref_code, m.title, m.due_date, p.name AS responsible_name FROM measure m LEFT JOIN person p ON p.id = m.responsible_id
          WHERE m.archived_at IS NULL AND m.status NOT IN ('erledigt','verworfen') AND m.due_date < current_date + 30 AND ($1::uuid IS NULL OR m.legal_entity_id = $1)
          ORDER BY m.due_date LIMIT 10`, [leId])).rows;
      return { model, risks: latest, counts, trend, upcomingMeasures: overdue };
    });
  });
}
