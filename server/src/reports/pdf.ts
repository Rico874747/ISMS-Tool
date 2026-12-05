// PDF-Erzeugung mit pdfmake (reines JavaScript, laeuft ohne Browser auch im Docker-Container)
import { createRequire } from 'node:module';
import path from 'node:path';
import type { FooterField, Layout } from './layout.js';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pdfmake: any = require('pdfmake');
const roboto = require('pdfmake/fonts/Roboto');
const FONT_DIR = path.dirname(require.resolve('pdfmake/fonts/Roboto'));
pdfmake.addFonts(roboto);
// Keine externen Downloads, lokal nur die Schriften
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((p: string) => path.resolve(p).startsWith(FONT_DIR));

export type Content = any;

export const NAVY = '#0F2A44';
export const TEAL = '#14B8A6';
export const MUTED = '#6b7280';
export const LINE = '#d1d5db';

export const CONFIDENTIALITY: Record<string, string> = {
  public: 'Öffentlich', internal: 'Intern', confidential: 'Vertraulich', secret: 'Streng vertraulich',
};
const CONF_COLOR: Record<string, string> = { public: '#2f9e44', internal: NAVY, confidential: '#e8590c', secret: '#c92a2a' };

export const L: Record<string, Record<string, string>> = {
  control_status: { planned: 'geplant', partial: 'teilweise', implemented: 'umgesetzt', not_applicable: 'nicht anwendbar', no_control: 'kein Control' },
  risk_status: { identified: 'identifiziert', assessed: 'bewertet', in_treatment: 'in Behandlung', accepted: 'akzeptiert', closed: 'geschlossen' },
  treatment: { mitigate: 'mindern', avoid: 'vermeiden', transfer: 'übertragen', accept: 'akzeptieren' },
  measure_status: { proposed: 'vorgeschlagen', open: 'offen', in_progress: 'in Arbeit', postponed: 'verschoben', done: 'erledigt', cancelled: 'abgelehnt / verworfen' },
  measure_source: { risk: 'Risiko', interview: 'Interview', audit: 'Audit', pentest: 'Pentest', incident: 'Incident', management_review: 'Management-Review', own: 'eigene Massnahme' },
  priority: { '1': 'hoch', '2': 'mittel', '3': 'tief' },
  interview_status: { planned: 'geplant', in_progress: 'in Durchführung', in_review: 'im Review', completed: 'abgeschlossen' },
  answer_status: { open: 'offen', done: 'beantwortet', skipped: 'übersprungen' },
  effect: { likelihood: 'Wahrscheinlichkeit', impact: 'Auswirkung', both: 'beides' },
  kind: { gross: 'Brutto', net: 'Netto', target: 'Ziel' },
};
export const lab = (group: string, v: unknown) => (v == null || v === '' ? '–' : L[group]?.[String(v)] ?? String(v));

export const fmtDate = (d: unknown) => {
  if (!d) return '–';
  const x = d instanceof Date ? d : new Date(String(d));
  if (Number.isNaN(x.getTime())) return String(d);
  return `${String(x.getDate()).padStart(2, '0')}.${String(x.getMonth() + 1).padStart(2, '0')}.${x.getFullYear()}`;
};
export const fmtDateTime = (d: Date) => `${fmtDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
export const txt = (v: unknown) => (v == null || v === '' ? '–' : String(v));

export interface Asset { mime: string; data: Buffer; sha256?: string }

export interface Branding {
  tenantName: string;
  layout: Layout;
  assets: Record<string, Asset>;      // Logos und Schriften der Vorlage (id -> Datei)
}

export interface ReportMeta {
  title: string;
  subtitle?: string;
  confidentiality: string;
  createdBy: string;
  facts: [string, string][];          // Kopfdaten auf Seite 1 bzw. Deckblatt
  orientation?: 'portrait' | 'landscape';
  draft?: boolean;                    // Wasserzeichen «Entwurf» (wenn in der Vorlage aktiv)
}

// Produktzeichen LUEG (Waechter-Auge), dezent in der Fusszeile
const LUEG_MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 5 L88 19 V47 C88 72 72 88 50 96 C28 88 12 72 12 47 V19 Z" fill="#0F2A44"/><path d="M22 51 Q50 24 78 51 Q50 78 22 51 Z" fill="#fff"/><circle cx="50" cy="51" r="12" fill="#14B8A6"/><circle cx="50" cy="51" r="5" fill="#0F2A44"/></svg>`;
export const SLOGAN = 'Alles im Blick. Immer einen Schritt voraus.';

const MARGINS = { narrow: [28, 28], normal: [40, 40], wide: [56, 52] } as const; // [Seite, Kopf/Fuss-Abstand]

function logo(img: Asset | undefined | null, align: 'left' | 'right' | 'center', fit: [number, number] = [140, 38]): Content {
  if (!img) return { text: '' };
  if (img.mime === 'image/svg+xml') return { svg: img.data.toString('utf8'), fit, alignment: align };
  return { image: `data:${img.mime};base64,${img.data.toString('base64')}`, fit, alignment: align };
}

const registeredFonts = new Set<string>();
/** Kundenschrift registrieren (einmal je Datei) und Namen liefern */
function customFont(l: Layout, assets: Record<string, Asset>): string | null {
  if (l.style.font !== 'custom' || !l.style.font_regular_id) return null;
  const reg = assets[l.style.font_regular_id];
  if (!reg) return null;
  const bold = (l.style.font_bold_id && assets[l.style.font_bold_id]) || reg;
  const name = `K${(reg.sha256 ?? l.style.font_regular_id).slice(0, 12)}${(bold.sha256 ?? '').slice(0, 6)}`;
  if (!registeredFonts.has(name)) {
    const vfs = pdfmake.sharedVirtualfs;
    vfs.writeFileSync(`${name}-r`, reg.data);
    vfs.writeFileSync(`${name}-b`, bold.data);
    pdfmake.addFonts({ [name]: { normal: `${name}-r`, bold: `${name}-b`, italics: `${name}-r`, bolditalics: `${name}-b` } });
    registeredFonts.add(name);
  }
  return name;
}

function tableLayout(kind: Layout['style']['table'], primary: string) {
  const pad = { paddingTop: () => 3, paddingBottom: () => 3, paddingLeft: () => 4, paddingRight: () => 4 };
  if (kind === 'grid') return { ...pad, hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => LINE, vLineColor: () => LINE };
  if (kind === 'lines') return { ...pad, hLineWidth: (i: number) => (i === 1 ? 1 : 0.25), vLineWidth: () => 0, hLineColor: (i: number) => (i === 1 ? primary : LINE) };
  return zebra;
}

/** Tabellen-Layouts und Stilnamen nach der Vorlage ersetzen */
function applyTableLayout(node: any, layout: any, primary?: string): any {
  if (Array.isArray(node)) return node.map((n) => applyTableLayout(n, layout, primary));
  if (node && typeof node === 'object') {
    if (node.layout === 'lueg-table') node.layout = layout;
    if (primary && node.color === NAVY) node.color = primary;
    for (const k of ['stack', 'columns', 'content']) if (node[k]) node[k] = applyTableLayout(node[k], layout, primary);
    if (node.table?.body) node.table.body = node.table.body.map((row: any[]) => row.map((c) => applyTableLayout(c, layout, primary)));
  }
  return node;
}

/** Dokument nach Berichtsvorlage: Seite, Deckblatt, Kopf- und Fusszeile, Farben, Schrift */
export function document(b: Branding, meta: ReportMeta, body: Content[]): Content {
  const L = b.layout;
  const now = new Date();
  const conf = CONFIDENTIALITY[meta.confidentiality] ?? meta.confidentiality;
  const P = L.style.primary, A = L.style.accent;
  const landscape = meta.orientation === 'landscape';
  const size = L.page.size === 'LETTER' ? { w: 612, h: 792 } : { w: 595.28, h: 841.89 };
  const pageW = landscape ? size.h : size.w;
  const [side, gap] = MARGINS[L.page.margins];
  const cover = L.cover.enabled;
  const facts = [...meta.facts, ['Erstellt', `${fmtDateTime(now)}, ${meta.createdBy}`] as [string, string],
    ...(L.issuer.name ? [['Herausgeber', L.issuer.name] as [string, string]] : []),
    ...(cover && L.cover.version_label ? [['Version', L.cover.version_label] as [string, string]] : [])];
  const asset = (id: string | null) => (id ? b.assets[id] : null);
  const factTable = (fs: [string, string][]) => ({
    margin: [0, 10, 0, 6],
    table: { widths: [100, '*'], body: fs.map(([k, v]) => [{ text: k, style: 'label' }, { text: v }]) },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 1, paddingBottom: () => 1, paddingLeft: () => 0 },
  });
  // Logos: Hoehe nach Vorlage, Breite hoechstens ein Drittel der Kopfzeile, Seitenverhaeltnis bleibt (fit)
  const usable = pageW - 2 * side;
  const lh = asset(L.header.logo_left_id) ? L.header.logo_left_height : 0;
  const rh = asset(L.header.logo_right_id) ? L.header.logo_right_height : 0;
  const headerH = L.header.enabled ? Math.max(52, Math.max(lh, rh) + 14) : 0;
  const hFit = (h: number): [number, number] => [Math.min(usable / 3 - 6, h * 6), h];
  const cFit: [number, number] = [Math.min(usable / 2 - 10, L.cover.logo_height * 5), L.cover.logo_height];
  const footerH = L.footer.enabled ? (L.footer.product_note !== 'none' ? 46 : 36) : 0;

  const headerText = (): Content[] => {
    const t = L.header.text;
    if (t === 'none') return [];
    if (t === 'custom') return [{ text: L.header.custom_text ?? '', bold: true, color: P, fontSize: 8.5 }];
    const out: Content[] = [];
    if (t === 'tenant' || t === 'tenant_title') out.push({ text: b.tenantName, bold: true, color: P, fontSize: 8.5 });
    if (t === 'title' || t === 'tenant_title') out.push({ text: meta.title, color: MUTED, fontSize: 7.5 });
    return out;
  };
  const footerField = (f: FooterField, current: number, total: number, align: 'left' | 'center' | 'right'): Content => {
    const base = { style: 'small', alignment: align };
    switch (f) {
      case 'text_date': return { ...base, text: [L.footer.text ? `${L.footer.text}  ·  ` : '', `Stand ${fmtDateTime(now)}`] };
      case 'text': return { ...base, text: L.footer.text ?? '' };
      case 'date': return { ...base, text: `Stand ${fmtDateTime(now)}` };
      case 'confidentiality': return { text: conf.toUpperCase(), bold: true, fontSize: 7.5, color: CONF_COLOR[meta.confidentiality] ?? P, alignment: align };
      case 'page': return { ...base, text: `Seite ${current} von ${total}` };
      case 'title': return { ...base, text: meta.title };
      case 'tenant': return { ...base, text: b.tenantName };
      case 'custom': return { ...base, text: L.footer.custom_text ?? '' };
      default: return { text: '' };
    }
  };
  const productNote = (): Content | null => {
    const n = L.footer.product_note;
    if (n === 'none') return null;
    const parts: Content[] = [];
    if (n === 'logo' || n === 'both') parts.push({ width: 9, svg: LUEG_MARK, fit: [9, 9] });
    parts.push({ width: 'auto', text: n === 'logo' ? 'LUEG' : n === 'slogan' ? SLOGAN : `LUEG · ${SLOGAN}`, fontSize: 6.5, color: '#9ca3af', margin: [3, 1, 0, 0] });
    return { margin: [0, 4, 0, 0], columns: [{ width: '*', text: '' }, ...parts], columnGap: 0 };
  };

  const coverPage: Content[] = cover ? [
    { columns: [
      L.cover.logo === 'left' || L.cover.logo === 'both' ? logo(asset(L.header.logo_left_id), 'left', cFit) : { text: '' },
      L.cover.logo === 'right' || L.cover.logo === 'both' ? logo(asset(L.header.logo_right_id), 'right', cFit) : { text: '' },
    ], margin: [0, 20, 0, 0] },
    { canvas: [{ type: 'rect', x: 0, y: 0, w: 60, h: 4, color: A }], margin: [0, 150, 0, 14] },
    { text: meta.title, fontSize: 28, bold: true, color: P },
    ...(meta.subtitle ? [{ text: meta.subtitle, fontSize: 13, color: MUTED, margin: [0, 6, 0, 0] }] : []),
    { text: b.tenantName, fontSize: 12, bold: true, color: P, margin: [0, 24, 0, 0] },
    ...(L.cover.show_facts ? [factTable(facts)] : []),
    ...(L.cover.distribution ? [{ text: 'Verteiler', style: 'label', margin: [0, 10, 0, 2] }, { text: L.cover.distribution }] : []),
    ...(L.issuer.details ? [{ text: L.issuer.details, style: 'small', margin: [0, 16, 0, 0] }] : []),
    { text: '', pageBreak: 'after' },
  ] : [];
  const titleBlock: Content[] = cover ? [] : [
    { text: meta.title, style: 'title' },
    ...(meta.subtitle ? [{ text: meta.subtitle, style: 'subtitle' }] : []),
    ...(L.content.facts ? [factTable(facts)] : [{ text: '', margin: [0, 0, 0, 8] }]),
    ...(L.content.facts && L.issuer.details ? [{ text: L.issuer.details, style: 'small', margin: [0, 0, 0, 6] }] : []),
  ];
  const font = customFont(L, b.assets);
  const fs = L.style.font_size;
  return {
    pageSize: L.page.size,
    pageOrientation: meta.orientation ?? 'portrait',
    pageMargins: [side, gap + headerH, side, gap + footerH - 12],
    info: { title: meta.title, author: L.issuer.name || b.tenantName, creator: 'LUEG', subject: meta.subtitle ?? '' },
    ...(meta.draft && L.content.watermark_draft ? { watermark: { text: 'ENTWURF', color: P, opacity: 0.06, bold: true, fontSize: 90 } } : {}),
    defaultStyle: { font: font ?? 'Roboto', fontSize: fs, color: '#1f2937', lineHeight: 1.15 },
    styles: {
      title: { fontSize: fs + 11, bold: true, color: P },
      subtitle: { fontSize: fs + 2, color: MUTED, margin: [0, 2, 0, 0] },
      h1: { fontSize: fs + 4, bold: true, color: P, margin: [0, 14, 0, 6] },
      h2: { fontSize: fs + 1.5, bold: true, color: P, margin: [0, 10, 0, 4] },
      th: { bold: true, color: '#ffffff', fillColor: P, fontSize: fs - 0.5 },
      small: { fontSize: fs - 1.5, color: MUTED },
      label: { fontSize: fs - 1.5, color: MUTED },
    },
    header: (page: number) => (!L.header.enabled || (cover && page === 1) || (!L.header.first_page && page === (cover ? 2 : 1)) ? null : {
      margin: [side, gap - 12, side, 0],
      stack: [
        { columns: [{ width: '*', ...logo(asset(L.header.logo_left_id), 'left', hFit(L.header.logo_left_height)) }, { width: '*', stack: headerText(), alignment: 'center', margin: [0, 6, 0, 0] },
          { width: '*', ...logo(asset(L.header.logo_right_id), 'right', hFit(L.header.logo_right_height)) }] },
        ...(L.header.line ? [{ canvas: [{ type: 'line', x1: 0, y1: 6, x2: pageW - 2 * side, y2: 6, lineWidth: 1.5, lineColor: A }] }] : []),
      ],
    }),
    footer: (current: number, total: number, sz: { width: number }) => (!L.footer.enabled || (cover && current === 1) ? null : {
      margin: [side, 10, side, 0],
      stack: [
        ...(L.footer.line ? [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: sz.width - 2 * side, y2: 0, lineWidth: 0.5, lineColor: LINE }] }] : []),
        { margin: [0, 5, 0, 0], columns: [
          { width: '*', ...footerField(L.footer.left, current, total, 'left') },
          { width: 'auto', ...footerField(L.footer.center, current, total, 'center'), margin: [10, 0, 10, 0] },
          { width: '*', ...footerField(L.footer.right, current, total, 'right') },
        ] },
        ...(productNote() ? [productNote()] : []),
      ],
    }),
    // Ueberschriften nie allein am Seitenende
    pageBreakBefore: (node: any) => !!node.headlineLevel && (node.startPosition?.verticalRatio ?? 0) > 0.82,
    content: applyTableLayout([...coverPage, ...titleBlock, ...body], tableLayout(L.style.table, P), P),
  };
}

export async function render(def: Content): Promise<{ buffer: Buffer; pages: number }> {
  const doc = pdfmake.createPdf(def);
  const buffer: Buffer = await doc.getBuffer();
  const pages = (buffer.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
  return { buffer, pages };
}

// ---------- Bausteine ----------

export const zebra = {
  hLineWidth: (i: number, node: any) => (i === 0 || i === node.table.body.length ? 0.5 : 0.25),
  vLineWidth: () => 0,
  hLineColor: () => LINE,
  fillColor: (row: number) => (row > 0 && row % 2 === 0 ? '#f6f7f9' : null),
  paddingTop: () => 3, paddingBottom: () => 3, paddingLeft: () => 4, paddingRight: () => 4,
};

/** Tabelle mit Kopfzeile (wird bei Seitenumbruch wiederholt) */
export function table(head: string[], rows: Content[][], widths: (number | string)[]): Content {
  return {
    table: { headerRows: 1, dontBreakRows: true, widths, body: [head.map((h) => ({ text: h, style: 'th' })), ...rows] },
    layout: 'lueg-table',
    margin: [0, 2, 0, 6],
  };
}

/** Farbige Stufe (z.B. Risikohoehe) */
export function chip(text: string, color: string | null | undefined): Content {
  if (!color) return { text };
  return { table: { body: [[{ text, color: readable(color), fillColor: color, fontSize: 8, bold: true, alignment: 'center' }]] },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 1, paddingBottom: () => 1, paddingLeft: () => 3, paddingRight: () => 3 } };
}

export function readable(hex: string) {
  const h = hex.replace('#', '');
  if (h.length < 6) return '#000000';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#111827' : '#ffffff';
}

/** Kennzahlen als Kacheln */
export function kpis(items: [string, string | number][]): Content {
  return {
    margin: [0, 4, 0, 8],
    table: { widths: items.map(() => '*'), body: [items.map(([k, v]) => ({ stack: [{ text: String(v), fontSize: 16, bold: true, color: NAVY }, { text: k, style: 'label' }], fillColor: '#f1f5f9' }))] },
    layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 || i === items.length ? 0 : 4), vLineColor: () => '#ffffff', paddingTop: () => 6, paddingBottom: () => 6, paddingLeft: () => 8 },
  };
}

/** Unterschriftsfelder (Name, Funktion, Ort/Datum, Unterschrift) */
export function signatures(boxes: { role: string; name?: string | null; note?: string | null }[], heading?: string): Content {
  return {
    unbreakable: true,
    stack: [...(heading ? [{ text: heading, style: 'h1' }] : []), { margin: [0, 6, 0, 0], columnGap: 24, columns: boxes.map((b) => ({
      width: '*',
      stack: [
        { text: b.role, bold: true, color: NAVY, margin: [0, 0, 0, 2] },
        ...(b.note ? [{ text: b.note, style: 'small', margin: [0, 0, 0, 4] }] : []),
        { text: `Name: ${b.name ?? ''}`, margin: [0, 6, 0, 0] },
        { text: 'Ort, Datum:', margin: [0, 14, 0, 0] },
        { canvas: [{ type: 'line', x1: 52, y1: 0, x2: 230, y2: 0, lineWidth: 0.5, lineColor: '#4b5563' }] },
        { text: 'Unterschrift:', margin: [0, 26, 0, 0] },
        { canvas: [{ type: 'line', x1: 52, y1: 0, x2: 230, y2: 0, lineWidth: 0.5, lineColor: '#4b5563' }] },
      ],
    })) }],
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Heatmap als Vektorgrafik: Feldfarben, Risiken je Feld, Akzeptanzlinie */
export function heatmap(model: any, risks: { ref_code: string; likelihood: number; impact: number }[], width = 480): Content {
  const Ls = [...model.likelihood].sort((a: any, b: any) => b.value - a.value);
  const Is = [...model.impact].sort((a: any, b: any) => a.value - b.value);
  const labelW = 92, bottom = 30;
  const cw = (width - labelW) / Is.length;
  const ch = Math.min(46, Math.max(30, 220 / Ls.length));
  const H = ch * Ls.length + bottom;
  const acc = new Set<string>(model.acceptable ?? []);
  const maxL = Math.max(...Ls.map((x: any) => x.value));
  const maxI = Math.max(...Is.map((x: any) => x.value));
  const parts: string[] = [];
  Ls.forEach((l: any, r: number) => {
    const y = r * ch;
    parts.push(`<text x="0" y="${y + ch / 2 + 3}" font-size="7.5" fill="#374151">${l.value} ${esc(String(l.label)).slice(0, 18)}</text>`);
    Is.forEach((i: any, c: number) => {
      const x = labelW + c * cw;
      const k = `${l.value},${i.value}`;
      const here = risks.filter((x2) => x2.likelihood === l.value && x2.impact === i.value).map((x2) => x2.ref_code);
      const color = model.colors?.[k] ?? '#dee2e6';
      parts.push(`<rect x="${x}" y="${y}" width="${cw}" height="${ch}" fill="${color}" fill-opacity="${here.length ? 1 : 0.45}" stroke="#ffffff" stroke-width="1"/>`);
      const fg = readable(color);
      const perLine = Math.max(1, Math.floor(cw / 34));
      here.slice(0, perLine * 3).forEach((code, n) => {
        const lx = x + 3 + (n % perLine) * 34, ly = y + 10 + Math.floor(n / perLine) * 10;
        parts.push(`<text x="${lx}" y="${ly}" font-size="7" font-weight="bold" fill="${fg}">${esc(code)}</text>`);
      });
      if (here.length > perLine * 3) parts.push(`<text x="${x + cw - 14}" y="${y + ch - 3}" font-size="7" fill="${fg}">+${here.length - perLine * 3}</text>`);
    });
  });
  // Akzeptanzlinie
  Ls.forEach((l: any, r: number) => Is.forEach((i: any, c: number) => {
    if (!acc.has(`${l.value},${i.value}`)) return;
    const x = labelW + c * cw, y = r * ch;
    if (l.value < maxL && !acc.has(`${l.value + 1},${i.value}`)) parts.push(`<line x1="${x}" y1="${y}" x2="${x + cw}" y2="${y}" stroke="#111827" stroke-width="2.5"/>`);
    if (i.value < maxI && !acc.has(`${l.value},${i.value + 1}`)) parts.push(`<line x1="${x + cw}" y1="${y}" x2="${x + cw}" y2="${y + ch}" stroke="#111827" stroke-width="2.5"/>`);
  }));
  Is.forEach((i: any, c: number) => {
    parts.push(`<text x="${labelW + c * cw + cw / 2}" y="${ch * Ls.length + 11}" font-size="7.5" fill="#374151" text-anchor="middle">${i.value} ${esc(String(i.label)).slice(0, 16)}</text>`);
  });
  parts.push(`<text x="0" y="${ch * Ls.length + 11}" font-size="7" fill="#6b7280">W / A</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${H}" viewBox="0 0 ${width} ${H}">${parts.join('')}</svg>`;
  return {
    stack: [
      { svg, width },
      { margin: [0, 2, 0, 6], columns: [
        { width: 'auto', text: `Modell: ${model.name}, Version ${model.version} (${Ls.length}×${Is.length}).  Zeilen: Wahrscheinlichkeit (W), Spalten: Auswirkung (A)`, style: 'small' },
        ...(acc.size ? [{ width: 22, canvas: [{ type: 'line', x1: 6, y1: 5, x2: 20, y2: 5, lineWidth: 2.5, lineColor: '#111827' }] }, { width: 'auto', text: 'Akzeptanzlinie', style: 'small' }] : []),
      ] },
    ],
  };
}
