// Berichtsvorlagen: mehrere je Mandant, Standardvorlage, Zuordnung je Berichtsart, Logos und Kundenschrift, Vorschau
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { normalizeLayout, layoutAssetIds, SECTIONS, REPORT_TYPES, DEFAULT_LAYOUT, type Layout } from '../reports/layout.js';
import { document, render, table, kpis, signatures, chip, type Branding, type Asset, type Content } from '../reports/pdf.js';

const MAX_LOGO = 2 * 1024 * 1024;
const MAX_FONT = 5 * 1024 * 1024;

export function sniffImage(buf: Buffer): string | null {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  const head = buf.subarray(0, 512).toString('utf8').trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'image/svg+xml';
  return null;
}

function sniffFont(buf: Buffer): string | null {
  const sig = buf.subarray(0, 4);
  if (sig.equals(Buffer.from([0, 1, 0, 0])) || sig.toString('latin1') === 'true') return 'font/ttf';
  if (sig.toString('latin1') === 'OTTO') return 'font/otf';
  return null;
}

/** Bilder und Schriften loeschen, die keine Vorlage mehr verwendet */
async function collectGarbage(db: Db) {
  await db.query(`DELETE FROM report_image i WHERE NOT EXISTS (SELECT 1 FROM report_layout l WHERE l.settings::text LIKE '%' || i.id::text || '%')
    AND NOT EXISTS (SELECT 1 FROM report_settings s WHERE i.id IN (s.logo_left_id, s.logo_right_id))`);
}

/** Standardvorlage sicherstellen (neue Mandanten haben noch keine) */
async function ensureDefault(db: Db) {
  const d = (await db.query(`SELECT * FROM report_layout WHERE is_default`)).rows[0];
  if (d) return d;
  return (await db.query(`INSERT INTO report_layout (tenant_id, name, is_default, settings) VALUES (current_tenant(), 'Standard', true, $1)
    ON CONFLICT (tenant_id, name) DO UPDATE SET is_default = true RETURNING *`, [JSON.stringify(DEFAULT_LAYOUT)])).rows[0];
}

/** Vorlage fuer einen Ausdruck: gewaehlte, sonst die der Berichtsart zugeordnete, sonst die Standardvorlage */
export async function resolveLayout(db: Db, type: string, layoutId?: string | null) {
  if (layoutId) {
    const r = (await db.query(`SELECT * FROM report_layout WHERE id = $1`, [layoutId])).rows[0];
    if (r) return r;
  }
  const a = (await db.query(`SELECT l.* FROM report_layout_assignment a JOIN report_layout l ON l.id = a.layout_id WHERE a.report_type = $1`, [type])).rows[0];
  return a ?? ensureDefault(db);
}

export async function loadBranding(db: Db, tenantId: string, layout: Layout): Promise<Branding> {
  const t = (await db.query(`SELECT name FROM tenant WHERE id = $1`, [tenantId])).rows[0];
  const ids = layoutAssetIds(layout);
  const assets: Record<string, Asset> = {};
  if (ids.length) {
    for (const r of (await db.query(`SELECT id, mime_type, data, sha256 FROM report_image WHERE id = ANY($1)`, [ids])).rows) {
      assets[r.id] = { mime: r.mime_type, data: r.data, sha256: r.sha256 };
    }
  }
  return { tenantName: t?.name ?? '', layout, assets };
}

/** Eingaben aus dem Editor uebernehmen; Datei-Verweise bleiben, wie sie gespeichert sind */
function mergeSettings(current: Layout, incoming: any): Layout {
  const n = normalizeLayout(incoming);
  n.header.logo_left_id = current.header.logo_left_id;
  n.header.logo_right_id = current.header.logo_right_id;
  n.style.font_regular_id = current.style.font_regular_id;
  n.style.font_bold_id = current.style.font_bold_id;
  if (!n.style.font_regular_id) n.style.font = 'default';
  return n;
}

const SLOTS: Record<string, { kind: 'image' | 'font'; set: (l: Layout, id: string | null) => void; get: (l: Layout) => string | null }> = {
  logo_left: { kind: 'image', set: (l, id) => { l.header.logo_left_id = id; }, get: (l) => l.header.logo_left_id },
  logo_right: { kind: 'image', set: (l, id) => { l.header.logo_right_id = id; }, get: (l) => l.header.logo_right_id },
  font_regular: { kind: 'font', set: (l, id) => { l.style.font_regular_id = id; if (!id) l.style.font = 'default'; }, get: (l) => l.style.font_regular_id },
  font_bold: { kind: 'font', set: (l, id) => { l.style.font_bold_id = id; }, get: (l) => l.style.font_bold_id },
};

/** Beispielinhalt fuer die Vorschau */
function sampleBody(): Content[] {
  return [
    { text: 'Übersicht', style: 'h1' },
    kpis([['Risiken', 24], ['über Akzeptanz', 5], ['Massnahmen offen', 12], ['Controls umgesetzt', '68 %']]),
    { text: 'Dieser Beispielinhalt zeigt, wie Überschriften, Fliesstext, Tabellen und Unterschriftsfelder mit der Vorlage aussehen. '
      + 'Die Inhalte eines echten Berichts stammen aus den erfassten Daten.', margin: [0, 0, 0, 6] },
    { text: 'Top-Risiken', style: 'h2' },
    table(['Nr.', 'Risiko', 'Owner', 'Netto', 'Status'], [
      ['R-001', 'Ausfall des Rechenzentrums', 'Leiter IT', chip('12 hoch', '#e8590c'), 'in Behandlung'],
      ['R-002', 'Ransomware auf Fileserver', 'CISO', chip('16 sehr hoch', '#c92a2a'), 'bewertet'],
      ['R-003', 'Datenabfluss über Lieferanten', 'Einkauf', chip('6 mittel', '#f59f00'), 'akzeptiert'],
      ['R-004', 'Fehlkonfiguration Firewall', 'Netzwerk', chip('4 tief', '#2f9e44'), 'geschlossen'],
    ], [44, '*', 80, 70, 70]),
    signatures([{ role: 'Erstellt', name: '' }, { role: 'Genehmigt', name: '' }], 'Unterschriften'),
  ];
}

export async function reportLayoutRoutes(app: FastifyInstance) {
  app.get('/api/report-layouts/meta', { preHandler: requireAuth }, async () => ({
    sections: Object.fromEntries(Object.entries(SECTIONS).map(([k, v]) => [k, v.map(([key, label]) => ({ key, label }))])),
    reportTypes: Object.entries(REPORT_TYPES).map(([value, label]) => ({ value, label })),
    defaults: DEFAULT_LAYOUT,
  }));

  app.get('/api/report-layouts', { preHandler: requireAuth }, async (req) => tx(req, async (db) => {
    await ensureDefault(db);
    const layouts = (await db.query(`SELECT id, name, description, is_default, settings, updated_at FROM report_layout ORDER BY is_default DESC, name`)).rows
      .map((r) => ({ ...r, settings: normalizeLayout(r.settings) }));
    const ids = [...new Set(layouts.flatMap((l) => layoutAssetIds(l.settings)))];
    const assets = ids.length ? (await db.query(`SELECT i.id, i.filename, i.mime_type, octet_length(i.data) AS size, i.license_confirmed_at, u.display_name AS license_confirmed_by
      FROM report_image i LEFT JOIN app_user u ON u.id = i.license_confirmed_by WHERE i.id = ANY($1)`, [ids])).rows : [];
    const assignments = (await db.query(`SELECT report_type, layout_id FROM report_layout_assignment`)).rows;
    return { layouts, assets: Object.fromEntries(assets.map((a) => [a.id, a])), assignments: Object.fromEntries(assignments.map((a) => [a.report_type, a.layout_id])) };
  }));

  app.post('/api/report-layouts', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = (req.body ?? {}) as { name?: string; description?: string; copy_of?: string };
    const name = (b.name ?? '').trim();
    if (!name) return reply.code(400).send({ error: 'Bitte einen Namen angeben' });
    return tx(req, async (db) => {
      if ((await db.query(`SELECT 1 FROM report_layout WHERE lower(name) = lower($1)`, [name])).rowCount) throw Object.assign(new Error('Eine Vorlage mit diesem Namen gibt es schon'), { statusCode: 400 });
      const src = b.copy_of ? (await db.query(`SELECT settings, description FROM report_layout WHERE id = $1`, [b.copy_of])).rows[0] : null;
      const settings = normalizeLayout(src?.settings ?? DEFAULT_LAYOUT);
      return (await db.query(`INSERT INTO report_layout (tenant_id, name, description, settings, created_by, updated_by) VALUES (current_tenant(), $1, $2, $3, $4, $4) RETURNING *`,
        [name, b.description?.trim() || src?.description || null, JSON.stringify(settings), req.session!.userId])).rows[0];
    }).catch((e) => reply.code(e.statusCode ?? 500).send({ error: e.message }));
  });

  app.put('/api/report-layouts/:id', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { name?: string; description?: string; settings?: unknown };
    return tx(req, async (db) => {
      const cur = (await db.query(`SELECT * FROM report_layout WHERE id = $1`, [id])).rows[0];
      if (!cur) throw Object.assign(new Error('Vorlage nicht gefunden'), { statusCode: 404 });
      const name = b.name?.trim() || cur.name;
      if (name !== cur.name && (await db.query(`SELECT 1 FROM report_layout WHERE lower(name) = lower($1) AND id <> $2`, [name, id])).rowCount)
        throw Object.assign(new Error('Eine Vorlage mit diesem Namen gibt es schon'), { statusCode: 400 });
      const settings = b.settings ? mergeSettings(normalizeLayout(cur.settings), b.settings) : normalizeLayout(cur.settings);
      const r = (await db.query(`UPDATE report_layout SET name = $2, description = $3, settings = $4, updated_by = $5 WHERE id = $1 RETURNING *`,
        [id, name, b.description !== undefined ? (b.description?.trim() || null) : cur.description, JSON.stringify(settings), req.session!.userId])).rows[0];
      return { ...r, settings };
    }).catch((e) => reply.code(e.statusCode ?? 500).send({ error: e.message }));
  });

  app.delete('/api/report-layouts/:id', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const cur = (await db.query(`SELECT is_default FROM report_layout WHERE id = $1`, [id])).rows[0];
      if (!cur) throw Object.assign(new Error('Vorlage nicht gefunden'), { statusCode: 404 });
      if (cur.is_default) throw Object.assign(new Error('Die Standardvorlage kann nicht gelöscht werden. Bitte zuerst eine andere Vorlage als Standard festlegen.'), { statusCode: 400 });
      await db.query(`DELETE FROM report_layout WHERE id = $1`, [id]);
      await collectGarbage(db);
      return { ok: true };
    }).catch((e) => reply.code(e.statusCode ?? 500).send({ error: e.message }));
  });

  app.post('/api/report-layouts/:id/default', { preHandler: [requireAuth, requireWrite] }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      await db.query(`UPDATE report_layout SET is_default = false WHERE is_default AND id <> $1`, [id]);
      await db.query(`UPDATE report_layout SET is_default = true, updated_by = $2 WHERE id = $1`, [id, req.session!.userId]);
      return { ok: true };
    });
  });

  // Zuordnung je Berichtsart (layout_id null = Standardvorlage)
  app.put('/api/report-layouts/assignments', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, string | null>;
    for (const k of Object.keys(b)) if (!REPORT_TYPES[k]) return reply.code(400).send({ error: `Unbekannte Berichtsart ${k}` });
    return tx(req, async (db) => {
      for (const [type, layoutId] of Object.entries(b)) {
        if (layoutId) await db.query(`INSERT INTO report_layout_assignment (tenant_id, report_type, layout_id) VALUES (current_tenant(), $1, $2)
          ON CONFLICT (tenant_id, report_type) DO UPDATE SET layout_id = EXCLUDED.layout_id`, [type, layoutId]);
        else await db.query(`DELETE FROM report_layout_assignment WHERE report_type = $1`, [type]);
      }
      return { ok: true };
    });
  });

  // Logos und Kundenschrift
  app.post('/api/report-layouts/:id/files/:slot', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, slot } = req.params as { id: string; slot: string };
    const s = SLOTS[slot];
    if (!s) return reply.code(404).send({ error: 'Unbekannte Position' });
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'Keine Datei erhalten' });
    const buf = await file.toBuffer();
    const license = String((file.fields as any)?.license_confirmed?.value ?? '') === 'true';
    let mime: string | null;
    if (s.kind === 'image') {
      if (buf.length > MAX_LOGO) return reply.code(400).send({ error: 'Das Logo darf höchstens 2 MB gross sein' });
      mime = sniffImage(buf);
      if (!mime) return reply.code(400).send({ error: 'Bitte ein Logo als PNG, JPG oder SVG hochladen' });
    } else {
      if (buf.length > MAX_FONT) return reply.code(400).send({ error: 'Die Schriftdatei darf höchstens 5 MB gross sein' });
      mime = sniffFont(buf);
      if (!mime) return reply.code(400).send({ error: 'Bitte eine Schrift als TTF oder OTF hochladen' });
      if (!license) return reply.code(400).send({ error: 'Bitte bestätigen, dass der Kunde die Schrift lizenziert hat und sie in Berichten verwendet werden darf' });
      try { // Schrift lesbar? (Probe-PDF)
        const probe = normalizeLayout({ style: { font: 'custom', font_regular_id: '00000000-0000-0000-0000-000000000001' } });
        await render(document({ tenantName: 'Probe', layout: probe, assets: { '00000000-0000-0000-0000-000000000001': { mime, data: buf, sha256: 'probe' + crypto.randomUUID() } } },
          { title: 'Probe', confidentiality: 'internal', createdBy: '', facts: [] }, [{ text: 'Äöü 123' }]));
      } catch {
        return reply.code(400).send({ error: 'Die Schriftdatei konnte nicht gelesen werden' });
      }
    }
    return tx(req, async (db) => {
      const cur = (await db.query(`SELECT settings FROM report_layout WHERE id = $1`, [id])).rows[0];
      if (!cur) throw Object.assign(new Error('Vorlage nicht gefunden'), { statusCode: 404 });
      const img = (await db.query(`INSERT INTO report_image (tenant_id, filename, mime_type, data, sha256, created_by, license_confirmed_by, license_confirmed_at)
        VALUES (current_tenant(), $1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [file.filename, mime, buf, crypto.createHash('sha256').update(buf).digest('hex'), req.session!.userId,
          s.kind === 'font' ? req.session!.userId : null, s.kind === 'font' ? new Date() : null])).rows[0];
      const l = normalizeLayout(cur.settings);
      s.set(l, img.id);
      if (slot === 'font_regular') l.style.font = 'custom';
      await db.query(`UPDATE report_layout SET settings = $2, updated_by = $3 WHERE id = $1`, [id, JSON.stringify(l), req.session!.userId]);
      await collectGarbage(db);
      return { id: img.id, filename: file.filename, mime_type: mime, size: buf.length, settings: l };
    }).catch((e) => reply.code(e.statusCode ?? 500).send({ error: e.message }));
  });

  app.delete('/api/report-layouts/:id/files/:slot', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, slot } = req.params as { id: string; slot: string };
    const s = SLOTS[slot];
    if (!s) return reply.code(404).send({ error: 'Unbekannte Position' });
    return tx(req, async (db) => {
      const cur = (await db.query(`SELECT settings FROM report_layout WHERE id = $1`, [id])).rows[0];
      if (!cur) throw Object.assign(new Error('Vorlage nicht gefunden'), { statusCode: 404 });
      const l = normalizeLayout(cur.settings);
      s.set(l, null);
      await db.query(`UPDATE report_layout SET settings = $2, updated_by = $3 WHERE id = $1`, [id, JSON.stringify(l), req.session!.userId]);
      await collectGarbage(db);
      return { settings: l };
    }).catch((e) => reply.code(e.statusCode ?? 500).send({ error: e.message }));
  });

  app.get('/api/report-layouts/:id/files/:slot', { preHandler: requireAuth }, async (req, reply) => {
    const { id, slot } = req.params as { id: string; slot: string };
    const s = SLOTS[slot];
    if (!s || s.kind !== 'image') return reply.code(404).send({ error: 'Unbekannte Position' });
    const img = await tx(req, async (db) => {
      const cur = (await db.query(`SELECT settings FROM report_layout WHERE id = $1`, [id])).rows[0];
      const fid = cur ? s.get(normalizeLayout(cur.settings)) : null;
      return fid ? (await db.query(`SELECT mime_type, data FROM report_image WHERE id = $1`, [fid])).rows[0] : null;
    });
    if (!img) return reply.code(404).send({ error: 'Kein Logo' });
    reply.header('Content-Type', img.mime_type).header('Cache-Control', 'no-store').header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    return reply.send(img.data);
  });

  // Vorschau mit (auch ungespeicherten) Einstellungen
  app.post('/api/report-layouts/:id/preview', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const b = (req.body ?? {}) as { settings?: unknown; landscape?: boolean };
    try {
      const buffer = await tx(req, async (db) => {
        const cur = (await db.query(`SELECT settings FROM report_layout WHERE id = $1`, [id])).rows[0];
        if (!cur) throw Object.assign(new Error('Vorlage nicht gefunden'), { statusCode: 404 });
        const layout = b.settings ? mergeSettings(normalizeLayout(cur.settings), b.settings) : normalizeLayout(cur.settings);
        const brand = await loadBranding(db, req.session!.tenantId, layout);
        const user = (await db.query(`SELECT display_name FROM app_user WHERE id = $1`, [req.session!.userId])).rows[0]?.display_name ?? '';
        const def = document(brand, { title: 'Beispielbericht', subtitle: 'Vorschau der Berichtsvorlage', confidentiality: 'internal', createdBy: user, draft: true,
          facts: [['Umfang', 'Beispielinhalt'], ['Gesellschaft', brand.tenantName]], orientation: b.landscape ? 'landscape' : 'portrait' }, sampleBody());
        return (await render(def)).buffer;
      });
      reply.header('Content-Type', 'application/pdf').header('Cache-Control', 'no-store');
      return reply.send(buffer);
    } catch (e) {
      const err = e as Error & { statusCode?: number };
      req.log.error(err);
      return reply.code(err.statusCode && err.statusCode < 500 ? err.statusCode : 500).send({ error: err.message || 'Vorschau fehlgeschlagen' });
    }
  });
}
