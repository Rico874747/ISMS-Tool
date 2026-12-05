import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { LEVEL_COLORS } from '../seed.js';

export interface Level { id: string; value: number; label: string; color: string | null; description: string | null }

export interface ModelInfo {
  id: string;
  name: string;
  matrix: Record<string, string>;
  appetite: number | null;
  aggregation: string;
  authority: Record<string, string>;
  likelihood: Level[];
  impact: Level[];
  levels: { label: string; color: string }[];
}

export const levelColor = (label?: string | null) => (label ? LEVEL_COLORS[label] ?? '#868e96' : null);

export async function activeModel(db: Db): Promise<ModelInfo> {
  const m = (await db.query(`SELECT * FROM risk_model WHERE status = 'active' ORDER BY valid_from DESC NULLS LAST, version DESC LIMIT 1`)).rows[0];
  if (!m) throw new Error('Kein aktives Risikomodell definiert');
  const levels = async (scaleId: string) =>
    (await db.query('SELECT id, value, label, color, description FROM scale_level WHERE scale_id = $1 ORDER BY value', [scaleId])).rows as Level[];
  const matrix = (m.matrix ?? {}) as Record<string, string>;
  const labels = [...new Set([...Object.keys(LEVEL_COLORS), ...Object.values(matrix)])].filter((l) => Object.values(matrix).includes(l));
  return {
    id: m.id, name: m.name, matrix, appetite: m.appetite_score, aggregation: m.impact_aggregation ?? 'max',
    authority: m.acceptance_authority ?? {},
    likelihood: await levels(m.likelihood_scale_id),
    impact: await levels(m.impact_scale_id),
    levels: labels.map((label) => ({ label, color: levelColor(label)! })),
  };
}

export function levelFor(model: ModelInfo, l: number, i: number) {
  const label = model.matrix[`${l},${i}`] ?? null;
  return { label, color: levelColor(label) };
}

/** Laufende Risikoanalyse der Gesellschaft; legt bei Bedarf «Risikoanalyse <Jahr>» an. */
export async function currentAnalysis(db: Db, legalEntityId: string, create: boolean) {
  const a = (await db.query(`SELECT * FROM risk_analysis WHERE legal_entity_id = $1 AND status = 'in_progress' AND NOT coalesce(frozen, false)
    ORDER BY period_start DESC NULLS LAST LIMIT 1`, [legalEntityId])).rows[0];
  if (a || !create) return a ?? null;
  const model = await activeModel(db);
  const y = new Date().getFullYear();
  return (await db.query(`INSERT INTO risk_analysis (tenant_id, legal_entity_id, name, period_start, period_end, risk_model_id, status)
    VALUES (current_tenant(), $1, $2, $3, $4, $5, 'in_progress') RETURNING *`, [legalEntityId, `Risikoanalyse ${y}`, `${y}-01-01`, `${y}-12-31`, model.id])).rows[0];
}

const ASSESSMENT_SQL = `
  SELECT a.id, a.risk_id, a.risk_analysis_id, an.name AS analysis_name, an.frozen, an.status AS analysis_status, an.period_start,
         a.type AS kind, l.value AS likelihood, i.value AS impact, a.score, a.risk_level AS level_label,
         a.suggested_score, a.override_reason, a.rationale, a.assessed_at, u.display_name AS assessed_by
    FROM risk_assessment a
    JOIN risk_analysis an ON an.id = a.risk_analysis_id
    JOIN scale_level l ON l.id = a.likelihood_level_id
    JOIN scale_level i ON i.id = a.impact_level_id
    LEFT JOIN app_user u ON u.id = a.assessed_by`;

const withColor = <T extends { level_label?: string | null }>(r: T) => ({ ...r, level_color: levelColor(r.level_label) });

/** Letzte Bewertung je Art (aus der juengsten Analyseperiode) als Lateral-Join */
const latest = (type: string, alias: string) => `
  LEFT JOIN LATERAL (SELECT l.value AS l, i.value AS i, a.score, a.risk_level
    FROM risk_assessment a JOIN risk_analysis an ON an.id = a.risk_analysis_id
    JOIN scale_level l ON l.id = a.likelihood_level_id JOIN scale_level i ON i.id = a.impact_level_id
   WHERE a.risk_id = r.id AND a.type = '${type}' ORDER BY an.period_start DESC NULLS LAST, a.assessed_at DESC LIMIT 1) ${alias} ON true`;

/** Rechnerischer Netto-Vorschlag (Sicht v_risk_net_suggestion) mit Herleitung je Control */
export async function netProposal(db: Db, riskId: string, analysisId: string | null, model: ModelInfo) {
  const controls = (await db.query(`
    SELECT rc.risk_id, rc.control_id, rc.effect, rc.expected_reduction::float AS reduction, rc.origin, c.name, c.ref_code, c.implementation_status,
           (SELECT avg(ci.fulfillment_pct)::float FROM control_implementation ci
             WHERE ci.control_id = rc.control_id AND ci.asset_id IN (SELECT asset_id FROM risk_asset WHERE risk_id = rc.risk_id)) AS avg_fulfillment,
           (SELECT count(*) FROM control_implementation ci
             WHERE ci.control_id = rc.control_id AND ci.asset_id IN (SELECT asset_id FROM risk_asset WHERE risk_id = rc.risk_id))::int AS impl_count
      FROM risk_control rc JOIN control c ON c.id = rc.control_id
     WHERE rc.risk_id = $1 ORDER BY c.ref_code`, [riskId])).rows;
  let redL = 0, redI = 0;
  for (const c of controls) {
    const factor = (c.avg_fulfillment ?? 0) / 100;
    c.factor = Math.round(factor * 100);
    c.effective_reduction = Math.round((c.reduction ?? 0) * factor * 100) / 100;
    if (c.effect !== 'impact') redL += c.effective_reduction;
    if (c.effect !== 'likelihood') redI += c.effective_reduction;
  }
  const v = analysisId ? (await db.query('SELECT * FROM v_risk_net_suggestion WHERE risk_id = $1 AND risk_analysis_id = $2', [riskId, analysisId])).rows[0] : null;
  if (!v) return { controls, proposal: null };
  const lvl = levelFor(model, v.l_net_suggested, v.i_net_suggested);
  return {
    controls,
    proposal: { likelihood: v.l_net_suggested, impact: v.i_net_suggested, score: v.score_net_suggested, level_label: lvl.label, level_color: lvl.color,
      reduction_likelihood: Math.round(redL * 100) / 100, reduction_impact: Math.round(redI * 100) / 100 },
  };
}

export async function riskRoutes(app: FastifyInstance) {
  app.get('/api/risk-model', { preHandler: requireAuth }, async (req) => tx(req, (db) => activeModel(db)));

  app.get('/api/risks', { preHandler: requireAuth }, async (req) => {
    const { le } = req.query as { le?: string };
    return tx(req, async (db) => {
      const rows = (await db.query(`
        SELECT r.*, u.display_name AS owner_name, le.name AS legal_entity_name, st.name AS scenario_name,
               g.l AS gross_l, g.i AS gross_i, g.score AS gross_score, g.risk_level AS gross_level,
               n.l AS net_l, n.i AS net_i, n.score AS net_score, n.risk_level AS net_level,
               t.score AS target_score, t.risk_level AS target_level,
               (SELECT count(*) FROM risk_measure rm JOIN measure m ON m.id = rm.measure_id
                 WHERE rm.risk_id = r.id AND m.archived_at IS NULL AND m.status NOT IN ('done','cancelled'))::int AS open_measures
          FROM risk r
          LEFT JOIN app_user u ON u.id = r.risk_owner_id
          LEFT JOIN legal_entity le ON le.id = r.legal_entity_id
          LEFT JOIN scenario_template st ON st.id = r.scenario_template_id
          ${latest('gross', 'g')} ${latest('net', 'n')} ${latest('target', 't')}
         WHERE r.archived_at IS NULL AND ($1::uuid IS NULL OR r.legal_entity_id = $1)
         ORDER BY coalesce(n.score, g.score, 0) DESC, r.ref_code`, [le || null])).rows;
      return rows.map((r) => ({ ...r, gross_color: levelColor(r.gross_level), net_color: levelColor(r.net_level), target_color: levelColor(r.target_level) }));
    });
  });

  app.get('/api/risks/:id/full', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const risk = (await db.query('SELECT * FROM risk WHERE id = $1', [id])).rows[0];
      if (!risk) return reply.code(404).send({ error: 'Nicht gefunden' });
      const model = await activeModel(db);
      const analysis = await currentAnalysis(db, risk.legal_entity_id, false);
      const analyses = (await db.query(`SELECT * FROM risk_analysis WHERE legal_entity_id = $1 ORDER BY period_start DESC NULLS LAST`, [risk.legal_entity_id])).rows;
      const assets = (await db.query(`SELECT ra.*, a.name, a.ref_code, g.name AS group_name FROM risk_asset ra JOIN asset a ON a.id = ra.asset_id
        JOIN asset_group g ON g.id = a.asset_group_id WHERE ra.risk_id = $1 ORDER BY a.ref_code`, [id])).rows;
      const hazards = (await db.query(`SELECT rh.*, h.code, h.name, h.category FROM risk_hazard rh JOIN hazard h ON h.id = rh.hazard_id WHERE rh.risk_id = $1 ORDER BY h.code`, [id])).rows;
      const assessments = (await db.query(`${ASSESSMENT_SQL} WHERE a.risk_id = $1 ORDER BY an.period_start DESC NULLS LAST, a.type`, [id])).rows.map(withColor);
      const gross = assessments.find((a) => a.kind === 'gross' && a.risk_analysis_id === analysis?.id);
      // Auswirkungen gehoeren zur Brutto-Bewertung der laufenden Analyse (sonst: letzte Brutto-Bewertung als Vorlage)
      const impactSource = gross ?? assessments.find((a) => a.kind === 'gross');
      const impacts = (await db.query(`SELECT ic.id AS impact_category_id, ic.code, ic.name, sl.value AS level_value, ri.description, ri.origin
        FROM impact_category ic
        LEFT JOIN risk_impact ri ON ri.impact_category_id = ic.id AND ri.risk_assessment_id = $1
        LEFT JOIN scale_level sl ON sl.id = ri.level_id
       WHERE ic.risk_model_id = $2 ORDER BY ic.sort_order`, [impactSource?.id ?? null, model.id])).rows;
      const acceptances = (await db.query(`SELECT ra.*, u.display_name AS accepted_by_name, a.score, a.risk_level AS level_label
        FROM risk_acceptance ra LEFT JOIN app_user u ON u.id = ra.accepted_by LEFT JOIN risk_assessment a ON a.id = ra.risk_assessment_id
       WHERE ra.risk_id = $1 ORDER BY ra.accepted_at DESC`, [id])).rows.map(withColor);
      const measures = (await db.query(`SELECT m.*, u.display_name AS responsible_name FROM risk_measure rm JOIN measure m ON m.id = rm.measure_id
        LEFT JOIN app_user u ON u.id = m.responsible_id WHERE rm.risk_id = $1 AND m.archived_at IS NULL ORDER BY m.ref_code`, [id])).rows;
      const suggestions = (await db.query(`SELECT s.*, CASE s.target_type WHEN 'risk_description' THEN 'description' WHEN 'hazard' THEN 'hazards'
        WHEN 'impact' THEN 'impacts' WHEN 'control' THEN 'controls' ELSE s.target_type END AS kind
        FROM ai_suggestion s WHERE s.target_risk_id = $1 AND s.status = 'proposed' ORDER BY s.created_at`, [id])).rows;
      const { controls, proposal } = await netProposal(db, id, analysis?.id ?? null, model);
      const values = impacts.map((i: { level_value: number | null }) => i.level_value ?? 0);
      const grossImpactProposal = Math.max(0, ...values) || null;
      return { risk, model, analysis, analyses, assets, hazards, impacts, impactsFrom: impactSource ? { analysis_name: impactSource.analysis_name, current: !!gross } : null,
        controls, assessments, acceptances, measures, suggestions, netProposal: proposal, grossImpactProposal };
    });
  });

  // Bewertung (brutto, netto, Ziel) in der laufenden Analyse erfassen oder ersetzen
  app.post('/api/risks/:id/assessments', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as { kind: string; likelihood: number; impact: number; rationale?: string; override_reason?: string;
      impacts?: { impact_category_id: string; level_value: number | null; description?: string; origin?: string }[] };
    if (!['gross', 'net', 'target'].includes(b.kind)) return reply.code(400).send({ error: 'Ungültige Bewertungsart' });
    const s = req.session!;
    return tx(req, async (db) => {
      const risk = (await db.query('SELECT * FROM risk WHERE id = $1', [id])).rows[0];
      if (!risk) return reply.code(404).send({ error: 'Nicht gefunden' });
      const model = await activeModel(db);
      const analysis = await currentAnalysis(db, risk.legal_entity_id, true);
      const L = model.likelihood.find((x) => x.value === Number(b.likelihood));
      const I = model.impact.find((x) => x.value === Number(b.impact));
      if (!L || !I) return reply.code(400).send({ error: 'Bitte Wahrscheinlichkeit und Auswirkung wählen' });
      const score = L.value * I.value;
      let suggested: number | null = null;
      if (b.kind === 'net') {
        const v = (await db.query('SELECT score_net_suggested FROM v_risk_net_suggestion WHERE risk_id = $1 AND risk_analysis_id = $2', [id, analysis.id])).rows[0];
        if (!v) return reply.code(400).send({ error: 'Bitte zuerst die Brutto-Bewertung erfassen' });
        suggested = v.score_net_suggested;
        if (score !== suggested && !b.override_reason?.trim()) {
          return reply.code(400).send({ error: `Die Bewertung weicht vom rechnerischen Vorschlag (${suggested}) ab. Bitte die Abweichung begründen.` });
        }
      }
      const row = (await db.query(`INSERT INTO risk_assessment (tenant_id, risk_id, risk_analysis_id, type, likelihood_level_id, impact_level_id, score, risk_level,
          suggested_score, override_reason, rationale, assessed_by, assessed_at)
        VALUES (current_tenant(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now())
        ON CONFLICT (risk_id, risk_analysis_id, type) DO UPDATE SET likelihood_level_id = EXCLUDED.likelihood_level_id, impact_level_id = EXCLUDED.impact_level_id,
          score = EXCLUDED.score, risk_level = EXCLUDED.risk_level, suggested_score = EXCLUDED.suggested_score, override_reason = EXCLUDED.override_reason,
          rationale = EXCLUDED.rationale, assessed_by = EXCLUDED.assessed_by, assessed_at = now()
        RETURNING id`,
        [id, analysis.id, b.kind, L.id, I.id, score, levelFor(model, L.value, I.value).label, suggested,
          score !== suggested && suggested !== null ? b.override_reason : null, b.rationale || null, s.userId])).rows[0];
      if (b.kind === 'gross' && Array.isArray(b.impacts)) {
        await db.query('DELETE FROM risk_impact WHERE risk_assessment_id = $1', [row.id]);
        for (const imp of b.impacts) {
          const lv = model.impact.find((x) => x.value === Number(imp.level_value));
          if (!lv) continue;
          await db.query(`INSERT INTO risk_impact (tenant_id, risk_assessment_id, impact_category_id, level_id, description, origin) VALUES (current_tenant(),$1,$2,$3,$4,$5)`,
            [row.id, imp.impact_category_id, lv.id, imp.description || null, imp.origin === 'ai_suggestion' ? 'ai_suggestion' : 'manual']);
        }
      }
      if (risk.status === 'identified') await db.query(`UPDATE risk SET status = 'assessed' WHERE id = $1`, [id]);
      return (await db.query(`${ASSESSMENT_SQL} WHERE a.id = $1`, [row.id])).rows.map(withColor)[0];
    });
  });

  // Restrisiko akzeptieren (bezogen auf die Netto-Bewertung der laufenden Analyse)
  app.post('/api/risks/:id/acceptance', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as { valid_until: string; justification: string; conditions?: string };
    if (!b.valid_until || !b.justification?.trim()) return reply.code(400).send({ error: 'Gültig bis und Begründung sind nötig' });
    const s = req.session!;
    return tx(req, async (db) => {
      const net = (await db.query(`SELECT a.* FROM risk_assessment a JOIN risk_analysis an ON an.id = a.risk_analysis_id
        WHERE a.risk_id = $1 AND a.type = 'net' ORDER BY an.period_start DESC NULLS LAST, a.assessed_at DESC LIMIT 1`, [id])).rows[0];
      if (!net) return reply.code(400).send({ error: 'Bitte zuerst die Netto-Bewertung erfassen' });
      const model = await activeModel(db);
      const within = model.appetite === null || net.score <= model.appetite;
      const row = (await db.query(`INSERT INTO risk_acceptance (tenant_id, risk_id, risk_assessment_id, within_appetite, required_authority, accepted_by, accepted_at, valid_until, justification, conditions)
        VALUES (current_tenant(),$1,$2,$3,$4,$5, now(), $6,$7,$8) RETURNING *`,
        [id, net.id, within, model.authority[net.risk_level] ?? null, s.userId, b.valid_until, b.justification, b.conditions || null])).rows[0];
      await db.query(`UPDATE risk SET status = 'accepted', treatment_option = coalesce(treatment_option, 'accept') WHERE id = $1`, [id]);
      return row;
    });
  });

  // Risikoanalyse genehmigen und einfrieren (Basis fuer den Mehrjahresvergleich)
  app.post('/api/risk-analyses/:id/approve', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => (await db.query(`UPDATE risk_analysis SET status = 'approved', frozen = true, approved_by = $2, approved_at = now() WHERE id = $1 RETURNING *`,
      [id, req.session!.userId])).rows[0]);
  });

  app.get('/api/measures', { preHandler: requireAuth }, async (req) => {
    const { le } = req.query as { le?: string };
    return tx(req, async (db) => (await db.query(`
      SELECT m.*, u.display_name AS responsible_name, le.name AS legal_entity_name,
             coalesce((SELECT json_agg(json_build_object('id', r.id, 'ref_code', r.ref_code, 'title', r.title) ORDER BY r.ref_code)
                FROM risk_measure rm JOIN risk r ON r.id = rm.risk_id WHERE rm.measure_id = m.id), '[]') AS risks,
             coalesce((SELECT json_agg(json_build_object('id', c.id, 'ref_code', c.ref_code, 'name', c.name) ORDER BY c.ref_code)
                FROM control_measure cm JOIN control c ON c.id = cm.control_id WHERE cm.measure_id = m.id), '[]') AS controls
        FROM measure m LEFT JOIN app_user u ON u.id = m.responsible_id LEFT JOIN legal_entity le ON le.id = m.legal_entity_id
       WHERE m.archived_at IS NULL AND ($1::uuid IS NULL OR m.legal_entity_id = $1)
       ORDER BY (m.status IN ('done','cancelled')), m.due_date NULLS LAST, m.ref_code`, [le || null])).rows);
  });

  app.get('/api/dashboard', { preHandler: requireAuth }, async (req) => {
    const { le } = req.query as { le?: string };
    const leId = le || null;
    return tx(req, async (db) => {
      const model = await activeModel(db);
      const risks = (await db.query(`
        SELECT r.id, r.ref_code, r.title, coalesce(n.l, g.l) AS likelihood, coalesce(n.i, g.i) AS impact, coalesce(n.score, g.score) AS score,
               coalesce(n.risk_level, g.risk_level) AS level_label, CASE WHEN n.score IS NOT NULL THEN 'net' ELSE 'gross' END AS kind
          FROM risk r ${latest('gross', 'g')} ${latest('net', 'n')}
         WHERE r.archived_at IS NULL AND g.score IS NOT NULL AND ($1::uuid IS NULL OR r.legal_entity_id = $1)`, [leId])).rows.map(withColor);
      const counts = (await db.query(`SELECT
          (SELECT count(*) FROM asset WHERE archived_at IS NULL AND ($1::uuid IS NULL OR legal_entity_id = $1))::int AS assets,
          (SELECT count(*) FROM risk WHERE archived_at IS NULL AND ($1::uuid IS NULL OR legal_entity_id = $1))::int AS risks,
          (SELECT count(*) FROM control WHERE archived_at IS NULL)::int AS controls,
          (SELECT count(*) FROM measure WHERE archived_at IS NULL AND status NOT IN ('done','cancelled') AND ($1::uuid IS NULL OR legal_entity_id = $1))::int AS open_measures,
          (SELECT count(*) FROM measure WHERE archived_at IS NULL AND status NOT IN ('done','cancelled') AND due_date < current_date AND ($1::uuid IS NULL OR legal_entity_id = $1))::int AS overdue_measures,
          (SELECT count(*) FROM risk r WHERE archived_at IS NULL AND ($1::uuid IS NULL OR legal_entity_id = $1)
             AND NOT EXISTS (SELECT 1 FROM risk_assessment a WHERE a.risk_id = r.id))::int AS unassessed_risks`, [leId])).rows[0];
      const trend = (await db.query(`
        SELECT extract(year FROM coalesce(an.period_start, a.assessed_at))::int AS year, a.type AS kind,
               round(avg(a.score)::numeric, 1)::float AS avg_score, count(DISTINCT a.risk_id)::int AS risks
          FROM risk_assessment a JOIN risk r ON r.id = a.risk_id JOIN risk_analysis an ON an.id = a.risk_analysis_id
         WHERE r.archived_at IS NULL AND ($1::uuid IS NULL OR r.legal_entity_id = $1)
         GROUP BY 1, 2 ORDER BY 1, 2`, [leId])).rows;
      const upcomingMeasures = (await db.query(`SELECT m.id, m.ref_code, m.title, m.due_date, u.display_name AS responsible_name
          FROM measure m LEFT JOIN app_user u ON u.id = m.responsible_id
         WHERE m.archived_at IS NULL AND m.status NOT IN ('done','cancelled') AND m.due_date < current_date + 30 AND ($1::uuid IS NULL OR m.legal_entity_id = $1)
         ORDER BY m.due_date LIMIT 10`, [leId])).rows;
      return { model, risks, counts, trend, upcomingMeasures };
    });
  });
}
