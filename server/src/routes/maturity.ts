import type { FastifyInstance, FastifyRequest } from 'fastify';
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import type { Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { evaluate, NA_TEXT, TIERS, DEFAULT_TARGET, type MaturityItem } from '../maturity/evaluate.js';

type Save = (req: FastifyRequest, db: Db, interviewId: string, itemId: string, b: any) => Promise<unknown>;

/** Punkte eines Interviews mit Kategorie (uebergeordneter Abschnitt) und Funktion (Kapitel) */
export async function maturityItems(db: Db, interviewId: string) {
  return (await db.query(`SELECT i.id, q.code, i.title, q.priority, a.maturity, coalesce(a.not_applicable, false) AS not_applicable, a.finding_text, a.status AS answer_status,
      coalesce(p.code, i.group_label) AS cat_code, coalesce(pt.title, i.group_label) AS cat_title, g.code AS fn_code, gt.title AS fn_title
    FROM interview iv JOIN checklist_item i ON i.checklist_id = iv.checklist_id
    LEFT JOIN requirement q ON q.id = i.requirement_id
    LEFT JOIN requirement p ON p.id = q.parent_id
    LEFT JOIN requirement g ON g.id = p.parent_id
    LEFT JOIN LATERAL (SELECT title FROM requirement_text t WHERE t.requirement_id = p.id ORDER BY (t.language = 'de') DESC LIMIT 1) pt ON true
    LEFT JOIN LATERAL (SELECT title FROM requirement_text t WHERE t.requirement_id = g.id ORDER BY (t.language = 'de') DESC LIMIT 1) gt ON true
    LEFT JOIN interview_answer a ON a.interview_id = iv.id AND a.checklist_item_id = i.id
   WHERE iv.id = $1 ORDER BY i.sort_order, i.id`, [interviewId])).rows as (MaturityItem & { answer_status: string | null })[];
}

export async function maturityResult(db: Db, interviewId: string) {
  const iv = (await db.query(`SELECT id, scale, maturity_target, maturity_targets FROM interview WHERE id = $1`, [interviewId])).rows[0];
  if (!iv) return null;
  const items = await maturityItems(db, interviewId);
  const target = Number(iv.maturity_target ?? DEFAULT_TARGET);
  return { scale: iv.scale, target, targets: iv.maturity_targets ?? {}, tiers: TIERS, na: NA_TEXT, result: evaluate(items, target, iv.maturity_targets ?? {}) };
}

const norm = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
const cellText = (v: ExcelJS.CellValue): string => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('result' in v) return v.result == null ? '' : String(v.result);
    if ('text' in v) return String((v as any).text);
  }
  return String(v);
};

/**
 * Ausgefuelltes Assessment-Tool (Excel des BACS) lesen: Blatt «Assessment», Spalte C Aktivitaet, D Bewertung, E Kommentar.
 * Streaming-Leser, weil die Vorlage Zeichnungen enthaelt, an denen der normale Leser scheitert.
 */
export async function readAssessmentTool(buf: Buffer) {
  const rows: { code: string; rating: number | 'na' | null; comment: string }[] = [];
  try {
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from(buf), { sharedStrings: 'cache', hyperlinks: 'ignore', styles: 'ignore', worksheets: 'emit' } as any);
    for await (const ws of reader) {
      for await (const row of ws as any) {
        const m = cellText(row.getCell(3).value).trim().match(/^([A-Z]{2}\.[A-Z]{2}-\d+)\s*(?::|\n|$)/);
        if (!m) continue;
        const d = cellText(row.getCell(4).value).trim().toLowerCase();
        const rating = d === 'n/a' ? 'na' : /^[0-4]$/.test(d) ? Number(d) : null;
        rows.push({ code: m[1], rating, comment: cellText(row.getCell(5).value).trim() });
      }
    }
  } catch {
    throw Object.assign(new Error('Die Datei ist keine lesbare Excel-Datei (xlsx).'), { statusCode: 400 });
  }
  if (!rows.length) throw Object.assign(new Error('Keine Aktivitäten gefunden. Erwartet wird das Assessment-Tool IKT-Minimalstandard (Excel) mit dem Blatt «Assessment».'), { statusCode: 400 });
  return rows;
}

/** Antwort speichern, bestehende Massnahmen und Risiken bleiben erhalten */
async function keepAndSave(req: FastifyRequest, db: Db, saveAnswer: Save, id: string, itemId: string, b: Record<string, unknown>) {
  const ans = (await db.query(`SELECT id FROM interview_answer WHERE interview_id = $1 AND checklist_item_id = $2`, [id, itemId])).rows[0];
  const measures = ans ? (await db.query(`SELECT m.id, m.description, m.responsible_person_id, m.due_date, m.priority FROM interview_answer_measure am JOIN measure m ON m.id = am.measure_id
    WHERE am.answer_id = $1 ORDER BY am.sort_order`, [ans.id])).rows : [];
  const riskIds = ans ? (await db.query(`SELECT risk_id FROM interview_answer_risk WHERE answer_id = $1`, [ans.id])).rows.map((x) => x.risk_id) : [];
  return saveAnswer(req, db, id, itemId, { ...b, measures: measures.map((m) => ({ ...m, due_date: m.due_date ? new Date(m.due_date).toISOString().slice(0, 10) : null })), risk_ids: riskIds });
}

export async function maturityRoutes(app: FastifyInstance, saveAnswer: Save) {
  app.get('/api/interviews/:id/maturity', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => (await maturityResult(db, id)) ?? reply.code(404).send({ error: 'Nicht gefunden' }));
  });

  // Schnellerfassung in der Bewertungstabelle: nur Reifegrad, n/a und Kommentar (Massnahmen und Risiken bleiben)
  app.put('/api/interviews/:id/maturity/:itemId', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, itemId } = req.params as { id: string; itemId: string };
    const b = req.body as { maturity?: number | null; not_applicable?: boolean; finding_text?: string | null };
    if (b.maturity != null && (!Number.isInteger(b.maturity) || b.maturity < 0 || b.maturity > 4)) return reply.code(400).send({ error: 'Reifegrad 0 bis 4 oder n/a' });
    if (b.not_applicable && !b.finding_text?.trim()) return reply.code(400).send({ error: 'n/a braucht eine Begründung im Kommentar' });
    return tx(req, async (db) => {
      await keepAndSave(req, db, saveAnswer, id, itemId, { maturity: b.not_applicable ? null : b.maturity ?? null, not_applicable: !!b.not_applicable, finding_text: b.finding_text ?? null });
      return { ok: true };
    });
  });

  // Soll-Werte: Vorgabe und Abweichungen je Kategorie
  app.put('/api/interviews/:id/maturity-targets', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = req.body as { target?: number; targets?: Record<string, number | null> };
    const ok = (x: unknown) => typeof x === 'number' && x >= 0 && x <= 4;
    if (b.target != null && !ok(b.target)) return reply.code(400).send({ error: 'Soll-Wert zwischen 0 und 4' });
    const targets: Record<string, number> = {};
    for (const [k, v] of Object.entries(b.targets ?? {})) {
      if (v == null) continue;
      if (!ok(v)) return reply.code(400).send({ error: `Soll-Wert für ${k} zwischen 0 und 4` });
      targets[k] = Math.round(v * 100) / 100;
    }
    return tx(req, async (db) => {
      await db.query(`UPDATE interview SET maturity_target = coalesce($2, maturity_target), maturity_targets = $3 WHERE id = $1`, [id, b.target ?? null, JSON.stringify(targets)]);
      return maturityResult(db, id);
    });
  });

  // Ausgefuelltes Assessment-Tool (Excel) uebernehmen: Bewertung und Kommentar je Aktivitaet
  app.post('/api/interviews/:id/maturity-import', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    let buf: Buffer | null = null, overwrite = false;
    for await (const part of req.parts()) {
      if (part.type === 'file') buf = await part.toBuffer();
      else if (part.fieldname === 'overwrite') overwrite = part.value === 'true';
    }
    if (!buf) return reply.code(400).send({ error: 'Keine Datei erhalten' });
    let rows;
    try { rows = await readAssessmentTool(buf); } catch (e: any) { return reply.code(e.statusCode ?? 400).send({ error: e.message ?? 'Datei nicht lesbar' }); }
    return tx(req, async (db) => {
      const iv = (await db.query(`SELECT id, scale FROM interview WHERE id = $1`, [id])).rows[0];
      if (!iv) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (iv.scale !== 'maturity') return reply.code(400).send({ error: 'Das Interview verwendet keine Reifegrad-Bewertung' });
      const items = await maturityItems(db, id);
      const byCode = new Map(items.filter((i) => i.code).map((i) => [norm(i.code!), i]));
      const out = { found: rows.length, imported: 0, na: 0, skipped_na_without_reason: 0, skipped_existing: 0, unknown: [] as string[], unrated: 0 };
      for (const r of rows) {
        const it = byCode.get(norm(r.code));
        if (!it) { out.unknown.push(r.code); continue; }
        if (r.rating == null) { out.unrated++; continue; }
        if (r.rating === 'na' && !r.comment) { out.skipped_na_without_reason++; continue; }
        if (!overwrite && (it.maturity != null || it.not_applicable)) { out.skipped_existing++; continue; }
        await keepAndSave(req, db, saveAnswer, id, it.id, { finding_text: r.comment || it.finding_text || null, maturity: r.rating === 'na' ? null : r.rating, not_applicable: r.rating === 'na' });
        out.imported++;
        if (r.rating === 'na') out.na++;
      }
      return out;
    });
  });
}
