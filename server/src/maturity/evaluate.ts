/**
 * Reifegrad-Auswertung nach der Methode des Assessment-Tools IKT-Minimalstandard (BACS, frueher BWL), Version 1.11:
 * - jede Aktivitaet wird mit Tier 0-4 oder n/a (mit Begruendung) bewertet
 * - Kategorie (z.B. ID.AM) = Mittelwert der bewerteten Aktivitaeten, n/a zaehlt nicht
 * - Funktion (z.B. ID) = Mittelwert ihrer Kategorien
 * - Gesamt («Overall Cyber Security Maturity Rating») = Mittelwert der Funktionen
 * - Soll je Kategorie (Vorgabe 2.6), Soll der Funktion = Mittelwert der Kategorie-Soll; erfuellt, wenn Ist >= Soll
 * Fuer andere Kataloge gilt dieselbe Logik: Kategorie = uebergeordneter Abschnitt, Funktion = Kapitel.
 */

export const TIERS: { value: number; label: string; en: string; text: string }[] = [
  { value: 0, label: 'Tier 0', en: 'Not implemented', text: 'Nicht umgesetzt' },
  { value: 1, label: 'Tier 1', en: 'Partial', text: 'Partiell umgesetzt, nicht vollständig definiert und abgenommen' },
  { value: 2, label: 'Tier 2', en: 'Risk informed', text: 'Partiell umgesetzt, vollständig definiert und abgenommen' },
  { value: 3, label: 'Tier 3', en: 'Repeatable', text: 'Umgesetzt, vollständig oder grösstenteils umgesetzt, statisch' },
  { value: 4, label: 'Tier 4', en: 'Adaptive', text: 'Dynamisch, umgesetzt, kontinuierlich überprüft, verbessert' },
];
export const NA_TEXT = 'Nicht applizierbar, Begründung notwendig';
export const DEFAULT_TARGET = 2.6;

export interface MaturityItem {
  id: string;            // checklist_item.id
  code: string | null;
  title: string;
  cat_code: string | null; cat_title: string | null;
  fn_code: string | null; fn_title: string | null;
  priority: number | null;
  maturity: number | null;
  not_applicable: boolean;
  finding_text: string | null;
}

export interface Node { code: string; title: string; ist: number | null; soll: number; avg: number | null; fulfilled: boolean | null; rated: number; na: number; open: number; total: number }
export interface CategoryResult extends Node { items: MaturityItem[] }
export interface FunctionResult extends Node { categories: CategoryResult[] }
export interface MaturityResult { overall: Node; functions: FunctionResult[]; complete: boolean }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const round2 = (x: number | null) => (x == null ? null : Math.round(x * 100) / 100);

export function evaluate(items: MaturityItem[], target = DEFAULT_TARGET, targets: Record<string, number> = {}): MaturityResult {
  const fns = new Map<string, { title: string; cats: Map<string, { title: string; items: MaturityItem[] }> }>();
  for (const it of items) {
    const fk = it.fn_code ?? it.cat_code ?? '–';
    const ck = it.cat_code ?? fk;
    if (!fns.has(fk)) fns.set(fk, { title: it.fn_title ?? it.cat_title ?? 'Weitere Punkte', cats: new Map() });
    const f = fns.get(fk)!;
    if (!f.cats.has(ck)) f.cats.set(ck, { title: it.cat_title ?? it.fn_title ?? 'Weitere Punkte', items: [] });
    f.cats.get(ck)!.items.push(it);
  }
  const count = (xs: MaturityItem[]) => ({
    rated: xs.filter((x) => x.maturity != null).length, na: xs.filter((x) => x.not_applicable).length,
    open: xs.filter((x) => x.maturity == null && !x.not_applicable).length, total: xs.length,
  });
  const functions: FunctionResult[] = [];
  for (const [fcode, f] of fns) {
    const categories: CategoryResult[] = [];
    for (const [ccode, c] of f.cats) {
      const ist = mean(c.items.filter((x) => x.maturity != null).map((x) => x.maturity!));
      const soll = Number(targets[ccode] ?? target);
      categories.push({ code: ccode, title: c.title, ist: round2(ist), soll, avg: null, fulfilled: ist == null ? null : ist >= soll - 1e-9, ...count(c.items), items: c.items });
    }
    const ist = mean(categories.filter((c) => c.ist != null).map((c) => c.ist!));
    const soll = round2(mean(categories.map((c) => c.soll)))!;
    for (const c of categories) c.avg = round2(ist);
    const all = categories.flatMap((c) => c.items);
    functions.push({ code: fcode, title: f.title, ist: round2(ist), soll, avg: null, fulfilled: ist == null ? null : ist >= soll - 1e-9, ...count(all), categories });
  }
  const ist = mean(functions.filter((f) => f.ist != null).map((f) => f.ist!));
  const soll = round2(mean(functions.map((f) => f.soll))) ?? target;
  for (const f of functions) f.avg = round2(ist);
  const c = count(items);
  return {
    overall: { code: 'overall', title: 'Gesamtreife (Overall Cyber Security Maturity Rating)', ist: round2(ist), soll, avg: round2(ist), fulfilled: ist == null ? null : ist >= soll - 1e-9, ...c },
    functions, complete: c.open === 0 && c.total > 0,
  };
}

/** Reifegrad als Erfuellungsgrad fuer SoA und Erfuellungsmatrix (Tier x 25 %) */
export const maturityToPct = (m: number) => m * 25;

/** Netzdiagramm (SVG) mit Ist, Ø und Soll, wie im Assessment-Tool */
export function radarSvg(axes: { label: string; ist: number | null; avg: number | null; soll: number }[], size = 320, colors = { ist: '#1c7ed6', avg: '#868e96', soll: '#e8590c' }): string {
  const n = axes.length;
  const pad = 84, r = (size - 2 * pad) / 2, cx = size / 2, cy = size / 2;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return [cx + (r * v / 4) * Math.cos(a), cy + (r * v / 4) * Math.sin(a)];
  };
  const parts: string[] = [];
  for (let lv = 1; lv <= 4; lv++) {
    const ring = axes.map((_, i) => pt(i, lv).map((x) => x.toFixed(1)).join(',')).join(' ');
    parts.push(n >= 3 ? `<polygon points="${ring}" fill="none" stroke="#dee2e6" stroke-width="0.8"/>` : `<circle cx="${cx}" cy="${cy}" r="${r * lv / 4}" fill="none" stroke="#dee2e6" stroke-width="0.8"/>`);
    const [lx, ly] = pt(0, lv);
    parts.push(`<text x="${lx + 3}" y="${ly + 3}" font-size="7" fill="#868e96">${lv}</text>`);
  }
  axes.forEach((a, i) => {
    const [x, y] = pt(i, 4);
    parts.push(`<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#dee2e6" stroke-width="0.8"/>`);
    const [tx, ty] = pt(i, 4.55);
    const anchor = Math.abs(tx - cx) < 8 ? 'middle' : tx > cx ? 'start' : 'end';
    const words = a.label.split(' ');
    const lines: string[] = [];
    for (const w of words) { if (lines.length && (lines[lines.length - 1] + ' ' + w).length <= 18) lines[lines.length - 1] += ' ' + w; else lines.push(w); }
    lines.slice(0, 3).forEach((l, k) => parts.push(`<text x="${tx.toFixed(1)}" y="${(ty + 3 + (k - (Math.min(lines.length, 3) - 1) / 2) * 9).toFixed(1)}" font-size="7.5" fill="#343a40" text-anchor="${anchor}">${esc(l)}</text>`));
  });
  const poly = (key: 'ist' | 'avg' | 'soll', color: string, dash: string, fill: boolean) => {
    const pts = axes.map((a, i) => pt(i, a[key] ?? 0).map((x) => x.toFixed(1)).join(',')).join(' ');
    parts.push(`<polygon points="${pts}" fill="${fill ? color : 'none'}" fill-opacity="${fill ? 0.18 : 0}" stroke="${color}" stroke-width="1.6"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
  };
  poly('soll', colors.soll, '4 3', false);
  poly('avg', colors.avg, '2 2', false);
  poly('ist', colors.ist, '', true);
  axes.forEach((a, i) => { if (a.ist != null) { const [x, y] = pt(i, a.ist); parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="${colors.ist}"/>`); } });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${parts.join('')}</svg>`;
}
