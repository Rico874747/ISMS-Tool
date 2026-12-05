import ExcelJS from 'exceljs';
import type { Db } from '../db.js';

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
  wb.creator = 'LUEG';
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

const ISO_DIMENSIONS: Record<string, string> = {
  attr_control_type: 'Control type', attr_properties: 'Information security properties', attr_concepts: 'Cybersecurity concepts',
  attr_capabilities: 'Operational capabilities', attr_domains: 'Security domains',
};
const yes = (s: string) => /^(ja|yes|y|j|x|true|1)$/i.test(s.trim());
const num = (s: string) => (s.trim() === '' || isNaN(Number(s.replace(',', '.'))) ? undefined : Number(s.replace(',', '.')));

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
function parseOwnTemplate(ws: ExcelJS.Worksheet): ParsedCatalog {
  const colIdx: Record<string, number> = {};
  ws.getRow(1).eachCell((cell, col) => {
    const h = cellText(cell.value).toLowerCase();
    const def = COLUMNS.find((c) => (c.aliases as readonly string[]).includes(h) || c.label.toLowerCase() === h);
    if (def && !colIdx[def.key]) colIdx[def.key] = col;
  });
  if (!colIdx.code || !colIdx.title) throw new Error('Spalten «Code» und «Titel» wurden in Zeile 1 nicht gefunden');
  const out: ParsedCatalog = { format: 'Importvorlage ISMS-Tool', language: 'de', items: [], warnings: [] };
  let noTitle = 0;
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const get = (k: string) => (colIdx[k] ? cellText(r.getCell(colIdx[k]).value) : '');
    const code = get('code');
    const title = get('title');
    if (!code && !title) return;
    if (!code) { out.warnings.push(`Zeile ${n}: kein Code, übersprungen`); return; }
    if (!title) { noTitle++; return; }
    const attributes: Record<string, string[]> = {};
    for (const [k, dim] of Object.entries(ISO_DIMENSIONS)) {
      const v = get(k).split(/[,;\n]/).map((x) => x.trim().replace(/^#/, '')).filter(Boolean);
      if (v.length) attributes[dim] = v;
    }
    const isChapter = /^(kapitel|chapter|abschnitt|section)$/i.test(get('level'));
    out.items.push({ code, parent: get('parent'), level: isChapter ? 'chapter' : 'control', title, text: get('text'), purpose: get('purpose'),
      guidance: get('guidance'), other: get('other'), attributes, roles: [] });
  });
  if (noTitle) out.warnings.unshift(`${noTitle} Zeilen ohne Titel übersprungen (noch nicht ausgefüllt)`);
  return out;
}

/** Abschnitte im Normtext: «Massnahme», «Zweck», «Anleitung», «Sonstige Informationen» (de) bzw. Control, Purpose, Guidance, Other information (en) */
const SECTION: Record<string, 'text' | 'purpose' | 'guidance' | 'other'> = {
  massnahme: 'text', 'maßnahme': 'text', control: 'text', zweck: 'purpose', purpose: 'purpose', anleitung: 'guidance', guidance: 'guidance',
  'sonstige informationen': 'other', 'weitere informationen': 'other', 'other information': 'other',
};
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
function parseCustomerTemplate(wb: ExcelJS.Workbook, language: string): ParsedCatalog {
  const ws = wb.worksheets.find((w) => /eintr/i.test(w.name)) ?? wb.worksheets.find((w) => findHeaderRow(w) > 0)!;
  const headerRow = findHeaderRow(ws);
  if (!headerRow) throw new Error('Kopfzeile mit «Text D» wurde nicht gefunden');
  const L = language === 'en' ? 'E' : 'D';
  const col: Record<string, number> = {};
  const roleCols: { col: number; code: string; name: string }[] = [];
  ws.getRow(headerRow).eachCell((cell, c) => {
    const h = cellText(cell.value);
    if (/^R\d+$/i.test(h)) roleCols.push({ col: c, code: h.toUpperCase(), name: cellText(ws.getRow(headerRow + 1).getCell(c).value) || h });
    else if (!col[h.toLowerCase()]) col[h.toLowerCase()] = c;
  });
  const need = ['kapitelnr.', 'msnnr.', `text ${L.toLowerCase()}`];
  for (const n of need) if (!col[n]) throw new Error(`Spalte «${n}» fehlt in der Vorlage`);
  const out: ParsedCatalog = { format: 'Massnahmen-Importvorlage (Kunde)', language, items: [], warnings: [] };

  // Kapitel aus dem Blatt «Kapitel»
  const kap = wb.worksheets.find((w) => /^kapitel/i.test(w.name));
  const chapters = new Map<string, string>();
  if (kap) {
    const kc: Record<string, number> = {};
    kap.getRow(1).eachCell((cell, c) => { kc[cellText(cell.value).toLowerCase()] = c; });
    kap.eachRow((r, n) => {
      if (n === 1 || !kc.kap_nr) return;
      const nr = cellText(r.getCell(kc.kap_nr).value);
      const title = cellText(r.getCell(kc[`kap_text${L.toLowerCase()}`] ?? kc.kap_textd).value);
      if (nr && cellText(r.getCell(kc.aktion ?? 1).value).toUpperCase() !== 'D') chapters.set(nr, title || `Kapitel ${nr}`);
    });
  }
  const g = (r: ExcelJS.Row, name: string) => (col[name] ? cellText(r.getCell(col[name]).value) : '');
  const controls: CatalogItem[] = [];
  ws.eachRow((r, n) => {
    if (n <= headerRow + 1) return;
    const action = g(r, 'aktion').toUpperCase();
    const kapNr = g(r, 'kapitelnr.');
    const sub = g(r, "u'kapnr.");
    const nr = g(r, 'msnnr.');
    if (!kapNr || !nr) return;
    if (action === 'D') { out.warnings.push(`Zeile ${n}: Aktion «D» (löschen) wird nicht importiert`); return; }
    const raw = g(r, `text ${L.toLowerCase()}`);
    const parts = splitNormText(raw);
    const title = parts.title.split('\n')[0] || g(r, `kurztext ${L.toLowerCase()}`).split('\n')[0];
    if (!title) { out.warnings.push(`Zeile ${n}: kein Titel, übersprungen`); return; }
    const attributes: Record<string, string[]> = {};
    for (const line of g(r, `hilfetext ${L.toLowerCase()}`).split('\n')) {
      const m = line.match(/^\s*([^:#]+):\s*(#.*)$/);
      if (m) attributes[m[1].trim()] = m[2].split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean);
    }
    const roles: CatalogItem['roles'] = [];
    for (const rc of roleCols) {
      const v = cellText(r.getCell(rc.col).value).toUpperCase();
      // «D» = Durchfuehrung -> RACI «R»; R/A/C/I werden direkt uebernommen
      const raci = v === 'D' ? 'R' : (['R', 'A', 'C', 'I'].includes(v) ? v : null);
      if (raci) roles.push({ code: rc.code, name: rc.name, raci: raci as 'R' });
    }
    if (!chapters.has(kapNr)) chapters.set(kapNr, `Kapitel ${kapNr}`);
    controls.push({ code: [kapNr, sub, nr].filter(Boolean).join('.'), parent: sub ? `${kapNr}.${sub}` : kapNr, level: 'control', title,
      text: parts.text, purpose: parts.purpose, guidance: parts.guidance, other: parts.other, attributes,
      keyControl: yes(g(r, 'key control')), priority: num(g(r, 'prio')), mandatory: yes(g(r, 'muss')), weight: num(g(r, 'gewicht')), roles });
  });
  for (const [code, title] of chapters) out.items.push({ code, parent: '', level: 'chapter', title, attributes: {}, roles: [] });
  // Unterkapitel ohne eigene Zeile anlegen
  for (const c of controls) {
    if (c.parent.includes('.') && !out.items.some((i) => i.code === c.parent)) {
      out.items.push({ code: c.parent, parent: c.parent.split('.')[0], level: 'section', title: `Abschnitt ${c.parent}`, attributes: {}, roles: [] });
    }
  }
  out.items.push(...controls);
  return out;
}

function findHeaderRow(ws: ExcelJS.Worksheet) {
  for (let i = 1; i <= Math.min(15, ws.rowCount); i++) {
    let hit = false;
    ws.getRow(i).eachCell((c) => { if (/^text [de]$/i.test(cellText(c.value))) hit = true; });
    if (hit) return i;
  }
  return 0;
}

/** 3) JSON (Format des Projekts: framework, version, language, chapters, requirements) */
function parseJson(buf: Buffer): ParsedCatalog {
  const d = JSON.parse(buf.toString('utf8'));
  if (!Array.isArray(d.requirements)) throw new Error('JSON ohne Liste «requirements»');
  const out: ParsedCatalog = { format: 'JSON', framework: d.framework, version: d.version, language: d.language ?? 'de', source: d.source, items: [], warnings: [] };
  const chapters: Record<string, string> = Array.isArray(d.chapters)
    ? Object.fromEntries(d.chapters.map((c: { code: string; title: string }) => [c.code, c.title])) : (d.chapters ?? {});
  for (const [code, title] of Object.entries(chapters)) out.items.push({ code, parent: '', level: 'chapter', title: String(title), attributes: {}, roles: [] });
  for (const r of d.requirements) {
    const bool = (v: unknown) => (typeof v === 'boolean' ? v : typeof v === 'string' ? yes(v) : undefined);
    out.items.push({
      code: String(r.code), parent: String(r.parent ?? r.chapter ?? ''), level: r.level ?? 'control', title: r.title,
      text: r.text ?? r.control, purpose: r.purpose, guidance: r.guidance, other: r.other_information ?? r.other,
      attributes: r.attributes ?? {}, keyControl: bool(r.key_control), priority: r.priority != null ? Number(r.priority) : undefined,
      mandatory: bool(r.mandatory), weight: r.weight != null ? Number(r.weight) : undefined,
      roles: (r.roles ?? []).map((x: { id?: string; code?: string; name: string; raci: string }) => ({ code: x.code ?? x.id, name: x.name, raci: x.raci === 'D' ? 'R' : x.raci })),
    });
  }
  return out;
}

/** Erkennt das Format anhand des Inhalts */
export async function parseAny(buf: Buffer, filename: string, language = 'de'): Promise<ParsedCatalog> {
  if (/\.json$/i.test(filename) || buf.subarray(0, 1).toString() === '{') return finish(parseJson(buf));
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new Error('Die Datei ist keine gültige Excel-Datei (.xlsx) oder JSON-Datei'); }
  const customer = wb.worksheets.find((w) => findHeaderRow(w) > 0);
  if (customer) return finish(parseCustomerTemplate(wb, language));
  const ws = wb.getWorksheet('Katalog') ?? wb.worksheets.find((w) => w.rowCount > 1) ?? wb.worksheets[0];
  if (!ws) throw new Error('Die Datei enthält kein Tabellenblatt');
  return finish(parseOwnTemplate(ws));
}

/* ------------------------------------------------------------------ *
 * In die Datenbank schreiben (framework -> framework_version -> requirement, Texte, Attribute, Rollen)
 * ------------------------------------------------------------------ */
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
  const knownRoles = new Set((await db.query('SELECT code FROM org_role')).rows.map((r) => r.code));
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
    for (const r of it.roles) {
      if (!knownRoles.has(r.code)) {
        await db.query(`INSERT INTO org_role (tenant_id, code, name) VALUES (current_tenant(),$1,$2) ON CONFLICT (tenant_id, code) DO NOTHING`, [r.code, r.name || r.code]);
        knownRoles.add(r.code);
      }
      await db.query(`INSERT INTO requirement_role_default (requirement_id, tenant_id, org_role_code, raci_type) VALUES ($1,current_tenant(),$2,$3) ON CONFLICT DO NOTHING`, [row.id, r.code, r.raci]);
    }
  }
  for (const it of p.items) {
    await db.query('UPDATE requirement SET parent_id = $1 WHERE id = $2', [it.parent ? ids.get(it.parent) ?? null : null, ids.get(it.code)]);
  }
  return versionId;
}
