import type { Db } from '../db.js';
import { maturityResult, consolidationResult } from '../routes/maturity.js';
import { radarSvg, radarMultiSvg, AREA_COLORS, NA_TEXT, type Node, type ConsNode } from '../maturity/evaluate.js';
import { type Content, fmtDate, kpis, lab, MUTED, signatures, table, txt } from './pdf.js';

const f2 = (v: number | null | undefined) => (v == null ? '–' : v.toFixed(2));
const PRIO: Record<string, string> = { '1': 'Hoch', '2': 'Mittel', '3': 'Tief' };
const OK = '#2f9e44', BAD = '#c92a2a';
const yes = (v: boolean | null) => (v == null ? { text: '–' } : { text: v ? 'ja' : 'nein', color: v ? OK : BAD, bold: true });
const rating = (it: any) => (it.not_applicable ? 'n/a' : it.maturity == null ? '–' : String(it.maturity));
const short = (t: string) => t.replace(/\s*\(.*\)\s*$/, '');

function resultTable(head: string, rows: (Node & { bold?: boolean })[]): Content {
  return table([head, 'Ist', 'Ø', 'Soll', 'erfüllt'], rows.map((r) => [
    { text: r.title, bold: !!r.bold }, { text: f2(r.ist), alignment: 'right', bold: !!r.bold }, { text: f2(r.avg), alignment: 'right' },
    { text: f2(r.soll), alignment: 'right' }, yes(r.fulfilled),
  ]), ['*', 34, 34, 34, 40]);
}

function radar(axes: { label: string; ist: number | null; avg: number | null; soll: number }[], width = 230): Content {
  return { stack: [
    { svg: radarSvg(axes, 320), width, alignment: 'center' },
    { text: [{ text: '■ ', color: '#1c7ed6' }, 'Ist   ', { text: '- - ', color: '#868e96' }, 'Ø   ', { text: '- - ', color: '#e8590c' }, 'Soll'], style: 'small', alignment: 'center' },
  ] };
}

/** Assessment-Bericht im Aufbau des Assessment-Tools IKT-Minimalstandard (Gesamt, je Funktion, alle Aktivitaeten) */
export async function maturityReport(db: Db, p: Record<string, any>, scope: 'summary' | 'detail', get: <T = any>(url: string) => Promise<T>) {
  const d = await get(`/api/interviews/${p.id}/full`);
  const iv = d.interview;
  const m = (await maturityResult(db, p.id))!;
  const r = m.result;
  const fw = (await db.query(`SELECT f.name, v.version FROM checklist_item i JOIN requirement q ON q.id = i.requirement_id JOIN framework_version v ON v.id = q.framework_version_id
    JOIN framework f ON f.id = v.framework_id WHERE i.checklist_id = $1 LIMIT 1`, [iv.checklist_id])).rows[0];
  const interviewer = (await db.query(`SELECT display_name FROM app_user WHERE id = $1`, [iv.interviewer_id])).rows[0]?.display_name;
  const measures = (await db.query(`SELECT a.checklist_item_id, m.ref_code, m.title, m.description, m.due_date, m.priority, m.status, coalesce(pp.name, u.display_name) AS responsible
      FROM interview_answer a JOIN interview_answer_measure am ON am.answer_id = a.id JOIN measure m ON m.id = am.measure_id
      LEFT JOIN person pp ON pp.id = m.responsible_person_id LEFT JOIN app_user u ON u.id = m.responsible_id
     WHERE a.interview_id = $1 ORDER BY m.ref_code`, [iv.id])).rows;
  const byItem = new Map<string, any[]>();
  for (const x of measures) byItem.set(x.checklist_item_id, [...(byItem.get(x.checklist_item_id) ?? []), x]);

  const body: Content[] = [];
  body.push({ _sec: 'maturity.kpis' });
  body.push(kpis([['Gesamtreife (Ist)', f2(r.overall.ist)], ['Soll', f2(r.overall.soll)], ['Anforderung erfüllt', r.overall.fulfilled == null ? '–' : r.overall.fulfilled ? 'ja' : 'nein'],
    ['bewertet', `${r.overall.rated + r.overall.na} / ${r.overall.total}`]]));
  if (!r.complete) body.push({ text: `Noch nicht vollständig: ${r.overall.open} Aktivitäten ohne Bewertung. Die Werte beruhen auf den bewerteten Aktivitäten.`, color: '#e8590c', margin: [0, 4, 0, 0] });

  body.push({ _sec: 'maturity.method' });
  body.push({ text: 'Bewertungsmethode', style: 'h2', headlineLevel: 1 });
  body.push({ text: `Jede Aktivität wird mit einem Reifegrad (Tier 0 bis 4) bewertet und im Kommentar begründet. n/a ist nur mit Begründung zulässig und zählt nicht in den Durchschnitt. Kategorie = Mittelwert der bewerteten Aktivitäten, Funktion = Mittelwert ihrer Kategorien, Gesamtreife = Mittelwert der fünf Funktionen. Die Anforderung gilt als erfüllt, wenn die Gesamtreife das Soll erreicht (Soll je Kategorie, Vorgabe ${f2(m.target)}). Methode nach dem Assessment-Tool IKT-Minimalstandard, Version 1.11.`, margin: [0, 0, 0, 6] });
  body.push(table(['Wert', 'Bedeutung'], [...m.tiers.map((t) => [`${t.value} (${t.en})`, t.text]), ['n/a', NA_TEXT]], [90, '*']));

  body.push({ _sec: 'maturity.overview' });
  body.push({ text: 'Gesamtreife der Cybersicherheit', style: 'h1', headlineLevel: 1, pageBreak: 'before' });
  body.push({ columns: [
    { width: '*', stack: [resultTable('Funktion', [...r.functions.map((f) => ({ ...f, title: `${f.code} ${short(f.title)}` })), { ...r.overall, title: 'Gesamt', bold: true }])] },
    { width: 240, stack: [radar(r.functions.map((f) => ({ label: `${f.code} ${short(f.title)}`, ist: f.ist, avg: f.avg, soll: f.soll })))] },
  ], columnGap: 14 });

  body.push({ _sec: 'maturity.functions' });
  for (const f of r.functions) {
    body.push({ text: `${f.code} ${f.title}`, style: 'h2', headlineLevel: 1, margin: [0, 14, 0, 4] });
    body.push({ unbreakable: true, columns: [
      { width: '*', stack: [resultTable('Kategorie', [...f.categories.map((c) => ({ ...c, title: c.code !== f.code ? `${c.code} ${c.title}` : c.title })), { ...f, title: `${f.code} gesamt`, bold: true }])] },
      { width: 240, stack: [radar(f.categories.map((c) => ({ label: short(c.title), ist: c.ist, avg: c.avg, soll: c.soll })))] },
    ], columnGap: 14 });
  }

  body.push({ _sec: 'maturity.activities' });
  body.push({ text: 'Bewertung je Aktivität', style: 'h1', headlineLevel: 1, pageBreak: 'before' });
  for (const f of r.functions) {
    body.push({ text: `${f.code} ${f.title}`, style: 'h2', headlineLevel: 1, margin: [0, 8, 0, 4] });
    const rows: Content[][] = [];
    for (const c of f.categories) {
      rows.push([{ text: `${c.code !== f.code ? `${c.code} ` : ''}${c.title}   Ist ${f2(c.ist)} · Soll ${f2(c.soll)}`, colSpan: 5, bold: true, fillColor: '#eef2f6' }, '', '', '', '']);
      for (const it of c.items) {
        const ms = scope === 'detail' ? byItem.get(it.id) ?? [] : [];
        rows.push([txt(it.code), txt(it.title), PRIO[String(it.priority)] ?? '–', { text: rating(it), alignment: 'center', bold: true },
          { stack: [{ text: txt(it.finding_text) }, ...ms.map((x) => ({ text: `${x.ref_code}: ${x.title}${x.due_date ? `, bis ${fmtDate(x.due_date)}` : ''}${x.responsible ? `, ${x.responsible}` : ''}`, style: 'small', color: MUTED }))] }]);
      }
    }
    body.push(table(['Nr.', 'Aktivität', 'Priorität', 'Bewertung', 'Kommentar'], rows, [42, '*', 40, 44, 180]));
  }

  body.push({ _sec: 'maturity.measures' });
  if (measures.length) {
    body.push({ text: 'Massnahmen', style: 'h1', headlineLevel: 1 });
    body.push(table(['Ref', 'Massnahme', 'Zuständig', 'Termin', 'Priorität', 'Status'], measures.map((x) => [txt(x.ref_code), txt(x.title), txt(x.responsible), fmtDate(x.due_date),
      lab('priority', x.priority), lab('measure_status', x.status)]), [44, '*', 84, 50, 40, 56]));
  }
  body.push({ _sec: 'maturity.signatures' });
  body.push(signatures([{ role: 'Erstellt durch', name: interviewer }, { role: 'Bestätigt durch', name: d.participants.map((x: any) => x.name).join(', ') }], 'Bestätigung'));

  return {
    subtitle: `${iv.ref_code} ${iv.title}`,
    facts: [['Assessment', `${iv.ref_code} ${iv.title}`], ['Katalog', fw ? `${fw.name} ${fw.version}` : '–'], ['Gesellschaft', txt(iv.legal_entity_name)],
      ['Datum', fmtDate(iv.interview_date)], ['Erstellt durch', txt(interviewer)], ['Beteiligte', d.participants.map((x: any) => x.function ? `${x.name} (${x.function})` : x.name).join(', ') || '–'],
      ['Status', lab('interview_status', iv.status)]] as [string, string][],
    body, objectId: iv.id as string, draft: !r.complete,
  };
}

// ---------------------------------------------------------------- Konsolidiertes Assessment (mehrere Bereiche, z.B. IT und OT)

function compareTable(head: string, rows: (ConsNode & { label: string; bold?: boolean })[], areas: { id: string; label: string }[]): Content {
  const w = Math.max(30, Math.min(44, 160 / Math.max(areas.length, 1)));
  return table([head, ...areas.map((a) => a.label), 'konsol.', 'Soll', 'erfüllt', '!'], rows.map((r) => [
    { text: r.label, bold: !!r.bold },
    ...areas.map((a) => { const v = r.areas.find((x) => x.id === a.id); return { text: f2(v?.ist), alignment: 'right', color: v?.ist != null && v.ist < v.soll ? BAD : undefined }; }),
    { text: f2(r.ist), alignment: 'right', bold: true }, { text: f2(r.soll), alignment: 'right' }, yes(r.fulfilled),
    { text: r.warnings.length ? '!' : '', color: '#e8590c', bold: true, alignment: 'center' },
  ]), ['*', ...areas.map(() => w), 34, 30, 36, 12]);
}

function multiRadar(axes: string[], rows: ConsNode[], areas: { id: string; label: string }[], width = 230): Content {
  const series: { label: string; color: string; values: (number | null)[]; dash?: string; fill?: boolean; width?: number }[] = [
    { label: 'Soll', color: '#e8590c', dash: '4 3', values: rows.map((r) => r.soll) },
    ...areas.map((a, i) => ({ label: a.label, color: AREA_COLORS[i % AREA_COLORS.length], width: 1.3, values: rows.map((r) => r.areas.find((x) => x.id === a.id)?.ist ?? null) })),
    { label: 'konsolidiert', color: '#212529', fill: true, width: 2, values: rows.map((r) => r.ist) },
  ];
  return { stack: [
    { svg: radarMultiSvg(axes, series, 320), width, alignment: 'center' },
    { text: series.flatMap((s) => [{ text: s.dash ? '- - ' : '■ ', color: s.color }, `${s.label}   `]), style: 'small', alignment: 'center' },
  ] };
}

export async function consolidatedReport(db: Db, p: Record<string, any>, scope: 'summary' | 'detail') {
  const d = await consolidationResult(db, p.id);
  if (!d) throw Object.assign(new Error('Konsolidierung nicht gefunden'), { statusCode: 404 });
  const c = d.consolidation, r = d.result;
  const areas = r.areas.map((a) => ({ id: a.id, label: a.label }));
  const body: Content[] = [];
  body.push({ _sec: 'maturity_consolidated.kpis' });
  body.push(kpis([['Gesamtreife konsolidiert', f2(r.overall.ist)], ['Soll', f2(r.overall.soll)], ['Anforderung erfüllt', r.overall.fulfilled == null ? '–' : r.overall.fulfilled ? 'ja' : 'nein'], ['Hinweise', String(r.warnings)]]));
  if (r.overall.warnings.length) body.push({ text: `${r.overall.fulfilled ? 'Erfüllt nur im Mittel: ' : 'Hinweis: '}${r.overall.warnings.join('; ')}.`, color: '#e8590c', bold: true, margin: [0, 6, 0, 0] });
  if (r.areas.some((a) => !a.complete)) body.push({ text: `Noch nicht vollständig bewertet: ${r.areas.filter((a) => !a.complete).map((a) => a.label).join(', ')}.`, color: '#e8590c', margin: [0, 4, 0, 0] });

  body.push({ _sec: 'maturity_consolidated.areas' });
  body.push({ text: 'Bereiche', style: 'h2', headlineLevel: 1 });
  body.push(table(['Bereich', 'Assessment', 'Gewicht', 'Gesamt', 'Soll', 'erfüllt', 'bewertet'], r.areas.map((a) => {
    const m = d.members.find((x: any) => x.interview_id === a.id);
    return [{ text: a.label, bold: true }, `${m?.ref_code ?? ''} ${m?.title ?? ''}`.trim(), { text: String(a.weight), alignment: 'right' }, { text: f2(a.overall.ist), alignment: 'right' },
      { text: f2(a.overall.soll), alignment: 'right' }, yes(a.overall.fulfilled), `${a.overall.rated + a.overall.na} / ${a.overall.total}`];
  }), [50, '*', 40, 40, 34, 40, 50]));
  body.push({ text: 'Methode: je Kategorie gewichteter Mittelwert der Bereiche (gleiche Gewichte = einfacher Mittelwert); Funktion = Mittelwert der Kategorien, Gesamtreife = Mittelwert der Funktionen, wie im Assessment-Tool IKT-Minimalstandard 1.11. Erfüllt, wenn der konsolidierte Wert das Soll erreicht. «!» markiert Zeilen, in denen ein Bereich unter Soll liegt oder die Bereiche um 1 Tier oder mehr abweichen.', style: 'small', color: MUTED, margin: [0, 4, 0, 0] });

  body.push({ _sec: 'maturity_consolidated.overview' });
  body.push({ text: 'Gesamtreife je Funktion', style: 'h1', headlineLevel: 1, pageBreak: 'before' });
  body.push({ columns: [
    { width: '*', stack: [compareTable('Funktion', [...r.functions.map((f) => ({ ...f, label: `${f.code} ${short(f.title)}` })), { ...r.overall, label: 'Gesamt', bold: true }], areas)] },
    { width: 230, stack: [multiRadar(r.functions.map((f) => `${f.code} ${short(f.title)}`), r.functions, areas)] },
  ], columnGap: 12 });

  body.push({ _sec: 'maturity_consolidated.functions' });
  for (const f of r.functions) {
    body.push({ text: `${f.code} ${f.title}`, style: 'h2', headlineLevel: 1, margin: [0, 14, 0, 4] });
    body.push({ unbreakable: true, columns: [
      { width: '*', stack: [compareTable('Kategorie', [...f.categories.map((x) => ({ ...x, label: `${x.code} ${short(x.title)}` })), { ...f, label: `${f.code} gesamt`, bold: true }], areas)] },
      { width: 230, stack: [multiRadar(f.categories.map((x) => short(x.title)), f.categories, areas)] },
    ], columnGap: 12 });
  }

  body.push({ _sec: 'maturity_consolidated.deviations' });
  const dev = r.functions.flatMap((f) => f.categories.filter((x) => x.warnings.length).map((x) => ({ ...x, fn: f.code })))
    .sort((a, b) => (b.spread ?? 0) - (a.spread ?? 0));
  body.push({ text: 'Abweichungen und Bereiche unter Soll', style: 'h1', headlineLevel: 1, pageBreak: 'before' });
  body.push(dev.length ? table(['Kategorie', ...areas.map((a) => a.label), 'Abw.', 'Hinweis'], (scope === 'detail' ? dev : dev.slice(0, 15)).map((x) => [
    `${x.code} ${short(x.title)}`, ...areas.map((a) => { const v = x.areas.find((y) => y.id === a.id); return { text: f2(v?.ist), alignment: 'right', color: v?.ist != null && v.ist < v.soll ? BAD : undefined }; }),
    { text: f2(x.spread), alignment: 'right' }, { text: x.warnings.join('; '), style: 'small' },
  ]), ['*', ...areas.map(() => 34), 30, 170]) : { text: 'Keine Abweichungen: alle Bereiche erreichen das Soll und liegen weniger als 1 Tier auseinander.', color: MUTED });
  if (scope !== 'detail' && dev.length > 15) body.push({ text: `… und ${dev.length - 15} weitere (Detailbericht).`, style: 'small', color: MUTED });
  body.push({ text: 'Die Bewertung je Aktivität steht in den Berichten der einzelnen Bereiche.', style: 'small', color: MUTED, margin: [0, 6, 0, 0] });

  body.push({ _sec: 'maturity_consolidated.signatures' });
  body.push(signatures([{ role: 'Erstellt durch' }, { role: 'Kenntnisnahme' }], 'Bestätigung'));
  return {
    subtitle: `${c.ref_code} ${c.title}`,
    facts: [['Konsolidierung', `${c.ref_code} ${c.title}`], ['Gesellschaft', txt(c.legal_entity_name)], ['Bereiche', areas.map((a) => a.label).join(', ')],
      ['Gewichtung', r.areas.every((a) => a.weight === r.areas[0].weight) ? 'gleich (Mittelwert)' : r.areas.map((a) => `${a.label} ${a.weight}`).join(', ')]] as [string, string][],
    body, objectId: c.id as string, draft: r.areas.some((a) => !a.complete),
  };
}
