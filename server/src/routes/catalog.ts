import type { FastifyInstance } from 'fastify';
import ExcelJS from 'exceljs';
import { withTenant, nextRef, audit } from '../db.js';
import { requireAuth, requireWrite } from '../auth.js';

/** Spalten der Excel-Importvorlage. key = Feld im Modell, aliases = akzeptierte Spaltentitel. */
const COLUMNS = [
  { key: 'code', label: 'Code', aliases: ['code', 'id', 'nr', 'nummer', 'control-id'], width: 10 },
  { key: 'title', label: 'Titel', aliases: ['titel', 'title', 'name', 'bezeichnung'], width: 40 },
  { key: 'parent', label: 'Übergeordneter Code', aliases: ['übergeordneter code', 'uebergeordneter code', 'parent', 'kapitel'], width: 14 },
  { key: 'level', label: 'Typ (Kapitel/Control)', aliases: ['typ (kapitel/control)', 'typ', 'ebene', 'type'], width: 14 },
  { key: 'category', label: 'Thema', aliases: ['thema', 'kategorie', 'category', 'theme'], width: 18 },
  { key: 'text', label: 'Control-Text', aliases: ['control-text', 'control', 'text', 'anforderung', 'massnahmentext'], width: 60 },
  { key: 'purpose', label: 'Zweck', aliases: ['zweck', 'purpose'], width: 40 },
  { key: 'guidance', label: 'Umsetzungshinweise', aliases: ['umsetzungshinweise', 'umsetzungshinweis', 'guidance', 'anleitung'], width: 60 },
  { key: 'other', label: 'Weitere Informationen', aliases: ['weitere informationen', 'other information', 'sonstiges'], width: 30 },
  { key: 'attr_control_type', label: 'Control-Typ', aliases: ['control-typ', 'control type', 'massnahmenart'], width: 18 },
  { key: 'attr_properties', label: 'Sicherheitseigenschaften', aliases: ['sicherheitseigenschaften', 'information security properties', 'schutzziele'], width: 24 },
  { key: 'attr_concepts', label: 'Cybersecurity-Konzepte', aliases: ['cybersecurity-konzepte', 'cybersecurity concepts'], width: 22 },
  { key: 'attr_capabilities', label: 'Operative Fähigkeiten', aliases: ['operative fähigkeiten', 'operational capabilities'], width: 22 },
  { key: 'attr_domains', label: 'Sicherheitsdomänen', aliases: ['sicherheitsdomänen', 'security domains'], width: 22 },
] as const;

const ISO_CHAPTERS: [string, string, number][] = [
  ['5', 'Organisatorische Massnahmen', 37], ['6', 'Personenbezogene Massnahmen', 8],
  ['7', 'Physische Massnahmen', 14], ['8', 'Technologische Massnahmen', 34],
];

export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ISMS-Tool';
  const info = wb.addWorksheet('Anleitung');
  info.columns = [{ width: 110 }];
  [
    'Importvorlage für Kataloge (z.B. ISO/IEC 27001:2022 Anhang A / ISO/IEC 27002:2022)',
    '',
    'Die Normtexte sind urheberrechtlich geschützt und werden nicht mit dem Tool ausgeliefert.',
    'Bitte fügen Sie die Texte aus Ihrer lizenzierten Ausgabe in das Blatt «Katalog» ein.',
    '',
    'Pflichtfelder: Code und Titel. Zeilen ohne Titel werden beim Import übersprungen.',
    'Übergeordneter Code: leer lassen, dann wird er aus dem Code abgeleitet (z.B. 5.15 gehört zu 5).',
    'Typ: «Kapitel» für Gliederungsebenen, «Control» für einzelne Anforderungen (Standard: Control).',
    'Attribute nach ISO/IEC 27002 (Control-Typ, Sicherheitseigenschaften usw.): mehrere Werte mit Komma trennen.',
    'Die Codes 5.1 bis 8.34 sind bereits vorbereitet; ergänzen Sie Titel und Texte.',
    '',
    'Die Vorlage funktioniert auch für andere Kataloge (DORA, FINMA, DSG, ISO 22301 usw.): Codes und Texte einfach ersetzen.',
    'Ein erneuter Import desselben Katalogs aktualisiert bestehende Einträge anhand des Codes, ohne Dubletten.',
  ].forEach((t, i) => { info.getCell(`A${i + 1}`).value = t; if (i === 0) info.getCell('A1').font = { bold: true, size: 14 }; });

  const ws = wb.addWorksheet('Katalog');
  ws.columns = COLUMNS.map((c) => ({ header: c.label, key: c.key, width: c.width }));
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1C7ED6' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  for (const [ch, title, n] of ISO_CHAPTERS) {
    ws.addRow({ code: ch, title, level: 'Kapitel' }).font = { bold: true };
    for (let i = 1; i <= n; i++) ws.addRow({ code: `${ch}.${i}`, parent: ch, level: 'Control', category: title.split(' ')[0] });
  }
  ws.getColumn('text').alignment = { wrapText: true, vertical: 'top' };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim();
    if ('text' in v) return String(v.text).trim();
    if ('result' in v) return String(v.result ?? '').trim();
  }
  return String(v).trim();
}

interface ParsedRow { row: number; code: string; title: string; parent: string; isControl: boolean; category: string;
  text: string; purpose: string; guidance: string; attributes: Record<string, unknown> }

export async function parseCatalog(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet('Katalog') ?? wb.worksheets.find((w) => w.rowCount > 1) ?? wb.worksheets[0];
  if (!ws) throw new Error('Die Datei enthält kein Tabellenblatt');
  const header = ws.getRow(1);
  const colIdx: Record<string, number> = {};
  header.eachCell((cell, col) => {
    const h = cellText(cell.value).toLowerCase();
    const def = COLUMNS.find((c) => (c.aliases as readonly string[]).includes(h) || c.label.toLowerCase() === h);
    if (def && !colIdx[def.key]) colIdx[def.key] = col;
  });
  if (!colIdx.code || !colIdx.title) throw new Error('Spalten «Code» und «Titel» wurden in Zeile 1 nicht gefunden');
  const rows: ParsedRow[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  let noTitle = 0;
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const get = (k: string) => (colIdx[k] ? cellText(r.getCell(colIdx[k]).value) : '');
    const code = get('code');
    const title = get('title');
    if (!code && !title) return;
    if (!code) { warnings.push(`Zeile ${n}: kein Code, übersprungen`); return; }
    if (!title) { noTitle++; return; }
    if (seen.has(code)) { warnings.push(`Zeile ${n}: Code ${code} doppelt, übersprungen`); return; }
    seen.add(code);
    const split = (s: string) => s ? s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean) : undefined;
    const attributes: Record<string, unknown> = {};
    const a = { control_type: split(get('attr_control_type')), properties: split(get('attr_properties')), concepts: split(get('attr_concepts')),
      capabilities: split(get('attr_capabilities')), domains: split(get('attr_domains')), other: get('other') || undefined };
    for (const [k, v] of Object.entries(a)) if (v !== undefined) attributes[k] = v;
    rows.push({ row: n, code, title, parent: get('parent'), isControl: !/^kapitel|chapter|abschnitt$/i.test(get('level')),
      category: get('category'), text: get('text'), purpose: get('purpose'), guidance: get('guidance'), attributes });
  });
  if (noTitle) warnings.unshift(`${noTitle} Zeilen ohne Titel übersprungen (noch nicht ausgefüllt)`);
  // Uebergeordneten Code ableiten, falls leer
  const codes = new Set(rows.map((r) => r.code));
  for (const r of rows) {
    if (!r.parent && r.code.includes('.')) {
      const p = r.code.slice(0, r.code.lastIndexOf('.'));
      if (codes.has(p)) r.parent = p;
    }
    if (r.parent && !codes.has(r.parent)) { warnings.push(`Zeile ${r.row}: übergeordneter Code ${r.parent} nicht im Katalog`); r.parent = ''; }
  }
  return { rows, warnings };
}

export async function catalogRoutes(app: FastifyInstance) {
  app.get('/api/catalog/template.xlsx', { preHandler: requireAuth }, async (_req, reply) => {
    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header('Content-Disposition', 'attachment; filename="Katalog-Importvorlage-ISO27001.xlsx"');
    return reply.send(await buildTemplate());
  });

  // multipart: file, framework_id oder name/version/publisher, dry_run
  app.post('/api/catalog/import', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const fields: Record<string, string> = {};
    let buf: Buffer | null = null;
    for await (const part of req.parts()) {
      if (part.type === 'file') buf = await part.toBuffer();
      else fields[part.fieldname] = String(part.value ?? '');
    }
    if (!buf) return reply.code(400).send({ error: 'Keine Datei erhalten' });
    let parsed;
    try { parsed = await parseCatalog(buf); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
    const dryRun = fields.dry_run === 'true';
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      let frameworkId = fields.framework_id || null;
      const existing = new Map<string, string>();
      if (frameworkId) {
        for (const r of (await db.query('SELECT id, code FROM requirement WHERE framework_id = $1', [frameworkId])).rows) existing.set(r.code, r.id);
      }
      const stats = { total: parsed.rows.length, new: parsed.rows.filter((r) => !existing.has(r.code)).length,
        updated: parsed.rows.filter((r) => existing.has(r.code)).length, controls: parsed.rows.filter((r) => r.isControl).length };
      if (dryRun) return { dryRun: true, stats, warnings: parsed.warnings, preview: parsed.rows.slice(0, 15) };
      if (!frameworkId) {
        if (!fields.name) return reply.code(400).send({ error: 'Name des Katalogs fehlt' });
        frameworkId = (await db.query('INSERT INTO framework (tenant_id, name, version, publisher) VALUES ($1,$2,$3,$4) RETURNING id',
          [s.tenantId, fields.name, fields.version || null, fields.publisher || null])).rows[0].id as string;
      }
      const ids = new Map(existing);
      for (const [i, r] of parsed.rows.entries()) {
        const row = (await db.query(`INSERT INTO requirement (tenant_id, framework_id, code, title, text, purpose, guidance, category, attributes, sort_order, is_control)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
          ON CONFLICT (framework_id, code) DO UPDATE SET title = EXCLUDED.title, text = EXCLUDED.text, purpose = EXCLUDED.purpose, guidance = EXCLUDED.guidance,
            category = EXCLUDED.category, attributes = EXCLUDED.attributes, sort_order = EXCLUDED.sort_order, is_control = EXCLUDED.is_control
          RETURNING id`,
          [s.tenantId, frameworkId, r.code, r.title, r.text || null, r.purpose || null, r.guidance || null, r.category || null, JSON.stringify(r.attributes), i, r.isControl])).rows[0];
        ids.set(r.code, row.id);
      }
      for (const r of parsed.rows) {
        await db.query('UPDATE requirement SET parent_id = $1 WHERE id = $2', [r.parent ? ids.get(r.parent) : null, ids.get(r.code)]);
      }
      await audit(db, s.tenantId, s.userId, 'framework', frameworkId, 'import', stats);
      return { dryRun: false, frameworkId, stats, warnings: parsed.warnings };
    });
  });

  app.get('/api/frameworks/:id/soa', { preHandler: requireAuth }, async (req) => {
    const { id } = req.params as { id: string };
    const { le } = req.query as { le?: string };
    return withTenant(req.session!.tenantId, async (db) => (await db.query(`
      SELECT q.id, q.code, q.title, q.text, q.purpose, q.guidance, q.category, q.attributes, q.parent_id, q.is_control, q.sort_order,
             s.applicable, s.justification, s.id AS soa_id,
             coalesce((SELECT json_agg(json_build_object('id', c.id, 'ref_code', c.ref_code, 'name', c.name, 'status', c.implementation_status, 'coverage', cr.coverage) ORDER BY c.ref_code)
                FROM control_requirement cr JOIN control c ON c.id = cr.control_id AND c.archived_at IS NULL WHERE cr.requirement_id = q.id), '[]') AS controls
        FROM requirement q
        LEFT JOIN soa_entry s ON s.requirement_id = q.id AND s.legal_entity_id IS NOT DISTINCT FROM $2::uuid
       WHERE q.framework_id = $1 ORDER BY q.sort_order`, [id, le || null])).rows);
  });

  app.put('/api/soa', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const b = req.body as { requirement_id: string; legal_entity_id?: string | null; applicable: boolean; justification?: string };
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      const row = (await db.query(`INSERT INTO soa_entry (tenant_id, requirement_id, legal_entity_id, applicable, justification) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (requirement_id, legal_entity_id) DO UPDATE SET applicable = EXCLUDED.applicable, justification = EXCLUDED.justification, updated_at = now()
        RETURNING *`, [s.tenantId, b.requirement_id, b.legal_entity_id || null, b.applicable, b.justification ?? null])).rows[0];
      await audit(db, s.tenantId, s.userId, 'soa_entry', row.id, 'update', b);
      return row;
    });
  });

  app.get('/api/frameworks/:id/soa.xlsx', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { le } = req.query as { le?: string };
    const data = await withTenant(req.session!.tenantId, async (db) => ({
      fw: (await db.query('SELECT * FROM framework WHERE id = $1', [id])).rows[0],
      rows: (await db.query(`
        SELECT q.code, q.title, q.is_control, s.applicable, s.justification,
               string_agg(c.ref_code || ' ' || c.name || ' (' || coalesce(c.implementation_status, '-') || ')', E'\n' ORDER BY c.ref_code) AS controls
          FROM requirement q
          LEFT JOIN soa_entry s ON s.requirement_id = q.id AND s.legal_entity_id IS NOT DISTINCT FROM $2::uuid
          LEFT JOIN control_requirement cr ON cr.requirement_id = q.id
          LEFT JOIN control c ON c.id = cr.control_id AND c.archived_at IS NULL
         WHERE q.framework_id = $1 GROUP BY q.id, s.id ORDER BY q.sort_order`, [id, le || null])).rows,
    }));
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Anwendbarkeitserklärung');
    ws.columns = [{ header: 'Code', width: 10 }, { header: 'Titel', width: 45 }, { header: 'Anwendbar', width: 11 },
      { header: 'Begründung', width: 50 }, { header: 'Umsetzende Controls (Status)', width: 60 }];
    ws.getRow(1).font = { bold: true };
    for (const r of data.rows) {
      const row = ws.addRow([r.code, r.title, r.is_control ? (r.applicable === false ? 'nein' : r.applicable ? 'ja' : 'offen') : '', r.justification ?? '', r.controls ?? '']);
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
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      const reqs = (await db.query(`SELECT q.* FROM requirement q WHERE q.framework_id = $1 AND q.is_control
        AND NOT EXISTS (SELECT 1 FROM control_requirement cr WHERE cr.requirement_id = q.id) ORDER BY q.sort_order`, [id])).rows;
      for (const q of reqs) {
        const ctype = Array.isArray(q.attributes?.control_type) ? q.attributes.control_type.join(', ') : null;
        const c = (await db.query(`INSERT INTO control (tenant_id, ref_code, name, description, control_type, implementation_status) VALUES ($1,$2,$3,$4,$5,'geplant') RETURNING id`,
          [s.tenantId, await nextRef(db, s.tenantId, 'CTL'), `${q.code} ${q.title}`, q.text, ctype])).rows[0];
        await db.query(`INSERT INTO control_requirement (tenant_id, control_id, requirement_id, coverage) VALUES ($1,$2,$3,'voll')`, [s.tenantId, c.id, q.id]);
      }
      await audit(db, s.tenantId, s.userId, 'framework', id, 'generate_controls', { count: reqs.length });
      return { created: reqs.length };
    });
  });

  app.get('/api/requirements', { preHandler: requireAuth }, async (req) => {
    const { q } = req.query as { q?: string };
    return withTenant(req.session!.tenantId, async (db) => (await db.query(`
      SELECT q.id, q.code, q.title, f.name AS framework_name FROM requirement q JOIN framework f ON f.id = q.framework_id
       WHERE q.is_control AND ($1::text IS NULL OR q.code ILIKE '%' || $1 || '%' OR q.title ILIKE '%' || $1 || '%')
       ORDER BY f.name, q.sort_order LIMIT 300`, [q || null])).rows);
  });

  app.get('/api/controls', { preHandler: requireAuth }, async (req) =>
    withTenant(req.session!.tenantId, async (db) => (await db.query(`
      SELECT c.*, p.name AS owner_name,
             (SELECT count(*) FROM control_implementation ci WHERE ci.control_id = c.id)::int AS impl_count,
             (SELECT round(avg(ci.fulfillment_pct)) FROM control_implementation ci WHERE ci.control_id = c.id)::int AS avg_fulfillment,
             (SELECT string_agg(q.code, ', ' ORDER BY q.sort_order) FROM control_requirement cr JOIN requirement q ON q.id = cr.requirement_id WHERE cr.control_id = c.id) AS requirement_codes,
             (SELECT count(*) FROM risk_control rc JOIN risk r ON r.id = rc.risk_id AND r.archived_at IS NULL WHERE rc.control_id = c.id)::int AS risk_count
        FROM control c LEFT JOIN person p ON p.id = c.owner_id
       WHERE c.archived_at IS NULL ORDER BY c.ref_code`)).rows));

  app.get('/api/controls/:id/full', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return withTenant(req.session!.tenantId, async (db) => {
      const control = (await db.query('SELECT * FROM control WHERE id = $1', [id])).rows[0];
      if (!control) return reply.code(404).send({ error: 'Nicht gefunden' });
      const requirements = (await db.query(`SELECT cr.*, q.code, q.title, q.text, q.purpose, q.guidance, f.name AS framework_name
        FROM control_requirement cr JOIN requirement q ON q.id = cr.requirement_id JOIN framework f ON f.id = q.framework_id WHERE cr.control_id = $1 ORDER BY f.name, q.sort_order`, [id])).rows;
      const implementations = (await db.query(`SELECT ci.*, a.name AS asset_name, a.ref_code AS asset_ref, g.name AS group_name, p.name AS responsible_name
        FROM control_implementation ci JOIN asset a ON a.id = ci.asset_id JOIN asset_group g ON g.id = a.group_id LEFT JOIN person p ON p.id = ci.responsible_id
        WHERE ci.control_id = $1 AND a.archived_at IS NULL ORDER BY a.ref_code`, [id])).rows;
      const risks = (await db.query(`SELECT rc.*, r.ref_code, r.title FROM risk_control rc JOIN risk r ON r.id = rc.risk_id WHERE rc.control_id = $1 AND r.archived_at IS NULL ORDER BY r.ref_code`, [id])).rows;
      const measures = (await db.query(`SELECT * FROM measure WHERE control_id = $1 AND archived_at IS NULL ORDER BY ref_code`, [id])).rows;
      return { control, requirements, implementations, risks, measures };
    });
  });

  // Control auf mehrere Schutzobjekte gleichzeitig ausrollen (repetitive Arbeit sparen)
  app.post('/api/controls/:id/rollout', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    const { asset_ids } = req.body as { asset_ids: string[] };
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      let n = 0;
      for (const a of asset_ids ?? []) {
        const r = await db.query(`INSERT INTO control_implementation (tenant_id, control_id, asset_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [s.tenantId, id, a]);
        n += r.rowCount ?? 0;
      }
      return { created: n };
    });
  });
}
