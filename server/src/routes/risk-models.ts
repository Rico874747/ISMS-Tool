import type { FastifyInstance } from 'fastify';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { createSizedModel, MODEL_SIZES, modelUsage, newModelVersion } from '../risk-models.js';
import { modelInfo } from './risks.js';

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Risikomodelle (Versionen, Groesse, Farben, Akzeptanzlinie) und Risikoanalysen (Sichten) */
export async function riskModelRoutes(app: FastifyInstance) {
  app.get('/api/risk-models', { preHandler: requireAuth }, async (req) => tx(req, async (db) => (await db.query(`
    SELECT m.id, m.name, m.version, m.status, m.description, m.base_model_id, coalesce(m.base_model_id, m.id) AS lineage, m.valid_from, m.updated_at,
           (SELECT count(*) FROM scale_level WHERE scale_id = m.likelihood_scale_id)::int AS rows,
           (SELECT count(*) FROM scale_level WHERE scale_id = m.impact_scale_id)::int AS cols,
           (SELECT count(*) FROM risk_assessment a JOIN risk_analysis an ON an.id = a.risk_analysis_id WHERE an.risk_model_id = m.id)::int AS assessments,
           (SELECT count(*) FROM risk_analysis an WHERE an.risk_model_id = m.id)::int AS periods,
           coalesce((SELECT json_agg(json_build_object('id', v.id, 'name', v.name) ORDER BY v.name) FROM risk_view v WHERE v.risk_model_id = m.id AND v.archived_at IS NULL), '[]') AS views
      FROM risk_model m ORDER BY m.name, coalesce(m.base_model_id, m.id), m.version DESC`)).rows.map((r) => ({ ...r, locked: r.assessments > 0 }))));

  app.get('/api/risk-models/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const m = (await db.query('SELECT * FROM risk_model WHERE id = $1', [id])).rows[0];
      if (!m) return reply.code(404).send({ error: 'Nicht gefunden' });
      const info = await modelInfo(db, id);
      const categories = (await db.query('SELECT id, code, name, sort_order FROM impact_category WHERE risk_model_id = $1 ORDER BY sort_order', [id])).rows;
      const usage = await modelUsage(db, id);
      return { ...info, description: m.description, base_model_id: m.base_model_id, cell_colors: m.cell_colors ?? {}, acceptable_cells: m.acceptable_cells,
        level_defs: info.levels, categories, assessments: usage, locked: usage > 0 };
    });
  });

  // Neues Modell in der Groesse 4x4, 5x5 oder 4x6
  app.post('/api/risk-models', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { name?: string; size?: string; description?: string };
    if (!b.name?.trim()) return reply.code(400).send({ error: 'Bitte einen Namen angeben' });
    if (!b.size || !MODEL_SIZES[b.size]) return reply.code(400).send({ error: 'Bitte die Matrixgrösse wählen (4×4, 5×5 oder 4×6)' });
    return tx(req, async (db) => {
      const cats = (await db.query(`SELECT c.code, c.name FROM impact_category c JOIN risk_model m ON m.id = c.risk_model_id
        WHERE m.status = 'active' AND m.id = (SELECT id FROM risk_model WHERE status = 'active' ORDER BY version DESC LIMIT 1) ORDER BY c.sort_order`)).rows;
      const id = await createSizedModel(db, req.session!.tenantId, { name: b.name!.trim(), size: b.size!, description: b.description ?? null,
        impacts: cats.length ? cats.map((c) => [c.code, c.name] as [string, string]) : undefined });
      return { id };
    });
  });

  // Neue Version (Entwurf) als Kopie
  app.post('/api/risk-models/:id/new-version', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => ({ id: await newModelVersion(db, id) }));
  });

  // Modell aendern; ist es in Gebrauch, nur Name und Beschreibung
  app.put('/api/risk-models/:id', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as {
      name?: string; description?: string | null; matrix?: Record<string, string>; level_defs?: { label: string; color: string }[];
      cell_colors?: Record<string, string>; acceptable_cells?: string[] | null; appetite_score?: number | null; acceptance_authority?: Record<string, string>;
      likelihood?: { id: string; label: string; description?: string | null }[]; impact?: { id: string; label: string; description?: string | null }[];
      categories?: { id?: string; code: string; name: string }[];
    };
    return tx(req, async (db) => {
      const m = (await db.query('SELECT * FROM risk_model WHERE id = $1', [id])).rows[0];
      if (!m) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (b.name !== undefined && !b.name.trim()) return reply.code(400).send({ error: 'Bitte einen Namen angeben' });
      const structural = ['matrix', 'level_defs', 'cell_colors', 'acceptable_cells', 'appetite_score', 'acceptance_authority', 'likelihood', 'impact', 'categories'].some((k) => k in b);
      if (structural && (await modelUsage(db, id)) > 0) {
        return reply.code(409).send({ error: 'Auf diesem Modell beruhen bereits Bewertungen. Bitte eine neue Version anlegen, damit frühere Risikoanalysen nachvollziehbar bleiben.' });
      }
      await db.query('UPDATE risk_model SET name = coalesce($2, name), description = $3 WHERE id = $1', [id, b.name?.trim() ?? null, b.description === undefined ? m.description : b.description]);
      if (!structural) return { ok: true };
      const info = await modelInfo(db, id);
      const cells = new Set(info.likelihood.flatMap((l) => info.impact.map((i) => `${l.value},${i.value}`)));
      const defs = b.level_defs ?? info.levels;
      if (!defs.length || defs.some((d) => !d.label?.trim() || !HEX.test(d.color))) return reply.code(400).send({ error: 'Jede Risikostufe braucht einen Namen und eine Farbe' });
      if (new Set(defs.map((d) => d.label.trim())).size !== defs.length) return reply.code(400).send({ error: 'Die Namen der Risikostufen müssen eindeutig sein' });
      const labels = new Set(defs.map((d) => d.label.trim()));
      const matrix = b.matrix ?? info.matrix;
      for (const k of cells) if (!labels.has(matrix[k])) return reply.code(400).send({ error: `Feld ${k.replace(',', '/')} hat keine gültige Risikostufe` });
      const cellColors = Object.fromEntries(Object.entries((b.cell_colors ?? m.cell_colors ?? {}) as Record<string, string>).filter(([k, v]) => cells.has(k) && HEX.test(v)));
      const acceptable = b.acceptable_cells === undefined ? m.acceptable_cells : b.acceptable_cells === null ? null : b.acceptable_cells.filter((k) => cells.has(k));
      await db.query(`UPDATE risk_model SET matrix = $2, level_defs = $3, cell_colors = $4, acceptable_cells = $5, appetite_score = $6, acceptance_authority = $7 WHERE id = $1`,
        [id, JSON.stringify(Object.fromEntries([...cells].map((k) => [k, matrix[k]]))), JSON.stringify(defs.map((d) => ({ label: d.label.trim(), color: d.color }))),
          JSON.stringify(cellColors), acceptable == null ? null : JSON.stringify(acceptable),
          b.appetite_score === undefined ? m.appetite_score : b.appetite_score, JSON.stringify(b.acceptance_authority ?? m.acceptance_authority ?? {})]);
      for (const [scale, list] of [[m.likelihood_scale_id, b.likelihood], [m.impact_scale_id, b.impact]] as const) {
        for (const lv of list ?? []) {
          if (!lv.label?.trim()) return reply.code(400).send({ error: 'Jede Skalenstufe braucht eine Bezeichnung' });
          await db.query('UPDATE scale_level SET label = $3, description = $4 WHERE id = $1 AND scale_id = $2', [lv.id, scale, lv.label.trim(), lv.description ?? null]);
        }
      }
      if (b.categories) {
        const keep = b.categories.filter((c) => c.id).map((c) => c.id);
        await db.query('DELETE FROM impact_category WHERE risk_model_id = $1 AND NOT (id = ANY($2::uuid[]))', [id, keep]);
        for (const [k, c] of b.categories.entries()) {
          if (!c.name?.trim()) continue;
          const code = c.code?.trim() || c.name.trim().toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_');
          if (c.id) await db.query('UPDATE impact_category SET code = $3, name = $4, sort_order = $5 WHERE id = $1 AND risk_model_id = $2', [c.id, id, code, c.name.trim(), k]);
          else await db.query('INSERT INTO impact_category (tenant_id, risk_model_id, code, name, sort_order) VALUES (current_tenant(),$1,$2,$3,$4)', [id, code, c.name.trim(), k]);
        }
      }
      return { ok: true };
    });
  });

  // Aktivieren: wird Vorgabe fuer neue Risikoanalysen; fruehere Versionen derselben Linie werden abgeloest
  app.post('/api/risk-models/:id/activate', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const m = (await db.query('SELECT coalesce(base_model_id, id) AS lineage FROM risk_model WHERE id = $1', [id])).rows[0];
      await db.query(`UPDATE risk_model SET status = 'superseded' WHERE id <> $1 AND coalesce(base_model_id, id) = $2 AND status = 'active'`, [id, m.lineage]);
      await db.query(`UPDATE risk_model SET status = 'active', valid_from = coalesce(valid_from, current_date) WHERE id = $1`, [id]);
      return { ok: true };
    });
  });

  app.delete('/api/risk-models/:id', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const used = (await db.query(`SELECT (SELECT count(*) FROM risk_analysis WHERE risk_model_id = $1) + (SELECT count(*) FROM risk_view WHERE risk_model_id = $1) AS n`, [id])).rows[0];
      if (Number(used.n) > 0) return reply.code(409).send({ error: 'Das Modell wird von einer Risikoanalyse verwendet und kann nicht gelöscht werden' });
      const m = (await db.query('DELETE FROM risk_model WHERE id = $1 RETURNING likelihood_scale_id, impact_scale_id', [id])).rows[0];
      if (m) await db.query(`DELETE FROM scale s WHERE s.id = ANY($1::uuid[]) AND NOT EXISTS (SELECT 1 FROM risk_model x WHERE x.likelihood_scale_id = s.id OR x.impact_scale_id = s.id)
        AND NOT EXISTS (SELECT 1 FROM classification_dimension d WHERE d.scale_id = s.id)`, [[m.likelihood_scale_id, m.impact_scale_id]]);
      return { ok: true };
    });
  });

  // Risikoanalysen (Sichten) mit Modell und Bewertungsperioden
  app.get('/api/risk-views', { preHandler: requireAuth }, async (req) => tx(req, async (db) => (await db.query(`
    SELECT v.*, m.name AS model_name, m.version AS model_version, le.name AS legal_entity_name, a.name AS asset_name, u.display_name AS owner_name,
           (SELECT count(*) FROM risk r WHERE r.risk_view_id = v.id AND r.archived_at IS NULL)::int AS risks,
           coalesce((SELECT json_agg(json_build_object('id', an.id, 'name', an.name, 'status', an.status, 'frozen', an.frozen, 'legal_entity_name', l2.name,
                     'model_name', m2.name, 'model_version', m2.version, 'risk_model_id', an.risk_model_id) ORDER BY an.period_start DESC NULLS LAST)
              FROM risk_analysis an LEFT JOIN risk_model m2 ON m2.id = an.risk_model_id LEFT JOIN legal_entity l2 ON l2.id = an.legal_entity_id
             WHERE an.risk_view_id = v.id), '[]') AS periods
      FROM risk_view v JOIN risk_model m ON m.id = v.risk_model_id
      LEFT JOIN legal_entity le ON le.id = v.legal_entity_id LEFT JOIN asset a ON a.id = v.asset_id LEFT JOIN app_user u ON u.id = v.owner_id
     WHERE v.archived_at IS NULL ORDER BY v.is_default DESC, v.name`)).rows));

  // Standard-Risikoanalyse setzen (genau eine je Mandant)
  app.post('/api/risk-views/:id/default', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      await db.query('UPDATE risk_view SET is_default = false WHERE is_default AND id <> $1', [id]);
      await db.query('UPDATE risk_view SET is_default = true WHERE id = $1', [id]);
      return { ok: true };
    });
  });
}
