// Drucken / PDF: Berichtseinstellungen je Mandant und Berichte (Risikobericht, Risiko-Detailblatt, SoA, Interview-Bericht, Massnahmenliste)
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import {
  type Branding, type Content, CONFIDENTIALITY, chip, document, fmtDate, heatmap, kpis, lab, MUTED, NAVY, render, signatures, table, txt,
} from '../reports/pdf.js';

type Scope = 'summary' | 'detail';
interface ReportBody { confidentiality?: string; scope?: Scope; params?: Record<string, any> }

const REPORT_TITLES: Record<string, string> = {
  risk_report: 'Risikobericht', risk_sheet: 'Risiko-Detailblatt', soa: 'Erklärung zur Anwendbarkeit (SoA)',
  interview: 'Interview-Bericht (Gap-Analyse)', measures: 'Massnahmenliste',
};

const MAX_LOGO = 2 * 1024 * 1024;

function sniffMime(buf: Buffer): string | null {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  const head = buf.subarray(0, 512).toString('utf8').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'image/svg+xml';
  return null;
}

async function settings(db: Db) {
  return (await db.query(`SELECT * FROM report_settings`)).rows[0] ?? null;
}

async function branding(db: Db, tenantId: string): Promise<Branding> {
  const t = (await db.query(`SELECT name FROM tenant WHERE id = $1`, [tenantId])).rows[0];
  const s = await settings(db);
  const img = async (id: string | null) => {
    if (!id) return null;
    const r = (await db.query(`SELECT mime_type, data FROM report_image WHERE id = $1`, [id])).rows[0];
    return r ? { mime: r.mime_type as string, data: r.data as Buffer } : null;
  };
  return {
    tenantName: t?.name ?? '', logoLeft: await img(s?.logo_left_id ?? null), logoRight: await img(s?.logo_right_id ?? null),
    issuerName: s?.issuer_name, issuerDetails: s?.issuer_details, footerText: s?.footer_text, showLueg: s?.show_lueg_logo ?? false,
  };
}

/** Daten ueber die bestehenden Schnittstellen holen (gleiche Rechte und Mandantentrennung wie in der Oberflaeche) */
function api(app: FastifyInstance, req: FastifyRequest) {
  return async <T = any>(url: string): Promise<T> => {
    const res = await app.inject({ method: 'GET', url, headers: { cookie: req.headers.cookie ?? '' } });
    if (res.statusCode >= 400) throw Object.assign(new Error(res.json()?.error ?? `Daten nicht verfügbar (${url})`), { statusCode: res.statusCode });
    return res.json() as T;
  };
}

const q = (o: Record<string, unknown>) => {
  const p = Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
  return p ? `?${p}` : '';
};

const level = (score: unknown, label: unknown, color: unknown) => (score == null ? { text: '–' } : chip(`${score} ${label ?? ''}`.trim(), color as string));

// ---------------------------------------------------------------- Risiko-Detailblatt
async function riskSheetContent(get: ReturnType<typeof api>, db: Db, id: string, scope: Scope, sig: { owner: string; accept: string }): Promise<{ title: string; facts: [string, string][]; body: Content[] }> {
  const d = await get(`/api/risks/${id}/full`);
  const r = d.risk;
  const names = (await db.query(`SELECT (SELECT display_name FROM app_user WHERE id = $1) AS owner, (SELECT name FROM legal_entity WHERE id = $2) AS le,
      (SELECT name FROM scenario_template WHERE id = $3) AS scenario`, [r.risk_owner_id, r.legal_entity_id, r.scenario_template_id])).rows[0];
  const cur = (kind: string) => d.assessments.find((a: any) => a.kind === kind && a.risk_analysis_id === d.analysis?.id) ?? d.assessments.find((a: any) => a.kind === kind);
  const gross = cur('gross'), net = cur('net'), target = cur('target');
  const body: Content[] = [];
  body.push({ text: 'Risikoszenario', style: 'h1', headlineLevel: 1 }, { text: txt(r.scenario_text) });
  body.push({ text: 'Bewertung', style: 'h1', headlineLevel: 1 });
  body.push(table(['Art', 'Periode', 'W', 'A', 'Risiko', 'Begründung'],
    [gross, net, target].filter(Boolean).map((a: any) => [lab('kind', a.kind), txt(a.analysis_name), String(a.likelihood), String(a.impact),
      level(a.score, a.level_label, a.level_color), { text: [a.rationale ?? '', a.override_reason ? `\nAbweichung vom Vorschlag: ${a.override_reason}` : ''].join('') || '–' }]),
    [40, 70, 18, 18, 70, '*']));
  if (!gross) body.push({ text: 'Noch keine Bewertung erfasst.', color: MUTED });
  if (d.netProposal?.score != null) body.push({ text: `Rechnerischer Netto-Vorschlag: ${d.netProposal.score}`, style: 'small' });
  const marks = [gross, net].filter(Boolean).map((a: any) => ({ ref_code: lab('kind', a.kind), likelihood: a.likelihood, impact: a.impact }));
  if (marks.length) body.push(heatmap(d.model, marks, 360));

  if (d.impacts?.some((i: any) => i.level_value != null)) {
    body.push({ text: 'Auswirkungen', style: 'h2', headlineLevel: 1 });
    body.push(table(['Kategorie', 'Stufe', 'Beschreibung'], d.impacts.filter((i: any) => i.level_value != null)
      .map((i: any) => [txt(i.name), String(i.level_value), txt(i.description)]), [110, 36, '*']));
  }
  if (d.assets.length) {
    body.push({ text: 'Betroffene Schutzobjekte', style: 'h2', headlineLevel: 1 });
    body.push(table(['Ref', 'Schutzobjekt', 'Gruppe'], d.assets.map((a: any) => [txt(a.ref_code), txt(a.name), txt(a.group_name)]), [60, '*', 140]));
  }
  if (d.hazards.length) {
    body.push({ text: 'Gefährdungen', style: 'h2', headlineLevel: 1 });
    body.push(table(['Code', 'Gefährdung'], d.hazards.map((h: any) => [txt(h.code), txt(h.name)]), [60, '*']));
  }
  if (d.controls.length) {
    body.push({ text: 'Controls', style: 'h2', headlineLevel: 1 });
    body.push(table(['Ref', 'Control', 'Wirkt auf', 'Status', 'Erfüllung'], d.controls.map((c: any) => [txt(c.ref_code), txt(c.name), lab('effect', c.effect),
      lab('control_status', c.implementation_status), c.avg_fulfillment == null ? '–' : `${Math.round(c.avg_fulfillment)} %`]), [46, '*', 80, 56, 42]));
  }
  if (d.measures.length) {
    body.push({ text: 'Massnahmen', style: 'h2', headlineLevel: 1 });
    body.push(table(['Ref', 'Massnahme', 'Zuständig', 'Termin', 'Status'], d.measures.map((m: any) => [txt(m.ref_code),
      scope === 'detail' && m.description ? { stack: [m.title, { text: m.description, style: 'small' }] } : txt(m.title),
      txt(m.responsible_name), fmtDate(m.due_date), lab('measure_status', m.status)]), [50, '*', 90, 52, 60]));
  }
  // Restrisiko-Akzeptanz
  const acc = d.acceptances[0];
  const netKey = net ? `${net.likelihood},${net.impact}` : null;
  const netModel = net ? d.model : null;
  const within = netKey && netModel ? (netModel.acceptable ?? []).includes(netKey) : null;
  const authority = acc?.required_authority ?? (net ? d.model.authority?.[net.level_label] : null);
  body.push({ text: 'Restrisiko-Akzeptanz', style: 'h1', headlineLevel: 1 });
  if (acc) {
    body.push(table(['Akzeptiert', 'durch', 'gültig bis', 'Begründung', 'Auflagen'], [[fmtDate(acc.accepted_at), txt(acc.accepted_by_name), fmtDate(acc.valid_until),
      txt(acc.justification), txt(acc.conditions)]], [52, 80, 52, '*', 110]));
    body.push({ text: acc.within_appetite ? 'Das Restrisiko liegt innerhalb der Akzeptanzlinie.' : 'Das Restrisiko liegt ausserhalb der Akzeptanzlinie.', style: 'small' });
  } else {
    body.push({ text: within == null ? 'Noch keine Netto-Bewertung, Akzeptanz offen.' : within ? 'Das Netto-Risiko liegt innerhalb der Akzeptanzlinie. Akzeptanz noch nicht erfasst.'
      : 'Das Netto-Risiko liegt ausserhalb der Akzeptanzlinie. Eine Akzeptanz braucht die zuständige Stelle.', color: MUTED });
  }
  const boxes: { role: string; name?: string | null; note?: string | null }[] = [{ role: sig.owner, name: names.owner, note: 'Bestätigt Szenario, Bewertung und Behandlung.' }];
  boxes.push({ role: sig.accept, name: acc?.accepted_by_name ?? null, note: authority ? `Erforderliche Stelle: ${authority}` : 'Akzeptiert das Restrisiko.' });
  body.push(signatures(boxes));
  return {
    title: `${r.ref_code} ${r.title}`,
    facts: [['Risiko', `${r.ref_code} ${r.title}`], ['Risikoanalyse', `${txt(d.view?.name)} (${txt(d.analysis?.name ?? d.analyses?.[0]?.name)})`], ['Gesellschaft', txt(names.le)],
      ['Risk Owner', txt(names.owner)], ['Status', `${lab('risk_status', r.status)}, Behandlung: ${lab('treatment', r.treatment_option)}`],
      ...(names.scenario ? [['Szenario-Vorlage', names.scenario] as [string, string]] : [])],
    body,
  };
}

// ---------------------------------------------------------------- Risikobericht
async function riskReport(get: ReturnType<typeof api>, db: Db, p: Record<string, any>, scope: Scope, sig: { owner: string; accept: string }) {
  const dash = await get(`/api/dashboard${q({ view: p.view, le: p.le })}`);
  const view = dash.view;
  const risks: any[] = await get(`/api/risks${q({ view: view?.id, le: p.le })}`);
  const le = p.le ? (await db.query(`SELECT name FROM legal_entity WHERE id = $1`, [p.le])).rows[0]?.name : 'alle Gesellschaften';
  const c = dash.counts;
  const body: Content[] = [];
  body.push({ text: 'Übersicht', style: 'h1', headlineLevel: 1 });
  body.push(kpis([['Risiken', c.risks], ['ohne Bewertung', c.unassessed_risks], ['offene Massnahmen', c.open_measures], ['überfällig', c.overdue_measures]]));
  const acceptable = new Set<string>(dash.model.acceptable ?? []);
  const outside = dash.risks.filter((r: any) => !acceptable.has(`${r.likelihood},${r.impact}`)).length;
  body.push({ text: `${dash.risks.length} Risiken in der Heatmap (Netto, sonst Brutto), davon ${outside} ausserhalb der Akzeptanzlinie.` + (dash.otherModel ? ` ${dash.otherModel} Bewertungen beruhen auf einer anderen Modellversion und sind nicht dargestellt.` : ''), margin: [0, 0, 0, 6] });
  body.push({ text: 'Risikolage (Heatmap)', style: 'h1', headlineLevel: 1 }, heatmap(dash.model, dash.risks));
  body.push({ text: scope === 'detail' ? 'Risikoregister' : 'Top-Risiken', style: 'h1', headlineLevel: 1, pageBreak: 'before' });
  const list = scope === 'detail' ? risks : risks.slice(0, 10);
  body.push(table(['Ref', 'Risiko', 'Gesellschaft', 'Risk Owner', 'Brutto', 'Netto', 'Status', 'offene Mn.'],
    list.map((r) => [txt(r.ref_code), txt(r.title), txt(r.legal_entity_name), txt(r.owner_name),
      level(r.gross_score, r.gross_level, r.gross_color), level(r.net_score, r.net_level, r.net_color),
      lab('risk_status', r.status), { text: String(r.open_measures), alignment: 'right' }]),
    [40, '*', 62, 58, 54, 54, 50, 30]));
  if (scope !== 'detail' && risks.length > 10) body.push({ text: `${risks.length - 10} weitere Risiken im Detailbericht.`, style: 'small' });
  if (dash.trend.length) {
    body.push({ text: 'Entwicklung (durchschnittlicher Risikowert)', style: 'h1', headlineLevel: 1 });
    const years = [...new Set(dash.trend.map((t: any) => t.year))].sort();
    const v = (y: unknown, k: string) => { const t = dash.trend.find((x: any) => x.year === y && x.kind === k); return t ? `${t.avg_score} (${t.risks})` : '–'; };
    body.push(table(['Jahr', 'Brutto (Anzahl)', 'Netto (Anzahl)', 'Ziel (Anzahl)'], years.map((y) => [String(y), v(y, 'gross'), v(y, 'net'), v(y, 'target')]), [50, '*', '*', '*']));
  }
  const acc = (await db.query(`SELECT r.ref_code, r.title, ra.accepted_at, ra.valid_until, ra.justification, ra.within_appetite, ra.required_authority, u.display_name AS by
      FROM risk_acceptance ra JOIN risk r ON r.id = ra.risk_id LEFT JOIN app_user u ON u.id = ra.accepted_by
     WHERE r.archived_at IS NULL AND ($1::uuid IS NULL OR r.risk_view_id = $1) AND ($2::uuid IS NULL OR r.legal_entity_id = $2)
     ORDER BY ra.accepted_at DESC`, [view?.id ?? null, p.le || null])).rows;
  body.push({ text: 'Akzeptierte Restrisiken', style: 'h1', headlineLevel: 1 });
  body.push(acc.length ? table(['Ref', 'Risiko', 'akzeptiert', 'durch', 'gültig bis', 'Begründung'], acc.map((a) => [txt(a.ref_code), txt(a.title), fmtDate(a.accepted_at),
    txt(a.by), fmtDate(a.valid_until), { text: `${a.justification}${a.within_appetite ? '' : ' (ausserhalb Akzeptanzlinie)'}` }]), [44, 110, 52, 70, 52, '*'])
    : { text: 'Keine Akzeptanzen erfasst.', color: MUTED });
  body.push(signatures([{ role: 'Erstellt (CISO / ISMS)' }, { role: 'Zur Kenntnis genommen (Geschäftsleitung)' }], 'Kenntnisnahme'));
  if (scope === 'detail') {
    for (const r of risks) {
      const s = await riskSheetContent(get, db, r.id, 'summary', sig);
      body.push({ text: `Detailblatt ${s.title}`, style: 'h1', headlineLevel: 1, pageBreak: 'before' }, ...s.body);
    }
  }
  return { subtitle: `${view?.name ?? 'Alle Risikoanalysen'} · ${le}`, facts: [['Risikoanalyse', txt(view?.name)], ['Risikomodell', `${dash.model.name}, Version ${dash.model.version}`], ['Gesellschaft', txt(le)]] as [string, string][], body, objectId: view?.id };
}

// ---------------------------------------------------------------- SoA
async function soaReport(get: ReturnType<typeof api>, db: Db, p: Record<string, any>, scope: Scope) {
  const fw = (await get<any[]>(`/api/frameworks`)).find((f) => f.id === p.framework);
  if (!fw) throw Object.assign(new Error('Katalog nicht gefunden'), { statusCode: 404 });
  const d = await get(`/api/frameworks/${fw.id}/soa${q({ le: p.le })}`);
  const le = (await db.query(`SELECT name FROM legal_entity WHERE id = $1`, [d.legalEntityId])).rows[0]?.name;
  const ctrls = d.rows.filter((r: any) => r.is_control);
  const count = (s: string) => ctrls.filter((r: any) => r.derived_status === s).length;
  const body: Content[] = [];
  body.push(kpis([['Controls im Katalog', ctrls.length], ['anwendbar', ctrls.filter((r: any) => r.applicable !== false).length], ['nicht anwendbar', count('not_applicable')],
    ['umgesetzt', count('implemented')], ['teilweise', count('partial')], ['ohne Control', count('no_control')]]));
  if (d.document) body.push({ text: `SoA-Dokument Version ${d.document.version_no}, Status ${d.document.status}${d.document.approved_at ? `, genehmigt am ${fmtDate(d.document.approved_at)}` : ''}`, style: 'small' });
  const rows: Content[][] = [];
  for (const r of d.rows) {
    if (!r.is_control) {
      rows.push([{ text: `${r.code} ${r.title ?? ''}`, colSpan: 5, bold: true, color: NAVY, fillColor: '#e6f7f5' }, {}, {}, {}, {}]);
      continue;
    }
    const controls = (r.controls as any[]).map((c) => `${c.ref_code} ${c.name}`).join('\n') || '–';
    rows.push([
      txt(r.code),
      scope === 'detail' && r.text ? { stack: [{ text: txt(r.title), bold: true }, { text: r.text, style: 'small' }] } : txt(r.title),
      { text: r.applicable === false ? 'Nein' : 'Ja', alignment: 'center' },
      txt(r.justification),
      { stack: [{ text: lab('control_status', r.derived_status), bold: true }, { text: controls, style: 'small' }] },
    ]);
  }
  body.push(table(['Nr.', 'Control', 'Anwendbar', 'Begründung', 'Umsetzung / Controls'], rows, [38, '*', 50, 170, 170]));
  body.push(signatures([{ role: 'Erstellt (CISO / ISMS)' }, { role: 'Genehmigt (Geschäftsleitung)' }], 'Freigabe'));
  return { subtitle: `${fw.name} ${fw.version} · ${le ?? ''}`, facts: [['Katalog', `${fw.name} ${fw.version}`], ['Gesellschaft', txt(le)]] as [string, string][], body, objectId: fw.id, landscape: true };
}

// ---------------------------------------------------------------- Interview-Bericht
async function interviewReport(get: ReturnType<typeof api>, db: Db, p: Record<string, any>, scope: Scope) {
  const d = await get(`/api/interviews/${p.id}/full`);
  const iv = d.interview;
  const interviewer = (await db.query(`SELECT display_name FROM app_user WHERE id = $1`, [iv.interviewer_id])).rows[0]?.display_name;
  const answers = (await db.query(`SELECT a.*, (SELECT coalesce(json_agg(json_build_object('ref_code', m.ref_code, 'title', m.title, 'description', m.description, 'due_date', m.due_date,
        'priority', m.priority, 'status', m.status, 'responsible', coalesce(p.name, u.display_name)) ORDER BY am.sort_order), '[]')
        FROM interview_answer_measure am JOIN measure m ON m.id = am.measure_id LEFT JOIN person p ON p.id = m.responsible_person_id LEFT JOIN app_user u ON u.id = m.responsible_id
       WHERE am.answer_id = a.id) AS measures
      FROM interview_answer a WHERE a.interview_id = $1`, [iv.id])).rows;
  const byItem = new Map(answers.map((a) => [a.checklist_item_id, a]));
  const items: any[] = d.items;
  const pct = items.map((i) => byItem.get(i.id)?.fulfillment_pct).filter((x) => x != null) as number[];
  const avg = pct.length ? Math.round(pct.reduce((a, b) => a + b, 0) / pct.length) : null;
  const allMeasures = answers.flatMap((a) => a.measures);
  const body: Content[] = [];
  body.push(kpis([['Prüfpunkte', items.length], ['beantwortet', answers.filter((a) => a.status !== 'open').length], ['Ø Erfüllungsgrad', avg == null ? '–' : `${avg} %`], ['Massnahmen', allMeasures.length]]));
  if (iv.notes) body.push({ text: 'Notizen', style: 'h2', headlineLevel: 1 }, { text: iv.notes });
  body.push({ text: 'Ergebnis je Prüfpunkt', style: 'h1', headlineLevel: 1 });
  body.push(table(['Nr.', 'Prüfpunkt', 'Erfüllung', scope === 'detail' ? 'Befund' : 'Status'], items.map((i) => {
    const a = byItem.get(i.id);
    const bar = a?.fulfillment_pct == null ? '–' : `${a.fulfillment_pct} %`;
    return [txt(i.requirement_code ?? i.control_ref), txt(i.title), { text: bar, alignment: 'right' },
      scope === 'detail' ? { stack: [{ text: txt(a?.finding_text) }, ...(a?.improvement_text ? [{ text: `Verbesserung: ${a.improvement_text}`, style: 'small' }] : [])] } : lab('answer_status', a?.status ?? 'open')];
  }), scope === 'detail' ? [40, 170, 44, '*'] : [40, '*', 50, 70]));
  body.push({ text: 'Massnahmen', style: 'h1', headlineLevel: 1 });
  body.push(allMeasures.length ? table(['Ref', 'Massnahme', 'Zuständig', 'Termin', 'Priorität', 'Status'], allMeasures.map((m: any) => [txt(m.ref_code),
    scope === 'detail' && m.description && m.description !== m.title ? { stack: [m.title, { text: m.description, style: 'small' }] } : txt(m.title),
    txt(m.responsible), fmtDate(m.due_date), lab('priority', m.priority), lab('measure_status', m.status)]), [44, '*', 84, 50, 40, 56])
    : { text: 'Keine Massnahmen erfasst.', color: MUTED });
  body.push(signatures([{ role: 'Interviewer', name: interviewer }, { role: 'Interviewpartner', name: d.participants.map((x: any) => x.name).join(', ') }], 'Bestätigung'));
  return {
    subtitle: `${iv.ref_code} ${iv.title}`,
    facts: [['Interview', `${iv.ref_code} ${iv.title}`], ['Gesellschaft', txt(iv.legal_entity_name)], ['Schutzobjekt', iv.asset_name ? `${iv.asset_ref ?? ''} ${iv.asset_name}`.trim() : '–'],
      ['Datum', fmtDate(iv.interview_date)], ['Interviewer', txt(interviewer)], ['Teilnehmende', d.participants.map((x: any) => x.function ? `${x.name} (${x.function})` : x.name).join(', ') || '–'],
      ['Status', lab('interview_status', iv.status)]] as [string, string][],
    body, objectId: iv.id as string,
  };
}

// ---------------------------------------------------------------- Massnahmenliste
async function measureReport(get: ReturnType<typeof api>, p: Record<string, any>, scope: Scope) {
  const all: any[] = await get(`/api/measures${q({ le: p.le })}`);
  const ids: string[] | null = Array.isArray(p.ids) ? p.ids : null;
  const order = new Map((ids ?? []).map((id, n) => [id, n]));
  let list = ids ? all.filter((m) => order.has(m.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!) : all;
  if (p.group === 'responsible') list = [...list].sort((a, b) => (a.responsible_name == null ? 1 : 0) - (b.responsible_name == null ? 1 : 0)
    || String(a.responsible_name ?? '').localeCompare(String(b.responsible_name ?? ''), 'de'));
  const today = new Date().toISOString().slice(0, 10);
  const overdue = list.filter((m) => m.due_date && String(m.due_date).slice(0, 10) < today && !['done', 'cancelled'].includes(m.status)).length;
  const body: Content[] = [];
  body.push(kpis([['Massnahmen', list.length], ['offen', list.filter((m) => !['done', 'cancelled'].includes(m.status)).length], ['überfällig', overdue], ['erledigt', list.filter((m) => m.status === 'done').length]]));
  const row = (m: any) => {
    const late = m.due_date && String(m.due_date).slice(0, 10) < today && !['done', 'cancelled'].includes(m.status);
    const refs = [...m.risks.map((r: any) => r.ref_code), ...m.controls.map((c: any) => c.ref_code)].join(', ');
    return [txt(m.ref_code),
      scope === 'detail' && m.description ? { stack: [m.title, { text: m.description, style: 'small' }] } : txt(m.title),
      txt(m.responsible_name), { text: fmtDate(m.due_date), color: late ? '#c92a2a' : undefined, bold: !!late },
      lab('priority', m.priority), lab('measure_status', m.status), m.progress_pct == null ? '–' : `${m.progress_pct} %`, lab('measure_source', m.source), refs || '–'];
  };
  const head = ['Ref', 'Massnahme', 'Zuständig', 'Termin', 'Priorität', 'Status', 'Fortschr.', 'Quelle', 'Bezug'];
  const widths = [44, '*', 90, 52, 42, 62, 40, 62, 90];
  if (p.group === 'responsible') {
    const groups = new Map<string, any[]>();
    for (const m of list) { const k = m.responsible_name ?? 'ohne Zuständigkeit'; groups.set(k, [...(groups.get(k) ?? []), m]); }
    for (const [k, ms] of groups) body.push({ text: `${k} (${ms.length})`, style: 'h2', headlineLevel: 1 }, table(head, ms.map(row), widths));
  } else body.push(table(head, list.map(row), widths));
  return { subtitle: p.filterLabel ? `Auswahl: ${p.filterLabel}` : 'alle Massnahmen', facts: [['Auswahl', p.filterLabel || 'alle Massnahmen'], ['Anzahl', String(list.length)]] as [string, string][], body, landscape: true };
}

export async function reportRoutes(app: FastifyInstance) {
  // Einstellungen
  app.get('/api/report-settings', { preHandler: requireAuth }, async (req) => tx(req, async (db) => {
    const s = await settings(db);
    const meta = async (id: string | null) => id ? (await db.query(`SELECT id, filename, mime_type, octet_length(data) AS size FROM report_image WHERE id = $1`, [id])).rows[0] ?? null : null;
    return { settings: s ?? { show_lueg_logo: false, default_confidentiality: 'internal', signature_owner_label: 'Risk Owner', signature_accept_label: 'Risikoakzeptanz durch' },
      logoLeft: await meta(s?.logo_left_id ?? null), logoRight: await meta(s?.logo_right_id ?? null), confidentiality: CONFIDENTIALITY };
  }));

  app.put('/api/report-settings', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as Record<string, any>;
    if (b.default_confidentiality && !CONFIDENTIALITY[b.default_confidentiality]) return reply.code(400).send({ error: 'Ungültige Vertraulichkeitsstufe' });
    const v = (k: string) => (typeof b[k] === 'string' ? b[k].trim() || null : null);
    return tx(req, async (db) => (await db.query(`INSERT INTO report_settings (tenant_id, issuer_name, issuer_details, footer_text, show_lueg_logo, default_confidentiality,
        signature_owner_label, signature_accept_label, updated_by)
      VALUES (current_tenant(), $1, $2, $3, $4, coalesce($5, 'internal'), coalesce($6, 'Risk Owner'), coalesce($7, 'Risikoakzeptanz durch'), $8)
      ON CONFLICT (tenant_id) DO UPDATE SET issuer_name = EXCLUDED.issuer_name, issuer_details = EXCLUDED.issuer_details, footer_text = EXCLUDED.footer_text,
        show_lueg_logo = EXCLUDED.show_lueg_logo, default_confidentiality = EXCLUDED.default_confidentiality,
        signature_owner_label = EXCLUDED.signature_owner_label, signature_accept_label = EXCLUDED.signature_accept_label, updated_by = EXCLUDED.updated_by
      RETURNING *`, [v('issuer_name'), v('issuer_details'), v('footer_text'), !!b.show_lueg_logo, v('default_confidentiality'), v('signature_owner_label'),
      v('signature_accept_label'), req.session!.userId])).rows[0]);
  });

  const slotCol = (slot: string) => (slot === 'left' ? 'logo_left_id' : slot === 'right' ? 'logo_right_id' : null);

  app.post('/api/report-settings/logo/:slot', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const col = slotCol((req.params as { slot: string }).slot);
    if (!col) return reply.code(404).send({ error: 'Unbekannte Position' });
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'Keine Datei erhalten' });
    const buf = await file.toBuffer();
    if (buf.length > MAX_LOGO) return reply.code(400).send({ error: 'Das Logo darf höchstens 2 MB gross sein' });
    const mime = sniffMime(buf);
    if (!mime) return reply.code(400).send({ error: 'Bitte ein Logo als PNG, JPG oder SVG hochladen' });
    return tx(req, async (db) => {
      const img = (await db.query(`INSERT INTO report_image (tenant_id, filename, mime_type, data, sha256, created_by) VALUES (current_tenant(), $1, $2, $3, $4, $5) RETURNING id`,
        [file.filename, mime, buf, crypto.createHash('sha256').update(buf).digest('hex'), req.session!.userId])).rows[0];
      const old = (await db.query(`SELECT ${col} AS id FROM report_settings`)).rows[0]?.id ?? null;
      await db.query(`INSERT INTO report_settings (tenant_id, ${col}, updated_by) VALUES (current_tenant(), $1, $2)
        ON CONFLICT (tenant_id) DO UPDATE SET ${col} = EXCLUDED.${col}, updated_by = EXCLUDED.updated_by`, [img.id, req.session!.userId]);
      if (old) await db.query(`DELETE FROM report_image WHERE id = $1`, [old]);
      return { id: img.id, mime_type: mime, filename: file.filename, size: buf.length };
    });
  });

  app.delete('/api/report-settings/logo/:slot', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const col = slotCol((req.params as { slot: string }).slot);
    if (!col) return reply.code(404).send({ error: 'Unbekannte Position' });
    return tx(req, async (db) => {
      const old = (await db.query(`SELECT ${col} AS id FROM report_settings`)).rows[0]?.id ?? null;
      await db.query(`UPDATE report_settings SET ${col} = NULL, updated_by = $1`, [req.session!.userId]);
      if (old) await db.query(`DELETE FROM report_image WHERE id = $1`, [old]);
      return { ok: true };
    });
  });

  app.get('/api/report-settings/logo/:slot', { preHandler: requireAuth }, async (req, reply) => {
    const col = slotCol((req.params as { slot: string }).slot);
    if (!col) return reply.code(404).send({ error: 'Unbekannte Position' });
    const img = await tx(req, async (db) => (await db.query(`SELECT i.mime_type, i.data FROM report_settings s JOIN report_image i ON i.id = s.${col}`)).rows[0]);
    if (!img) return reply.code(404).send({ error: 'Kein Logo' });
    reply.header('Content-Type', img.mime_type).header('Cache-Control', 'no-store').header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    return reply.send(img.data);
  });

  // Ausdrucke
  app.get('/api/reports', { preHandler: requireAuth }, async (req) => tx(req, async (db) => (await db.query(`SELECT r.id, r.report_type, r.title, r.confidentiality,
      r.parameters, r.page_count, r.generated_at, u.display_name AS generated_by FROM report_run r LEFT JOIN app_user u ON u.id = r.generated_by
     ORDER BY r.generated_at DESC LIMIT 200`)).rows));

  app.post('/api/reports/:type', { preHandler: requireAuth }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { type } = req.params as { type: string };
    if (!REPORT_TITLES[type]) return reply.code(404).send({ error: 'Unbekannter Bericht' });
    const b = (req.body ?? {}) as ReportBody;
    const p = b.params ?? {};
    const scope: Scope = b.scope === 'detail' ? 'detail' : 'summary';
    const get = api(app, req);
    try {
      const out = await tx(req, async (db) => {
        const s = await settings(db);
        const conf = b.confidentiality && CONFIDENTIALITY[b.confidentiality] ? b.confidentiality : s?.default_confidentiality ?? 'internal';
        const sig = { owner: s?.signature_owner_label ?? 'Risk Owner', accept: s?.signature_accept_label ?? 'Risikoakzeptanz durch' };
        const brand = await branding(db, req.session!.tenantId);
        const user = (await db.query(`SELECT display_name FROM app_user WHERE id = $1`, [req.session!.userId])).rows[0]?.display_name ?? '';
        let title = REPORT_TITLES[type];
        let built: { subtitle?: string; facts: [string, string][]; body: Content[]; objectId?: string; landscape?: boolean };
        if (type === 'risk_report') built = await riskReport(get, db, p, scope, sig);
        else if (type === 'risk_sheet') {
          if (!p.id) throw Object.assign(new Error('Risiko fehlt'), { statusCode: 400 });
          const r = await riskSheetContent(get, db, p.id, scope, sig);
          built = { subtitle: r.title, facts: r.facts, body: r.body, objectId: p.id };
        } else if (type === 'soa') built = await soaReport(get, db, p, scope);
        else if (type === 'interview') built = await interviewReport(get, db, p, scope);
        else built = await measureReport(get, p, scope);
        if (scope === 'detail' && type !== 'risk_sheet') title += ' (Detail)';
        const def = document(brand, { title, subtitle: built.subtitle, confidentiality: conf, createdBy: user, facts: built.facts, orientation: built.landscape ? 'landscape' : 'portrait' }, built.body);
        const { buffer, pages } = await render(def);
        const logged: Record<string, any> = { ...p, scope };
        if (Array.isArray(logged.ids)) logged.ids = `${logged.ids.length} Einträge`;
        await db.query(`INSERT INTO report_run (tenant_id, report_type, title, confidentiality, object_id, parameters, page_count, generated_by)
          VALUES (current_tenant(), $1, $2, $3, $4, $5, $6, $7)`, [type, `${title}${built.subtitle ? `: ${built.subtitle}` : ''}`, conf, built.objectId ?? null,
          JSON.stringify(logged), pages, req.session!.userId]);
        return { buffer, filename: type === 'measures' ? `${title} ${new Date().toISOString().slice(0, 10)}` : `${title}${built.subtitle ? ` ${built.subtitle}` : ''}` };
      });
      const safe = out.filename.replace(/[^\p{L}\p{N} ._()-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Bericht';
      reply.header('Content-Type', 'application/pdf');
      reply.header('Content-Disposition', `inline; filename="${safe.replace(/[^\x20-\x7e]/g, '_')}.pdf"; filename*=UTF-8''${encodeURIComponent(safe)}.pdf`);
      return reply.send(out.buffer);
    } catch (e) {
      const err = e as Error & { statusCode?: number };
      req.log.error(err);
      return reply.code(err.statusCode && err.statusCode < 500 ? err.statusCode : 500).send({ error: err.message || 'Bericht konnte nicht erstellt werden' });
    }
  });
}
