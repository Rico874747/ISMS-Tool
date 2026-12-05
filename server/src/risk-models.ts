import type { Db } from './db.js';

/**
 * Risikomodelle: Grösse (4x4, 5x5, 4x6), Versionen, Stufen mit Farbe, Farbe je Feld, Akzeptanzlinie.
 * Ein Modell, auf dem bereits Bewertungen beruhen, ist gesperrt; Aenderungen gehen dann nur ueber eine neue Version.
 */

export const MODEL_SIZES: Record<string, { l: number; i: number }> = { '4x4': { l: 4, i: 4 }, '5x5': { l: 5, i: 5 }, '4x6': { l: 4, i: 6 } };

export const DEFAULT_LEVELS = [
  { label: 'tief', color: '#2f9e44' }, { label: 'mittel', color: '#f59f00' },
  { label: 'hoch', color: '#f76707' }, { label: 'sehr hoch', color: '#e03131' },
];

const L_LABELS: Record<number, [string, string][]> = {
  4: [['selten', 'seltener als alle 10 Jahre'], ['möglich', 'alle 3 bis 10 Jahre'], ['wahrscheinlich', 'alle 1 bis 3 Jahre'], ['häufig', 'mehrmals pro Jahr']],
  5: [['sehr selten', 'seltener als alle 20 Jahre'], ['selten', 'alle 5 bis 20 Jahre'], ['möglich', 'alle 2 bis 5 Jahre'], ['wahrscheinlich', 'jährlich'], ['häufig', 'mehrmals pro Jahr']],
};
const I_LABELS: Record<number, [string, string][]> = {
  4: [['gering', 'kaum spürbar, intern behebbar'], ['mittel', 'spürbar, begrenzte Wirkung nach aussen'], ['hoch', 'erheblich, Kunden oder Behörden betroffen'], ['sehr hoch', 'existenzbedrohend oder schwere Personenschäden']],
  5: [['unbedeutend', 'keine spürbare Wirkung'], ['gering', 'intern behebbar'], ['mittel', 'spürbar, begrenzte Wirkung nach aussen'], ['hoch', 'erheblich, Kunden oder Behörden betroffen'], ['sehr hoch', 'existenzbedrohend']],
  6: [['unbedeutend', 'keine spürbare Wirkung'], ['gering', 'intern behebbar'], ['spürbar', 'begrenzte Wirkung nach aussen'], ['erheblich', 'Kunden oder Partner betroffen'], ['schwer', 'Behörden, Medien, hohe Folgekosten'], ['katastrophal', 'existenzbedrohend oder schwere Personenschäden']],
};
const SCALE_COLORS = ['#2f9e44', '#74b816', '#f59f00', '#f76707', '#e03131', '#c92a2a'];

export const DEFAULT_IMPACTS: [string, string][] = [['operational', 'Operativ'], ['legal', 'Rechtlich / Compliance'], ['financial', 'Finanziell'],
  ['reputation', 'Reputation'], ['privacy', 'Datenschutz / Privacy'], ['safety', 'Personenschäden']];

/** Standard-Matrix: Stufe nach Anteil am Maximal-Score (wie bisher 4x4: ab 4 mittel, ab 8 hoch, ab 12 sehr hoch) */
export function defaultMatrix(nl: number, ni: number) {
  const matrix: Record<string, string> = {};
  const max = nl * ni;
  for (let l = 1; l <= nl; l++) for (let i = 1; i <= ni; i++) {
    const r = (l * i) / max;
    matrix[`${l},${i}`] = r >= 0.75 ? 'sehr hoch' : r >= 0.5 ? 'hoch' : r >= 0.25 ? 'mittel' : 'tief';
  }
  return matrix;
}

const one = async (db: Db, sql: string, p: unknown[]) => (await db.query(sql, p)).rows[0];

async function newScale(db: Db, T: string, name: string, type: string, levels: [string, string][]) {
  const s = await one(db, `INSERT INTO scale (tenant_id, name, type) VALUES ($1,$2,$3) RETURNING id`, [T, name, type]);
  for (const [k, [label, description]] of levels.entries()) {
    const color = SCALE_COLORS[Math.round((k / Math.max(1, levels.length - 1)) * (SCALE_COLORS.length - 2))];
    await db.query(`INSERT INTO scale_level (tenant_id, scale_id, value, label, description, color) VALUES ($1,$2,$3,$4,$5,$6)`, [T, s.id, k + 1, label, description, color]);
  }
  return s.id as string;
}

/** Neues Modell in der gewaehlten Groesse (Entwurf oder aktiv) */
export async function createSizedModel(db: Db, T: string, o: { name: string; size: string; description?: string | null; status?: string; impacts?: [string, string][] }) {
  const sz = MODEL_SIZES[o.size];
  if (!sz) throw new Error('Unbekannte Matrixgrösse');
  const suffix = `(${o.size.replace('x', '×')})`;
  const lScale = await newScale(db, T, `Eintrittswahrscheinlichkeit ${suffix}`, 'likelihood', L_LABELS[sz.l]);
  const iScale = await newScale(db, T, `Auswirkung ${suffix}`, 'impact', I_LABELS[sz.i]);
  const appetite = Math.round(sz.l * sz.i * 0.375);
  const m = await one(db, `INSERT INTO risk_model (tenant_id, name, version, likelihood_scale_id, impact_scale_id, matrix, appetite_score, acceptance_authority, status, valid_from, level_defs, description)
    VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,current_date,$9,$10) RETURNING id`,
    [T, o.name, lScale, iScale, JSON.stringify(defaultMatrix(sz.l, sz.i)), appetite,
      JSON.stringify({ tief: 'Risk Owner', mittel: 'Risk Owner', hoch: 'CISO', 'sehr hoch': 'Geschäftsleitung' }), o.status ?? 'draft',
      JSON.stringify(DEFAULT_LEVELS), o.description ?? null]);
  for (const [k, [code, name]] of (o.impacts ?? DEFAULT_IMPACTS).entries()) {
    await db.query(`INSERT INTO impact_category (tenant_id, risk_model_id, code, name, sort_order) VALUES ($1,$2,$3,$4,$5)`, [T, m.id, code, name, k]);
  }
  return m.id as string;
}

/** Neue Version: Skalen, Kategorien und Matrix werden kopiert, damit die alte Version unveraendert bleibt */
export async function newModelVersion(db: Db, modelId: string) {
  const m = await one(db, `SELECT * FROM risk_model WHERE id = $1`, [modelId]);
  if (!m) throw new Error('Risikomodell nicht gefunden');
  const copyScale = async (id: string) => {
    const s = await one(db, `SELECT * FROM scale WHERE id = $1`, [id]);
    const n = await one(db, `INSERT INTO scale (tenant_id, name, type) VALUES (current_tenant(), $1, $2) RETURNING id`, [s.name, s.type]);
    const map = new Map<string, string>();
    for (const lv of (await db.query(`SELECT * FROM scale_level WHERE scale_id = $1 ORDER BY value`, [id])).rows) {
      const x = await one(db, `INSERT INTO scale_level (tenant_id, scale_id, value, label, description, color) VALUES (current_tenant(),$1,$2,$3,$4,$5) RETURNING id`,
        [n.id, lv.value, lv.label, lv.description, lv.color]);
      map.set(lv.id, x.id);
    }
    return { id: n.id as string, map };
  };
  const ls = await copyScale(m.likelihood_scale_id);
  const is = await copyScale(m.impact_scale_id);
  const base = m.base_model_id ?? m.id;
  const max = await one(db, `SELECT max(version)::int AS v FROM risk_model WHERE id = $1 OR base_model_id = $1`, [base]);
  const n = await one(db, `INSERT INTO risk_model (tenant_id, name, version, likelihood_scale_id, impact_scale_id, matrix, impact_aggregation, appetite_score, acceptance_authority,
      status, level_defs, cell_colors, acceptable_cells, base_model_id, description)
    VALUES (current_tenant(),$1,$2,$3,$4,$5,$6,$7,$8,'draft',$9,$10,$11,$12,$13) RETURNING id`,
    [m.name, (max?.v ?? m.version) + 1, ls.id, is.id, JSON.stringify(m.matrix), m.impact_aggregation, m.appetite_score, JSON.stringify(m.acceptance_authority),
      JSON.stringify(m.level_defs), JSON.stringify(m.cell_colors), m.acceptable_cells == null ? null : JSON.stringify(m.acceptable_cells), base, m.description]);
  for (const c of (await db.query(`SELECT * FROM impact_category WHERE risk_model_id = $1 ORDER BY sort_order`, [modelId])).rows) {
    const x = await one(db, `INSERT INTO impact_category (tenant_id, risk_model_id, code, name, weight, sort_order) VALUES (current_tenant(),$1,$2,$3,$4,$5) RETURNING id`,
      [n.id, c.code, c.name, c.weight, c.sort_order]);
    await db.query(`INSERT INTO impact_level_definition (tenant_id, impact_category_id, level_id, description)
      SELECT current_tenant(), $1, x.new_id, d.description FROM impact_level_definition d
        JOIN (SELECT unnest($3::uuid[]) AS old_id, unnest($4::uuid[]) AS new_id) x ON x.old_id = d.level_id
       WHERE d.impact_category_id = $2`, [x.id, c.id, [...is.map.keys()], [...is.map.values()]]);
  }
  return n.id as string;
}

/** Anzahl Bewertungen, die auf dem Modell beruhen (>0 = gesperrt) */
export async function modelUsage(db: Db, modelId: string) {
  return (await one(db, `SELECT count(*)::int AS n FROM risk_assessment a JOIN risk_analysis an ON an.id = a.risk_analysis_id WHERE an.risk_model_id = $1`, [modelId])).n as number;
}

/** Standard-Risikoanalyse anlegen, falls der Mandant noch keine hat */
export async function ensureDefaultRiskView(db: Db, T: string, name: string) {
  const v = await one(db, `SELECT id FROM risk_view WHERE tenant_id = $1 AND is_default AND archived_at IS NULL`, [T]);
  if (v) return v.id as string;
  const m = await one(db, `SELECT id FROM risk_model WHERE tenant_id = $1 ORDER BY status = 'active' DESC, version DESC LIMIT 1`, [T]);
  if (!m) return null;
  return (await one(db, `INSERT INTO risk_view (tenant_id, name, kind, risk_model_id, is_default) VALUES ($1,$2,'enterprise',$3,true) RETURNING id`,
    [T, `Cyber-Risiken ${name}`, m.id])).id as string;
}
