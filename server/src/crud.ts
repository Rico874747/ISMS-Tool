import type { FastifyInstance } from 'fastify';
import { nextRef, type Db } from './db.js';
import { applyRules } from './routes/controls-catalog.js';
import { requireAuth, requireWrite, tx } from './auth.js';

/**
 * Generische Stammdaten- und Objekt-Endpunkte.
 * Jede Entitaet deklariert ihre beschreibbaren Spalten; tenant_id setzt immer der Server.
 */
interface EntityDef {
  table: string;
  columns: string[];
  orderBy: string;
  refPrefix?: string; // 'group' = Praefix der Schutzobjekt-Gruppe
  softDelete?: boolean;      // archived_at statt physisch loeschen
  legalEntityScoped?: boolean; // Filter ?le=<id> fuer Gesellschaften
  jsonColumns?: string[];
  /** nach Anlegen/Aendern in derselben Transaktion (z.B. Anwendbarkeitsregeln anwenden) */
  afterWrite?: (db: Db, row: Record<string, any>) => Promise<unknown>;
  /** Schreibschutz: liefert eine Fehlermeldung, wenn der Datensatz nicht geaendert werden darf */
  guard?: (db: Db, id: string | null, data: Record<string, unknown>) => Promise<string | null>;
}

export const GROUP_PREFIX: Record<string, string> = { process: 'PRZ', information: 'INF', application: 'APP', system: 'SYS', infrastructure: 'INFRA' };

/** Gefaehrdungen schreibgeschuetzter Kataloge (BSI G 0) bleiben im Original (F-I4) */
async function hazardGuard(db: Db, id: string | null, data: Record<string, unknown>) {
  const cat = id ? (await db.query('SELECT c.read_only FROM hazard h JOIN hazard_catalog c ON c.id = h.hazard_catalog_id WHERE h.id = $1', [id])).rows[0] : null;
  if (cat?.read_only) return 'Gefährdungen aus schreibgeschützten Katalogen können nicht geändert werden';
  if (data.hazard_catalog_id && (await db.query('SELECT read_only FROM hazard_catalog WHERE id = $1', [data.hazard_catalog_id])).rows[0]?.read_only) return 'Dieser Gefährdungskatalog ist schreibgeschützt';
  return null;
}

export const entities: Record<string, EntityDef> = {
  legal_entity: { table: 'legal_entity', columns: ['name', 'parent_id', 'country', 'ownership_pct', 'is_group_holding', 'consolidation', 'group_importance', 'employee_class'], orderBy: 'name', softDelete: true },
  org_unit: { table: 'org_unit', columns: ['legal_entity_id', 'parent_id', 'name', 'type', 'manager_id'], orderBy: 'name', softDelete: true, legalEntityScoped: true },
  org_role: { table: 'org_role', columns: ['code', 'name', 'description'], orderBy: 'code' },
  org_role_assignment: { table: 'org_role_assignment', columns: ['org_role_id', 'user_id', 'legal_entity_id', 'deputy_user_id', 'valid_from', 'valid_to'], orderBy: 'id' },
  app_user: { table: 'app_user', columns: ['email', 'display_name', 'language', 'active', 'org_unit_id'], orderBy: 'display_name', softDelete: true },
  scale: { table: 'scale', columns: ['name', 'type'], orderBy: 'type, name' },
  scale_level: { table: 'scale_level', columns: ['scale_id', 'value', 'label', 'description', 'color'], orderBy: 'scale_id, value' },
  risk_model: { table: 'risk_model', columns: ['name', 'version', 'likelihood_scale_id', 'impact_scale_id', 'matrix', 'impact_aggregation', 'appetite_score', 'acceptance_authority', 'valid_from', 'status'], orderBy: 'name', jsonColumns: ['matrix', 'acceptance_authority'] },
  impact_category: { table: 'impact_category', columns: ['risk_model_id', 'code', 'name', 'weight', 'sort_order'], orderBy: 'sort_order, name' },
  classification_scheme: { table: 'classification_scheme', columns: ['name', 'version', 'status'], orderBy: 'name' },
  classification_dimension: { table: 'classification_dimension', columns: ['scheme_id', 'code', 'name', 'scale_id', 'inherits_via_dependency', 'sort_order'], orderBy: 'sort_order, name' },
  asset_group: { table: 'asset_group', columns: ['name', 'sort_order', 'icon'], orderBy: 'sort_order' },
  asset_class: { table: 'asset_class', columns: ['asset_group_id', 'parent_id', 'name'], orderBy: 'name' },
  bcm_level: { table: 'bcm_level', columns: ['kind', 'label', 'value', 'description', 'sort_order'], orderBy: 'kind, value' },
  bcm_applicability: { table: 'bcm_applicability', columns: ['asset_group_id', 'parameter', 'role'], orderBy: 'parameter' },
  asset_field_definition: { table: 'asset_field_definition', columns: ['asset_group_id', 'asset_class_id', 'key', 'label', 'data_type', 'options', 'required', 'default_value', 'section', 'sort_order'], orderBy: 'sort_order, label', jsonColumns: ['options', 'default_value'] },
  asset_relation_type: { table: 'asset_relation_type', columns: ['source_group_id', 'target_group_id', 'name', 'reverse_name', 'propagates_protection_need', 'propagates_controls'], orderBy: 'name' },
  asset: { table: 'asset', columns: ['legal_entity_id', 'name', 'description', 'asset_group_id', 'asset_class_id', 'owner_id', 'custodian_id', 'lifecycle_status', 'external_ref', 'next_review_at', 'custom_fields'], orderBy: 'ref_code', softDelete: true, legalEntityScoped: true, jsonColumns: ['custom_fields'], refPrefix: 'group', afterWrite: (db, row) => applyRules(db, { assetIds: [row.id] }) },
  asset_relation: { table: 'asset_relation', columns: ['source_asset_id', 'target_asset_id', 'relation_type_id', 'redundancy', 'notes'], orderBy: 'id' },
  hazard: { table: 'hazard', columns: ['code', 'name', 'category', 'description', 'source', 'hazard_catalog_id'], orderBy: 'code, name', guard: hazardGuard },
  hazard_catalog: { table: 'hazard_catalog', columns: ['code', 'name', 'publisher', 'version', 'is_default', 'read_only'], orderBy: 'is_default DESC, name',
    guard: async (db, id) => (id && (await db.query('SELECT is_default FROM hazard_catalog WHERE id = $1', [id])).rows[0]?.is_default ? 'Der Standardkatalog BSI G 0 ist schreibgeschützt' : null) },
  person: { table: 'person', columns: ['name', 'email', 'function', 'org_unit_id', 'legal_entity_id', 'is_task_owner'], orderBy: 'name', softDelete: true },
  engagement: { table: 'engagement', columns: ['title', 'start_date', 'end_date', 'client_contact_person_id', 'status', 'notes'], orderBy: 'created_at' },
  checklist: { table: 'checklist', columns: ['name', 'description', 'legal_entity_id', 'scale'], orderBy: 'name', softDelete: true },
  checklist_item: { table: 'checklist_item', columns: ['title', 'question', 'guidance', 'group_label', 'sort_order'], orderBy: 'sort_order' },
  interview: { table: 'interview', columns: ['title', 'legal_entity_id', 'asset_id', 'org_unit_id', 'interview_date', 'interviewer_id', 'participant_person_ids', 'hazard_catalog_ids', 'status', 'reviewed_at', 'notes', 'current_item_id', 'scale', 'maturity_target', 'maturity_targets', 'area', 'area_asset_ids'], jsonColumns: ['maturity_targets'], orderBy: 'ref_code', softDelete: true, legalEntityScoped: true },
  scenario_template: { table: 'scenario_template', columns: ['name', 'description'], orderBy: 'name' },
  framework: { table: 'framework', columns: ['code', 'name', 'publisher', 'type', 'jurisdiction'], orderBy: 'name' },
  framework_version: { table: 'framework_version', columns: ['framework_id', 'version', 'valid_from', 'status', 'source'], orderBy: 'version' },
  control: { table: 'control', columns: ['legal_entity_id', 'name', 'description', 'control_type', 'nature', 'owner_id', 'implementation_status', 'test_frequency', 'automation'], orderBy: 'ref_code', softDelete: true, refPrefix: 'CTL' },
  acceptance_criterion: { table: 'acceptance_criterion', columns: ['control_id', 'asset_class_id', 'min_protection_level', 'text', 'measurable', 'threshold', 'verification_method'], orderBy: 'id' },
  control_implementation: { table: 'control_implementation', columns: ['control_id', 'asset_id', 'implementation_description', 'responsible_id', 'status', 'fulfillment_pct', 'last_assessed_at', 'next_assessment_at'], orderBy: 'id' },
  control_applicability_rule: { table: 'control_applicability_rule', columns: ['control_id', 'asset_group_id', 'asset_class_id', 'min_protection_level', 'mode', 'active', 'notes'], orderBy: 'created_at',
    afterWrite: (db, row) => applyRules(db, { ruleIds: [row.id] }) },
  risk_view: { table: 'risk_view', columns: ['name', 'kind', 'description', 'legal_entity_id', 'asset_id', 'risk_model_id', 'owner_id'], orderBy: 'is_default DESC, name', softDelete: true,
    guard: async (db, id, data) => {
      if (!id) return null;
      const v = (await db.query(`SELECT is_default, (SELECT count(*) FROM risk r WHERE r.risk_view_id = $1 AND r.archived_at IS NULL)::int AS risks FROM risk_view WHERE id = $1`, [id])).rows[0];
      if (!Object.keys(data).length && v?.is_default) return 'Die Standard-Risikoanalyse kann nicht gelöscht werden. Bitte zuerst eine andere als Standard festlegen.';
      if (!Object.keys(data).length && v?.risks) return `Die Risikoanalyse enthält noch ${v.risks} Risiken`;
      return null;
    },
    // neues Modell gilt sofort fuer laufende Perioden ohne Bewertungen, sonst ab der naechsten Periode
    afterWrite: (db, row) => db.query(`UPDATE risk_analysis an SET risk_model_id = $2 WHERE an.risk_view_id = $1 AND an.status = 'in_progress' AND NOT coalesce(an.frozen, false)
      AND NOT EXISTS (SELECT 1 FROM risk_assessment a WHERE a.risk_analysis_id = an.id)`, [row.id, row.risk_model_id]) },
  risk: { table: 'risk', columns: ['legal_entity_id', 'risk_view_id', 'title', 'scenario_template_id', 'scenario_text', 'risk_owner_id', 'status', 'treatment_option', 'next_review_at'], orderBy: 'ref_code', softDelete: true, legalEntityScoped: true, refPrefix: 'RSK',
    guard: async (db, id, data) => {
      if (!id || !data.risk_view_id) return null;
      const r = (await db.query(`SELECT r.risk_view_id, EXISTS (SELECT 1 FROM risk_assessment a WHERE a.risk_id = r.id) AS assessed FROM risk r WHERE r.id = $1`, [id])).rows[0];
      return r && r.risk_view_id !== data.risk_view_id && r.assessed ? 'Ein bewertetes Risiko kann nicht in eine andere Risikoanalyse verschoben werden' : null;
    } },
  risk_analysis: { table: 'risk_analysis', columns: ['legal_entity_id', 'risk_view_id', 'name', 'period_start', 'period_end', 'risk_model_id', 'status'], orderBy: 'period_start DESC NULLS LAST, name', legalEntityScoped: true },
  measure: { table: 'measure', columns: ['legal_entity_id', 'source', 'title', 'description', 'type', 'responsible_id', 'responsible_person_id', 'due_date', 'priority', 'status', 'progress_pct', 'completed_at', 'effectiveness_check_due', 'effectiveness_result'], orderBy: 'ref_code', softDelete: true, legalEntityScoped: true, refPrefix: 'MSN' },
};

/** Verknuepfungstabellen mit zusammengesetztem Schluessel */
export const links: Record<string, { keys: [string, string]; columns: string[] }> = {
  risk_asset: { keys: ['risk_id', 'asset_id'], columns: ['rationale'] },
  risk_hazard: { keys: ['risk_id', 'hazard_id'], columns: ['relevance', 'rationale', 'origin'] },
  risk_control: { keys: ['risk_id', 'control_id'], columns: ['effect', 'expected_reduction', 'origin'] },
  risk_measure: { keys: ['risk_id', 'measure_id'], columns: [] },
  control_measure: { keys: ['control_id', 'measure_id'], columns: [] },
  control_requirement: { keys: ['control_id', 'requirement_id'], columns: ['coverage', 'notes'] },
  scope_asset: { keys: ['scope_id', 'asset_id'], columns: [] },
};

function clean(def: EntityDef, body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const c of def.columns) {
    if (!(c in body)) continue;
    let v = body[c];
    if (v === '') v = null;
    if (def.jsonColumns?.includes(c) && v !== null && typeof v !== 'string') v = JSON.stringify(v);
    out[c] = v;
  }
  return out;
}

export async function crudRoutes(app: FastifyInstance) {
  app.get('/api/e/:entity', { preHandler: requireAuth }, async (req, reply) => {
    const def = entities[(req.params as { entity: string }).entity];
    if (!def) return reply.code(404).send({ error: 'Unbekannter Objekttyp' });
    const q = req.query as Record<string, string>;
    const where: string[] = [];
    const params: unknown[] = [];
    if (def.softDelete && q.archived !== 'true') where.push('archived_at IS NULL');
    if (def.legalEntityScoped && q.le) { params.push(q.le); where.push(`legal_entity_id = $${params.length}`); }
    for (const c of [...def.columns, 'id']) {
      if (q[c] !== undefined && c !== 'legal_entity_id') { params.push(q[c]); where.push(`${c} = $${params.length}`); }
    }
    const sql = `SELECT * FROM ${def.table} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${def.orderBy}`;
    return tx(req, async (db) => (await db.query(sql, params)).rows);
  });

  app.get('/api/e/:entity/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { entity, id } = req.params as { entity: string; id: string };
    const def = entities[entity];
    if (!def) return reply.code(404).send({ error: 'Unbekannter Objekttyp' });
    const row = await tx(req, async (db) => (await db.query(`SELECT * FROM ${def.table} WHERE id = $1`, [id])).rows[0]);
    if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
    return row;
  });

  app.post('/api/e/:entity', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { entity } = req.params as { entity: string };
    const def = entities[entity];
    if (!def) return reply.code(404).send({ error: 'Unbekannter Objekttyp' });
    const data = clean(def, req.body as Record<string, unknown>);
    const s = req.session!;
    return tx(req, async (db) => {
      const blocked = def.guard && (await def.guard(db, null, data));
      if (blocked) return reply.code(403).send({ error: blocked });
      if (def.refPrefix) {
        let prefix = def.refPrefix as string;
        if (prefix === 'group') {
          const g = (await db.query('SELECT code FROM asset_group WHERE id = $1', [data.asset_group_id])).rows[0];
          prefix = GROUP_PREFIX[g?.code] ?? 'SO';
        }
        data.ref_code = await nextRef(db, s.tenantId, prefix);
      }
      const cols = ['tenant_id', ...Object.keys(data)];
      const vals = [s.tenantId, ...Object.values(data)];
      const row = (await db.query(
        `INSERT INTO ${def.table} (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals)).rows[0];
      if (def.afterWrite) await def.afterWrite(db, row);
      reply.code(201);
      return row;
    });
  });

  app.put('/api/e/:entity/:id', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { entity, id } = req.params as { entity: string; id: string };
    const def = entities[entity];
    if (!def) return reply.code(404).send({ error: 'Unbekannter Objekttyp' });
    const data = clean(def, req.body as Record<string, unknown>);
    if (!Object.keys(data).length) return reply.code(400).send({ error: 'Keine Felder' });
    const s = req.session!;
    return tx(req, async (db) => {
      const blocked = def.guard && (await def.guard(db, id, data));
      if (blocked) return reply.code(403).send({ error: blocked });
      const sets = Object.keys(data).map((c, i) => `${c} = $${i + 2}`);
      const row = (await db.query(`UPDATE ${def.table} SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [id, ...Object.values(data)])).rows[0];
      if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (def.afterWrite) await def.afterWrite(db, row);
      return row;
    });
  });

  app.delete('/api/e/:entity/:id', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { entity, id } = req.params as { entity: string; id: string };
    const def = entities[entity];
    if (!def) return reply.code(404).send({ error: 'Unbekannter Objekttyp' });
    const s = req.session!;
    return tx(req, async (db) => {
      const blocked = def.guard && (await def.guard(db, id, {}));
      if (blocked) return reply.code(403).send({ error: blocked });
      if (def.softDelete) await db.query(`UPDATE ${def.table} SET archived_at = now() WHERE id = $1`, [id]);
      else await db.query(`DELETE FROM ${def.table} WHERE id = $1`, [id]);
      return { ok: true };
    });
  });

  // Unternehmensprofil je Gesellschaft (Kontext fuer die KI)
  const PROFILE = ['industry', 'size', 'locations', 'regulatory_context', 'critical_processes', 'technology_landscape', 'risk_appetite_statement'];
  app.get('/api/company-profile/:le', { preHandler: requireAuth }, async (req) => {
    const { le } = req.params as { le: string };
    return tx(req, async (db) => (await db.query('SELECT * FROM company_profile WHERE legal_entity_id = $1', [le])).rows[0] ?? { legal_entity_id: le });
  });
  app.put('/api/company-profile/:le', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { le } = req.params as { le: string };
    const b = req.body as Record<string, unknown>;
    const vals = PROFILE.map((k) => (b[k] === '' || b[k] === undefined ? null : b[k]));
    return tx(req, async (db) => (await db.query(
      `INSERT INTO company_profile (tenant_id, legal_entity_id, ${PROFILE.join(',')}) VALUES (current_tenant(), $1, ${PROFILE.map((_, i) => `$${i + 2}`).join(',')})
       ON CONFLICT (legal_entity_id) DO UPDATE SET ${PROFILE.map((k) => `${k} = EXCLUDED.${k}`).join(', ')}, updated_at = now() RETURNING *`, [le, ...vals])).rows[0]);
  });

  // Aenderungsprotokoll (Trigger tg_audit)
  app.get('/api/audit/:entity/:id', { preHandler: requireAuth }, async (req) => {
    const { entity, id } = req.params as { entity: string; id: string };
    return tx(req, async (db) => (await db.query(
      `SELECT l.id, l.action, l.changed_fields, l.occurred_at AS at, u.display_name AS user_name FROM audit_log l LEFT JOIN app_user u ON u.id = l.user_id
        WHERE l.object_type = $1 AND l.object_id = $2 ORDER BY l.occurred_at DESC LIMIT 100`, [entities[entity]?.table ?? entity, id])).rows);
  });

  // Verknuepfungen anlegen/aendern (upsert) und entfernen
  app.put('/api/link/:table', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const def = links[(req.params as { table: string }).table];
    if (!def) return reply.code(404).send({ error: 'Unbekannte Verknüpfung' });
    const b = req.body as Record<string, unknown>;
    if (!b[def.keys[0]] || !b[def.keys[1]]) return reply.code(400).send({ error: 'Verknüpfung unvollständig' });
    const cols = [...def.keys, ...def.columns.filter((c) => c in b)];
    const vals = cols.map((c) => (b[c] === '' ? null : b[c]));
    const table = (req.params as { table: string }).table;
    const upd = cols.slice(2).map((c) => `${c} = EXCLUDED.${c}`).join(', ');
    return tx(req, async (db) => (await db.query(
      `INSERT INTO ${table} (tenant_id, ${cols.join(',')}) VALUES (current_tenant(), ${cols.map((_, i) => `$${i + 1}`).join(',')})
       ON CONFLICT (${def.keys.join(',')}) DO ${upd ? `UPDATE SET ${upd}` : 'NOTHING'} RETURNING *`, vals)).rows[0] ?? { ok: true });
  });

  app.delete('/api/link/:table', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const table = (req.params as { table: string }).table;
    const def = links[table];
    if (!def) return reply.code(404).send({ error: 'Unbekannte Verknüpfung' });
    const q = req.query as Record<string, string>;
    if (!q[def.keys[0]] || !q[def.keys[1]]) return reply.code(400).send({ error: 'Verknüpfung unvollständig' });
    await tx(req, (db) => db.query(`DELETE FROM ${table} WHERE ${def.keys[0]} = $1 AND ${def.keys[1]} = $2`, [q[def.keys[0]], q[def.keys[1]]]));
    return { ok: true };
  });
}
