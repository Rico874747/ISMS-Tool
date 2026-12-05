import type { Db } from './db.js';

/**
 * Kopiert Stammdaten (und auf Wunsch Kataloge und Controls) von einem Mandanten in einen anderen.
 * Neue IDs werden vergeben, Fremdschluessel auf kopierte Tabellen umgeschrieben.
 * Verweise auf Personen und Gesellschaften des Quellmandanten werden geleert.
 * Laeuft mit Plattformrechten (withAdmin), weil zwei Mandanten beteiligt sind.
 */

type Row = Record<string, any>;

/** Reihenfolge so, dass referenzierte Tabellen zuerst kommen. */
const MASTER_DATA = [
  'scale', 'scale_level', 'risk_model', 'impact_category', 'impact_level_definition',
  'classification_scheme', 'classification_dimension', 'org_role',
  'asset_group', 'asset_class', 'asset_field_definition', 'asset_relation_type', 'bcm_level', 'bcm_applicability',
  'hazard_catalog', 'hazard', 'scenario_template', 'import_profile',
];
const CATALOG = ['framework', 'framework_version', 'requirement', 'requirement_text', 'requirement_attribute', 'requirement_role_default'];
const CONTROLS = ['control', 'control_requirement', 'acceptance_criterion', 'control_applicability_rule', 'control_raci', 'control_hazard',
  'checklist', 'checklist_rule', 'checklist_item'];
/** Zeilen ohne jeden dieser Bezuege nach dem Umschreiben auslassen */
const NEEDS_ONE: Record<string, string[]> = { control_hazard: ['requirement_id', 'control_id'] };

const COPYABLE = new Set([...MASTER_DATA, ...CATALOG, ...CONTROLS]);

/** Verweise, die im Zielmandanten keinen Sinn ergeben (Personen, Gesellschaften). */
const CLEAR_REFS = new Set(['app_user', 'legal_entity', 'person', 'org_unit', 'file_object', 'tenant']);

export interface CopyOptions {
  masterData: boolean;
  catalogVersionIds: string[];
  controls: boolean;
}

export async function copyTenantContent(db: Db, src: string, dst: string, opt: CopyOptions) {
  const map = new Map<string, string>();
  const tables = [...(opt.masterData ? MASTER_DATA : []), ...(opt.catalogVersionIds.length ? CATALOG : []), ...(opt.controls ? CONTROLS : [])];
  const copySet = new Set(tables);
  const counts: Record<string, number> = {};

  for (const table of tables) {
    const fks = (await db.query(
      `SELECT a.attname AS col, rc.relname AS ref, a.attnotnull AS not_null
         FROM pg_constraint c JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_class rc ON rc.oid = c.confrelid
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND cl.relname = $1 AND cl.relnamespace = 'isms'::regnamespace`, [table])).rows as { col: string; ref: string; not_null: boolean }[];
    const colRows = (await db.query(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'isms' AND table_name = $1 AND is_generated = 'NEVER' ORDER BY ordinal_position`, [table])).rows;
    const cols = colRows.map((r) => r.column_name as string);
    const jsonCols = new Set(colRows.filter((r) => r.data_type === 'json' || r.data_type === 'jsonb').map((r) => r.column_name as string));

    const rows = await sourceRows(db, table, src, opt);
    const selfRefs: { id: string; col: string; old: string }[] = [];
    let n = 0;
    rowLoop: for (const row of rows) {
      const out: Row = { ...row, tenant_id: dst };
      if ('id' in row) { const id = crypto.randomUUID(); map.set(row.id, id); out.id = id; }
      for (const k of ['created_by', 'updated_by']) if (k in out) out[k] = null;
      for (const fk of fks) {
        const v = row[fk.col];
        if (fk.col === 'tenant_id' || v == null) continue;
        if (fk.ref === table) { out[fk.col] = null; selfRefs.push({ id: out.id, col: fk.col, old: v }); continue; }
        if (copySet.has(fk.ref) || COPYABLE.has(fk.ref)) {
          const m = map.get(v);
          if (m) out[fk.col] = m;
          else if (fk.not_null) continue rowLoop;   // Bezug wurde nicht mitkopiert
          else out[fk.col] = null;
        } else if (CLEAR_REFS.has(fk.ref)) {
          if (fk.not_null) continue rowLoop;
          out[fk.col] = null;
        }
      }
      if (NEEDS_ONE[table] && NEEDS_ONE[table].every((k) => out[k] == null)) { if (out.id) map.delete(row.id); continue; }
      const c = cols.filter((k) => k in out);
      await db.query(`INSERT INTO ${table} (${c.map((k) => `"${k}"`).join(',')}) VALUES (${c.map((_, i) => `$${i + 1}`).join(',')})`,
        c.map((k) => (jsonCols.has(k) && out[k] != null ? JSON.stringify(out[k]) : out[k])));
      n++;
    }
    for (const s of selfRefs) {
      const m = map.get(s.old);
      if (m) await db.query(`UPDATE ${table} SET "${s.col}" = $1 WHERE id = $2`, [m, s.id]);
    }
    counts[table] = n;
  }

  if (opt.masterData) counts.report_layout = await copyReportLayouts(db, src, dst);

  if (opt.controls) {
    // Laufnummern weiterfuehren, damit neue Controls keine Nummern doppelt vergeben
    await db.query(`INSERT INTO ref_counter (tenant_id, prefix, last) SELECT $2, prefix, last FROM ref_counter WHERE tenant_id = $1 AND prefix = 'CTL'
      ON CONFLICT (tenant_id, prefix) DO UPDATE SET last = greatest(ref_counter.last, EXCLUDED.last)`, [src, dst]);
  }
  return counts;
}

async function sourceRows(db: Db, table: string, src: string, opt: CopyOptions): Promise<Row[]> {
  const v = opt.catalogVersionIds;
  const q = async (sql: string, p: unknown[] = [src]) => (await db.query(sql, p)).rows;
  switch (table) {
    case 'scale_level': return q(`SELECT * FROM scale_level WHERE tenant_id = $1 ORDER BY value`);
    case 'framework': return q(`SELECT DISTINCT f.* FROM framework f JOIN framework_version fv ON fv.framework_id = f.id WHERE fv.id = ANY($2) AND f.tenant_id = $1`, [src, v]);
    case 'framework_version': return q(`SELECT * FROM framework_version WHERE id = ANY($2) AND tenant_id = $1`, [src, v]);
    case 'requirement': return q(`SELECT * FROM requirement WHERE framework_version_id = ANY($2) AND tenant_id = $1 ORDER BY sort_order`, [src, v]);
    case 'requirement_text': case 'requirement_attribute': case 'requirement_role_default':
      return q(`SELECT x.* FROM ${table} x JOIN requirement r ON r.id = x.requirement_id WHERE r.framework_version_id = ANY($2) AND r.tenant_id = $1`, [src, v]);
    case 'control': return q(`SELECT * FROM control WHERE tenant_id = $1 AND archived_at IS NULL ORDER BY ref_code`);
    case 'checklist': return q(`SELECT * FROM checklist WHERE tenant_id = $1 AND is_template AND archived_at IS NULL`);
    case 'checklist_rule': case 'checklist_item':
      return q(`SELECT x.* FROM ${table} x JOIN checklist c ON c.id = x.checklist_id WHERE c.tenant_id = $1 AND c.is_template AND c.archived_at IS NULL`);
    default: return q(`SELECT * FROM ${table} WHERE tenant_id = $1`);
  }
}

/** Berichtsvorlagen samt Logos, Schriften und Zuordnung je Berichtsart uebernehmen (Datei-IDs in den Einstellungen umschreiben) */
async function copyReportLayouts(db: Db, src: string, dst: string): Promise<number> {
  const layouts = (await db.query(`SELECT * FROM report_layout WHERE tenant_id = $1`, [src])).rows;
  if (!layouts.length) return 0;
  const ids = new Map<string, string>();
  for (const img of (await db.query(`SELECT * FROM report_image WHERE tenant_id = $1`, [src])).rows) {
    const used = layouts.some((l) => JSON.stringify(l.settings).includes(img.id));
    if (!used) continue;
    const id = crypto.randomUUID();
    ids.set(img.id, id);
    await db.query(`INSERT INTO report_image (id, tenant_id, filename, mime_type, data, sha256, license_confirmed_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, dst, img.filename, img.mime_type, img.data, img.sha256, img.license_confirmed_at]);
  }
  const layoutIds = new Map<string, string>();
  for (const l of layouts) {
    let json = JSON.stringify(l.settings);
    for (const [o, n] of ids) json = json.split(o).join(n);
    const id = crypto.randomUUID();
    layoutIds.set(l.id, id);
    await db.query(`INSERT INTO report_layout (id, tenant_id, name, description, is_default, settings) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (tenant_id, name) DO NOTHING`, [id, dst, l.name, l.description, l.is_default, json]);
  }
  for (const a of (await db.query(`SELECT * FROM report_layout_assignment WHERE tenant_id = $1`, [src])).rows) {
    await db.query(`INSERT INTO report_layout_assignment (tenant_id, report_type, layout_id) SELECT $1, $2, $3 WHERE EXISTS (SELECT 1 FROM report_layout WHERE id = $3)
      ON CONFLICT DO NOTHING`, [dst, a.report_type, layoutIds.get(a.layout_id)]);
  }
  return layouts.length;
}
