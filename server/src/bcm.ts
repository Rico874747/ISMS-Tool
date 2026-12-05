import type { Db } from './db.js';

/**
 * BCM-Werte: Prozesse (und Informationen) geben das Soll vor, Applikationen/Plattformen/Infrastrukturen liefern das Ist.
 * Das strengste Soll fliesst entlang der Abhaengigkeiten (Beziehungstypen mit Schutzbedarf-Vererbung) nach unten.
 * Zeitwerte: kleiner = strenger. MBCO (Prozent): groesser = strenger.
 */
export const PARAMS = ['mtpd', 'mbco', 'rto', 'rpo'] as const;
export type Param = (typeof PARAMS)[number];
export const PARAM_LABEL: Record<Param, string> = { mtpd: 'MTPD', mbco: 'MBCO', rto: 'RTO', rpo: 'RPO' };
const kindOf = (p: Param) => (p === 'mbco' ? 'mbco' : 'time');

interface Level { id: string; label: string; value: number; kind: string }
interface Src { level: Level; asset_id: string; ref_code: string; name: string }
export interface BcmValue {
  parameter: Param; applicable: boolean; role: 'target' | 'actual' | null;
  own: Level | null; inherited: Src | null; override: Level | null; override_reason: string | null;
  target: Level | null; actual: Level | null; gap: boolean; warnings: string[];
}

const stricter = (p: Param, a: Level, b: Level) => (kindOf(p) === 'mbco' ? (a.value >= b.value ? a : b) : (a.value <= b.value ? a : b));
const worse = (p: Param, actual: Level, target: Level) => (kindOf(p) === 'mbco' ? actual.value < target.value : actual.value > target.value);

export async function computeBcm(db: Db, onlyAsset?: string) {
  const levels = new Map<string, Level>(((await db.query('SELECT id, label, value::float AS value, kind FROM bcm_level')).rows as Level[]).map((l) => [l.id, l]));
  const assets = (await db.query(`SELECT a.id, a.ref_code, a.name, a.asset_group_id, g.name AS group_name FROM asset a JOIN asset_group g ON g.id = a.asset_group_id WHERE a.archived_at IS NULL`)).rows;
  const byId = new Map(assets.map((a) => [a.id, a]));
  const appl = new Map<string, 'target' | 'actual'>(); // groupId:param -> role
  for (const r of (await db.query('SELECT asset_group_id, parameter, role FROM bcm_applicability')).rows) appl.set(`${r.asset_group_id}:${r.parameter}`, r.role);
  const vals = new Map<string, any>(); // assetId:param
  for (const r of (await db.query('SELECT * FROM asset_bcm')).rows) vals.set(`${r.asset_id}:${r.parameter}`, r);
  const edges = (await db.query(`SELECT r.source_asset_id AS s, r.target_asset_id AS t FROM asset_relation r
    JOIN asset_relation_type rt ON rt.id = r.relation_type_id AND rt.propagates_protection_need`)).rows as { s: string; t: string }[];
  const down = new Map<string, string[]>();
  for (const e of edges) { if (!down.has(e.s)) down.set(e.s, []); down.get(e.s)!.push(e.t); }

  // Vererbtes Soll: von jedem Schutzobjekt mit eigenem Soll in die Tiefe (strengstes gewinnt)
  const inherited = new Map<string, Src>(); // assetId:param
  for (const p of PARAMS) {
    for (const a of assets) {
      if (appl.get(`${a.asset_group_id}:${p}`) !== 'target') continue;
      const lv = levels.get(vals.get(`${a.id}:${p}`)?.level_id);
      if (!lv) continue;
      const src: Src = { level: lv, asset_id: a.id, ref_code: a.ref_code, name: a.name };
      const seen = new Set<string>([a.id]);
      const queue = [...(down.get(a.id) ?? [])];
      while (queue.length) {
        const id = queue.shift()!;
        if (seen.has(id) || !byId.has(id)) continue;
        seen.add(id);
        const k = `${id}:${p}`;
        const cur = inherited.get(k);
        if (!cur || stricter(p, lv, cur.level) === lv && lv.value !== cur.level.value) inherited.set(k, src);
        queue.push(...(down.get(id) ?? []));
      }
    }
  }

  const result: Record<string, BcmValue[]> = {};
  for (const a of assets) {
    if (onlyAsset && a.id !== onlyAsset) continue;
    const list: BcmValue[] = [];
    for (const p of PARAMS) {
      const role = appl.get(`${a.asset_group_id}:${p}`) ?? null;
      const v = vals.get(`${a.id}:${p}`);
      const own = levels.get(v?.level_id) ?? null;
      const inh = inherited.get(`${a.id}:${p}`) ?? null;
      const override = levels.get(v?.target_override_level_id) ?? null;
      let target: Level | null = override;
      if (!target) {
        const ownTarget = role === 'target' ? own : null;
        target = ownTarget && inh ? stricter(p, ownTarget, inh.level) : ownTarget ?? inh?.level ?? null;
      }
      const actual = role === 'actual' ? own : null;
      const gap = !!(actual && target && worse(p, actual, target));
      list.push({ parameter: p, applicable: !!role, role, own, inherited: inh, override, override_reason: v?.override_reason ?? null, target, actual, gap, warnings: [] });
    }
    // Plausibilitaet: RTO-Soll <= MTPD
    const rto = list.find((x) => x.parameter === 'rto')!;
    const mtpd = list.find((x) => x.parameter === 'mtpd')!;
    if (rto.role === 'target' && rto.own && mtpd.own && rto.own.value > mtpd.own.value) rto.warnings.push(`RTO (${rto.own.label}) ist grösser als MTPD (${mtpd.own.label})`);
    for (const x of list) if (x.role === 'actual' && x.target && !x.actual) x.warnings.push(`Ist-Wert fehlt (Soll ${x.target.label})`);
    result[a.id] = list;
  }
  return { result, assets: byId };
}
