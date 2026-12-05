import type { FastifyInstance, FastifyRequest } from 'fastify';
import { nextRef, type Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { controlForRequirement } from './controls-catalog.js';
import { maturityRoutes } from './maturity.js';
import { maturityToPct } from '../maturity/evaluate.js';

/**
 * Interviews fuer die Gap-Analyse (Doc-Abschnitt «Interviews fuer die Gap-Analyse»):
 * Checklisten-Editor, Filterregeln, Interview-Maske, Uebernahme der Ergebnisse ohne Freigabe (F-I5).
 */

const TEXT = (alias: string) => `LEFT JOIN LATERAL (SELECT * FROM requirement_text t WHERE t.requirement_id = ${alias}.id ORDER BY (t.language = 'de') DESC LIMIT 1) t ON true`;
const PRIORITY: Record<string, number> = { hoch: 1, mittel: 2, tief: 3 };

export interface ChecklistFilter {
  framework_version_id?: string | null;
  chapters?: string[];
  roles?: string[];                 // org_role.code
  letters?: string[];               // R, A, C, I
  attributes?: { dimension: string; value: string }[];
  key_control?: boolean;
  mandatory?: boolean;
  max_priority?: number | null;     // Prioritaet 1 bis n
  asset_group_id?: string | null;   // Controls mit Anwendbarkeitsregel fuer diese Gruppe
  legal_entity_id?: string | null;  // fuer den Statusfilter
  max_fulfillment?: number | null;  // Erfuellungsgrad unter x % oder ohne Bewertung
  include_own_controls?: boolean;   // eigene Controls ohne Katalogbezug
}

interface Candidate { source_type: 'requirement' | 'control'; requirement_id: string | null; control_id: string | null; code: string | null; title: string; group_label: string | null }

/** Treffer einer Filterregel: Katalog-Anforderungen und optional eigene Controls. */
export async function filterCandidates(db: Db, f: ChecklistFilter): Promise<Candidate[]> {
  const p: unknown[] = [];
  const add = (v: unknown) => { p.push(v); return `$${p.length}`; };
  const where: string[] = [`q.level = 'control'`];
  if (f.framework_version_id) where.push(`q.framework_version_id = ${add(f.framework_version_id)}`);
  if (f.chapters?.length) where.push(`split_part(q.code, '.', 1) = ANY(${add(f.chapters)})`);
  const letters = f.letters?.length ? f.letters : ['R', 'A', 'C', 'I'];
  if (f.roles?.length) {
    const roles = add(f.roles), lt = add(letters);
    where.push(`(EXISTS (SELECT 1 FROM requirement_role_default d WHERE d.requirement_id = q.id AND d.org_role_code = ANY(${roles}) AND d.raci_type = ANY(${lt}))
      OR EXISTS (SELECT 1 FROM control_requirement cr JOIN control_raci x ON x.control_id = cr.control_id JOIN org_role o ON o.id = x.org_role_id
                 WHERE cr.requirement_id = q.id AND o.code = ANY(${roles}) AND x.letter = ANY(${lt})))`);
  }
  for (const a of f.attributes ?? []) {
    where.push(`EXISTS (SELECT 1 FROM requirement_attribute ra WHERE ra.requirement_id = q.id AND ra.dimension = ${add(a.dimension)} AND ra.value = ${add(a.value)})`);
  }
  if (f.key_control) where.push('q.is_key_control');
  if (f.mandatory) where.push('q.mandatory');
  if (f.max_priority) where.push(`q.priority <= ${add(f.max_priority)}`);
  if (f.asset_group_id) where.push(`EXISTS (SELECT 1 FROM control_requirement cr JOIN control_applicability_rule r ON r.control_id = cr.control_id WHERE cr.requirement_id = q.id AND r.asset_group_id = ${add(f.asset_group_id)})`);
  if (f.max_fulfillment != null) {
    const le = add(f.legal_entity_id ?? null), mx = add(f.max_fulfillment);
    where.push(`coalesce((SELECT max(s.fulfillment_pct) FROM control_requirement cr JOIN control_entity_status s ON s.control_id = cr.control_id
      WHERE cr.requirement_id = q.id AND (${le}::uuid IS NULL OR s.legal_entity_id = ${le}::uuid)), -1) < ${mx}`);
  }
  const reqs = (await db.query(`SELECT q.id, q.code, t.title, split_part(q.code, '.', 1) AS chapter,
      (SELECT tt.title FROM requirement_text tt WHERE tt.requirement_id = q.parent_id ORDER BY (tt.language = 'de') DESC LIMIT 1) AS chapter_title
    FROM requirement q ${TEXT('q')} WHERE ${where.join(' AND ')} ORDER BY q.framework_version_id, q.sort_order`, p)).rows;
  const out: Candidate[] = reqs.map((r) => ({ source_type: 'requirement', requirement_id: r.id, control_id: null, code: r.code, title: r.title ?? r.code,
    group_label: r.chapter_title ? `${r.chapter} ${r.chapter_title}` : null }));

  if (f.include_own_controls) {
    const cp: unknown[] = [];
    const cadd = (v: unknown) => { cp.push(v); return `$${cp.length}`; };
    const cw = [`c.archived_at IS NULL`, `NOT EXISTS (SELECT 1 FROM control_requirement cr WHERE cr.control_id = c.id)`];
    if (f.roles?.length) cw.push(`EXISTS (SELECT 1 FROM control_raci x JOIN org_role o ON o.id = x.org_role_id WHERE x.control_id = c.id AND o.code = ANY(${cadd(f.roles)}) AND x.letter = ANY(${cadd(letters)}))`);
    if (f.asset_group_id) cw.push(`EXISTS (SELECT 1 FROM control_applicability_rule r WHERE r.control_id = c.id AND r.asset_group_id = ${cadd(f.asset_group_id)})`);
    if (f.max_fulfillment != null) {
      const le = cadd(f.legal_entity_id ?? null);
      cw.push(`coalesce((SELECT s.fulfillment_pct FROM control_entity_status s WHERE s.control_id = c.id AND (${le}::uuid IS NULL OR s.legal_entity_id = ${le}::uuid) LIMIT 1), -1) < ${cadd(f.max_fulfillment)}`);
    }
    const ctl = (await db.query(`SELECT c.id, c.ref_code, c.name FROM control c WHERE ${cw.join(' AND ')} ORDER BY c.ref_code`, cp)).rows;
    out.push(...ctl.map((c) => ({ source_type: 'control' as const, requirement_id: null, control_id: c.id, code: c.ref_code, title: c.name, group_label: 'Eigene Controls' })));
  }
  return out;
}

const keyOf = (x: { requirement_id?: string | null; control_id?: string | null; measure_id?: string | null }) => x.requirement_id ?? x.control_id ?? x.measure_id ?? '';

async function insertItems(db: Db, checklistId: string, items: Partial<Candidate & { measure_id: string | null; question: string; guidance: string }>[], ruleId?: string | null) {
  let sort = (await db.query(`SELECT coalesce(max(sort_order), 0) AS m FROM checklist_item WHERE checklist_id = $1`, [checklistId])).rows[0].m as number;
  const existing = new Set((await db.query(`SELECT requirement_id, control_id, measure_id FROM checklist_item WHERE checklist_id = $1`, [checklistId])).rows.map(keyOf));
  let n = 0;
  for (const it of items) {
    const k = keyOf(it as any);
    if (k && existing.has(k)) continue;
    existing.add(k);
    await db.query(`INSERT INTO checklist_item (tenant_id, checklist_id, source_type, requirement_id, control_id, measure_id, title, question, guidance, group_label, sort_order, added_by_rule_id)
      VALUES (current_tenant(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [checklistId, it.source_type, it.requirement_id ?? null, it.control_id ?? null, it.measure_id ?? null, it.title, it.question ?? null, it.guidance ?? null, it.group_label ?? null, ++sort * 10, ruleId ?? null]);
    n++;
  }
  return n;
}

/** Punkte aus Quellen aufbereiten (Titel, Kapitel) */
async function describeSources(db: Db, b: { requirement_ids?: string[]; control_ids?: string[]; measure_ids?: string[] }) {
  const out: any[] = [];
  if (b.requirement_ids?.length) {
    const rows = (await db.query(`SELECT q.id, q.code, t.title, split_part(q.code, '.', 1) AS chapter,
        (SELECT tt.title FROM requirement_text tt WHERE tt.requirement_id = q.parent_id ORDER BY (tt.language = 'de') DESC LIMIT 1) AS chapter_title
      FROM requirement q ${TEXT('q')} WHERE q.id = ANY($1) ORDER BY q.sort_order`, [b.requirement_ids])).rows;
    out.push(...rows.map((r) => ({ source_type: 'requirement', requirement_id: r.id, title: r.title ?? r.code, code: r.code, group_label: r.chapter_title ? `${r.chapter} ${r.chapter_title}` : null })));
  }
  if (b.control_ids?.length) {
    const rows = (await db.query(`SELECT id, ref_code, name FROM control WHERE id = ANY($1) ORDER BY ref_code`, [b.control_ids])).rows;
    out.push(...rows.map((c) => ({ source_type: 'control', control_id: c.id, title: c.name, group_label: 'Eigene Controls' })));
  }
  if (b.measure_ids?.length) {
    const rows = (await db.query(`SELECT id, ref_code, title FROM measure WHERE id = ANY($1) ORDER BY ref_code`, [b.measure_ids])).rows;
    out.push(...rows.map((m) => ({ source_type: 'measure', measure_id: m.id, title: `${m.ref_code} ${m.title}`, group_label: 'Massnahmen' })));
  }
  return out;
}

/** Punkte einer Checkliste mit Normnummer und Antwortstand (optional fuer ein Interview). */
async function checklistItems(db: Db, checklistId: string, interviewId?: string) {
  return (await db.query(`SELECT i.*, q.code AS requirement_code, c.ref_code AS control_ref,
      a.status AS answer_status, a.fulfillment_pct, a.maturity, a.not_applicable, q.priority
    FROM checklist_item i LEFT JOIN requirement q ON q.id = i.requirement_id LEFT JOIN control c ON c.id = i.control_id
    LEFT JOIN interview_answer a ON a.checklist_item_id = i.id AND a.interview_id = $2
    WHERE i.checklist_id = $1 ORDER BY i.sort_order, i.id`, [checklistId, interviewId ?? null])).rows;
}

const statusFromPct = (pct: number) => (pct >= 100 ? 'implemented' : pct > 0 ? 'partial' : 'planned');

export async function interviewRoutes(app: FastifyInstance) {
  // ---------------- Checklisten ----------------
  app.get('/api/checklists', { preHandler: requireAuth }, async (req) => tx(req, async (db) => (await db.query(`
    SELECT c.*, (SELECT count(*)::int FROM checklist_item i WHERE i.checklist_id = c.id) AS items, le.name AS legal_entity_name
      FROM checklist c LEFT JOIN legal_entity le ON le.id = c.legal_entity_id
     WHERE c.archived_at IS NULL AND c.is_template ORDER BY c.name`)).rows));

  app.post('/api/checklists', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { name: string; description?: string; legal_entity_id?: string | null };
    if (!b.name?.trim()) return reply.code(400).send({ error: 'Name fehlt' });
    return tx(req, async (db) => (await db.query(`INSERT INTO checklist (tenant_id, name, description, legal_entity_id) VALUES (current_tenant(),$1,$2,$3) RETURNING *`,
      [b.name.trim(), b.description ?? null, b.legal_entity_id || null])).rows[0]);
  });

  app.get('/api/checklists/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const checklist = (await db.query(`SELECT * FROM checklist WHERE id = $1`, [id])).rows[0];
      if (!checklist) return reply.code(404).send({ error: 'Nicht gefunden' });
      const interview = (await db.query(`SELECT id, ref_code, title FROM interview WHERE checklist_id = $1`, [id])).rows[0] ?? null;
      return { checklist, interview, items: await checklistItems(db, id), rules: (await db.query(`SELECT * FROM checklist_rule WHERE checklist_id = $1 ORDER BY created_at`, [id])).rows };
    });
  });

  // Quellen fuer den Editor: Katalog-Anforderungen nach Kapitel, eigene Controls, offene Massnahmen
  app.get('/api/checklist-sources', { preHandler: requireAuth }, async (req) => {
    const { fw } = req.query as { fw?: string };
    return tx(req, async (db) => ({
      requirements: fw ? (await db.query(`SELECT q.id, q.code, q.level, q.parent_id, t.title FROM requirement q ${TEXT('q')} WHERE q.framework_version_id = $1 ORDER BY q.sort_order`, [fw])).rows : [],
      controls: (await db.query(`SELECT c.id, c.ref_code, c.name FROM control c WHERE c.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM control_requirement cr WHERE cr.control_id = c.id) ORDER BY c.ref_code`)).rows,
      measures: (await db.query(`SELECT m.id, m.ref_code, m.title FROM measure m WHERE m.archived_at IS NULL AND m.status NOT IN ('done','cancelled') ORDER BY m.ref_code`)).rows,
      attributes: fw ? (await db.query(`SELECT a.dimension, array_agg(DISTINCT a.value ORDER BY a.value) AS values FROM requirement_attribute a JOIN requirement q ON q.id = a.requirement_id
        WHERE q.framework_version_id = $1 GROUP BY a.dimension ORDER BY a.dimension`, [fw])).rows : [],
    }));
  });

  // Punkte hinzufuegen: aus Quellen (requirement_ids, control_ids, measure_ids) oder eigener Pruefpunkt (custom)
  app.post('/api/checklists/:id/items', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as { requirement_ids?: string[]; control_ids?: string[]; measure_ids?: string[]; custom?: { title: string; question?: string; guidance?: string; group_label?: string } };
    return tx(req, async (db) => {
      const items = await describeSources(db, b);
      if (b.custom) {
        if (!b.custom.title?.trim()) return reply.code(400).send({ error: 'Titel fehlt' });
        items.push({ source_type: 'custom', title: b.custom.title.trim(), question: b.custom.question, guidance: b.custom.guidance, group_label: b.custom.group_label || 'Eigene Prüfpunkte' });
      }
      const added = await insertItems(db, id, items);
      await db.query(`UPDATE checklist SET build_mode = CASE WHEN build_mode = 'rule' THEN 'mixed' ELSE build_mode END WHERE id = $1`, [id]);
      return { added };
    });
  });

  app.post('/api/checklists/:id/reorder', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    const { ids } = req.body as { ids: string[] };
    return tx(req, async (db) => {
      for (const [i, itemId] of (ids ?? []).entries()) await db.query(`UPDATE checklist_item SET sort_order = $1 WHERE id = $2 AND checklist_id = $3`, [(i + 1) * 10, itemId, id]);
      return { ok: true };
    });
  });

  // Checkliste (z.B. eines Interviews) als Vorlage speichern, inkl. Filterregeln
  app.post('/api/checklists/:id/save-as-template', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { name } = req.body as { name: string };
    if (!name?.trim()) return reply.code(400).send({ error: 'Name fehlt' });
    return tx(req, async (db) => {
      const t = (await db.query(`INSERT INTO checklist (tenant_id, name, description, build_mode, is_template)
        SELECT current_tenant(), $2, description, build_mode, true FROM checklist WHERE id = $1 RETURNING *`, [id, name.trim()])).rows[0];
      if (!t) return reply.code(404).send({ error: 'Nicht gefunden' });
      const rules = (await db.query(`INSERT INTO checklist_rule (tenant_id, checklist_id, name, filter, last_applied_at, hit_count)
        SELECT current_tenant(), $2, name, filter, last_applied_at, hit_count FROM checklist_rule WHERE checklist_id = $1 ORDER BY created_at RETURNING id`, [id, t.id])).rows;
      const old = (await db.query(`SELECT id FROM checklist_rule WHERE checklist_id = $1 ORDER BY created_at`, [id])).rows;
      const map = new Map(old.map((o, i) => [o.id as string, rules[i]?.id as string]));
      const items = (await db.query(`SELECT * FROM checklist_item WHERE checklist_id = $1 ORDER BY sort_order`, [id])).rows;
      for (const i of items) {
        await db.query(`INSERT INTO checklist_item (tenant_id, checklist_id, source_type, requirement_id, control_id, measure_id, title, question, guidance, group_label, sort_order, added_by_rule_id)
          VALUES (current_tenant(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [t.id, i.source_type, i.requirement_id, i.control_id, i.measure_id, i.title, i.question, i.guidance, i.group_label, i.sort_order,
          i.added_by_rule_id ? map.get(i.added_by_rule_id) ?? null : null]);
      }
      return t;
    });
  });

  // Filterregel: Vorschau ohne Speichern
  app.post('/api/checklist-filter/preview', { preHandler: requireAuth }, async (req) => {
    const { filter, checklist_id } = req.body as { filter: ChecklistFilter; checklist_id?: string };
    return tx(req, async (db) => {
      const hits = await filterCandidates(db, filter ?? {});
      const existing = checklist_id ? new Set((await db.query(`SELECT requirement_id, control_id, measure_id FROM checklist_item WHERE checklist_id = $1`, [checklist_id])).rows.map(keyOf)) : new Set();
      return { count: hits.length, new: hits.filter((h) => !existing.has(keyOf(h))).length, hits: hits.slice(0, 200) };
    });
  });

  // Filterregel anwenden: feste Liste erzeugen bzw. neue Treffer ergaenzen; optional nicht mehr passende Regel-Punkte entfernen
  app.post('/api/checklists/:id/apply-rule', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    const b = req.body as { filter: ChecklistFilter; name?: string; rule_id?: string | null; remove_obsolete?: boolean };
    return tx(req, async (db) => {
      const hits = await filterCandidates(db, b.filter ?? {});
      const rule = b.rule_id
        ? (await db.query(`UPDATE checklist_rule SET filter = $2, name = coalesce($3, name), last_applied_at = now(), hit_count = $4 WHERE id = $1 RETURNING *`, [b.rule_id, JSON.stringify(b.filter), b.name ?? null, hits.length])).rows[0]
        : (await db.query(`INSERT INTO checklist_rule (tenant_id, checklist_id, name, filter, last_applied_at, hit_count) VALUES (current_tenant(),$1,$2,$3,now(),$4) RETURNING *`,
          [id, b.name ?? null, JSON.stringify(b.filter), hits.length])).rows[0];
      const added = await insertItems(db, id, hits, rule.id);
      let removed = 0;
      const hitKeys = new Set(hits.map(keyOf));
      const obsolete = (await db.query(`SELECT i.id, i.requirement_id, i.control_id, i.measure_id, i.title FROM checklist_item i WHERE i.checklist_id = $1 AND i.added_by_rule_id = $2`, [id, rule.id])).rows
        .filter((i) => !hitKeys.has(keyOf(i)));
      if (b.remove_obsolete) for (const o of obsolete) { await db.query(`DELETE FROM checklist_item WHERE id = $1`, [o.id]); removed++; }
      const items = (await db.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE added_by_rule_id IS NULL)::int AS manual FROM checklist_item WHERE checklist_id = $1`, [id])).rows[0];
      await db.query(`UPDATE checklist SET build_mode = $2 WHERE id = $1`, [id, items.manual > 0 ? 'mixed' : 'rule']);
      return { rule, hits: hits.length, added, removed, obsolete: b.remove_obsolete ? [] : obsolete.map((o) => o.title) };
    });
  });

  // ---------------- Interviews ----------------
  app.get('/api/interviews', { preHandler: requireAuth }, async (req) => {
    const { le, scale } = req.query as { le?: string; scale?: string };
    return tx(req, async (db) => (await db.query(`
      SELECT iv.*, le.name AS legal_entity_name, a.name AS asset_name, u.display_name AS interviewer_name,
             (SELECT count(*)::int FROM checklist_item i WHERE i.checklist_id = iv.checklist_id) AS items,
             (SELECT count(*)::int FROM interview_answer x WHERE x.interview_id = iv.id AND x.status <> 'open') AS answered,
             (SELECT round(avg(x.fulfillment_pct))::int FROM interview_answer x WHERE x.interview_id = iv.id AND x.fulfillment_pct IS NOT NULL) AS avg_fulfillment,
             (SELECT round(avg(x.maturity), 2)::float FROM interview_answer x WHERE x.interview_id = iv.id AND x.maturity IS NOT NULL) AS avg_maturity
        FROM interview iv JOIN legal_entity le ON le.id = iv.legal_entity_id LEFT JOIN asset a ON a.id = iv.asset_id LEFT JOIN app_user u ON u.id = iv.interviewer_id
       WHERE iv.archived_at IS NULL AND ($1::uuid IS NULL OR iv.legal_entity_id = $1) AND iv.scale = coalesce($2, 'fulfillment')
       ORDER BY iv.interview_date DESC NULLS LAST, iv.ref_code DESC`, [le || null, scale === 'maturity' ? 'maturity' : null])).rows);
  });

  // Interview planen: Kopie der Vorlage als feste Liste
  app.post('/api/interviews', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { title: string; template_checklist_id?: string | null; legal_entity_id: string; asset_id?: string | null; org_unit_id?: string | null;
      interview_date?: string | null; interviewer_id?: string | null; participant_person_ids?: string[]; hazard_catalog_ids?: string[]; notes?: string;
      scale?: 'fulfillment' | 'maturity' | null; framework_version_id?: string | null; maturity_target?: number | null; area?: string | null; area_asset_ids?: string[] };
    if (b.maturity_target != null && !(b.maturity_target >= 0 && b.maturity_target <= 4)) return reply.code(400).send({ error: 'Soll-Wert zwischen 0 und 4' });
    if (!b.title?.trim() || !b.legal_entity_id) return reply.code(400).send({ error: 'Titel und Gesellschaft sind nötig' });
    return tx(req, async (db) => {
      const tplScale = b.template_checklist_id ? (await db.query(`SELECT scale FROM checklist WHERE id = $1`, [b.template_checklist_id])).rows[0]?.scale : null;
      const scale = b.scale === 'maturity' || b.scale === 'fulfillment' ? b.scale : tplScale ?? 'fulfillment';
      const cl = (await db.query(`INSERT INTO checklist (tenant_id, legal_entity_id, name, is_template, build_mode, scale)
        SELECT current_tenant(), $1, $2, false, coalesce((SELECT build_mode FROM checklist WHERE id = $3), 'manual'), $4 RETURNING id`, [b.legal_entity_id, b.title.trim(), b.template_checklist_id || null, scale])).rows[0];
      if (b.template_checklist_id) {
        await db.query(`INSERT INTO checklist_item (tenant_id, checklist_id, source_type, requirement_id, control_id, measure_id, title, question, guidance, group_label, sort_order)
          SELECT current_tenant(), $1, source_type, requirement_id, control_id, measure_id, title, question, guidance, group_label, sort_order FROM checklist_item WHERE checklist_id = $2`, [cl.id, b.template_checklist_id]);
      } else if (b.framework_version_id) {
        // alle Anforderungen eines Katalogs (z.B. die 108 Aktivitaeten des IKT-Minimalstandards)
        await db.query(`INSERT INTO checklist_item (tenant_id, checklist_id, source_type, requirement_id, title, group_label, sort_order)
          SELECT current_tenant(), $1, 'requirement', q.id, coalesce(t.title, q.code), p.code, row_number() OVER (ORDER BY q.sort_order, q.code)
            FROM requirement q ${TEXT('q')} LEFT JOIN requirement p ON p.id = q.parent_id
           WHERE q.framework_version_id = $2 AND q.level = 'control'`, [cl.id, b.framework_version_id]);
      }
      const catalogs = b.hazard_catalog_ids?.length ? b.hazard_catalog_ids : (await db.query(`SELECT id FROM hazard_catalog WHERE is_default`)).rows.map((r) => r.id);
      return (await db.query(`INSERT INTO interview (tenant_id, ref_code, title, checklist_id, template_checklist_id, legal_entity_id, asset_id, org_unit_id, interview_date,
          interviewer_id, participant_person_ids, hazard_catalog_ids, notes, scale, maturity_target, area, area_asset_ids)
        VALUES (current_tenant(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,coalesce($14, 2.6),$15,$16) RETURNING *`,
        [await nextRef(db, req.session!.tenantId, 'INT'), b.title.trim(), cl.id, b.template_checklist_id || null, b.legal_entity_id, b.asset_id || null, b.org_unit_id || null,
          b.interview_date || null, b.interviewer_id || req.session!.userId, b.participant_person_ids ?? [], catalogs, b.notes ?? null, scale, b.maturity_target ?? null, b.area?.trim() || null, b.area_asset_ids ?? []])).rows[0];
    });
  });

  app.get('/api/interviews/:id/full', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const interview = (await db.query(`SELECT iv.*, le.name AS legal_entity_name, a.name AS asset_name, a.ref_code AS asset_ref FROM interview iv
        JOIN legal_entity le ON le.id = iv.legal_entity_id LEFT JOIN asset a ON a.id = iv.asset_id WHERE iv.id = $1`, [id])).rows[0];
      if (!interview) return reply.code(404).send({ error: 'Nicht gefunden' });
      const participants = (await db.query(`SELECT id, name, function FROM person WHERE id = ANY($1)`, [interview.participant_person_ids])).rows;
      return { interview, participants, items: await checklistItems(db, interview.checklist_id, id) };
    });
  });

  // Ein Punkt in der Interview-Maske
  app.get('/api/interviews/:id/items/:itemId', { preHandler: requireAuth }, async (req, reply) => {
    const { id, itemId } = req.params as { id: string; itemId: string };
    return tx(req, async (db) => {
      const iv = (await db.query(`SELECT * FROM interview WHERE id = $1`, [id])).rows[0];
      const item = (await db.query(`SELECT * FROM checklist_item WHERE id = $1 AND checklist_id = $2`, [itemId, iv?.checklist_id])).rows[0];
      if (!iv || !item) return reply.code(404).send({ error: 'Nicht gefunden' });
      const requirement = item.requirement_id ? (await db.query(`SELECT q.id, q.code, q.priority, t.title, t.text, t.summary, t.description, t.purpose, t.guidance, t.other_information,
          coalesce((SELECT json_object_agg(x.dimension, x.vals) FROM (SELECT dimension, json_agg(value ORDER BY value) AS vals FROM requirement_attribute WHERE requirement_id = q.id GROUP BY dimension) x), '{}') AS attributes
        FROM requirement q ${TEXT('q')} WHERE q.id = $1`, [item.requirement_id])).rows[0] : null;
      const answer = (await db.query(`SELECT * FROM interview_answer WHERE interview_id = $1 AND checklist_item_id = $2`, [id, itemId])).rows[0] ?? null;
      // Control: am Punkt, sonst das Control der Anforderung (falls schon vorhanden)
      const controlId = answer?.control_id ?? item.control_id ?? (item.requirement_id ? (await db.query(`SELECT c.id FROM control c WHERE c.archived_at IS NULL AND (c.source_requirement_id = $1
          OR EXISTS (SELECT 1 FROM control_requirement cr WHERE cr.control_id = c.id AND cr.requirement_id = $1)) ORDER BY c.source_requirement_id IS NULL LIMIT 1`, [item.requirement_id])).rows[0]?.id : null);
      const control = controlId ? (await db.query(`SELECT id, ref_code, name, description FROM control WHERE id = $1`, [controlId])).rows[0] : null;
      const criteria = controlId ? (await db.query(`SELECT text, threshold FROM acceptance_criterion WHERE control_id = $1`, [controlId])).rows : [];
      const roles = controlId ? (await db.query(`SELECT o.code, o.name, x.letter FROM control_raci x JOIN org_role o ON o.id = x.org_role_id WHERE x.control_id = $1 ORDER BY x.letter, o.name`, [controlId])).rows
        : item.requirement_id ? (await db.query(`SELECT d.org_role_code AS code, o.name, d.raci_type AS letter FROM requirement_role_default d LEFT JOIN org_role o ON o.code = d.org_role_code WHERE d.requirement_id = $1`, [item.requirement_id])).rows : [];
      const entityStatus = controlId ? (await db.query(`SELECT fulfillment_pct, assessed_at FROM control_entity_status WHERE control_id = $1 AND legal_entity_id = $2`, [controlId, iv.legal_entity_id])).rows[0] ?? null : null;
      const measures = answer ? (await db.query(`SELECT m.id, m.ref_code, m.title, m.description, m.responsible_person_id, m.due_date, m.priority, m.status
        FROM interview_answer_measure am JOIN measure m ON m.id = am.measure_id WHERE am.answer_id = $1 ORDER BY am.sort_order`, [answer.id])).rows : [];
      const riskIds = answer ? (await db.query(`SELECT risk_id FROM interview_answer_risk WHERE answer_id = $1`, [answer.id])).rows.map((r) => r.risk_id) : [];
      const hazards = answer ? (await db.query(`SELECT h.id, h.hazard_id, h.free_text, h.origin, z.code, z.name FROM interview_answer_hazard h LEFT JOIN hazard z ON z.id = h.hazard_id
        WHERE h.answer_id = $1 ORDER BY z.code NULLS LAST, h.free_text`, [answer.id])).rows : [];
      // Gefaehrdungs-Vorschlaege aus dem Mapping (Anforderung oder Control), nur aus den gewaehlten Katalogen
      const suggested = (await db.query(`SELECT DISTINCT z.id, z.code, z.name, ch.origin, ch.confirmed_at IS NOT NULL AS confirmed
        FROM control_hazard ch JOIN hazard z ON z.id = ch.hazard_id
       WHERE (ch.requirement_id = $1 OR ch.control_id = $2) AND (cardinality($3::uuid[]) = 0 OR z.hazard_catalog_id = ANY($3))
       ORDER BY z.code`, [item.requirement_id, controlId, iv.hazard_catalog_ids])).rows
        .filter((s) => !hazards.some((h: any) => h.hazard_id === s.id));
      return { item, requirement, control, criteria, roles, entityStatus, answer, measures, riskIds, hazards, suggested };
    });
  });

  // Antwort speichern: Uebernahme ohne Freigabe (Erfuellungsgrad je Gesellschaft, Massnahmen, Risiken, Gefaehrdungen)
  app.put('/api/interviews/:id/items/:itemId', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, itemId } = req.params as { id: string; itemId: string };
    const b = req.body as {
      finding_text?: string | null; fulfillment_pct?: number | null; maturity?: number | null; not_applicable?: boolean; status?: string;
      measures?: { id?: string | null; description: string; responsible_person_id?: string | null; due_date?: string | null; priority?: string | number | null }[];
      risk_ids?: string[]; hazards?: { hazard_id?: string | null; free_text?: string | null; origin?: string }[];
    };
    if (b.fulfillment_pct != null && (b.fulfillment_pct < 0 || b.fulfillment_pct > 100 || b.fulfillment_pct % 10 !== 0)) return reply.code(400).send({ error: 'Erfüllungsgrad in 10-%-Schritten von 0 bis 100' });
    if (b.maturity != null && (!Number.isInteger(b.maturity) || b.maturity < 0 || b.maturity > 4)) return reply.code(400).send({ error: 'Reifegrad 0 bis 4 oder n/a' });
    if (b.not_applicable && b.maturity != null) return reply.code(400).send({ error: 'Entweder Reifegrad oder n/a' });
    if (b.not_applicable && !b.finding_text?.trim()) return reply.code(400).send({ error: 'n/a braucht eine Begründung im Befund' });
    return tx(req, async (db) => saveAnswer(req, db, id, itemId, b));
  });

  await maturityRoutes(app, saveAnswer);
}

export async function saveAnswer(req: FastifyRequest, db: Db, interviewId: string, itemId: string, b: any) {
  const T = req.session!.tenantId;
  const iv = (await db.query(`SELECT * FROM interview WHERE id = $1`, [interviewId])).rows[0];
  const item = (await db.query(`SELECT i.*, q.code FROM checklist_item i LEFT JOIN requirement q ON q.id = i.requirement_id WHERE i.id = $1 AND i.checklist_id = $2`, [itemId, iv?.checklist_id])).rows[0];
  if (!iv || !item) throw Object.assign(new Error('Nicht gefunden'), { statusCode: 404 });
  const measures = (b.measures ?? []).filter((m: any) => m.id || m.description?.trim());
  const riskIds: string[] = b.risk_ids ?? [];
  // Reifegrad-Bewertung (Tier 0-4, n/a): fuer SoA und Erfuellungsmatrix als Tier x 25 % uebernehmen
  const maturityScale = iv.scale === 'maturity';
  const na = maturityScale && !!b.not_applicable;
  const maturity: number | null = maturityScale && !na ? b.maturity ?? null : null;
  const answerPct: number | null = maturityScale ? null : b.fulfillment_pct ?? null;
  const pct: number | null = maturityScale ? (maturity == null ? null : maturityToPct(maturity)) : answerPct;

  // Control aufloesen; ein Katalogpunkt wird bei Bedarf 1:1 als Control angelegt
  let controlId: string | null = item.control_id;
  if (!controlId && item.requirement_id && (pct != null || riskIds.length || measures.length)) controlId = (await controlForRequirement(db, T, item.requirement_id)).id;

  const status = b.status ?? (pct != null || na || (!maturityScale && b.finding_text?.trim()) ? 'done' : 'open');
  const answer = (await db.query(`INSERT INTO interview_answer (tenant_id, interview_id, checklist_item_id, control_id, finding_text, improvement_text, fulfillment_pct, maturity, not_applicable, status)
    VALUES (current_tenant(),$1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT (interview_id, checklist_item_id) DO UPDATE SET control_id = coalesce(EXCLUDED.control_id, interview_answer.control_id), finding_text = EXCLUDED.finding_text,
      improvement_text = EXCLUDED.improvement_text, fulfillment_pct = EXCLUDED.fulfillment_pct, maturity = EXCLUDED.maturity, not_applicable = EXCLUDED.not_applicable,
      status = EXCLUDED.status RETURNING *`,
    [interviewId, itemId, controlId, b.finding_text ?? null, measures[0]?.description ?? null, answerPct, maturity, na, status])).rows[0];
  controlId = answer.control_id;

  // Erfuellungsgrad je Gesellschaft (F-I2) und, falls das Interview ein Schutzobjekt betrifft, an dessen Umsetzung
  if (controlId && pct != null) {
    await db.query(`INSERT INTO control_entity_status (tenant_id, control_id, legal_entity_id, fulfillment_pct, source_interview_id, assessed_at) VALUES (current_tenant(),$1,$2,$3,$4,now())
      ON CONFLICT (control_id, legal_entity_id) DO UPDATE SET fulfillment_pct = EXCLUDED.fulfillment_pct, source_interview_id = EXCLUDED.source_interview_id, assessed_at = now()`,
      [controlId, iv.legal_entity_id, pct, interviewId]);
    if (iv.asset_id) {
      await db.query(`INSERT INTO control_implementation (tenant_id, control_id, asset_id, status, fulfillment_pct, origin, last_assessed_at) VALUES (current_tenant(),$1,$2,$3,$4,'interview',current_date)
        ON CONFLICT (control_id, asset_id) DO UPDATE SET status = CASE WHEN control_implementation.status = 'not_applicable' THEN 'not_applicable' ELSE EXCLUDED.status END,
          fulfillment_pct = EXCLUDED.fulfillment_pct, last_assessed_at = current_date`, [controlId, iv.asset_id, statusFromPct(pct), pct]);
    }
  }

  // Massnahmen (F-I3): mindestens eine ueber das Feld rechts, weitere ueber «+ Massnahme»
  const keep: string[] = [];
  const label = item.code ? `${item.code} ${item.title}` : item.title;
  for (const [i, m] of measures.entries()) {
    const prio = typeof m.priority === 'string' ? PRIORITY[m.priority] ?? (Number(m.priority) || null) : m.priority ?? null;
    const firstLine = String(m.description ?? '').split('\n')[0].trim();
    const title = `${label}: ${firstLine}`.slice(0, 160);
    let mid = m.id as string | undefined;
    if (mid) {
      await db.query(`UPDATE measure SET title = $2, description = $3, responsible_person_id = $4, due_date = $5, priority = $6, archived_at = NULL WHERE id = $1`,
        [mid, title, m.description, m.responsible_person_id || null, m.due_date || null, prio]);
    } else {
      mid = (await db.query(`INSERT INTO measure (tenant_id, legal_entity_id, ref_code, title, description, type, responsible_person_id, due_date, priority, status, custom_fields, source)
        VALUES (current_tenant(),$1,$2,$3,$4,'improvement',$5,$6,$7,'open',$8,'interview') RETURNING id`,
        [iv.legal_entity_id, await nextRef(db, T, 'MSN'), title, m.description, m.responsible_person_id || null, m.due_date || null, prio,
          JSON.stringify({ source: 'interview', interview_ref: iv.ref_code })])).rows[0].id;
    }
    await db.query(`INSERT INTO interview_answer_measure (tenant_id, answer_id, measure_id, sort_order) VALUES (current_tenant(),$1,$2,$3)
      ON CONFLICT (answer_id, measure_id) DO UPDATE SET sort_order = EXCLUDED.sort_order`, [answer.id, mid, i]);
    if (controlId) await db.query(`INSERT INTO control_measure (tenant_id, control_id, measure_id) VALUES (current_tenant(),$1,$2) ON CONFLICT DO NOTHING`, [controlId, mid]);
    for (const r of riskIds) await db.query(`INSERT INTO risk_measure (tenant_id, risk_id, measure_id) VALUES (current_tenant(),$1,$2) ON CONFLICT DO NOTHING`, [r, mid]);
    keep.push(mid!);
  }
  // entfernte Massnahmen aus dem Interview loesen und archivieren
  const dropped = (await db.query(`DELETE FROM interview_answer_measure WHERE answer_id = $1 AND NOT (measure_id = ANY($2)) RETURNING measure_id`, [answer.id, keep])).rows;
  for (const d of dropped) await db.query(`UPDATE measure SET archived_at = now(), status = 'cancelled' WHERE id = $1 AND custom_fields->>'source' = 'interview'`, [d.measure_id]);

  // Risiken: Verknuepfung am Punkt und als Control-Wirkung im Risikoregister
  await db.query(`DELETE FROM interview_answer_risk WHERE answer_id = $1 AND NOT (risk_id = ANY($2))`, [answer.id, riskIds]);
  for (const r of riskIds) {
    await db.query(`INSERT INTO interview_answer_risk (tenant_id, answer_id, risk_id) VALUES (current_tenant(),$1,$2) ON CONFLICT DO NOTHING`, [answer.id, r]);
    if (controlId) await db.query(`INSERT INTO risk_control (tenant_id, risk_id, control_id, effect, expected_reduction) VALUES (current_tenant(),$1,$2,'both',1) ON CONFLICT DO NOTHING`, [r, controlId]);
  }

  // Gefaehrdungen: aus Katalogen oder frei erfasst (bleiben ausserhalb der Kataloge, F-I4)
  if (b.hazards) {
    await db.query(`DELETE FROM interview_answer_hazard WHERE answer_id = $1`, [answer.id]);
    for (const h of b.hazards as any[]) {
      if (!h.hazard_id && !h.free_text?.trim()) continue;
      await db.query(`INSERT INTO interview_answer_hazard (tenant_id, answer_id, hazard_id, free_text, origin) VALUES (current_tenant(),$1,$2,$3,$4)`,
        [answer.id, h.hazard_id || null, h.hazard_id ? null : h.free_text.trim(), h.origin === 'suggested' ? 'suggested' : 'manual']);
    }
  }

  await db.query(`UPDATE interview SET current_item_id = $2, status = CASE WHEN status = 'planned' THEN 'in_progress' ELSE status END WHERE id = $1`, [interviewId, itemId]);
  return { answer, measures: keep.length, controlId };
}
