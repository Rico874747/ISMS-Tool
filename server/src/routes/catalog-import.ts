// Zwischenformat fuer Kataloge und Schreiben in die Datenbank. Eingelesen wird ueber OSCAL (src/catalog/oscal.ts).
import ExcelJS from 'exceljs';
import type { Db } from '../db.js';

export function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim();
    if ('text' in v) return String(v.text).trim();
    if ('result' in v) return String(v.result ?? '').trim();
  }
  return String(v).trim();
}

/* ------------------------------------------------------------------ *
 * Einheitliches Zwischenformat fuer alle Importquellen
 * ------------------------------------------------------------------ */
export interface CatalogItem {
  code: string;
  parent: string;            // Code des uebergeordneten Eintrags ('' = oberste Ebene)
  level: 'chapter' | 'section' | 'control';
  title: string;
  summary?: string;          // Kurzfassung
  description?: string;      // Beschreibung
  text?: string;
  purpose?: string;
  guidance?: string;
  other?: string;
  attributes: Record<string, string[]>;
  keyControl?: boolean;
  priority?: number;
  mandatory?: boolean;
  weight?: number;
  roles: { code: string; name: string; raci: 'R' | 'A' | 'C' | 'I' }[];
  custom?: Record<string, string>;   // weitere Spalten (Zusatzfelder)
}
export interface ParsedCatalog { format: string; framework?: string; version?: string; language: string; source?: string; items: CatalogItem[]; warnings: string[] }

/** Uebergeordnete Codes ableiten und pruefen */
export function finish(p: ParsedCatalog): ParsedCatalog {
  const codes = new Set<string>();
  const items: CatalogItem[] = [];
  for (const it of p.items) {
    if (codes.has(it.code)) { p.warnings.push(`Code ${it.code} doppelt, übersprungen`); continue; }
    codes.add(it.code);
    items.push(it);
  }
  for (const it of items) {
    if (!it.parent && it.code.includes('.')) {
      const parent = it.code.slice(0, it.code.lastIndexOf('.'));
      if (codes.has(parent)) it.parent = parent;
    }
    if (it.parent && !codes.has(it.parent)) { p.warnings.push(`${it.code}: übergeordneter Code ${it.parent} fehlt im Katalog`); it.parent = ''; }
  }
  // Natuerliche Reihenfolge (5, 5.1, 5.2, ..., 5.10, 6), sofern die Codes numerisch gegliedert sind
  if (items.every((i) => /^\d+(\.\d+)*$/.test(i.code))) {
    const key = (c: string) => c.split('.').map(Number);
    items.sort((a, b) => {
      const x = key(a.code), y = key(b.code);
      for (let i = 0; i < Math.max(x.length, y.length); i++) {
        if (x[i] === undefined) return -1;
        if (y[i] === undefined) return 1;
        if (x[i] !== y[i]) return x[i] - y[i];
      }
      return 0;
    });
  }
  p.items = items;
  return p;
}

/** 1) Eigene Importvorlage (Blatt «Katalog», Kopfzeile in Zeile 1) */
const SECTION: Record<string, 'text' | 'purpose' | 'guidance' | 'other'> = {
  massnahme: 'text', 'maßnahme': 'text', control: 'text', zweck: 'purpose', purpose: 'purpose', anleitung: 'guidance', guidance: 'guidance',
  'sonstige informationen': 'other', 'weitere informationen': 'other', 'other information': 'other',
};
/** Gegliederte Textzelle (Titel, Massnahme, Zweck, Anleitung ...) in Abschnitte teilen */
export function splitNormText(raw: string) {
  const out: { title: string; text: string; purpose: string; guidance: string; other: string } = { title: '', text: '', purpose: '', guidance: '', other: '' };
  let current: keyof typeof out = 'title';
  const buf: Record<string, string[]> = { title: [], text: [], purpose: [], guidance: [], other: [] };
  for (const line of raw.replace(/\r/g, '').split('\n')) {
    const key = SECTION[line.trim().toLowerCase()];
    if (key) { current = key; continue; }
    buf[current].push(line);
  }
  for (const k of Object.keys(buf) as (keyof typeof out)[]) out[k] = buf[k].join('\n').trim();
  return out;
}

/** 2) Massnahmen-Importvorlage des Kunden (Blatt «Einträge», Kopfzeile mit «Text D», Rollen R1..Rn, Blatt «Kapitel») */
export async function existingCodes(db: Db, versionId: string | null) {
  if (!versionId) return new Map<string, string>();
  return new Map((await db.query('SELECT id, code FROM requirement WHERE framework_version_id = $1', [versionId])).rows.map((r) => [r.code as string, r.id as string]));
}

export async function writeCatalog(db: Db, p: ParsedCatalog, target: { versionId?: string | null; name?: string; version?: string; publisher?: string }) {
  let versionId = target.versionId ?? null;
  if (!versionId) {
    const name = (target.name || p.framework || '').trim();
    if (!name) throw Object.assign(new Error('Name des Katalogs fehlt'), { statusCode: 400 });
    const version = (target.version || p.version || '1').trim();
    const code = name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    const fw = (await db.query('SELECT id FROM framework WHERE tenant_id = current_tenant() AND (code = $1 OR name = $2) LIMIT 1', [code, name])).rows[0]
      ?? (await db.query(`INSERT INTO framework (tenant_id, code, name, publisher, type) VALUES (current_tenant(),$1,$2,$3,'standard') RETURNING id`,
        [code, name, target.publisher || null])).rows[0];
    const v = (await db.query('SELECT id FROM framework_version WHERE framework_id = $1 AND version = $2', [fw.id, version])).rows[0]
      ?? (await db.query(`INSERT INTO framework_version (tenant_id, framework_id, version, status, source) VALUES (current_tenant(),$1,$2,'active',$3) RETURNING id`,
        [fw.id, version, p.source ?? p.format])).rows[0];
    versionId = v.id as string;
  }
  const ids = await existingCodes(db, versionId);
  const roleRows = (await db.query('SELECT code, name FROM org_role')).rows;
  const knownRoles = new Set(roleRows.map((r) => r.code));
  // Rollen aus OSCAL tragen eigene IDs: bestehende Rolle mit gleichem Namen wiederverwenden
  const byName = new Map(roleRows.map((r) => [String(r.name).trim().toLowerCase(), r.code as string]));
  for (const [i, it] of p.items.entries()) {
    const row = (await db.query(`INSERT INTO requirement (tenant_id, framework_version_id, code, level, is_key_control, priority, mandatory, weight, sort_order, is_certifiable, custom_fields)
      VALUES (current_tenant(),$1,$2,$3,coalesce($4::boolean, false),$5,coalesce($6::boolean, false),coalesce($7::numeric, 1),$8,$3 = 'control',$9)
      ON CONFLICT (framework_version_id, code) DO UPDATE SET level = EXCLUDED.level, is_key_control = EXCLUDED.is_key_control, priority = EXCLUDED.priority,
        mandatory = EXCLUDED.mandatory, weight = EXCLUDED.weight, sort_order = EXCLUDED.sort_order, custom_fields = EXCLUDED.custom_fields RETURNING id`,
      [versionId, it.code, it.level, it.keyControl ?? null, it.priority ?? null, it.mandatory ?? null, it.weight ?? null, i, JSON.stringify(it.custom ?? {})])).rows[0];
    ids.set(it.code, row.id);
    await db.query(`INSERT INTO requirement_text (requirement_id, language, tenant_id, title, text, purpose, guidance, other_information, summary, description)
      VALUES ($1,$2,current_tenant(),$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (requirement_id, language) DO UPDATE SET title = EXCLUDED.title, text = EXCLUDED.text, purpose = EXCLUDED.purpose,
        guidance = EXCLUDED.guidance, other_information = EXCLUDED.other_information, summary = EXCLUDED.summary, description = EXCLUDED.description`,
      [row.id, p.language, it.title, it.text || null, it.purpose || null, it.guidance || null, it.other || null, it.summary || null, it.description || null]);
    await db.query('DELETE FROM requirement_attribute WHERE requirement_id = $1', [row.id]);
    for (const [dim, values] of Object.entries(it.attributes)) {
      for (const v of values) await db.query(`INSERT INTO requirement_attribute (requirement_id, tenant_id, dimension, value) VALUES ($1,current_tenant(),$2,$3) ON CONFLICT DO NOTHING`, [row.id, dim, v]);
    }
    await db.query('DELETE FROM requirement_role_default WHERE requirement_id = $1', [row.id]);
    for (const r0 of it.roles) {
      const r = knownRoles.has(r0.code) ? r0 : { ...r0, code: byName.get((r0.name || '').trim().toLowerCase()) ?? r0.code };
      if (!knownRoles.has(r.code)) {
        await db.query(`INSERT INTO org_role (tenant_id, code, name) VALUES (current_tenant(),$1,$2) ON CONFLICT (tenant_id, code) DO NOTHING`, [r.code, r.name || r.code]);
        knownRoles.add(r.code); byName.set((r.name || r.code).trim().toLowerCase(), r.code);
      }
      await db.query(`INSERT INTO requirement_role_default (requirement_id, tenant_id, org_role_code, raci_type) VALUES ($1,current_tenant(),$2,$3) ON CONFLICT DO NOTHING`, [row.id, r.code, r.raci]);
    }
  }
  for (const it of p.items) {
    await db.query('UPDATE requirement SET parent_id = $1 WHERE id = $2', [it.parent ? ids.get(it.parent) ?? null : null, ids.get(it.code)]);
  }
  return versionId;
}
