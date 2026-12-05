// OSCAL-Kataloge (NIST OSCAL 1.x, Modell «catalog»): das Standardformat von LUEG fuer Normkataloge.
// Lesen: JSON, XML und die LUEG-OSCAL-Tabelle (xlsx/csv). Schreiben: dieselben Formate.
// Eigene Eigenschaften und Teile stehen im Namensraum LUEG_NS.
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { cellText, finish, type CatalogItem, type ParsedCatalog } from '../routes/catalog-import.js';

export const LUEG_NS = 'https://lueg.ch/ns/oscal';
export const OSCAL_VERSION = '1.2.0';
const OSCAL_XML_NS = 'http://csrc.nist.gov/ns/oscal/1.0';

export interface Prop { name: string; value: string; ns?: string; class?: string }
export interface Link { href: string; rel?: string; text?: string }
export interface Part { id?: string; name: string; ns?: string; class?: string; title?: string; props?: Prop[]; prose?: string; parts?: Part[] }
export interface Control { id: string; class?: string; title: string; props?: Prop[]; links?: Link[]; parts?: Part[]; controls?: Control[] }
export interface Group { id?: string; class?: string; title: string; props?: Prop[]; links?: Link[]; parts?: Part[]; groups?: Group[]; controls?: Control[] }
export interface Catalog {
  uuid: string;
  metadata: { title: string; 'last-modified': string; version: string; 'oscal-version': string; props?: Prop[]; roles?: { id: string; title: string }[]; remarks?: string };
  params?: unknown[];
  controls?: Control[];
  groups?: Group[];
  'back-matter'?: unknown;
}

const err = (m: string) => Object.assign(new Error(m), { statusCode: 400 });

/* ------------------------------------------------------------------ Zuordnung OSCAL <-> LUEG-Felder */

// Textfelder: OSCAL-Teil (name, ns) <-> Feld im Zwischenformat
const PARTS: { name: string; ns?: string; field: 'text' | 'purpose' | 'guidance' | 'other' | 'summary' | 'description' }[] = [
  { name: 'statement', field: 'text' },
  { name: 'summary', ns: LUEG_NS, field: 'summary' },
  { name: 'description', ns: LUEG_NS, field: 'description' },
  { name: 'purpose', ns: LUEG_NS, field: 'purpose' },
  { name: 'guidance', field: 'guidance' },
  { name: 'other-information', ns: LUEG_NS, field: 'other' },
];
const PART_ALIASES: Record<string, typeof PARTS[number]['field']> = { overview: 'summary', objective: 'purpose', assessment: 'other' };
// ISO-27002-Attribute: Name der Eigenschaft <-> Dimension in LUEG
const ATTR: Record<string, string> = {
  'control-type': 'Control type', 'information-security-property': 'Information security properties', 'cybersecurity-concept': 'Cybersecurity concepts',
  'operational-capability': 'Operational capabilities', 'security-domain': 'Security domains',
};
const ATTR_BACK = Object.fromEntries(Object.entries(ATTR).map(([k, v]) => [v, k]));
// DEMIK-Buchstaben (Kundenvorlagen) auf RACI: D = Durchfuehrung = R (Entscheid Rico)
const DEMIK: Record<string, 'R' | 'A' | 'C' | 'I'> = { d: 'R', e: 'A', m: 'C', i: 'I', k: 'C' };
const yes = (s: string) => /^(ja|yes|y|j|x|true|1)$/i.test(s.trim());
const num = (s: string) => (s.trim() === '' || isNaN(Number(s.replace(',', '.'))) ? undefined : Number(s.replace(',', '.')));

export function slug(s: string) {
  return s.toLowerCase().replace(/&/g, '-and-').replace(/\//g, '-').replace(/[äÄ]/g, 'ae').replace(/[öÖ]/g, 'oe').replace(/[üÜ]/g, 'ue')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}
/** Gueltiges OSCAL-Token (Buchstabe oder _ am Anfang, dann Buchstaben, Ziffern, . _ -) */
function token(prefix: string, code: string) {
  return `${prefix}${code.replace(/[^A-Za-z0-9._-]+/g, '-')}`;
}

/* ------------------------------------------------------------------ OSCAL -> Zwischenformat */

function partText(p: Part): string {
  const own = (p.prose ?? '').trim();
  const sub = (p.parts ?? []).map((x) => {
    const label = x.props?.find((pr) => pr.name === 'label')?.value;
    const t = partText(x);
    return label ? `${label} ${t}` : t;
  }).filter(Boolean);
  return [own, ...sub].filter(Boolean).join('\n');
}

export interface OscalReadResult { parsed: ParsedCatalog; links: number; annexLinks: boolean }

export function oscalToParsed(cat: Catalog, language: string, source: string): OscalReadResult {
  const items: CatalogItem[] = [];
  const warnings: string[] = [];
  const roleTitle = new Map((cat.metadata.roles ?? []).map((r) => [r.id, r.title]));
  let links = 0, annexLinks = false;
  const used = new Set<string>();
  const labelOf = (n: { props?: Prop[] }) => n.props?.find((p) => p.name === 'label' && (!p.ns || p.ns === LUEG_NS))?.value?.trim();
  // Gruppe ohne Nummer (z.B. aus einer Tabelle): Nummer aus dem ersten Untereintrag ableiten (4.1 -> 4, A.5.1 -> A.5 -> A)
  const derive = (g: Group): string | undefined => {
    const first: Group | Control | undefined = g.groups?.[0] ?? g.controls?.[0];
    if (!first) return undefined;
    const l = labelOf(first) ?? ('controls' in first || 'groups' in first ? derive(first as Group) : undefined);
    const m = l?.match(/^(.+)[.-][^.-]+$/);
    return m?.[1];
  };
  const codeOf = (n: Group | Control, isGroup = false) => {
    let c = (labelOf(n) ?? (isGroup ? derive(n as Group) : undefined) ?? n.id ?? n.title).trim();
    if (!c) c = `X${items.length + 1}`;
    if (used.has(c)) { warnings.push(`Nummer ${c} doppelt, Eintrag ${n.id ?? n.title} übersprungen`); return null; }
    used.add(c);
    return c;
  };
  const fill = (it: CatalogItem, n: Group | Control) => {
    for (const p of n.parts ?? []) {
      const def = PARTS.find((d) => d.name === p.name) ?? (PART_ALIASES[p.name] ? { field: PART_ALIASES[p.name] } : null);
      const text = partText(p);
      if (p.name === 'custom-field' && p.ns === LUEG_NS) { (it.custom ??= {})[p.title || 'Zusatzfeld'] = text; continue; }
      if (def && text) it[def.field] = it[def.field] ? `${it[def.field]}\n\n${text}` : text;
    }
    for (const p of n.props ?? []) {
      const name = p.name, v = String(p.value ?? '').trim();
      if (!v || ['label', 'sort-id', 'language', 'status'].includes(name) || name.startsWith('stufe-')) continue;
      if (name === 'key-control') it.keyControl = yes(v);
      else if (name === 'priority') it.priority = num(v);
      else if (name === 'mandatory') it.mandatory = yes(v);
      else if (name === 'weight') it.weight = num(v);
      else if (/^raci-[raci]$/.test(name) || /^demik-[demik]$/.test(name)) {
        const letter = name.startsWith('raci-') ? name.slice(5).toUpperCase() as 'R' : DEMIK[name.slice(6)];
        it.roles.push({ code: v, name: roleTitle.get(v) ?? v, raci: letter });
      } else if (ATTR[name] || p.ns === LUEG_NS) {
        const dim = ATTR[name] ?? name;
        (it.attributes[dim] ??= []).push(v);
      } else (it.custom ??= {})[name] = it.custom[name] ? `${it.custom[name]}; ${v}` : v;
    }
    for (const l of n.links ?? []) { links++; if (/27002|annex/i.test(l.rel ?? '') || /^A\.?\d/.test(it.code)) annexLinks = true; }
    // Rollen nur einmal je Buchstabe
    it.roles = it.roles.filter((r, i, a) => a.findIndex((x) => x.code === r.code && x.raci === r.raci) === i);
  };
  const walkControl = (c: Control, parent: string) => {
    const code = codeOf(c);
    if (!code) return;
    const it: CatalogItem = { code, parent, level: c.controls?.length ? 'section' : 'control', title: (c.title ?? '').trim() || code, attributes: {}, roles: [] };
    fill(it, c);
    items.push(it);
    for (const cc of c.controls ?? []) walkControl(cc, code);
  };
  const walkGroup = (g: Group, parent: string) => {
    const code = codeOf(g, true);
    if (!code) return;
    const it: CatalogItem = { code, parent, level: parent ? 'section' : 'chapter', title: (g.title ?? '').trim() || code, attributes: {}, roles: [] };
    fill(it, g);
    it.roles = [];
    items.push(it);
    for (const sg of g.groups ?? []) walkGroup(sg, code);
    for (const c of g.controls ?? []) walkControl(c, code);
  };
  for (const g of cat.groups ?? []) walkGroup(g, '');
  for (const c of cat.controls ?? []) walkControl(c, '');
  const lang = cat.metadata.props?.find((p) => p.name === 'language')?.value || language;
  const parsed = finish({ format: 'OSCAL', framework: cat.metadata.title, version: cat.metadata.version, language: lang === 'en' ? 'en' : 'de', source, items, warnings });
  return { parsed, links, annexLinks };
}

/* ------------------------------------------------------------------ Zwischenformat -> OSCAL */

export function parsedToOscal(p: ParsedCatalog, meta: { title: string; version?: string; remarks?: string }): Catalog {
  const roles = new Map<string, string>();
  const children = new Map<string, CatalogItem[]>();
  for (const it of p.items) children.set(it.parent, [...(children.get(it.parent) ?? []), it]);
  let sort = 0;
  const props = (it: CatalogItem): Prop[] => {
    const out: Prop[] = [{ name: 'label', value: it.code }, { name: 'sort-id', value: String(++sort).padStart(4, '0') }];
    for (const [dim, vals] of Object.entries(it.attributes ?? {})) for (const v of vals) out.push({ name: ATTR_BACK[dim] ?? slug(dim), value: v, ns: LUEG_NS });
    if (it.keyControl !== undefined) out.push({ name: 'key-control', value: it.keyControl ? 'ja' : 'nein', ns: LUEG_NS });
    if (it.priority !== undefined) out.push({ name: 'priority', value: String(it.priority), ns: LUEG_NS });
    if (it.mandatory !== undefined) out.push({ name: 'mandatory', value: it.mandatory ? 'ja' : 'nein', ns: LUEG_NS });
    if (it.weight !== undefined) out.push({ name: 'weight', value: String(it.weight), ns: LUEG_NS });
    for (const r of it.roles ?? []) {
      const id = /^[A-Za-z_][\w.-]*$/.test(r.code) ? r.code : slug(r.code);
      roles.set(id, r.name || r.code);
      out.push({ name: `raci-${r.raci.toLowerCase()}`, value: id, ns: LUEG_NS });
    }
    return out;
  };
  const parts = (it: CatalogItem, id: string): Part[] => {
    const out: Part[] = [];
    for (const d of PARTS) {
      const t = it[d.field];
      if (t) out.push({ id: `${id}_${d.name}`, name: d.name, ...(d.ns ? { ns: d.ns } : {}), prose: t });
    }
    for (const [k, v] of Object.entries(it.custom ?? {})) if (v) out.push({ name: 'custom-field', ns: LUEG_NS, title: k, prose: String(v) });
    return out;
  };
  const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => !(Array.isArray(v) && !v.length) && v !== undefined)) as T;
  const control = (it: CatalogItem): Control => {
    const id = token('c-', it.code);
    return clean({ id, title: it.title, props: props(it), parts: parts(it, id), controls: (children.get(it.code) ?? []).map(control) });
  };
  // Kapitel und Abschnitte werden Gruppen, Anforderungen Controls
  const group = (it: CatalogItem): Group => {
    const id = token('g-', it.code);
    const kids = children.get(it.code) ?? [];
    return clean({ id, title: it.title, props: props(it), parts: parts(it, id),
      groups: kids.filter((k) => k.level !== 'control').map(group), controls: kids.filter((k) => k.level === 'control').map(control) });
  };
  const top = children.get('') ?? [];
  const cat: Catalog = {
    uuid: crypto.randomUUID(),
    metadata: { title: meta.title, 'last-modified': new Date().toISOString().replace(/\.\d+Z$/, 'Z'), version: meta.version || '1', 'oscal-version': OSCAL_VERSION,
      props: [{ name: 'language', value: p.language, ns: LUEG_NS }], roles: [], remarks: meta.remarks },
    groups: top.filter((t) => t.level !== 'control').map(group),
    controls: top.filter((t) => t.level === 'control').map(control),
  };
  cat.metadata.roles = [...roles].map(([id, title]) => ({ id, title }));
  if (!cat.metadata.remarks) delete cat.metadata.remarks;
  if (!cat.controls?.length) delete cat.controls;
  return cat;
}

/* ------------------------------------------------------------------ JSON */

export function readOscalJson(text: string): Catalog {
  let d: any;
  try { d = JSON.parse(text.replace(/^﻿/, '')); } catch { throw err('Die Datei ist kein gültiges JSON'); }
  if (!d?.catalog) throw err('Die JSON-Datei ist kein OSCAL-Katalog (Element «catalog» fehlt)');
  return d.catalog as Catalog;
}
export const writeOscalJson = (cat: Catalog) => Buffer.from(JSON.stringify({ catalog: cat }, null, 2), 'utf8');

/* ------------------------------------------------------------------ XML (kleiner Leser/Schreiber fuer OSCAL, ohne Fremdbibliothek) */

interface XNode { tag: string; attrs: Record<string, string>; children: (XNode | string)[] }
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()]);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function parseXml(src: string): XNode {
  const root: XNode = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/\s*([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.children.push(m[1]);
    else if (m[2]) { if (stack.length > 1) stack.pop(); }
    else if (m[3]) {
      const attrs: Record<string, string> = {};
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].replace(/^.*:/, '')] = decode(a[2] ?? a[3] ?? '');
      const node: XNode = { tag: m[3].replace(/^.*:/, ''), attrs, children: [] };
      top.children.push(node);
      if (!m[5]) stack.push(node);
    } else if (m[6] !== undefined) top.children.push(decode(m[6]));
  }
  return root;
}
const kids = (n: XNode, tag: string) => n.children.filter((c): c is XNode => typeof c !== 'string' && c.tag === tag);
const kid = (n: XNode, tag: string) => kids(n, tag)[0];
const textOf = (n?: XNode): string => (n ? n.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('') : '');
function proseOf(n: XNode): string {
  const out: string[] = [];
  for (const c of n.children) {
    if (typeof c === 'string') continue;
    if (['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre'].includes(c.tag)) out.push(textOf(c).replace(/\s+/g, ' ').trim());
    else if (c.tag === 'ol' || c.tag === 'ul') for (const li of kids(c, 'li')) out.push(`- ${textOf(li).replace(/\s+/g, ' ').trim()}`);
    else if (c.tag === 'table') for (const tr of kids(c, 'tr')) out.push(tr.children.filter((x): x is XNode => typeof x !== 'string').map((x) => textOf(x).trim()).join(' | '));
  }
  return out.filter(Boolean).join('\n\n');
}
const xProps = (n: XNode): Prop[] => kids(n, 'prop').map((p) => ({ name: p.attrs.name, value: p.attrs.value ?? '', ...(p.attrs.ns ? { ns: p.attrs.ns } : {}), ...(p.attrs.class ? { class: p.attrs.class } : {}) }));
const xLinks = (n: XNode): Link[] => kids(n, 'link').map((l) => ({ href: l.attrs.href, ...(l.attrs.rel ? { rel: l.attrs.rel } : {}), ...(kid(l, 'text') ? { text: textOf(kid(l, 'text')) } : {}) }));
const xPart = (n: XNode): Part => ({ ...(n.attrs.id ? { id: n.attrs.id } : {}), name: n.attrs.name, ...(n.attrs.ns ? { ns: n.attrs.ns } : {}),
  ...(kid(n, 'title') ? { title: textOf(kid(n, 'title')).trim() } : {}), props: xProps(n), prose: proseOf(n), parts: kids(n, 'part').map(xPart) });
const xControl = (n: XNode): Control => ({ id: n.attrs.id, ...(n.attrs.class ? { class: n.attrs.class } : {}), title: textOf(kid(n, 'title')).trim(),
  props: xProps(n), links: xLinks(n), parts: kids(n, 'part').map(xPart), controls: kids(n, 'control').map(xControl) });
const xGroup = (n: XNode): Group => ({ ...(n.attrs.id ? { id: n.attrs.id } : {}), ...(n.attrs.class ? { class: n.attrs.class } : {}), title: textOf(kid(n, 'title')).trim(),
  props: xProps(n), links: xLinks(n), parts: kids(n, 'part').map(xPart), groups: kids(n, 'group').map(xGroup), controls: kids(n, 'control').map(xControl) });

export function readOscalXml(text: string): Catalog {
  const root = parseXml(text.replace(/^﻿/, ''));
  const cat = kid(root, 'catalog');
  if (!cat) throw err('Die XML-Datei ist kein OSCAL-Katalog (Element «catalog» fehlt)');
  const md = kid(cat, 'metadata');
  return {
    uuid: cat.attrs.uuid ?? crypto.randomUUID(),
    metadata: {
      title: textOf(kid(md, 'title')).trim(), 'last-modified': textOf(kid(md, 'last-modified')).trim(), version: textOf(kid(md, 'version')).trim(),
      'oscal-version': textOf(kid(md, 'oscal-version')).trim(), props: xProps(md),
      roles: kids(md, 'role').map((r) => ({ id: r.attrs.id, title: textOf(kid(r, 'title')).trim() })),
      remarks: kid(md, 'remarks') ? proseOf(kid(md, 'remarks')) : undefined,
    },
    groups: kids(cat, 'group').map(xGroup), controls: kids(cat, 'control').map(xControl),
  };
}

export function writeOscalXml(cat: Catalog): Buffer {
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const ind = (d: number) => '  '.repeat(d);
  const attrs = (a: Record<string, string | undefined>) => Object.entries(a).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => ` ${k}="${esc(String(v))}"`).join('');
  const el = (d: number, tag: string, a: Record<string, string | undefined>, text?: string) => out.push(`${ind(d)}<${tag}${attrs(a)}>${esc(text ?? '')}</${tag}>`);
  const prose = (d: number, t?: string) => { for (const para of (t ?? '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)) el(d, 'p', {}, para.replace(/\n/g, ' ')); };
  const props = (d: number, ps?: Prop[]) => { for (const p of ps ?? []) out.push(`${ind(d)}<prop${attrs({ name: p.name, value: p.value, ns: p.ns, class: p.class })}/>`); };
  const links = (d: number, ls?: Link[]) => { for (const l of ls ?? []) { out.push(`${ind(d)}<link${attrs({ href: l.href, rel: l.rel })}>`); if (l.text) el(d + 1, 'text', {}, l.text); out.push(`${ind(d)}</link>`); } };
  const part = (d: number, p: Part) => {
    out.push(`${ind(d)}<part${attrs({ id: p.id, name: p.name, ns: p.ns, class: p.class })}>`);
    if (p.title) el(d + 1, 'title', {}, p.title);
    props(d + 1, p.props); prose(d + 1, p.prose); for (const x of p.parts ?? []) part(d + 1, x);
    out.push(`${ind(d)}</part>`);
  };
  // Reihenfolge nach OSCAL-Schema: title, params, prop, link, part, group/control
  const node = (d: number, tag: 'group' | 'control', n: Group | Control) => {
    out.push(`${ind(d)}<${tag}${attrs({ id: n.id, class: n.class })}>`);
    el(d + 1, 'title', {}, n.title); props(d + 1, n.props); links(d + 1, n.links);
    for (const p of n.parts ?? []) part(d + 1, p);
    for (const g of (n as Group).groups ?? []) node(d + 1, 'group', g);
    for (const c of n.controls ?? []) node(d + 1, 'control', c);
    out.push(`${ind(d)}</${tag}>`);
  };
  const m = cat.metadata;
  out.push(`<catalog xmlns="${OSCAL_XML_NS}" uuid="${esc(cat.uuid)}">`, `${ind(1)}<metadata>`);
  el(2, 'title', {}, m.title); el(2, 'last-modified', {}, m['last-modified']); el(2, 'version', {}, m.version); el(2, 'oscal-version', {}, m['oscal-version']);
  props(2, m.props);
  for (const r of m.roles ?? []) { out.push(`${ind(2)}<role id="${esc(r.id)}">`); el(3, 'title', {}, r.title); out.push(`${ind(2)}</role>`); }
  if (m.remarks) { out.push(`${ind(2)}<remarks>`); prose(3, m.remarks); out.push(`${ind(2)}</remarks>`); }
  out.push(`${ind(1)}</metadata>`);
  for (const g of cat.groups ?? []) node(1, 'group', g);
  for (const c of cat.controls ?? []) node(1, 'control', c);
  out.push('</catalog>');
  return Buffer.from(out.join('\n'), 'utf8');
}

/* ------------------------------------------------------------------ LUEG-OSCAL-Tabelle (xlsx, csv) */

const BASE = ['group_id', 'group_title', 'subgroup_id', 'subgroup_title', 'control_id', 'parent_id', 'class', 'label', 'sort_id', 'title',
  'summary', 'description', 'statement', 'purpose', 'guidance', 'other_information', 'links'];
const COL_PART: Record<string, { name: string; ns?: string }> = {
  statement: { name: 'statement' }, summary: { name: 'summary', ns: LUEG_NS }, description: { name: 'description', ns: LUEG_NS },
  purpose: { name: 'purpose', ns: LUEG_NS }, guidance: { name: 'guidance' }, other_information: { name: 'other-information', ns: LUEG_NS },
};

type Row = Record<string, string>;

/** Katalog als Tabelle: eine Zeile je Gruppe und je Control */
export function catalogToRows(cat: Catalog): { cols: string[]; rows: Row[] } {
  const roles = new Map((cat.metadata.roles ?? []).map((r) => [r.id, r.title]));
  const rows: Row[] = [];
  const extra: string[] = [];
  const addCol = (c: string) => { if (!extra.includes(c)) extra.push(c); };
  const fill = (rec: Row, n: Group | Control) => {
    for (const p of n.props ?? []) {
      if (p.name === 'label' || p.name === 'sort-id') { rec[p.name.replace('-', '_')] = p.value; continue; }
      let col: string, val: string;
      if (/^(raci|demik)-\w$/.test(p.name)) { col = `rolle:${roles.get(p.value) ?? p.value}`; val = p.name.slice(-1).toUpperCase(); }
      else { col = `prop:${p.name}`; val = p.value; }
      addCol(col);
      rec[col] = rec[col] ? (col.startsWith('rolle:') ? rec[col] + val : `${rec[col]}; ${val}`) : val;
    }
    for (const pt of n.parts ?? []) {
      if (pt.name === 'custom-field') { const col = `feld:${pt.title ?? 'Zusatzfeld'}`; addCol(col); rec[col] = partText(pt); continue; }
      const col = pt.name.replace(/-/g, '_');
      if (!COL_PART[col]) addCol(`part:${pt.name}`);
      rec[COL_PART[col] ? col : `part:${pt.name}`] = partText(pt);
    }
    rec.links = (n.links ?? []).map((l) => `${l.rel ?? ''}=${l.href}`).join('; ');
  };
  const walkControl = (c: Control, gp: Group[], parent: string) => {
    const rec: Row = { group_id: gp[0]?.id ?? '', group_title: gp[0]?.title ?? '', subgroup_id: gp[1]?.id ?? '', subgroup_title: gp[1]?.title ?? '',
      control_id: c.id, parent_id: parent, class: c.class ?? '', title: c.title };
    fill(rec, c); rows.push(rec);
    for (const cc of c.controls ?? []) walkControl(cc, gp, c.id);
  };
  const walkGroup = (g: Group, gp: Group[]) => {
    const path = [...gp, g];
    // Gruppenzeile: control_id leer, Texte der Gruppe in den Textspalten
    const rec: Row = { group_id: path[0].id ?? '', group_title: path[0].title, subgroup_id: path[1]?.id ?? '', subgroup_title: path[1]?.title ?? '', control_id: '', parent_id: '', class: g.class ?? '', title: g.title };
    fill(rec, g); rows.push(rec);
    for (const sg of g.groups ?? []) walkGroup(sg, path);
    for (const c of g.controls ?? []) walkControl(c, path, '');
  };
  for (const g of cat.groups ?? []) walkGroup(g, []);
  for (const c of cat.controls ?? []) walkControl(c, [], '');
  const cols = [...BASE, ...extra.filter((c) => c.startsWith('prop:')), ...extra.filter((c) => c.startsWith('part:') || c.startsWith('feld:')), ...extra.filter((c) => c.startsWith('rolle:'))]
    .filter((c) => ['group_id', 'control_id', 'title', 'label'].includes(c) || rows.some((r) => r[c]));
  return { cols, rows };
}

/** Tabelle -> Katalog. Zeilen ohne control_id beschreiben Gruppen (Titel, Nummer, Texte). */
export function rowsToCatalog(rows: Row[], meta: { title: string; version: string; roles?: { id: string; title: string }[]; language?: string }): Catalog {
  const roleIds = new Map((meta.roles ?? []).map((r) => [r.title, r.id]));
  const roles = new Map<string, string>();
  const groups = new Map<string, Group>();
  const controls = new Map<string, Control>();
  const top: Group[] = [];
  const loose: Control[] = [];
  const fill = (n: Group | Control, r: Row) => {
    const props: Prop[] = [];
    if (r.label) props.push({ name: 'label', value: r.label });
    if (r.sort_id) props.push({ name: 'sort-id', value: r.sort_id });
    const parts: Part[] = [];
    for (const [col, v] of Object.entries(r)) {
      const val = (v ?? '').trim();
      if (!val) continue;
      if (col.startsWith('prop:')) for (const x of val.split(/\s*;\s*/).filter(Boolean)) props.push({ name: col.slice(5), value: x, ...(['label', 'sort-id'].includes(col.slice(5)) ? {} : { ns: LUEG_NS }) });
      else if (col.startsWith('rolle:')) {
        const title = col.slice(6).trim();
        const id = roleIds.get(title) ?? slug(title);
        roles.set(id, title);
        for (const letter of val.toUpperCase().replace(/[^RACIDEMK]/g, '')) {
          const raci = 'RACI'.includes(letter) && letter !== 'D' ? `raci-${letter.toLowerCase()}` : `demik-${letter.toLowerCase()}`;
          props.push({ name: raci, value: id, ns: LUEG_NS });
        }
      } else if (COL_PART[col]) parts.push({ name: COL_PART[col].name, ...(COL_PART[col].ns ? { ns: COL_PART[col].ns } : {}), prose: val });
      else if (col.startsWith('part:')) parts.push({ name: col.slice(5), ns: LUEG_NS, prose: val });
      else if (col.startsWith('feld:')) parts.push({ name: 'custom-field', ns: LUEG_NS, title: col.slice(5), prose: val });
    }
    if (props.length) n.props = props;
    if (parts.length) n.parts = parts;
    const links = (r.links ?? '').split(/\s*;\s*/).filter(Boolean).map((x) => { const i = x.indexOf('='); return i > 0 ? { rel: x.slice(0, i), href: x.slice(i + 1) } : { href: x }; });
    if (links.length) n.links = links;
  };
  const groupFor = (id: string, title: string, parentId?: string): Group => {
    let g = groups.get(id);
    if (!g) {
      g = { id, title: title || id };
      groups.set(id, g);
      if (parentId) { const p = groups.get(parentId)!; (p.groups ??= []).push(g); } else top.push(g);
    }
    if (title && g.title === id) g.title = title;
    return g;
  };
  for (const r of rows) {
    const gid = (r.group_id ?? '').trim(), sid = (r.subgroup_id ?? '').trim(), cid = (r.control_id ?? '').trim();
    if (!gid && !cid) continue;
    const g = gid ? groupFor(gid, r.group_title?.trim() ?? '') : null;
    const sg = gid && sid ? groupFor(sid, r.subgroup_title?.trim() ?? '', gid) : null;
    if (!cid) { fill(sg ?? g!, r); if (r.title?.trim()) (sg ?? g!).title = r.title.trim(); continue; }
    if (controls.has(cid)) continue;
    const c: Control = { id: cid, title: (r.title ?? '').trim() || cid, ...(r.class?.trim() ? { class: r.class.trim() } : {}) };
    fill(c, r);
    controls.set(cid, c);
    const parent = r.parent_id?.trim() ? controls.get(r.parent_id.trim()) : undefined;
    if (parent) (parent.controls ??= []).push(c);
    else if (sg || g) ((sg ?? g)!.controls ??= []).push(c);
    else loose.push(c);
  }
  return {
    uuid: crypto.randomUUID(),
    metadata: { title: meta.title, 'last-modified': new Date().toISOString().replace(/\.\d+Z$/, 'Z'), version: meta.version || '1', 'oscal-version': OSCAL_VERSION,
      props: meta.language ? [{ name: 'language', value: meta.language, ns: LUEG_NS }] : [], roles: [...roles].map(([id, title]) => ({ id, title })) },
    groups: top, ...(loose.length ? { controls: loose } : {}),
  };
}

export function isOscalTable(headers: string[]) {
  const h = new Set(headers.map((x) => x.trim().toLowerCase()));
  return h.has('control_id') && h.has('title') && (h.has('group_id') || h.has('label'));
}

export async function readOscalXlsx(wb: ExcelJS.Workbook, fallbackTitle: string): Promise<Catalog> {
  const ws = wb.worksheets.find((w) => isOscalTable(rowValues(w.getRow(1)))) ?? null;
  if (!ws) throw err('Kein Blatt mit den Spalten der LUEG-OSCAL-Tabelle (group_id, control_id, title) gefunden');
  const head = rowValues(ws.getRow(1));
  const rows: Row[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const v = rowValues(ws.getRow(r), head.length);
    if (v.every((x) => !x)) continue;
    rows.push(Object.fromEntries(head.map((h, i) => [h.trim(), v[i] ?? ''])));
  }
  // Metadaten-Blatt (optional): title, version, Rollen
  const meta: { title: string; version: string; language?: string; roles: { id: string; title: string }[] } = { title: fallbackTitle, version: '1', roles: [] };
  const mw = wb.getWorksheet('Metadaten');
  if (mw) {
    let inRoles = false;
    mw.eachRow((row) => {
      const [k, v] = rowValues(row, 2);
      if (k === 'role_id') { inRoles = true; return; }
      if (inRoles && k) meta.roles.push({ id: k, title: v || k });
      else if (k === 'title' && v) meta.title = v;
      else if (k === 'version' && v) meta.version = v;
      else if (k === 'language' && v) meta.language = v;
    });
  }
  return rowsToCatalog(rows, meta);
}

function rowValues(row: ExcelJS.Row, n?: number) {
  const out: string[] = [];
  const max = n ?? row.cellCount;
  for (let c = 1; c <= max; c++) out.push(cellText(row.getCell(c).value));
  while (n === undefined && out.length && !out[out.length - 1]) out.pop();
  return out;
}

export function readOscalCsv(text: string, fallbackTitle: string): Catalog {
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) >= (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const table: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); table.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); table.push(row); }
  const head = table.shift() ?? [];
  if (!isOscalTable(head)) throw err('Die CSV-Datei hat nicht die Spalten der LUEG-OSCAL-Tabelle (group_id, control_id, title)');
  const rows = table.filter((r) => r.some((x) => x.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
  return rowsToCatalog(rows, { title: fallbackTitle, version: '1' });
}

export function writeOscalCsv(cat: Catalog): Buffer {
  const { cols, rows } = catalogToRows(cat);
  const q = (s: string) => (/[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return Buffer.from('﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => q(r[c] ?? '')).join(';'))].join('\r\n'), 'utf8');
}

export async function writeOscalXlsx(cat: Catalog): Promise<Buffer> {
  const { cols, rows } = catalogToRows(cat);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Controls', { views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }] });
  ws.addRow(cols);
  for (const r of rows) ws.addRow(cols.map((c) => r[c] ?? ''));
  const widths: Record<string, number> = { title: 45, summary: 60, description: 60, statement: 70, purpose: 50, guidance: 70, other_information: 40, group_title: 30, subgroup_title: 30, links: 40 };
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = widths[c] ?? 18; });
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
  ws.eachRow((row) => { row.alignment = { wrapText: true, vertical: 'top' }; });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  const m = cat.metadata;
  const mw = wb.addWorksheet('Metadaten');
  for (const [k, v] of [['title', m.title], ['version', m.version], ['oscal-version', m['oscal-version']], ['last-modified', m['last-modified']],
    ['language', m.props?.find((p) => p.name === 'language')?.value ?? ''], ['uuid', cat.uuid]]) mw.addRow([k, v]);
  mw.addRow([]); mw.addRow(['role_id', 'role_title']);
  for (const r of m.roles ?? []) mw.addRow([r.id, r.title]);
  mw.getColumn(1).width = 24; mw.getColumn(2).width = 90;
  const lw = wb.addWorksheet('Legende');
  for (const l of LEGEND) lw.addRow(l);
  lw.getRow(1).font = { bold: true };
  lw.getColumn(1).width = 28; lw.getColumn(2).width = 52; lw.getColumn(3).width = 80;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const LEGEND = [
  ['Spalte', 'OSCAL-Feld', 'Bedeutung'],
  ['group_id / group_title', 'catalog.groups[].id / title', 'Kapitel. Eine Zeile ohne control_id beschreibt die Gruppe selbst (Titel, Nummer, Texte).'],
  ['subgroup_id / subgroup_title', 'groups[].groups[]', 'Unterkapitel (optional)'],
  ['control_id', 'controls[].id', 'Eindeutige ID der Anforderung (Buchstabe am Anfang, z.B. c-5.1)'],
  ['parent_id', 'controls[].controls[]', 'Übergeordnete Anforderung (control_id), z.B. für 6.1.1 unter 6.1'],
  ['class', 'controls[].class', 'Art des Eintrags (optional)'],
  ['label / sort_id', 'props[name=label | sort-id]', 'Nummer laut Norm (wird in LUEG angezeigt) / Sortierschlüssel'],
  ['title', 'title', 'Titel'],
  ['summary', 'parts[name=summary] (ns LUEG)', 'Kurzfassung'],
  ['description', 'parts[name=description] (ns LUEG)', 'Beschreibung'],
  ['statement', 'parts[name=statement]', 'Anforderung bzw. Massnahme'],
  ['purpose', 'parts[name=purpose] (ns LUEG)', 'Zweck'],
  ['guidance', 'parts[name=guidance]', 'Anleitung / Umsetzungshinweise'],
  ['other_information', 'parts[name=other-information] (ns LUEG)', 'Weitere Informationen'],
  ['links', 'links (rel=href; …)', 'Verknüpfungen, z.B. iso27002-control=iso27002.json#ctrl-5.1'],
  ['prop:<name>', `props[name] (ns ${LUEG_NS})`, 'Attribute und Kennzeichen: key-control, priority, mandatory, weight, control-type usw. Mehrere Werte mit «;» trennen.'],
  ['rolle:<Rollenname>', 'props[name=raci-r|a|c|i], Wert = metadata.roles[].id', 'Rollenzuordnung: Buchstaben R, A, C, I (D gilt als R)'],
  ['feld:<Name>', 'parts[name=custom-field, title=Name] (ns LUEG)', 'Zusatzfeld'],
];

/** Leere Vorlage der LUEG-OSCAL-Tabelle mit einem fiktiven Beispiel */
export async function oscalTemplate(): Promise<Buffer> {
  const cat = rowsToCatalog([
    { group_id: 'g-1', group_title: 'Beispielkapitel', label: '1', control_id: '', title: 'Beispielkapitel' },
    { group_id: 'g-1', group_title: 'Beispielkapitel', control_id: 'c-1.1', label: '1.1', title: 'Beispielanforderung', summary: 'Kurzfassung der Anforderung', statement: 'Text der Anforderung', guidance: 'Hinweise zur Umsetzung', 'prop:priority': '1', 'rolle:CISO': 'R' },
  ], { title: 'Mein Katalog', version: '1', language: 'de' });
  return writeOscalXlsx(cat);
}
