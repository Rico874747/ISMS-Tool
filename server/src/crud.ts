import type { FastifyInstance } from 'fastify';
import { withTenant, nextRef, audit } from './db.js';
import { requireAuth, requireWrite } from './auth.js';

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
  touch?: boolean;            // updated_at pflegen
}

export const entities: Record<string, EntityDef> = {
  legal_entity: { table: 'legal_entity', columns: ['name', 'short_name', 'parent_id', 'country', 'industry', 'group_importance', 'is_group_holding', 'notes'], orderBy: 'name', softDelete: true },
  org_role: { table: 'org_role', columns: ['name', 'description', 'sort_order'], orderBy: 'sort_order, name' },
  person: { table: 'person', columns: ['name', 'email', 'job_title', 'legal_entity_id'], orderBy: 'name', softDelete: true, legalEntityScoped: true },
  person_role: { table: 'person_role', columns: ['person_id', 'org_role_id', 'legal_entity_id', 'deputy_id'], orderBy: 'id' },
  company_profile: { table: 'company_profile', columns: ['industry', 'size', 'locations', 'regulatory_context', 'critical_processes', 'technology_landscape', 'risk_appetite_statement'], orderBy: 'id' },
  scale: { table: 'scale', columns: ['code', 'name', 'kind'], orderBy: 'kind, name' },
  scale_level: { table: 'scale_level', columns: ['scale_id', 'value', 'label', 'description', 'color'], orderBy: 'scale_id, value' },
  risk_model: { table: 'risk_model', columns: ['name', 'version', 'likelihood_scale_id', 'impact_scale_id', 'level_thresholds', 'appetite_score', 'impact_aggregation', 'active'], orderBy: 'name', jsonColumns: ['level_thresholds'] },
  impact_category: { table: 'impact_category', columns: ['name', 'description', 'sort_order'], orderBy: 'sort_order, name' },
  classification_dimension: { table: 'classification_dimension', columns: ['code', 'name', 'scale_id', 'inherits', 'sort_order'], orderBy: 'sort_order, name' },
  asset_group: { table: 'asset_group', columns: ['code', 'name', 'ref_prefix', 'field_schema', 'sort_order'], orderBy: 'sort_order', jsonColumns: ['field_schema'] },
  asset_class: { table: 'asset_class', columns: ['group_id', 'parent_id', 'name', 'description', 'field_schema'], orderBy: 'name', jsonColumns: ['field_schema'] },
  asset_relation_type: { table: 'asset_relation_type', columns: ['name', 'inverse_name', 'inherits_protection'], orderBy: 'name' },
  asset: { table: 'asset', columns: ['legal_entity_id', 'name', 'description', 'group_id', 'class_id', 'owner_id', 'lifecycle_status', 'custom_fields'], orderBy: 'ref_code', softDelete: true, legalEntityScoped: true, jsonColumns: ['custom_fields'], touch: true, refPrefix: 'group' },
  asset_classification: { table: 'asset_classification', columns: ['asset_id', 'dimension_id', 'level_value', 'rationale'], orderBy: 'id' },
  asset_relation: { table: 'asset_relation', columns: ['source_asset_id', 'target_asset_id', 'relation_type_id', 'notes'], orderBy: 'id' },
  hazard: { table: 'hazard', columns: ['code', 'name', 'category', 'description', 'source'], orderBy: 'code, name' },
  scenario_template: { table: 'scenario_template', columns: ['code', 'name', 'description'], orderBy: 'code, name' },
  framework: { table: 'framework', columns: ['name', 'version', 'publisher', 'description'], orderBy: 'name' },
  control: { table: 'control', columns: ['name', 'description', 'control_type', 'nature', 'owner_id', 'implementation_status', 'acceptance_criteria', 'test_frequency'], orderBy: 'ref_code', softDelete: true, touch: true, refPrefix: 'CTL' },
  control_requirement: { table: 'control_requirement', columns: ['control_id', 'requirement_id', 'coverage'], orderBy: 'id' },
  control_implementation: { table: 'control_implementation', columns: ['control_id', 'asset_id', 'status', 'fulfillment_pct', 'responsible_id', 'notes', 'last_assessed_at'], orderBy: 'id' },
  risk: { table: 'risk', columns: ['legal_entity_id', 'title', 'scenario_template_id', 'description', 'risk_owner_id', 'status', 'treatment_option', 'next_review_at'], orderBy: 'ref_code', softDelete: true, legalEntityScoped: true, touch: true, refPrefix: 'RSK' },
  risk_asset: { table: 'risk_asset', columns: ['risk_id', 'asset_id', 'rationale'], orderBy: 'id' },
  risk_hazard: { table: 'risk_hazard', columns: ['risk_id', 'hazard_id', 'relevance', 'rationale', 'origin'], orderBy: 'id' },
  risk_impact: { table: 'risk_impact', columns: ['risk_id', 'impact_category_id', 'level_value', 'description', 'origin'], orderBy: 'id' },
  risk_control: { table: 'risk_control', columns: ['risk_id', 'control_id', 'effect', 'reduction', 'rationale', 'origin'], orderBy: 'id' },
  risk_acceptance: { table: 'risk_acceptance', columns: ['risk_id', 'assessment_id', 'accepted_by_id', 'accepted_at', 'valid_until', 'justification', 'conditions'], orderBy: 'accepted_at DESC' },
  measure: { table: 'measure', columns: ['legal_entity_id', 'title', 'description', 'measure_type', 'responsible_id', 'due_date', 'priority', 'status', 'progress_pct', 'risk_id', 'control_id', 'asset_id', 'completed_at'], orderBy: 'ref_code', softDelete: true, legalEntityScoped: true, touch: true, refPrefix: 'MSN' },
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
    return withTenant(req.session!.tenantId, async (db) => (await db.query(sql, params)).rows);
  });

  app.get('/api/e/:entity/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { entity, id } = req.params as { entity: string; id: string };
    const def = entities[entity];
    if (!def) return reply.code(404).send({ error: 'Unbekannter Objekttyp' });
    const row = await withTenant(req.session!.tenantId, async (db) => (await db.query(`SELECT * FROM ${def.table} WHERE id = $1`, [id])).rows[0]);
    if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
    return row;
  });

  app.post('/api/e/:entity', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { entity } = req.params as { entity: string };
    const def = entities[entity];
    if (!def) return reply.code(404).send({ error: 'Unbekannter Objekttyp' });
    const data = clean(def, req.body as Record<string, unknown>);
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      if (def.refPrefix) {
        let prefix = def.refPrefix as string;
        if (prefix === 'group') {
          const g = (await db.query('SELECT ref_prefix FROM asset_group WHERE id = $1', [data.group_id])).rows[0];
          prefix = g?.ref_prefix ?? 'SO';
        }
        data.ref_code = await nextRef(db, s.tenantId, prefix);
      }
      const cols = ['tenant_id', ...Object.keys(data)];
      const vals = [s.tenantId, ...Object.values(data)];
      const row = (await db.query(
        `INSERT INTO ${def.table} (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals)).rows[0];
      await audit(db, s.tenantId, s.userId, entity, row.id, 'create', data);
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
    return withTenant(s.tenantId, async (db) => {
      const before = (await db.query(`SELECT * FROM ${def.table} WHERE id = $1`, [id])).rows[0];
      if (!before) return reply.code(404).send({ error: 'Nicht gefunden' });
      const sets = Object.keys(data).map((c, i) => `${c} = $${i + 2}`);
      if (def.touch) sets.push('updated_at = now()');
      const row = (await db.query(`UPDATE ${def.table} SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, [id, ...Object.values(data)])).rows[0];
      const changes: Record<string, { alt: unknown; neu: unknown }> = {};
      for (const k of Object.keys(data)) {
        if (JSON.stringify(before[k]) !== JSON.stringify(row[k])) changes[k] = { alt: before[k], neu: row[k] };
      }
      if (Object.keys(changes).length) await audit(db, s.tenantId, s.userId, entity, id, 'update', changes);
      return row;
    });
  });

  app.delete('/api/e/:entity/:id', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { entity, id } = req.params as { entity: string; id: string };
    const def = entities[entity];
    if (!def) return reply.code(404).send({ error: 'Unbekannter Objekttyp' });
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      if (def.softDelete) await db.query(`UPDATE ${def.table} SET archived_at = now() WHERE id = $1`, [id]);
      else await db.query(`DELETE FROM ${def.table} WHERE id = $1`, [id]);
      await audit(db, s.tenantId, s.userId, entity, id, def.softDelete ? 'archive' : 'delete');
      return { ok: true };
    });
  });

  app.get('/api/audit/:entity/:id', { preHandler: requireAuth }, async (req) => {
    const { entity, id } = req.params as { entity: string; id: string };
    return withTenant(req.session!.tenantId, async (db) => (await db.query(
      `SELECT l.*, u.display_name AS user_name FROM audit_log l LEFT JOIN app_user u ON u.id = l.user_id WHERE l.object_type = $1 AND l.object_id = $2 ORDER BY l.at DESC LIMIT 100`,
      [entity, id])).rows);
  });
}
