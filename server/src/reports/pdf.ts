// PDF-Erzeugung mit pdfmake (reines JavaScript, laeuft ohne Browser auch im Docker-Container)
import { createRequire } from 'node:module';
import path from 'node:path';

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

export interface Branding {
  tenantName: string;
  logoLeft?: { mime: string; data: Buffer } | null;
  logoRight?: { mime: string; data: Buffer } | null;
  issuerName?: string | null;
  issuerDetails?: string | null;
  footerText?: string | null;
  showLueg?: boolean;
}

export interface ReportMeta {
  title: string;
  subtitle?: string;
  confidentiality: string;
  createdBy: string;
  facts: [string, string][];          // Kopfdaten auf Seite 1
  orientation?: 'portrait' | 'landscape';
}

function logo(img: Branding['logoLeft'], align: 'left' | 'right'): Content {
  if (!img) return { text: '' };
  if (img.mime === 'image/svg+xml') return { svg: img.data.toString('utf8'), fit: [140, 38], alignment: align };
  return { image: `data:${img.mime};base64,${img.data.toString('base64')}`, fit: [140, 38], alignment: align };
}

/** Kopf- und Fusszeile, Titelblock und Stile im LUEG-Layout */
export function document(b: Branding, meta: ReportMeta, body: Content[]): Content {
  const now = new Date();
  const conf = CONFIDENTIALITY[meta.confidentiality] ?? meta.confidentiality;
  const facts = [...meta.facts, ['Erstellt', `${fmtDateTime(now)}, ${meta.createdBy}`], ...(b.issuerName ? [['Herausgeber', b.issuerName] as [string, string]] : [])];
  return {
    pageSize: 'A4',
    pageOrientation: meta.orientation ?? 'portrait',
    pageMargins: [40, 72, 40, 56],
    info: { title: meta.title, author: b.issuerName || b.tenantName, creator: 'LUEG', subject: meta.subtitle ?? '' },
    defaultStyle: { font: 'Roboto', fontSize: 9, color: '#1f2937', lineHeight: 1.15 },
    styles: {
      title: { fontSize: 20, bold: true, color: NAVY },
      subtitle: { fontSize: 11, color: MUTED, margin: [0, 2, 0, 0] },
      h1: { fontSize: 13, bold: true, color: NAVY, margin: [0, 14, 0, 6] },
      h2: { fontSize: 10.5, bold: true, color: NAVY, margin: [0, 10, 0, 4] },
      th: { bold: true, color: '#ffffff', fillColor: NAVY, fontSize: 8.5 },
      small: { fontSize: 7.5, color: MUTED },
      label: { fontSize: 7.5, color: MUTED },
    },
    header: (page: number) => ({
      margin: [40, 20, 40, 0],
      stack: [
        { columns: [logo(b.logoLeft, 'left'),
          { width: '*', stack: [{ text: b.tenantName, bold: true, color: NAVY, fontSize: 8.5 }, { text: meta.title, color: MUTED, fontSize: 7.5 }],
            alignment: 'center', margin: [0, page === 1 ? 4 : 6, 0, 0] },
          logo(b.logoRight, 'right')] },
        { canvas: [{ type: 'line', x1: 0, y1: 6, x2: (meta.orientation === 'landscape' ? 841.89 : 595.28) - 80, y2: 6, lineWidth: 1.5, lineColor: TEAL }] },
      ],
    }),
    footer: (current: number, total: number, size: { width: number }) => ({
      margin: [40, 14, 40, 0],
      stack: [
        { canvas: [{ type: 'line', x1: 0, y1: 0, x2: size.width - 80, y2: 0, lineWidth: 0.5, lineColor: LINE }] },
        { margin: [0, 5, 0, 0], columns: [
          { width: '*', text: [b.footerText ? `${b.footerText}  ·  ` : '', `Stand ${fmtDateTime(now)}`, b.showLueg ? '  ·  erstellt mit LUEG' : ''], style: 'small' },
          { width: 'auto', text: conf.toUpperCase(), bold: true, fontSize: 7.5, color: CONF_COLOR[meta.confidentiality] ?? NAVY, margin: [10, 0, 10, 0] },
          { width: 'auto', text: `Seite ${current} von ${total}`, style: 'small' },
        ] },
      ],
    }),
    // Ueberschriften nie allein am Seitenende
    pageBreakBefore: (node: any) => !!node.headlineLevel && (node.startPosition?.verticalRatio ?? 0) > 0.82,
    content: [
      { text: meta.title, style: 'title' },
      ...(meta.subtitle ? [{ text: meta.subtitle, style: 'subtitle' }] : []),
      {
        margin: [0, 10, 0, 6],
        table: { widths: [90, '*'], body: facts.map(([k, v]) => [{ text: k, style: 'label' }, { text: v }]) },
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 1, paddingBottom: () => 1, paddingLeft: () => 0 },
      },
      ...(b.issuerDetails ? [{ text: b.issuerDetails, style: 'small', margin: [0, 0, 0, 6] }] : []),
      ...body,
    ],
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
    layout: zebra,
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
