import type { FastifyInstance } from 'fastify';
import ExcelJS from 'exceljs';
import type { Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { suggestHazards } from '../hazard-suggest.js';

/**
 * Mapping Katalog-Anforderung <-> Gefaehrdung (Matrix) und RACI-Matrix je Control.
 * Vorschlaege (Best Practice, KI) gelten erst nach Bestaetigung durch einen Menschen.
 */

const natural = (a: string, b: string) => String(a ?? '').localeCompare(String(b ?? ''), 'de', { numeric: true });

async function matrixData(db: Db, fw: string, catalog: string | null, chapter: string | null) {
  const catalogId = catalog || (await db.query(`SELECT id FROM hazard_catalog WHERE is_default LIMIT 1`)).rows[0]?.id;
  const requirements = (await db.query(`SELECT q.id, q.code, t.title FROM requirement q
      LEFT JOIN LATERAL (SELECT * FROM requirement_text t WHERE t.requirement_id = q.id ORDER BY (t.language = 'de') DESC LIMIT 1) t ON true
     WHERE q.framework_version_id = $1 AND q.level = 'control' AND ($2::text IS NULL OR split_part(q.code, '.', 1) = $2) ORDER BY q.sort_order`, [fw, chapter])).rows;
  const hazards = (await db.query(`SELECT id, code, name, category FROM hazard WHERE hazard_catalog_id = $1`, [catalogId])).rows.sort((a, b) => natural(a.code, b.code));
  const cells = requirements.length ? (await db.query(`SELECT ch.requirement_id, ch.hazard_id, ch.origin, ch.basis, ch.confirmed_at IS NOT NULL AS confirmed
      FROM control_hazard ch WHERE ch.requirement_id = ANY($1)`, [requirements.map((r) => r.id)])).rows : [];
  return { catalogId, requirements, hazards, cells };
}

export async function hazardMatrixRoutes(app: FastifyInstance) {
  app.get('/api/hazard-catalogs', { preHandler: requireAuth }, async (req) => tx(req, async (db) => (await db.query(`
    SELECT c.*, (SELECT count(*)::int FROM hazard h WHERE h.hazard_catalog_id = c.id) AS hazards FROM hazard_catalog c ORDER BY c.is_default DESC, c.name`)).rows));

  app.get('/api/hazard-matrix', { preHandler: requireAuth }, async (req, reply) => {
    const q = req.query as { fw?: string; catalog?: string; chapter?: string };
    if (!q.fw) return reply.code(400).send({ error: 'Katalog wählen' });
    return tx(req, async (db) => {
      const d = await matrixData(db, q.fw!, q.catalog || null, q.chapter || null);
      const chapters = (await db.query(`SELECT q.code, t.title FROM requirement q LEFT JOIN LATERAL (SELECT * FROM requirement_text t WHERE t.requirement_id = q.id ORDER BY (t.language = 'de') DESC LIMIT 1) t ON true
        WHERE q.framework_version_id = $1 AND q.level <> 'control' AND q.parent_id IS NULL ORDER BY q.sort_order`, [q.fw])).rows;
      return { ...d, chapters, bestPracticeAvailable: d.requirements.length > 0 };
    });
  });

  // Vorschlag ohne KI laden (Best Practice ISO 27002, Verknuepfung, Referenz im Text, Stichwoerter), unbestaetigt
  app.post('/api/hazard-matrix/best-practice', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { fw } = req.body as { fw: string };
    return tx(req, async (db) => {
      const hz = new Map((await db.query(`SELECT h.id, h.code FROM hazard h JOIN hazard_catalog c ON c.id = h.hazard_catalog_id AND c.code = 'BSI-G0'`)).rows.map((h) => [h.code, h.id]));
      const sugg = await suggestHazards(db, fw);
      const stats = { added: 0, requirements: sugg.size, best_practice: 0, keyword: 0 };
      for (const [reqId, list] of sugg) {
        for (const x of list) {
          const hid = hz.get(`G 0.${x.hazard}`);
          if (!hid) continue;
          const res = await db.query(`INSERT INTO control_hazard (tenant_id, requirement_id, hazard_id, origin, weight, basis) VALUES (current_tenant(),$1,$2,$3,$4,$5)
            ON CONFLICT (requirement_id, hazard_id) WHERE requirement_id IS NOT NULL DO NOTHING`, [reqId, hid, x.origin, x.weight, x.basis]);
          const n = res.rowCount ?? 0;
          stats.added += n;
          stats[x.origin] += n;
        }
      }
      return stats;
    });
  });

  // Einzelne Zelle setzen (manuell, gilt als bestaetigt) oder entfernen
  app.put('/api/hazard-matrix/cell', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const b = req.body as { requirement_id: string; hazard_id: string; on: boolean };
    return tx(req, async (db) => {
      if (!b.on) await db.query(`DELETE FROM control_hazard WHERE requirement_id = $1 AND hazard_id = $2`, [b.requirement_id, b.hazard_id]);
      else await db.query(`INSERT INTO control_hazard (tenant_id, requirement_id, hazard_id, origin, confirmed_by, confirmed_at) VALUES (current_tenant(),$1,$2,'manual',$3,now())
        ON CONFLICT (requirement_id, hazard_id) WHERE requirement_id IS NOT NULL DO UPDATE SET confirmed_by = EXCLUDED.confirmed_by, confirmed_at = now()`, [b.requirement_id, b.hazard_id, req.session!.userId]);
      return { ok: true };
    });
  });

  // Vorschlaege zeilen- oder spaltenweise bestaetigen bzw. verwerfen
  app.post('/api/hazard-matrix/decide', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const b = req.body as { fw: string; decision: 'confirm' | 'reject'; requirement_ids?: string[]; hazard_ids?: string[] };
    return tx(req, async (db) => {
      const cond = `requirement_id IN (SELECT id FROM requirement WHERE framework_version_id = $1) AND confirmed_at IS NULL
        AND ($2::uuid[] IS NULL OR requirement_id = ANY($2)) AND ($3::uuid[] IS NULL OR hazard_id = ANY($3))`;
      const p = [b.fw, b.requirement_ids?.length ? b.requirement_ids : null, b.hazard_ids?.length ? b.hazard_ids : null];
      const r = b.decision === 'confirm'
        ? await db.query(`UPDATE control_hazard SET confirmed_by = $4, confirmed_at = now() WHERE ${cond}`, [...p, req.session!.userId])
        : await db.query(`DELETE FROM control_hazard WHERE ${cond}`, p);
      return { changed: r.rowCount ?? 0 };
    });
  });

  app.get('/api/hazard-matrix.xlsx', { preHandler: requireAuth }, async (req, reply) => {
    const q = req.query as { fw: string; catalog?: string };
    const d = await tx(req, (db) => matrixData(db, q.fw, q.catalog || null, null));
    const wb = new ExcelJS.Workbook();
    wb.creator = 'LUEG';
    const ws = wb.addWorksheet('Gefährdungen');
    ws.addRow(['Code', 'Anforderung', ...d.hazards.map((h) => `${h.code} ${h.name}`)]);
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).alignment = { textRotation: 90, vertical: 'bottom' };
    const cell = new Map(d.cells.map((c) => [`${c.requirement_id}|${c.hazard_id}`, c]));
    for (const r of d.requirements) {
      ws.addRow([r.code, r.title, ...d.hazards.map((h) => { const c = cell.get(`${r.id}|${h.id}`); return c ? (c.confirmed ? 'X' : '(Vorschlag)') : ''; })]);
    }
    ws.getColumn(2).width = 50;
    ws.addRow([]);
    ws.addRow(['', 'X = bestätigt, (Vorschlag) = noch nicht bestätigt']);
    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header('Content-Disposition', 'attachment; filename="Gefaehrdungsmatrix.xlsx"');
    return reply.send(Buffer.from(await wb.xlsx.writeBuffer()));
  });

  // ---------------- RACI-Matrix je Control (F-I1) ----------------
  app.get('/api/raci', { preHandler: requireAuth }, async (req) => {
    const { fw, chapter } = req.query as { fw?: string; chapter?: string };
    return tx(req, async (db) => {
      const controls = (await db.query(`SELECT c.id, c.ref_code, c.name,
          (SELECT min(q.code) FROM control_requirement cr JOIN requirement q ON q.id = cr.requirement_id WHERE cr.control_id = c.id AND ($1::uuid IS NULL OR q.framework_version_id = $1)) AS req_code,
          (SELECT min(q.sort_order) FROM control_requirement cr JOIN requirement q ON q.id = cr.requirement_id WHERE cr.control_id = c.id AND ($1::uuid IS NULL OR q.framework_version_id = $1)) AS req_sort
        FROM control c WHERE c.archived_at IS NULL`, [fw || null])).rows
        .filter((c) => (!fw || c.req_code) && (!chapter || (c.req_code && c.req_code.split('.')[0] === chapter)))
        .sort((a, b) => (a.req_sort ?? 1e9) - (b.req_sort ?? 1e9) || natural(a.ref_code, b.ref_code));
      const roles = (await db.query(`SELECT id, code, name FROM org_role ORDER BY name`)).rows;
      const cells = (await db.query(`SELECT control_id, org_role_id, letter FROM control_raci`)).rows;
      const byControl = new Map<string, string[]>();
      for (const c of cells) byControl.set(c.control_id, [...(byControl.get(c.control_id) ?? []), c.letter]);
      const issues = controls.map((c) => {
        const l = byControl.get(c.id) ?? [];
        const r = l.filter((x) => x === 'R').length, a = l.filter((x) => x === 'A').length;
        return { control_id: c.id, noR: r === 0, multiA: a > 1 };
      }).filter((x) => x.noR || x.multiA);
      // nur Rollen zeigen, die vorkommen, plus alle uebrigen hinten
      const used = new Set(cells.map((c) => c.org_role_id));
      roles.sort((a, b) => Number(used.has(b.id)) - Number(used.has(a.id)) || a.name.localeCompare(b.name));
      return { controls, roles, cells, issues };
    });
  });

  app.put('/api/raci', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { control_id: string; org_role_id: string; letters: string[] };
    const letters = [...new Set((b.letters ?? []).map((x) => x.toUpperCase()))];
    if (letters.some((x) => !['R', 'A', 'C', 'I'].includes(x))) return reply.code(400).send({ error: 'Nur R, A, C und I' });
    return tx(req, async (db) => {
      if (letters.includes('A')) {
        const other = (await db.query(`SELECT 1 FROM control_raci WHERE control_id = $1 AND letter = 'A' AND org_role_id <> $2`, [b.control_id, b.org_role_id])).rowCount;
        if (other) return reply.code(400).send({ error: 'Pro Control höchstens eine Rolle mit A (Accountable)' });
      }
      await db.query(`DELETE FROM control_raci WHERE control_id = $1 AND org_role_id = $2`, [b.control_id, b.org_role_id]);
      for (const l of letters) await db.query(`INSERT INTO control_raci (tenant_id, control_id, org_role_id, letter) VALUES (current_tenant(),$1,$2,$3)`, [b.control_id, b.org_role_id, l]);
      return { ok: true };
    });
  });
}
