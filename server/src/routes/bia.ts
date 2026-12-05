// Business Impact Analyse (BIA): workflow-gesteuert je Geschaeftsprozess
import type { FastifyInstance, FastifyReply } from 'fastify';
import { nextRef, type Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { computeBcm, PARAM_LABEL, type Param } from '../bcm.js';
import { defaultView, activeModel, modelInfo } from './risks.js';

export const BIA_STEPS = ['prozess', 'ressourcen', 'schaden', 'parameter', 'notfall', 'freigabe'] as const;

const BIA_FIELDS = ['title', 'owner_person_id', 'bcm_person_id', 'purpose', 'objectives', 'outputs', 'customers', 'peak_times', 'tolerance_level', 'impact_note',
  'mtpd_level_id', 'mtpd_override_reason', 'rto_level_id', 'rpo_level_id', 'mbco_level_id', 'parameter_note', 'strategy_note', 'review_note', 'current_step', 'next_review_at'];
const PARAM_FIELDS: Record<Param, string> = { mtpd: 'mtpd_level_id', rto: 'rto_level_id', rpo: 'rpo_level_id', mbco: 'mbco_level_id' };

const COLLECTIONS: Record<string, { table: string; columns: string[]; order: string }> = {
  resources: { table: 'bia_resource', columns: ['kind', 'asset_id', 'name', 'description', 'normal_qty', 'min_qty', 'key_person', 'substitute', 'needed_level_id', 'sort_order'], order: 'sort_order, name' },
  strategies: { table: 'bia_strategy', columns: ['kind', 'description', 'prerequisites', 'ready', 'measure_id', 'sort_order'], order: 'sort_order, id' },
  steps: { table: 'bia_procedure_step', columns: ['phase', 'description', 'responsible_person_id', 'timing', 'resources', 'sort_order'], order: `array_position(ARRAY['immediate','emergency','recovery','normalization'], phase), sort_order, id` },
};

export async function bcmSettings(db: Db) {
  return (await db.query(`SELECT * FROM bcm_setting`)).rows[0] ?? { bia_tolerance_level: 3, review_interval_months: 12 };
}

/** Kategorien und Stufen der Schadensanalyse (aus dem Risikomodell der BIA) */
async function impactModel(db: Db, modelId: string | null) {
  const m = modelId ? await modelInfo(db, modelId) : await activeModel(db);
  const categories = (await db.query(`SELECT id, code, name FROM impact_category WHERE risk_model_id = $1 ORDER BY sort_order`, [m.id])).rows;
  return { model: m, categories, levels: m.impact };
}

/** MTPD-Vorschlag: erster Zeitpunkt, ab dem eine Kategorie die Toleranzschwelle erreicht */
export function mtpdProposal(impacts: { time_level_id: string; level_value: number }[], timeLevels: { id: string; label: string; value: number }[], tolerance: number) {
  const sorted = [...timeLevels].sort((a, b) => a.value - b.value);
  for (const t of sorted) {
    const hit = impacts.filter((i) => i.time_level_id === t.id && i.level_value >= tolerance);
    if (hit.length) return { level: t, reached: true };
  }
  return impacts.length ? { level: sorted[sorted.length - 1] ?? null, reached: false } : null;
}

async function loadBia(db: Db, id: string) {
  return (await db.query(`SELECT * FROM bia WHERE id = $1 AND archived_at IS NULL`, [id])).rows[0] ?? null;
}

function locked(b: any) {
  return b.status === 'approved' || b.status === 'superseded' ? 'Die BIA ist freigegeben. Für Änderungen bitte eine neue Version anlegen.' : null;
}

/** BCM-Werte des Prozesses aus der BIA uebernehmen (nur aktuelle Version) */
async function syncAssetBcm(db: Db, b: any) {
  const newer = (await db.query(`SELECT 1 FROM bia WHERE asset_id = $1 AND legal_entity_id = $2 AND version_no > $3 AND archived_at IS NULL`, [b.asset_id, b.legal_entity_id, b.version_no])).rowCount;
  if (newer) return;
  for (const [p, col] of Object.entries(PARAM_FIELDS)) {
    const level = b[col] ?? null;
    const role = (await db.query(`SELECT b.role FROM asset a JOIN bcm_applicability b ON b.asset_group_id = a.asset_group_id AND b.parameter = $2 WHERE a.id = $1`, [b.asset_id, p])).rows[0]?.role;
    if (!role) continue;
    await db.query(`INSERT INTO asset_bcm (tenant_id, asset_id, parameter, level_id) VALUES (current_tenant(), $1, $2, $3)
      ON CONFLICT (asset_id, parameter) DO UPDATE SET level_id = EXCLUDED.level_id`, [b.asset_id, p, level]);
  }
}

export async function biaFull(db: Db, id: string) {
  const b = (await db.query(`SELECT b.*, a.ref_code AS asset_ref, a.name AS asset_name, le.name AS legal_entity_name,
      po.name AS owner_name, po.function AS owner_function, pb.name AS bcm_name, pb.function AS bcm_function,
      ur.display_name AS reviewed_by_name, ua.display_name AS approved_by_name, pa.name AS approved_person_name
    FROM bia b JOIN asset a ON a.id = b.asset_id JOIN legal_entity le ON le.id = b.legal_entity_id
    LEFT JOIN person po ON po.id = b.owner_person_id LEFT JOIN person pb ON pb.id = b.bcm_person_id
    LEFT JOIN app_user ur ON ur.id = b.reviewed_by LEFT JOIN app_user ua ON ua.id = b.approved_by LEFT JOIN person pa ON pa.id = b.approved_person_id
    WHERE b.id = $1 AND b.archived_at IS NULL`, [id])).rows[0];
  if (!b) return null;
  const im = await impactModel(db, b.risk_model_id);
  const levels = (await db.query(`SELECT id, kind, label, value::float AS value, description FROM bcm_level ORDER BY kind, value`)).rows;
  const timeLevels = levels.filter((l) => l.kind === 'time');
  const resources = (await db.query(`SELECT r.*, a.ref_code AS asset_ref, a.name AS asset_name, g.code AS asset_group, l.label AS needed_label
    FROM bia_resource r LEFT JOIN asset a ON a.id = r.asset_id LEFT JOIN asset_group g ON g.id = a.asset_group_id LEFT JOIN bcm_level l ON l.id = r.needed_level_id
    WHERE r.bia_id = $1 ORDER BY ${COLLECTIONS.resources.order}`, [id])).rows;
  const impacts = (await db.query(`SELECT impact_category_id, time_level_id, level_value, rationale FROM bia_impact WHERE bia_id = $1`, [id])).rows;
  const strategies = (await db.query(`SELECT s.*, m.ref_code AS measure_ref, m.title AS measure_title, m.status AS measure_status, m.due_date AS measure_due
    FROM bia_strategy s LEFT JOIN measure m ON m.id = s.measure_id WHERE s.bia_id = $1 ORDER BY s.sort_order, s.id`, [id])).rows;
  const steps = (await db.query(`SELECT s.*, p.name AS responsible_name FROM bia_procedure_step s LEFT JOIN person p ON p.id = s.responsible_person_id
    WHERE s.bia_id = $1 ORDER BY ${COLLECTIONS.steps.order}`, [id])).rows;
  const tolerance = b.tolerance_level ?? (await bcmSettings(db)).bia_tolerance_level;
  const proposal = mtpdProposal(impacts, timeLevels, tolerance);
  // Luecken: Soll aus diesem Prozess, Ist der abhaengigen Schutzobjekte schlechter
  const { result, assets } = await computeBcm(db);
  const gaps: any[] = [];
  const dependents: any[] = [];
  for (const [aid, list] of Object.entries(result)) {
    const fromHere = list.filter((v) => v.applicable && v.inherited?.asset_id === b.asset_id);
    if (!fromHere.length || aid === b.asset_id) continue;
    const a = assets.get(aid);
    dependents.push({ asset_id: aid, ref_code: a.ref_code, name: a.name, group_name: a.group_name,
      values: fromHere.map((v) => ({ parameter: v.parameter, label: PARAM_LABEL[v.parameter], target: v.target?.label ?? null, actual: v.actual?.label ?? null, gap: v.gap })) });
    for (const v of fromHere.filter((x) => x.gap)) gaps.push({ asset_id: aid, ref_code: a.ref_code, name: a.name, parameter: PARAM_LABEL[v.parameter], target: v.target?.label, actual: v.actual?.label });
  }
  const warnings: string[] = [];
  const lv = (lid: string | null) => levels.find((l) => l.id === lid);
  if (lv(b.rto_level_id) && lv(b.mtpd_level_id) && lv(b.rto_level_id)!.value > lv(b.mtpd_level_id)!.value) warnings.push('RTO ist länger als die MTPD. Der Wiederanlauf muss vor Ablauf der MTPD gelingen.');
  if (proposal?.reached && b.mtpd_level_id && b.mtpd_level_id !== proposal.level.id && !b.mtpd_override_reason) warnings.push('MTPD weicht vom Vorschlag aus der Schadensanalyse ab. Bitte begründen.');
  const versions = (await db.query(`SELECT id, version_no, status, approved_at FROM bia WHERE ref_code = $1 AND archived_at IS NULL ORDER BY version_no DESC`, [b.ref_code])).rows;
  const done = {
    prozess: !!(b.purpose && b.objectives),
    ressourcen: resources.length > 0,
    schaden: impacts.length > 0,
    parameter: !!(b.mtpd_level_id && b.rto_level_id),
    notfall: strategies.length > 0 && steps.length > 0,
    freigabe: b.status === 'approved',
  };
  return { bia: b, impactModel: { categories: im.categories, levels: im.levels, model: { id: im.model.id, name: im.model.name, version: im.model.version, levelDefs: im.model.levels } },
    levels, resources, impacts, strategies, steps, tolerance, proposal, gaps, dependents, warnings, versions, done, steps_order: BIA_STEPS };
}

function cleanCols(cols: string[], body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const c of cols) if (c in body) out[c] = body[c] === '' ? null : body[c];
  return out;
}

export async function biaRoutes(app: FastifyInstance) {
  app.get('/api/bcm-settings', { preHandler: requireAuth }, async (req) => tx(req, bcmSettings));
  app.put('/api/bcm-settings', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { bia_tolerance_level?: number; review_interval_months?: number };
    const t = Number(b.bia_tolerance_level ?? 3), m = Number(b.review_interval_months ?? 12);
    if (!(t >= 1 && t <= 10) || !(m >= 1 && m <= 60)) return reply.code(400).send({ error: 'Ungültige Werte' });
    return tx(req, async (db) => (await db.query(`INSERT INTO bcm_setting (tenant_id, bia_tolerance_level, review_interval_months) VALUES (current_tenant(), $1, $2)
      ON CONFLICT (tenant_id) DO UPDATE SET bia_tolerance_level = EXCLUDED.bia_tolerance_level, review_interval_months = EXCLUDED.review_interval_months RETURNING *`, [t, m])).rows[0]);
  });

  app.get('/api/bias', { preHandler: requireAuth }, async (req) => {
    const { le } = req.query as { le?: string };
    return tx(req, async (db) => {
      const rows = (await db.query(`SELECT b.id, b.ref_code, b.title, b.version_no, b.status, b.current_step, b.approved_at, b.next_review_at, b.asset_id,
          a.ref_code AS asset_ref, a.name AS asset_name, le.name AS legal_entity_name, po.name AS owner_name,
          lm.label AS mtpd, lr.label AS rto, lp.label AS rpo, lb.label AS mbco,
          NOT EXISTS (SELECT 1 FROM bia n WHERE n.ref_code = b.ref_code AND n.version_no > b.version_no AND n.archived_at IS NULL) AS is_latest
        FROM bia b JOIN asset a ON a.id = b.asset_id JOIN legal_entity le ON le.id = b.legal_entity_id LEFT JOIN person po ON po.id = b.owner_person_id
        LEFT JOIN bcm_level lm ON lm.id = b.mtpd_level_id LEFT JOIN bcm_level lr ON lr.id = b.rto_level_id
        LEFT JOIN bcm_level lp ON lp.id = b.rpo_level_id LEFT JOIN bcm_level lb ON lb.id = b.mbco_level_id
        WHERE b.archived_at IS NULL AND ($1::uuid IS NULL OR b.legal_entity_id = $1) ORDER BY b.ref_code, b.version_no DESC`, [le || null])).rows;
      const { result } = await computeBcm(db);
      for (const r of rows) {
        r.gaps = Object.values(result).flat().filter((v) => v.gap && v.inherited?.asset_id === r.asset_id).length;
      }
      return rows;
    });
  });

  // Neue BIA fuer einen Geschaeftsprozess
  app.post('/api/bias', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { asset_id: string; title?: string; owner_person_id?: string | null; bcm_person_id?: string | null };
    if (!b.asset_id) return reply.code(400).send({ error: 'Bitte den Geschäftsprozess wählen' });
    return tx(req, async (db) => {
      const a = (await db.query(`SELECT a.*, g.code AS group_code FROM asset a JOIN asset_group g ON g.id = a.asset_group_id WHERE a.id = $1 AND a.archived_at IS NULL`, [b.asset_id])).rows[0];
      if (!a) return reply.code(404).send({ error: 'Schutzobjekt nicht gefunden' });
      if (a.group_code !== 'process') return reply.code(400).send({ error: 'Eine BIA wird für einen Geschäftsprozess erstellt' });
      const open = (await db.query(`SELECT ref_code FROM bia WHERE asset_id = $1 AND status IN ('draft','in_review') AND archived_at IS NULL`, [a.id])).rows[0];
      if (open) return reply.code(409).send({ error: `Für diesen Prozess ist bereits ${open.ref_code} in Arbeit` });
      const view = await defaultView(db);
      const model = view?.risk_model_id ?? (await activeModel(db)).id;
      const s = await bcmSettings(db);
      // vorhandene BCM-Werte des Prozesses als Ausgangslage
      const cur = Object.fromEntries((await db.query(`SELECT parameter, level_id FROM asset_bcm WHERE asset_id = $1`, [a.id])).rows.map((r) => [r.parameter, r.level_id]));
      return (await db.query(`INSERT INTO bia (tenant_id, ref_code, legal_entity_id, asset_id, title, owner_person_id, bcm_person_id, risk_model_id, tolerance_level, created_by,
          mtpd_level_id, rto_level_id, rpo_level_id, mbco_level_id)
        VALUES (current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
        [await nextRef(db, req.session!.tenantId, 'BIA'), a.legal_entity_id, a.id, b.title?.trim() || `BIA ${a.name}`, b.owner_person_id || null, b.bcm_person_id || null,
          model, s.bia_tolerance_level, req.session!.userId, cur.mtpd ?? null, cur.rto ?? null, cur.rpo ?? null, cur.mbco ?? null])).rows[0];
    });
  });

  app.get('/api/bias/:id/full', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => (await biaFull(db, id)) ?? reply.code(404).send({ error: 'Nicht gefunden' }));
  });

  const editable = async (db: Db, id: string, reply: FastifyReply) => {
    const b = await loadBia(db, id);
    if (!b) { reply.code(404).send({ error: 'Nicht gefunden' }); return null; }
    const l = locked(b);
    if (l) { reply.code(409).send({ error: l }); return null; }
    return b;
  };

  app.put('/api/bias/:id', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as Record<string, unknown>;
    return tx(req, async (db) => {
      const b = await loadBia(db, id);
      if (!b) return reply.code(404).send({ error: 'Nicht gefunden' });
      const data = cleanCols(BIA_FIELDS, body);
      // Schrittwechsel ist immer erlaubt, Inhalte nur vor der Freigabe
      if (locked(b) && Object.keys(data).some((k) => k !== 'current_step')) return reply.code(409).send({ error: locked(b) });
      if (data.current_step && !BIA_STEPS.includes(data.current_step as any)) return reply.code(400).send({ error: 'Unbekannter Schritt' });
      if (!Object.keys(data).length) return b;
      const keys = Object.keys(data);
      const row = (await db.query(`UPDATE bia SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [id, ...keys.map((k) => data[k])])).rows[0];
      if (keys.some((k) => Object.values(PARAM_FIELDS).includes(k))) await syncAssetBcm(db, row);
      return row;
    });
  });

  // Schadensanalyse komplett speichern
  app.put('/api/bias/:id/impacts', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const list = (req.body as { impacts: { impact_category_id: string; time_level_id: string; level_value: number | null; rationale?: string | null }[] }).impacts ?? [];
    return tx(req, async (db) => {
      if (!(await editable(db, id, reply))) return;
      await db.query(`DELETE FROM bia_impact WHERE bia_id = $1`, [id]);
      for (const i of list) {
        if (i.level_value == null) continue;
        await db.query(`INSERT INTO bia_impact (tenant_id, bia_id, impact_category_id, time_level_id, level_value, rationale) VALUES (current_tenant(), $1, $2, $3, $4, $5)`,
          [id, i.impact_category_id, i.time_level_id, i.level_value, i.rationale || null]);
      }
      return { ok: true, count: list.filter((i) => i.level_value != null).length };
    });
  });

  // Ressourcen, Strategien, Notfallablauf
  app.post('/api/bias/:id/:coll', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, coll } = req.params as { id: string; coll: string };
    const c = COLLECTIONS[coll];
    if (!c) return reply.code(404).send({ error: 'Unbekannt' });
    const data = cleanCols(c.columns, req.body as Record<string, unknown>);
    return tx(req, async (db) => {
      if (!(await editable(db, id, reply))) return;
      const keys = Object.keys(data);
      return (await db.query(`INSERT INTO ${c.table} (tenant_id, bia_id${keys.map((k) => `, ${k}`).join('')}) VALUES (current_tenant(), $1${keys.map((_, i) => `, $${i + 2}`).join('')}) RETURNING *`,
        [id, ...keys.map((k) => data[k])])).rows[0];
    });
  });

  app.put('/api/bias/:id/:coll/:itemId', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, coll, itemId } = req.params as { id: string; coll: string; itemId: string };
    const c = COLLECTIONS[coll];
    if (!c) return reply.code(404).send({ error: 'Unbekannt' });
    const data = cleanCols(c.columns, req.body as Record<string, unknown>);
    const keys = Object.keys(data);
    return tx(req, async (db) => {
      if (!(await editable(db, id, reply))) return;
      if (!keys.length) return { ok: true };
      return (await db.query(`UPDATE ${c.table} SET ${keys.map((k, i) => `${k} = $${i + 3}`).join(', ')} WHERE id = $1 AND bia_id = $2 RETURNING *`,
        [itemId, id, ...keys.map((k) => data[k])])).rows[0] ?? reply.code(404).send({ error: 'Nicht gefunden' });
    });
  });

  app.delete('/api/bias/:id/:coll/:itemId', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, coll, itemId } = req.params as { id: string; coll: string; itemId: string };
    const c = COLLECTIONS[coll];
    if (!c) return reply.code(404).send({ error: 'Unbekannt' });
    return tx(req, async (db) => {
      if (!(await editable(db, id, reply))) return;
      await db.query(`DELETE FROM ${c.table} WHERE id = $1 AND bia_id = $2`, [itemId, id]);
      return { ok: true };
    });
  });

  // Vorbereitung einer Strategie als Massnahme (Quelle «BIA»)
  app.post('/api/bias/:id/strategies/:sid/measure', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, sid } = req.params as { id: string; sid: string };
    const body = (req.body ?? {}) as { title?: string; responsible_person_id?: string | null; due_date?: string | null; priority?: string | null };
    return tx(req, async (db) => {
      const b = await editable(db, id, reply);
      if (!b) return;
      const s = (await db.query(`SELECT * FROM bia_strategy WHERE id = $1 AND bia_id = $2`, [sid, id])).rows[0];
      if (!s) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (s.measure_id) return reply.code(409).send({ error: 'Für diese Strategie gibt es bereits eine Massnahme' });
      const m = (await db.query(`INSERT INTO measure (tenant_id, legal_entity_id, ref_code, title, description, type, responsible_person_id, due_date, priority, status, source, custom_fields)
        VALUES (current_tenant(), $1, $2, $3, $4, 'improvement', $5, $6, $7, 'open', 'bia', $8) RETURNING *`,
        [b.legal_entity_id, await nextRef(db, req.session!.tenantId, 'MSN'), body.title?.trim() || `Notfallvorsorge ${b.ref_code}: ${s.description}`.slice(0, 200),
          [s.description, s.prerequisites ? `Voraussetzungen: ${s.prerequisites}` : null].filter(Boolean).join('\n'), body.responsible_person_id || b.owner_person_id || null,
          body.due_date || null, body.priority || '2', JSON.stringify({ bia_id: b.id, bia_ref: b.ref_code })])).rows[0];
      await db.query(`UPDATE bia_strategy SET measure_id = $1 WHERE id = $2`, [m.id, sid]);
      return m;
    });
  });

  // Workflow: zur Pruefung einreichen, freigeben oder zurueckweisen
  app.post('/api/bias/:id/submit', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const f = await biaFull(db, id);
      if (!f) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (f.bia.status !== 'draft') return reply.code(409).send({ error: 'Die BIA ist nicht im Entwurf' });
      const missing = (['prozess', 'ressourcen', 'schaden', 'parameter', 'notfall'] as const).filter((s) => !f.done[s]);
      const names: Record<string, string> = { prozess: 'Prozess (Zweck und Ziele)', ressourcen: 'Ressourcen', schaden: 'Schadensanalyse', parameter: 'MTPD und RTO', notfall: 'Strategie und Notfallablauf' };
      if (missing.length) return reply.code(400).send({ error: `Noch offen: ${missing.map((m) => names[m]).join(', ')}` });
      if (f.proposal?.reached && f.bia.mtpd_level_id !== f.proposal.level.id && !f.bia.mtpd_override_reason?.trim()) return reply.code(400).send({ error: 'Bitte die Abweichung der MTPD vom Vorschlag begründen' });
      return (await db.query(`UPDATE bia SET status = 'in_review', submitted_at = now(), current_step = 'freigabe' WHERE id = $1 RETURNING *`, [id])).rows[0];
    });
  });

  app.post('/api/bias/:id/review', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as { decision: 'approve' | 'return'; note?: string; approved_person_id?: string | null };
    return tx(req, async (db) => {
      const bia = await loadBia(db, id);
      if (!bia) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (bia.status !== 'in_review') return reply.code(409).send({ error: 'Die BIA ist nicht zur Prüfung eingereicht' });
      if (b.decision === 'return') {
        if (!b.note?.trim()) return reply.code(400).send({ error: 'Bitte angeben, was überarbeitet werden soll' });
        return (await db.query(`UPDATE bia SET status = 'draft', review_note = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1 RETURNING *`, [id, b.note.trim(), req.session!.userId])).rows[0];
      }
      // Genehmigung durch die Prozessverantwortliche bzw. den Prozessverantwortlichen
      const approver = b.approved_person_id || bia.owner_person_id;
      if (!approver) return reply.code(400).send({ error: 'Bitte angeben, welche prozessverantwortliche Person die Beurteilung genehmigt' });
      const s = await bcmSettings(db);
      await db.query(`UPDATE bia SET status = 'superseded' WHERE ref_code = $1 AND id <> $2 AND status = 'approved'`, [bia.ref_code, id]);
      const row = (await db.query(`UPDATE bia SET status = 'approved', review_note = coalesce($2, review_note), reviewed_by = coalesce(reviewed_by, $3), reviewed_at = coalesce(reviewed_at, now()),
          approved_by = $3, approved_at = now(), approved_person_id = $5,
          next_review_at = coalesce(next_review_at, (current_date + make_interval(months => $4))::date) WHERE id = $1 RETURNING *`,
        [id, b.note?.trim() || null, req.session!.userId, s.review_interval_months, approver])).rows[0];
      await syncAssetBcm(db, row);
      return row;
    });
  });

  // Neue Version (Jahresueberpruefung): Kopie der freigegebenen BIA als Entwurf
  app.post('/api/bias/:id/new-version', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const b = await loadBia(db, id);
      if (!b) return reply.code(404).send({ error: 'Nicht gefunden' });
      const open = (await db.query(`SELECT id FROM bia WHERE ref_code = $1 AND status IN ('draft','in_review') AND archived_at IS NULL`, [b.ref_code])).rows[0];
      if (open) return reply.code(409).send({ error: 'Es gibt bereits eine Version in Arbeit', id: open.id });
      const max = (await db.query(`SELECT max(version_no) AS v FROM bia WHERE ref_code = $1`, [b.ref_code])).rows[0].v;
      const n = (await db.query(`INSERT INTO bia (tenant_id, ref_code, legal_entity_id, asset_id, title, version_no, predecessor_id, owner_person_id, bcm_person_id, purpose, objectives, outputs,
          customers, peak_times, risk_model_id, tolerance_level, impact_note, mtpd_level_id, mtpd_override_reason, rto_level_id, rpo_level_id, mbco_level_id, parameter_note, strategy_note, created_by)
        SELECT tenant_id, ref_code, legal_entity_id, asset_id, title, $2, id, owner_person_id, bcm_person_id, purpose, objectives, outputs, customers, peak_times, risk_model_id,
          tolerance_level, impact_note, mtpd_level_id, mtpd_override_reason, rto_level_id, rpo_level_id, mbco_level_id, parameter_note, strategy_note, $3 FROM bia WHERE id = $1 RETURNING *`,
        [id, max + 1, req.session!.userId])).rows[0];
      await db.query(`INSERT INTO bia_resource (tenant_id, bia_id, kind, asset_id, name, description, normal_qty, min_qty, key_person, substitute, needed_level_id, sort_order)
        SELECT tenant_id, $2, kind, asset_id, name, description, normal_qty, min_qty, key_person, substitute, needed_level_id, sort_order FROM bia_resource WHERE bia_id = $1`, [id, n.id]);
      await db.query(`INSERT INTO bia_impact (tenant_id, bia_id, impact_category_id, time_level_id, level_value, rationale)
        SELECT tenant_id, $2, impact_category_id, time_level_id, level_value, rationale FROM bia_impact WHERE bia_id = $1`, [id, n.id]);
      await db.query(`INSERT INTO bia_strategy (tenant_id, bia_id, kind, description, prerequisites, ready, measure_id, sort_order)
        SELECT tenant_id, $2, kind, description, prerequisites, ready, measure_id, sort_order FROM bia_strategy WHERE bia_id = $1`, [id, n.id]);
      await db.query(`INSERT INTO bia_procedure_step (tenant_id, bia_id, phase, description, responsible_person_id, timing, resources, sort_order)
        SELECT tenant_id, $2, phase, description, responsible_person_id, timing, resources, sort_order FROM bia_procedure_step WHERE bia_id = $1`, [id, n.id]);
      return n;
    });
  });

  app.delete('/api/bias/:id', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const b = await loadBia(db, id);
      if (!b) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (b.status !== 'draft') return reply.code(409).send({ error: 'Nur Entwürfe können gelöscht werden' });
      await db.query(`UPDATE bia SET archived_at = now() WHERE id = $1`, [id]);
      return { ok: true };
    });
  });
}
