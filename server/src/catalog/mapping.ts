// Katalogimport mit Spaltenzuordnung: Excel pruefen, Zuordnung vorschlagen, anwenden.
// Die Zuordnung wird als Importprofil gespeichert und beim naechsten Import an den Spaltenkoepfen erkannt.
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { cellText, splitNormText, finish, type CatalogItem, type ParsedCatalog } from '../routes/catalog-import.js';

/** Woher ein Textfeld kommt und wie die Zelle gelesen wird */
export interface FieldSource {
  column: number;                       // 1-basiert
  mode: 'whole' | 'first_line' | 'without_first_line' | 'section';  // section = Abschnitt einer gegliederten Zelle
  section?: 'title' | 'text' | 'purpose' | 'guidance' | 'other';    // bei mode «section»
}
export type TextField = 'title' | 'summary' | 'description' | 'text' | 'purpose' | 'guidance' | 'other';
export const TEXT_FIELDS: { key: TextField; label: string }[] = [
  { key: 'title', label: 'Titel' },
  { key: 'summary', label: 'Kurzfassung' },
  { key: 'description', label: 'Beschreibung' },
  { key: 'text', label: 'Massnahme / Anforderungstext' },
  { key: 'purpose', label: 'Zweck' },
  { key: 'guidance', label: 'Anleitung / Umsetzungshinweise' },
  { key: 'other', label: 'Weitere Informationen' },
];

export interface StructureSheet { sheet: string; headerRow: number; codeColumns: number[]; titleColumn: number; actionColumn?: number | null }

export interface Mapping {
  sheet: string;
  headerRow: number;
  dataStartRow: number;
  language: 'de' | 'en';
  code: { columns: number[]; dropTrailingZero: boolean; dashPart?: 'whole' | 'before' | 'after'; lastSeparator?: '.' | '-' };  // lastSeparator: «ID.AM-1» statt «ID.AM.1»  // «1-ID»: ganz, «1» oder «ID»
  actionColumn?: number | null;          // Zeilen mit «D» (loeschen) werden uebersprungen
  fields: Partial<Record<TextField, FieldSource | null>>;
  titleFromStructure: boolean;           // Titel aus dem Gliederungsblatt, wenn vorhanden
  stripRepeatedTitles: boolean;          // Ueberschriften am Textanfang entfernen, wenn sie Titel von Kapitel/Eintrag sind
  attributesColumn?: number | null;      // Zeilen «Dimension: #Wert, #Wert»
  roleColumns: number[];                 // R1..Rn; Wert D = R (Durchfuehrung), R/A/C/I direkt
  roleNameRow?: number | null;           // Zeile mit den Rollennamen (z.B. unter der Kopfzeile)
  flags: { keyControl?: number | null; priority?: number | null; mandatory?: number | null; weight?: number | null };
  extraColumns: number[];                // als Zusatzfelder mitnehmen
  structure: StructureSheet[];           // Kapitel / Unterkapitel aus weiteren Blaettern
}

export interface ColumnInfo { index: number; header: string; sub: string; samples: string[] }
export interface SheetInfo { name: string; rows: number; headerRow: number; dataStartRow: number; columns: ColumnInfo[] }

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/[’`]/g, "'").trim();
const yes = (s: string) => /^(ja|yes|y|j|x|true|1)$/i.test(s.trim());
const num = (s: string) => (s.trim() === '' || isNaN(Number(s.replace(',', '.'))) ? undefined : Number(s.replace(',', '.')));

/* ------------------------------------------------------------------ Datei pruefen */

function detectHeaderRow(ws: ExcelJS.Worksheet) {
  let best = 1, bestScore = -1;
  for (let i = 1; i <= Math.min(20, ws.rowCount); i++) {
    let score = 0;
    ws.getRow(i).eachCell((c) => { const t = cellText(c.value); if (t && t.length <= 40 && !/^\d+([.,]\d+)?$/.test(t)) score++; });
    if (score > bestScore) { best = i; bestScore = score; }
  }
  return best;
}

/** Zeile unter der Kopfzeile, die nur Erklaerungen enthaelt (z.B. «(numerisch)» oder Rollennamen)? */
function isDescriptionRow(ws: ExcelJS.Worksheet, row: number) {
  let paren = 0, filled = 0;
  ws.getRow(row).eachCell((c) => { const t = cellText(c.value); if (!t) return; filled++; if (/^\(.*\)$|^[A-Z]=|ja\/nein|^\d-\d$/i.test(t)) paren++; });
  return filled > 0 && paren >= 2;
}

export async function loadWorkbook(buf: Buffer) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw Object.assign(new Error('Die Datei ist keine gültige Excel-Datei (.xlsx)'), { statusCode: 400 }); }
  return wb;
}

export function inspect(wb: ExcelJS.Workbook): SheetInfo[] {
  return wb.worksheets.filter((ws) => ws.rowCount > 0).map((ws) => {
    const headerRow = detectHeaderRow(ws);
    const dataStartRow = isDescriptionRow(ws, headerRow + 1) ? headerRow + 2 : headerRow + 1;
    const columns: ColumnInfo[] = [];
    const head = ws.getRow(headerRow);
    const maxCol = Math.max(head.cellCount, ws.columnCount);
    for (let c = 1; c <= maxCol; c++) {
      const header = cellText(head.getCell(c).value);
      const samples: string[] = [];
      for (let r = dataStartRow; r <= ws.rowCount && samples.length < 3; r++) {
        const t = cellText(ws.getRow(r).getCell(c).value);
        if (t) samples.push(t.length > 160 ? `${t.slice(0, 160)}…` : t);
      }
      if (!header && !samples.length) continue;
      columns.push({ index: c, header: header || `Spalte ${c}`, sub: dataStartRow > headerRow + 1 ? cellText(ws.getRow(headerRow + 1).getCell(c).value) : '', samples });
    }
    return { name: ws.name, rows: ws.rowCount, headerRow, dataStartRow, columns };
  });
}

export function signatureOf(sheet: SheetInfo) {
  return sheet.columns.map((c) => norm(c.header)).filter((h) => h && !/^spalte \d+$/.test(h));
}

const DASH_CODE = /^\d+\s*-\s*[A-Za-z]{1,4}$/;
const SECTIONED = /\n\s*(massnahme|maßnahme|zweck|anleitung|control|purpose|guidance)\s*\n/i;

/** Fingerabdruck einer Datei fuer die Wiedererkennung von Profilen: Spaltenkoepfe plus Merkmale
 *  (Blattname, Art der Nummern, gegliederte Textzelle). Merkmale muessen exakt passen, Spaltenkoepfe zu 80 %. */
export function fingerprint(sheets: SheetInfo[], m: Mapping): string[] {
  const main = sheets.find((s) => s.name === m.sheet);
  if (!main) return [];
  const col = (i?: number | null) => main.columns.find((c) => c.index === i);
  const codeSamples = m.code.columns.flatMap((c) => col(c)?.samples ?? []);
  const textCol = m.fields.text?.column ?? m.fields.summary?.column ?? m.fields.title?.column;
  return [...signatureOf(main), `#sheet:${norm(main.name)}`,
    `#codes:${codeSamples.some((v) => DASH_CODE.test(v)) ? 'dash' : 'plain'}`,
    `#text:${(col(textCol)?.samples ?? []).some((v) => SECTIONED.test(v)) ? 'sectioned' : 'plain'}`];
}

/** Passt ein gespeicherter Fingerabdruck? Liefert Trefferquote 0..1 */
export function fingerprintScore(saved: string[], current: string[]) {
  const cur = new Set(current);
  const marks = saved.filter((x) => x.startsWith('#'));
  if (marks.some((x) => !cur.has(x))) return 0;
  const a = saved.filter((x) => !x.startsWith('#')), b = current.filter((x) => !x.startsWith('#'));
  if (!a.length) return 0;
  return a.filter((h) => cur.has(h)).length / Math.max(a.length, b.length);
}

/* ------------------------------------------------------------------ Zuordnung vorschlagen */

export function suggest(sheets: SheetInfo[], language: 'de' | 'en' = 'de'): Mapping {
  const L = language === 'en' ? 'e' : 'd';
  // Hauptblatt: «Einträge» oder das Blatt mit den meisten Zeilen
  const main = sheets.find((s) => /eintr|katalog|controls|anforderung|massnahmen/i.test(s.name)) ?? [...sheets].sort((a, b) => b.rows - a.rows)[0];
  const find = (re: RegExp, s: SheetInfo = main) => s.columns.find((c) => re.test(norm(c.header)))?.index ?? null;
  const codeCols = [find(/^kapitel ?nr\.?$|^kap_?nr$/), find(/^u'?kap(itel)? ?nr\.?$|^unt_?nr$/), find(/^msn ?nr\.?$|^massnahmen ?nr\.?$/)].filter((x): x is number => !!x);
  const single = find(/^(code|id|nr\.?|nummer|control-id)$/);
  const textCol = find(new RegExp(`^text ${L}$`)) ?? find(/^(control-text|text|anforderung|massnahmentext)$/);
  const shortCol = find(new RegExp(`^kurztext ${L}$`)) ?? find(/^kurztext$/);
  const helpCol = find(new RegExp(`^hilfetext ${L}$`));
  const titleCol = find(/^(titel|title|name|bezeichnung)$/);
  // Ist die Textspalte in Abschnitte gegliedert (Massnahme / Zweck / Anleitung)?
  const textSamples = main.columns.find((c) => c.index === textCol)?.samples ?? [];
  const sectioned = textSamples.some((t) => SECTIONED.test(t));
  const fields: Mapping['fields'] = {};
  if (titleCol) fields.title = { column: titleCol, mode: 'whole' };
  else if (textCol) fields.title = sectioned ? { column: textCol, mode: 'section', section: 'title' } : { column: textCol, mode: 'first_line' };
  if (textCol) {
    if (sectioned) {
      fields.text = { column: textCol, mode: 'section', section: 'text' };
      fields.purpose = { column: textCol, mode: 'section', section: 'purpose' };
      fields.guidance = { column: textCol, mode: 'section', section: 'guidance' };
      fields.other = { column: textCol, mode: 'section', section: 'other' };
    } else if (/^(control-text|anforderung|massnahmentext)$/.test(norm(main.columns.find((c) => c.index === textCol)?.header ?? ''))) fields.text = { column: textCol, mode: 'whole' };
    else fields.summary = { column: textCol, mode: titleCol ? 'whole' : 'without_first_line' };
  }
  if (shortCol) fields.description = { column: shortCol, mode: titleCol || sectioned ? 'whole' : 'without_first_line' };
  for (const [k, re] of [['purpose', /^zweck|purpose$/], ['guidance', /^(umsetzungshinweise?|anleitung|guidance)$/], ['other', /^(weitere informationen|other information)$/]] as const) {
    const c = find(re);
    if (c && !fields[k]) fields[k] = { column: c, mode: 'whole' };
  }
  const roleColumns = main.columns.filter((c) => /^r\d+$/i.test(c.header.trim())).map((c) => c.index);
  // Gliederungsblaetter: Kapitel, Unterkapitel
  const structure: StructureSheet[] = sheets.filter((s) => s !== main && /kapitel|chapter|gliederung|abschnitt/i.test(s.name)).map((s) => {
    const codeColumns = s.columns.filter((c) => /(^|_)nr\.?$/i.test(norm(c.header))).map((c) => c.index);
    const title = s.columns.find((c) => new RegExp(`text_?${L}$`, 'i').test(norm(c.header)))?.index ?? s.columns.find((c) => /text|titel|title/i.test(c.header))?.index ?? 0;
    return { sheet: s.name, headerRow: s.headerRow, codeColumns, titleColumn: title, actionColumn: s.columns.find((c) => /^aktion$/i.test(c.header))?.index ?? null };
  }).filter((s) => s.codeColumns.length && s.titleColumn).sort((a, b) => a.codeColumns.length - b.codeColumns.length);
  return {
    sheet: main.name, headerRow: main.headerRow, dataStartRow: main.dataStartRow, language,
    code: { columns: codeCols.length ? codeCols : single ? [single] : [], dropTrailingZero: codeCols.length > 1,
      dashPart: codeCols.some((c) => main.columns.find((x) => x.index === c)?.samples.some((v) => DASH_CODE.test(v))) ? 'after' : 'whole' },
    actionColumn: find(/^aktion$/),
    fields,
    titleFromStructure: structure.length > 0,
    stripRepeatedTitles: true,
    attributesColumn: helpCol,
    roleColumns,
    roleNameRow: roleColumns.length && main.dataStartRow > main.headerRow + 1 ? main.headerRow + 1 : null,
    flags: { keyControl: find(/^key control$|^schlüsselcontrol$/), priority: find(/^prio(rität)?$/), mandatory: find(/^muss$|^mandatory$/), weight: find(/^gewicht$|^weight$/) },
    extraColumns: [],
    structure,
  };
}

/* ------------------------------------------------------------------ Zuordnung anwenden */

function readField(raw: string, src: FieldSource): string {
  if (!raw) return '';
  const lines = raw.replace(/\r/g, '').split('\n');
  switch (src.mode) {
    case 'first_line': return (lines.find((l) => l.trim()) ?? '').trim();
    case 'without_first_line': { const i = lines.findIndex((l) => l.trim()); return lines.slice(i + 1).join('\n').trim(); }
    case 'section': { const p = splitNormText(raw); return src.section === 'title' ? p.title.split('\n')[0].trim() : (p[src.section ?? 'text'] ?? '').trim(); }
    default: return raw.trim();
  }
}

/** Ueberschriften am Textanfang entfernen, die nur Titel wiederholen */
function stripTitles(text: string, titles: string[]) {
  const t = titles.filter(Boolean).map(norm);
  const same = (line: string) => { const l = norm(line); return !!l && t.some((x) => x === l || (Math.abs(x.length - l.length) <= 2 && x.length > 12 && editDistance(x, l) <= 2)); };
  const lines = text.split('\n');
  while (lines.length > 1 && same(lines[0])) lines.shift();
  return lines.join('\n').trim();
}

/** Levenshtein-Distanz (fuer kleine Tippfehler in wiederholten Ueberschriften, z.B. «Assest» statt «Asset») */
function editDistance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Titel aus dem Text: erster Satz, hoechstens 120 Zeichen an einer Wortgrenze */
export function autoTitle(text: string) {
  const flat = text.replace(/\s+/g, ' ').trim();
  // Satzende: . ! ? gefolgt von Grossbuchstabe oder Textende, nicht nach Abkuerzungen wie «z. B.», «inkl.», «bzw.»
  let sentence = flat;
  for (const m of flat.matchAll(/[.!?](?=\s+[A-ZÄÖÜ]|\s*$)/g)) {
    const word = (flat.slice(0, m.index).split(/\s/).pop() ?? '').replace(/^[(\[«"']+/, '');
    if (m[0] === '.' && (word.length <= 2 || /\.[A-Za-zÄÖÜäöü]{1,2}$/.test(word) || /^(inkl|bzw|usw|etc|evtl|ggf|vgl|resp|Nr|ca|max|min|bspw|insb)$/i.test(word))) continue;
    sentence = flat.slice(0, m.index! + 1); break;
  }
  if (sentence.length <= 120) return sentence.replace(/[.]$/, '');
  return `${sentence.slice(0, 120).replace(/\s+\S*$/, '')} …`;
}

export function applyMapping(wb: ExcelJS.Workbook, m: Mapping): ParsedCatalog {
  const ws = wb.getWorksheet(m.sheet);
  if (!ws) throw Object.assign(new Error(`Blatt «${m.sheet}» nicht gefunden`), { statusCode: 400 });
  if (!m.code.columns.length) throw Object.assign(new Error('Bitte mindestens eine Spalte für die Nummer wählen'), { statusCode: 400 });
  const out: ParsedCatalog = { format: 'Excel mit Spaltenzuordnung', language: m.language, items: [], warnings: [] };
  const makeCode = (parts: string[]) => {
    const dash = m.code.dashPart ?? 'whole';
    const p = parts.map((x) => {
      const t = x.trim(), i = t.indexOf('-');
      return dash === 'whole' || i <= 0 ? t : dash === 'before' ? t.slice(0, i).trim() : t.slice(i + 1).trim();
    }).filter(Boolean);
    if (m.code.dropTrailingZero) while (p.length > 1 && /^0+$/.test(p[p.length - 1])) p.pop();
    return p.join('.');
  };
  const validCode = (c: string) => !!c && !/[\s()]/.test(c);

  // Gliederung (Kapitel, Unterkapitel)
  const structureTitles = new Map<string, { title: string; depth: number }>();
  for (const s of m.structure ?? []) {
    const sw = wb.getWorksheet(s.sheet);
    if (!sw) { out.warnings.push(`Gliederungsblatt «${s.sheet}» fehlt`); continue; }
    for (let r = s.headerRow + 1; r <= sw.rowCount; r++) {
      const row = sw.getRow(r);
      if (s.actionColumn && cellText(row.getCell(s.actionColumn).value).toUpperCase() === 'D') continue;
      const code = makeCode(s.codeColumns.map((c) => cellText(row.getCell(c).value)));
      const title = cellText(row.getCell(s.titleColumn).value);
      if (validCode(code) && title) structureTitles.set(code, { title, depth: s.codeColumns.length });
    }
  }

  const roleNames = new Map<number, string>();
  for (const c of m.roleColumns ?? []) {
    const head = cellText(ws.getRow(m.headerRow).getCell(c).value);
    roleNames.set(c, (m.roleNameRow ? cellText(ws.getRow(m.roleNameRow).getCell(c).value) : '') || head);
  }
  const headers = new Map<number, string>();
  for (const c of m.extraColumns ?? []) headers.set(c, cellText(ws.getRow(m.headerRow).getCell(c).value) || `Spalte ${c}`);

  const rows: CatalogItem[] = [];
  for (let r = m.dataStartRow; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const g = (c?: number | null) => (c ? cellText(row.getCell(c).value) : '');
    const code = makeCode(m.code.columns.map((c) => g(c)));
    if (!code) continue;
    if (!validCode(code)) { out.warnings.push(`Zeile ${r}: Nummer «${code}» ungültig, übersprungen`); continue; }
    if (m.actionColumn && g(m.actionColumn).toUpperCase() === 'D') { out.warnings.push(`Zeile ${r}: Aktion «D» (löschen) wird nicht importiert`); continue; }
    const val: Partial<Record<TextField, string>> = {};
    for (const f of TEXT_FIELDS) {
      const src = m.fields[f.key];
      if (src?.column) val[f.key] = readField(g(src.column), src);
    }
    const structTitle = m.titleFromStructure ? structureTitles.get(code)?.title : undefined;
    let title = structTitle || val.title || '';
    if (m.stripRepeatedTitles) {
      // Titel der uebergeordneten Ebenen und der eigene Titel duerfen den Text nicht einleiten
      const parents = code.split('.').map((_, i, a) => structureTitles.get(a.slice(0, i + 1).join('.'))?.title ?? '');
      const lead = [...parents, title, val.title ?? ''];
      for (const k of ['summary', 'description', 'text'] as const) if (val[k]) val[k] = stripTitles(val[k]!, lead);
    }
    if (!title) title = autoTitle(val.summary || val.description || val.text || '');
    if (!title) { out.warnings.push(`Zeile ${r}: kein Titel, übersprungen`); continue; }
    const attributes: Record<string, string[]> = {};
    for (const line of g(m.attributesColumn).split('\n')) {
      const mm = line.match(/^\s*([^:#]+):\s*(#.*)$/);
      if (mm) attributes[mm[1].trim()] = mm[2].split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean);
    }
    const roles: CatalogItem['roles'] = [];
    for (const c of m.roleColumns ?? []) {
      const v = g(c).toUpperCase();
      const raci = v === 'D' ? 'R' : ['R', 'A', 'C', 'I'].includes(v) ? v : null;
      const codeR = cellText(ws.getRow(m.headerRow).getCell(c).value).toUpperCase() || `R${c}`;
      if (raci) roles.push({ code: codeR, name: roleNames.get(c) || codeR, raci: raci as 'R' });
    }
    const custom: Record<string, string> = {};
    for (const c of m.extraColumns ?? []) { const v = g(c); if (v) custom[headers.get(c)!] = v; }
    rows.push({
      code, parent: '', level: 'control', title,
      summary: val.summary || undefined, description: val.description || undefined, text: val.text || undefined,
      purpose: val.purpose || undefined, guidance: val.guidance || undefined, other: val.other || undefined,
      attributes, roles, custom,
      keyControl: g(m.flags.keyControl) ? yes(g(m.flags.keyControl)) : undefined, priority: g(m.flags.priority) ? num(g(m.flags.priority)) : undefined,
      mandatory: g(m.flags.mandatory) ? yes(g(m.flags.mandatory)) : undefined, weight: g(m.flags.weight) ? num(g(m.flags.weight)) : undefined,
    });
  }

  // Gliederungseintraege ohne eigene Zeile anlegen; Ebenen bestimmen
  const codes = new Set(rows.map((x) => x.code));
  const struct: CatalogItem[] = [];
  for (const [code, s] of structureTitles) {
    if (codes.has(code)) continue;
    struct.push({ code, parent: '', level: s.depth === 1 ? 'chapter' : 'section', title: s.title, attributes: {}, roles: [] });
    codes.add(code);
  }
  // fehlende Zwischenebenen (z.B. 5 fuer 5.1, wenn kein Kapitelblatt)
  for (const it of [...rows, ...struct]) {
    const parts = it.code.split('.');
    for (let i = parts.length - 1; i >= 1; i--) {
      const p = parts.slice(0, i).join('.');
      if (!codes.has(p)) { struct.push({ code: p, parent: '', level: i === 1 ? 'chapter' : 'section', title: i === 1 ? `Kapitel ${p}` : `Abschnitt ${p}`, attributes: {}, roles: [] }); codes.add(p); }
    }
  }
  const all = [...struct, ...rows];
  const hasChildren = new Set(all.map((x) => x.code.split('.').slice(0, -1).join('.')).filter(Boolean));
  for (const it of rows) if (hasChildren.has(it.code)) it.level = it.code.includes('.') ? 'section' : 'chapter';
  for (const it of struct) if (!it.code.includes('.')) it.level = 'chapter';
  // Reihenfolge wie in der Datei: Gliederungsblaetter zuerst, dann Eintraege; Kinder direkt unter ihrem Eintrag
  const seen = new Map<string, number>();
  for (const code of [...structureTitles.keys(), ...rows.map((x) => x.code)]) {
    const parts = code.split('.');
    for (let i = 1; i <= parts.length; i++) { const k = parts.slice(0, i).join('.'); if (!seen.has(k)) seen.set(k, seen.size); }
  }
  const key = (code: string) => code.split('.').map((_, i, a) => seen.get(a.slice(0, i + 1).join('.')) ?? 1e9);
  all.sort((a, b) => {
    const x = key(a.code), y = key(b.code);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if (x[i] === undefined) return -1;
      if (y[i] === undefined) return 1;
      if (x[i] !== y[i]) return x[i] - y[i];
    }
    return 0;
  });
  // Uebergeordnete Eintraege festlegen, dann optional die letzte Stelle mit Bindestrich schreiben (ID.AM.1 -> ID.AM-1)
  const allCodes = new Set(all.map((x) => x.code));
  for (const it of all) { const i = it.code.lastIndexOf('.'); if (!it.parent && i > 0 && allCodes.has(it.code.slice(0, i))) it.parent = it.code.slice(0, i); }
  if (m.code.lastSeparator === '-') {
    const full = m.code.columns.length;
    const rename = (c: string) => { const parts = c.split('.'); return parts.length === full && full > 1 ? `${parts.slice(0, -1).join('.')}-${parts[full - 1]}` : c; };
    for (const it of all) { it.code = rename(it.code); if (it.parent) it.parent = rename(it.parent); }
  }
  out.items = all;
  return finish(out);
}

/* ------------------------------------------------------------------ Zwischenspeicher fuer hochgeladene Dateien */

const cache = new Map<string, { buf: Buffer; filename: string; tenantId: string; at: number }>();
export function putFile(buf: Buffer, filename: string, tenantId: string) {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > 60 * 60 * 1000) cache.delete(k);
  const token = crypto.randomUUID();
  cache.set(token, { buf, filename, tenantId, at: now });
  return token;
}
export function getFile(token: string, tenantId: string) {
  const f = cache.get(token);
  if (!f || f.tenantId !== tenantId) throw Object.assign(new Error('Die Datei ist nicht mehr verfügbar. Bitte erneut hochladen.'), { statusCode: 410 });
  f.at = Date.now();
  return f;
}
