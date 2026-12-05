import type { FastifyInstance, FastifyRequest } from 'fastify';
import ExcelJS from 'exceljs';
import { nextRef, type Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { buildTemplate, existingCodes, parseAny, writeCatalog } from './catalog-import.js';

const CONTROL_TYPE: Record<string, string> = { preventive: 'preventive', detective: 'detective', corrective: 'corrective' };

/** Text in der gewuenschten Sprache, sonst irgendeine vorhandene */
const TEXT_JOIN = `LEFT JOIN LATERAL (SELECT * FROM requirement_text t WHERE t.requirement_id = q.id ORDER BY (t.language = 'de') DESC LIMIT 1) t ON true`;

/** Geltungsbereich und SoA-Dokument der Gesellschaft (wird bei Bedarf angelegt) */
async function soaDocument(db: Db, versionId: string, le: string | undefined, create: boolean) {
  const leId = le || (await db.query(`SELECT id FROM legal_entity WHERE archived_at IS NULL ORDER BY is_group_holding DESC NULLS LAST, created_at LIMIT 1`)).rows[0]?.id;
  if (!leId) throw new Error('Keine Gesellschaft erfasst');
  let scope = (await db.query(`SELECT * FROM isms_scope WHERE legal_entity_id = $1 AND status <> 'superseded' ORDER BY created_at DESC LIMIT 1`, [leId])).rows[0];
  if (!scope && create) {
    const name = (await db.query('SELECT name FROM legal_entity WHERE id = $1', [leId])).rows[0]?.name;
    scope = (await db.query(`INSERT INTO isms_scope (tenant_id, legal_entity_id, name, status) VALUES (current_tenant(),$1,$2,'active') RETURNING *`,
      [leId, `ISMS-Geltungsbereich ${name}`])).rows[0];
  }
  if (!scope) return { leId, scope: null, doc: null };
  let doc = (await db.query(`SELECT * FROM soa_document WHERE scope_id = $1 AND framework_version_id = $2 ORDER BY version_no DESC LIMIT 1`, [scope.id, versionId])).rows[0];
  if (!doc && create) {
    doc = (await db.query(`INSERT INTO soa_document (tenant_id, scope_id, framework_version_id, version_no, status) VALUES (current_tenant(),$1,$2,1,'draft') RETURNING *`,
      [scope.id, versionId])).rows[0];
    await db.query(`INSERT INTO applicable_framework (scope_id, framework_version_id, tenant_id, reason) VALUES ($1,$2,current_tenant(),'voluntary') ON CONFLICT DO NOTHING`, [scope.id, versionId]);
  }
  return { leId, scope, doc: doc ?? null };
}

async function readUpload(req: FastifyRequest) {
  const fields: Record<string, string> = {};
  let buf: Buffer | null = null;
  let filename = '';
  for await (const part of req.parts()) {
    if (part.type === 'file') { buf = await part.toBuffer(); filename = part.filename; } else fields[part.fieldname] = String(part.value ?? '');
  }
  return { fields, buf, filename };
}

export async function catalogRoutes(app: FastifyInstance) {
  app.get('/api/catalog/template.xlsx', { preHandler: requireAuth }, async (_req, reply) => {
    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header('Content-Disposition', 'attachment; filename="Katalog-Importvorlage-ISO27001.xlsx"');
    return reply.send(await buildTemplate());
  });

  // Importierte Kataloge (je Version)
  app.get('/api/frameworks', { preHandler: requireAuth }, async (req) => tx(req, async (db) => (await db.query(`
    SELECT v.id, v.framework_id, f.name, f.code, f.publisher, v.version, v.status, v.source,
           (SELECT count(*) FROM requirement q WHERE q.framework_version_id = v.id AND q.level = 'control')::int AS controls
      FROM framework_version v JOIN framework f ON f.id = v.framework_id ORDER BY f.name, v.version`)).rows));

  // multipart: file, framework_version_id oder name/version/publisher, language, dry_run
  app.post('/api/catalog/import', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { fields, buf, filename } = await readUpload(req);
    if (!buf) return reply.code(400).send({ error: 'Keine Datei erhalten' });
    let parsed;
    try { parsed = await parseAny(buf, filename, fields.language || 'de'); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
    return tx(req, async (db) => {
      const existing = await existingCodes(db, fields.framework_version_id || null);
      const stats = { format: parsed.format, total: parsed.items.length, new: parsed.items.filter((r) => !existing.has(r.code)).length,
        updated: parsed.items.filter((r) => existing.has(r.code)).length, controls: parsed.items.filter((r) => r.level === 'control').length,
        roles: new Set(parsed.items.flatMap((r) => r.roles.map((x) => x.code))).size };
      if (fields.dry_run === 'true') {
        return { dryRun: true, stats, warnings: parsed.warnings, suggestedName: parsed.framework, suggestedVersion: parsed.version,
          preview: parsed.items.filter((r) => r.level === 'control').slice(0, 15).map((r) => ({ code: r.code, title: r.title, text: r.text?.slice(0, 300), attributes: r.attributes, roles: r.roles })) };
      }
      const versionId = await writeCatalog(db, parsed, { versionId: fields.framework_version_id || null, name: fields.name, version: fields.version, publisher: fields.publisher });
      return { dryRun: false, frameworkVersionId: versionId, stats, warnings: parsed.warnings };
    });
  });

  app.get('/api/frameworks/:id/soa', { preHandler: requireAuth }, async (req) => {
    const { id } = req.params as { id: string };
    const { le } = req.query as { le?: string };
    return tx(req, async (db) => {
      const { leId, doc } = await soaDocument(db, id, le, false);
      const rows = (await db.query(`
        SELECT q.id, q.code, q.level, (q.level = 'control') AS is_control, q.parent_id, q.sort_order, q.is_key_control, q.priority, q.mandatory,
               t.title, t.text, t.purpose, t.guidance, t.other_information,
               coalesce((SELECT json_object_agg(x.dimension, x.vals) FROM (SELECT dimension, json_agg(value ORDER BY value) AS vals FROM requirement_attribute WHERE requirement_id = q.id GROUP BY dimension) x), '{}') AS attributes,
               coalesce((SELECT json_agg(json_build_object('code', d.org_role_code, 'name', r.name, 'raci', d.raci_type) ORDER BY d.org_role_code)
                  FROM requirement_role_default d LEFT JOIN org_role r ON r.code = d.org_role_code WHERE d.requirement_id = q.id), '[]') AS roles,
               e.applicable, CASE WHEN e.applicable = false THEN e.justification_exclusion ELSE e.justification_inclusion END AS justification,
               v.derived_status,
               coalesce((SELECT json_agg(json_build_object('id', c.id, 'ref_code', c.ref_code, 'name', c.name, 'status', c.implementation_status, 'coverage', cr.coverage) ORDER BY c.ref_code)
                  FROM control_requirement cr JOIN control c ON c.id = cr.control_id AND c.archived_at IS NULL WHERE cr.requirement_id = q.id), '[]') AS controls
          FROM requirement q ${TEXT_JOIN}
          LEFT JOIN soa_entry e ON e.requirement_id = q.id AND e.soa_document_id = $2
          LEFT JOIN v_soa_status v ON v.requirement_id = q.id AND v.soa_document_id = $2
         WHERE q.framework_version_id = $1 ORDER BY q.sort_order`, [id, doc?.id ?? null])).rows;
      // Umsetzungsstand auch fuer Anforderungen ohne SoA-Eintrag ableiten (wie Sicht v_soa_status)
      for (const r of rows) {
        if (!r.is_control || r.derived_status) continue;
        const st = (r.controls as { status: string }[]).map((c) => c.status);
        r.derived_status = r.applicable === false ? 'not_applicable' : !st.length ? 'no_control' : st.every((x) => x === 'implemented') ? 'implemented'
          : st.some((x) => x === 'implemented' || x === 'partial') ? 'partial' : 'planned';
      }
      return { legalEntityId: leId, document: doc, rows };
    });
  });

  app.put('/api/soa', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { framework_version_id: string; requirement_id: string; legal_entity_id?: string | null; applicable: boolean; justification?: string };
    if (!b.applicable && !b.justification?.trim()) return reply.code(400).send({ error: 'Ein Ausschluss braucht eine Begründung' });
    return tx(req, async (db) => {
      const { doc } = await soaDocument(db, b.framework_version_id, b.legal_entity_id ?? undefined, true);
      return (await db.query(`INSERT INTO soa_entry (tenant_id, soa_document_id, requirement_id, applicable, justification_inclusion, justification_exclusion)
        VALUES (current_tenant(),$1,$2,$3,$4,$5)
        ON CONFLICT (soa_document_id, requirement_id) DO UPDATE SET applicable = EXCLUDED.applicable,
          justification_inclusion = EXCLUDED.justification_inclusion, justification_exclusion = EXCLUDED.justification_exclusion
        RETURNING *`, [doc.id, b.requirement_id, b.applicable, b.applicable ? b.justification || null : null, b.applicable ? null : b.justification])).rows[0];
    });
  });

  app.get('/api/frameworks/:id/soa.xlsx', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { le } = req.query as { le?: string };
    const data = await tx(req, async (db) => {
      const { leId, doc } = await soaDocument(db, id, le, false);
      return {
        fw: (await db.query('SELECT f.name, v.version FROM framework_version v JOIN framework f ON f.id = v.framework_id WHERE v.id = $1', [id])).rows[0],
        le: (await db.query('SELECT name FROM legal_entity WHERE id = $1', [leId])).rows[0]?.name,
        rows: (await db.query(`
          SELECT q.code, t.title, (q.level = 'control') AS is_control, e.applicable,
                 CASE WHEN e.applicable = false THEN e.justification_exclusion ELSE e.justification_inclusion END AS justification, v.derived_status,
                 string_agg(c.ref_code || ' ' || c.name || ' (' || coalesce(c.implementation_status, '-') || ')', E'\n' ORDER BY c.ref_code) AS controls
            FROM requirement q ${TEXT_JOIN}
            LEFT JOIN soa_entry e ON e.requirement_id = q.id AND e.soa_document_id = $2
            LEFT JOIN v_soa_status v ON v.requirement_id = q.id AND v.soa_document_id = $2
            LEFT JOIN control_requirement cr ON cr.requirement_id = q.id
            LEFT JOIN control c ON c.id = cr.control_id AND c.archived_at IS NULL
           WHERE q.framework_version_id = $1 GROUP BY q.id, t.title, e.id, v.derived_status ORDER BY q.sort_order`, [id, doc?.id ?? null])).rows,
      };
    });
    const STATUS: Record<string, string> = { implemented: 'umgesetzt', partial: 'teilweise', planned: 'geplant', no_control: 'kein Control', not_applicable: 'nicht anwendbar' };
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Anwendbarkeitserklärung');
    ws.addRow([`Anwendbarkeitserklärung ${data.fw?.name ?? ''} ${data.fw?.version ?? ''}`]).font = { bold: true, size: 14 };
    ws.addRow([`Gesellschaft: ${data.le ?? ''}`, '', '', '', `Stand: ${new Date().toLocaleDateString('de-CH')}`]);
    ws.addRow([]);
    const head = ws.addRow(['Code', 'Titel', 'Anwendbar', 'Begründung', 'Umsetzungsstand', 'Umsetzende Controls (Status)']);
    head.font = { bold: true };
    ws.columns = [{ width: 10 }, { width: 45 }, { width: 11 }, { width: 50 }, { width: 16 }, { width: 60 }];
    for (const r of data.rows) {
      const row = ws.addRow([r.code, r.title, r.is_control ? (r.applicable === false ? 'nein' : r.applicable ? 'ja' : 'offen') : '', r.justification ?? '',
        r.is_control && r.derived_status ? STATUS[r.derived_status] ?? r.derived_status : '', r.controls ?? '']);
      if (!r.is_control) row.font = { bold: true };
      row.alignment = { wrapText: true, vertical: 'top' };
    }
    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header('Content-Disposition', `attachment; filename="SoA-${String(data.fw?.name ?? 'Katalog').replace(/[^A-Za-z0-9]+/g, '_')}.xlsx"`);
    return reply.send(Buffer.from(await wb.xlsx.writeBuffer()));
  });

  // Fuer jede Anforderung ohne Zuordnung ein eigenes Control anlegen und mappen
  app.post('/api/frameworks/:id/generate-controls', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const reqs = (await db.query(`SELECT q.id, q.code, t.title, t.text,
          (SELECT lower(value) FROM requirement_attribute a WHERE a.requirement_id = q.id AND a.dimension = 'Control type' ORDER BY value LIMIT 1) AS ctype
        FROM requirement q ${TEXT_JOIN} WHERE q.framework_version_id = $1 AND q.level = 'control'
          AND NOT EXISTS (SELECT 1 FROM control_requirement cr WHERE cr.requirement_id = q.id) ORDER BY q.sort_order`, [id])).rows;
      for (const q of reqs) {
        const c = (await db.query(`INSERT INTO control (tenant_id, ref_code, name, description, control_type, implementation_status) VALUES (current_tenant(),$1,$2,$3,$4,'planned') RETURNING id`,
          [await nextRef(db, req.session!.tenantId, 'CTL'), `${q.code} ${q.title}`, q.text, CONTROL_TYPE[q.ctype] ?? null])).rows[0];
        await db.query(`INSERT INTO control_requirement (tenant_id, control_id, requirement_id, coverage) VALUES (current_tenant(),$1,$2,'full')`, [c.id, q.id]);
      }
      return { created: reqs.length };
    });
  });

  app.get('/api/requirements', { preHandler: requireAuth }, async (req) => {
    const { q } = req.query as { q?: string };
    return tx(req, async (db) => (await db.query(`
      SELECT q.id, q.code, t.title, f.name || ' ' || v.version AS framework_name FROM requirement q ${TEXT_JOIN}
        JOIN framework_version v ON v.id = q.framework_version_id JOIN framework f ON f.id = v.framework_id
       WHERE q.level = 'control' AND ($1::text IS NULL OR q.code ILIKE '%' || $1 || '%' OR t.title ILIKE '%' || $1 || '%')
       ORDER BY f.name, v.version, q.sort_order LIMIT 300`, [q || null])).rows);
  });

  app.get('/api/controls', { preHandler: requireAuth }, async (req) => tx(req, async (db) => (await db.query(`
    SELECT c.*, u.display_name AS owner_name,
           (SELECT count(*) FROM control_implementation ci WHERE ci.control_id = c.id)::int AS impl_count,
           (SELECT round(avg(ci.fulfillment_pct)) FROM control_implementation ci WHERE ci.control_id = c.id)::int AS avg_fulfillment,
           (SELECT string_agg(q.code, ', ' ORDER BY q.sort_order) FROM control_requirement cr JOIN requirement q ON q.id = cr.requirement_id WHERE cr.control_id = c.id) AS requirement_codes,
           (SELECT count(*) FROM risk_control rc JOIN risk r ON r.id = rc.risk_id AND r.archived_at IS NULL WHERE rc.control_id = c.id)::int AS risk_count
      FROM control c LEFT JOIN app_user u ON u.id = c.owner_id
     WHERE c.archived_at IS NULL ORDER BY c.ref_code`)).rows));

  app.get('/api/controls/:id/full', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const control = (await db.query('SELECT * FROM control WHERE id = $1', [id])).rows[0];
      if (!control) return reply.code(404).send({ error: 'Nicht gefunden' });
      const requirements = (await db.query(`SELECT cr.*, q.code, t.title, t.text, t.purpose, t.guidance, f.name || ' ' || v.version AS framework_name
        FROM control_requirement cr JOIN requirement q ON q.id = cr.requirement_id ${TEXT_JOIN}
        JOIN framework_version v ON v.id = q.framework_version_id JOIN framework f ON f.id = v.framework_id
        WHERE cr.control_id = $1 ORDER BY f.name, q.sort_order`, [id])).rows;
      const criteria = (await db.query(`SELECT ac.*, cl.name AS asset_class_name FROM acceptance_criterion ac LEFT JOIN asset_class cl ON cl.id = ac.asset_class_id
        WHERE ac.control_id = $1 ORDER BY ac.text`, [id])).rows;
      const implementations = (await db.query(`SELECT ci.*, a.name AS asset_name, a.ref_code AS asset_ref, g.name AS group_name, u.display_name AS responsible_name
        FROM control_implementation ci JOIN asset a ON a.id = ci.asset_id JOIN asset_group g ON g.id = a.asset_group_id LEFT JOIN app_user u ON u.id = ci.responsible_id
        WHERE ci.control_id = $1 AND a.archived_at IS NULL ORDER BY a.ref_code`, [id])).rows;
      const risks = (await db.query(`SELECT rc.*, rc.expected_reduction::float AS reduction, r.ref_code, r.title FROM risk_control rc JOIN risk r ON r.id = rc.risk_id
        WHERE rc.control_id = $1 AND r.archived_at IS NULL ORDER BY r.ref_code`, [id])).rows;
      const measures = (await db.query(`SELECT m.* FROM control_measure cm JOIN measure m ON m.id = cm.measure_id WHERE cm.control_id = $1 AND m.archived_at IS NULL ORDER BY m.ref_code`, [id])).rows;
      return { control, requirements, criteria, implementations, risks, measures };
    });
  });

  // Control auf mehrere Schutzobjekte gleichzeitig ausrollen (repetitive Arbeit sparen)
  app.post('/api/controls/:id/rollout', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    const { asset_ids } = req.body as { asset_ids: string[] };
    return tx(req, async (db) => {
      let n = 0;
      for (const a of asset_ids ?? []) {
        const r = await db.query(`INSERT INTO control_implementation (tenant_id, control_id, asset_id, status) VALUES (current_tenant(),$1,$2,'planned') ON CONFLICT DO NOTHING`, [id, a]);
        n += r.rowCount ?? 0;
      }
      return { created: n };
    });
  });
}
