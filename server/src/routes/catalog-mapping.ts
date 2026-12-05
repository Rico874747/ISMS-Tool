// Katalogimport: OSCAL (JSON, XML, LUEG-OSCAL-Tabelle xlsx/csv) wird direkt eingelesen.
// Andere Excel-Dateien werden ueber ein Importprofil (Spaltenzuordnung) nach OSCAL umgewandelt,
// koennen als OSCAL-Datei heruntergeladen und geprueft und danach importiert werden.
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { cellText, existingCodes, writeCatalog } from './catalog-import.js';
import { applyMapping, fingerprint, fingerprintScore, getFile, inspect, loadWorkbook, putFile, suggest, TEXT_FIELDS, type Mapping, type SheetInfo } from '../catalog/mapping.js';
import { BUILTIN_PROFILES } from '../catalog/builtin-profiles.js';
import { isOscalTable, oscalToParsed, parsedToOscal, readOscalCsv, readOscalJson, readOscalXlsx, readOscalXml, writeOscalCsv, writeOscalJson, writeOscalXlsx, writeOscalXml, type Catalog } from '../catalog/oscal.js';

const fail = (reply: FastifyReply) => (e: Error & { statusCode?: number }) => reply.code(e.statusCode ?? 500).send({ error: e.message });
const bad = (m: string) => Object.assign(new Error(m), { statusCode: 400 });

/** Passendes Profil: zuerst die eigenen des Mandanten, dann die mitgelieferten (mind. 80 % der Spaltenkoepfe, Merkmale exakt) */
async function matchProfile(db: Db, sheets: SheetInfo[], suggested: Mapping) {
  let best: { id: string | null; name: string; mapping: Mapping; builtin: boolean } | null = null, score = 0;
  const own = (await db.query(`SELECT id, name, signature, mapping FROM import_profile ORDER BY updated_at DESC`)).rows;
  for (const p of [...own.map((r) => ({ ...r, builtin: false })), ...BUILTIN_PROFILES.map((p) => ({ id: null, ...p, builtin: true }))]) {
    const m = p.mapping as Mapping;
    if (!sheets.some((s) => s.name === m.sheet)) continue;
    const sc = fingerprintScore(p.signature ?? [], fingerprint(sheets, { ...suggested, sheet: m.sheet }));
    if (sc > score + 1e-9) { score = sc; best = { id: p.id, name: p.name, mapping: m, builtin: p.builtin }; }
  }
  return score >= 0.8 ? best : null;
}

/** Anhang-A-Nummern verknuepfen (z.B. ISO 27001 A.5.1 = ISO 27002 5.1); gleiche Nummern ohne «A.» bedeuten in verschiedenen Normen Verschiedenes */
async function linkCatalogs(db: Db, sourceVersion: string, targetVersion: string) {
  const annex = (c: string) => /^A\.?\d/i.test(c);
  const strip = (c: string) => c.replace(/^A\.?/i, '');
  const src = (await db.query(`SELECT id, code FROM requirement WHERE framework_version_id = $1 AND level = 'control'`, [sourceVersion])).rows;
  const tgt = new Map((await db.query(`SELECT id, code FROM requirement WHERE framework_version_id = $1 AND level = 'control'`, [targetVersion])).rows.map((r) => [strip(r.code), { id: r.id as string, code: r.code as string }]));
  let n = 0;
  for (const r of src) {
    const t = tgt.get(strip(r.code));
    if (!t || !(annex(r.code) || annex(t.code))) continue;
    const exists = (await db.query(`SELECT 1 FROM requirement_mapping WHERE source_requirement_id = $1 AND target_requirement_id = $2`, [r.id, t.id])).rowCount;
    if (!exists) { await db.query(`INSERT INTO requirement_mapping (tenant_id, source_requirement_id, target_requirement_id, relation, confidence, source) VALUES (current_tenant(),$1,$2,'equal','hoch','Import: gleiche Nummer')`, [r.id, t.id]); n++; }
  }
  return n;
}

type Kind = { kind: 'oscal'; format: string; catalog: Catalog } | { kind: 'excel'; format: string; wb: Awaited<ReturnType<typeof loadWorkbook>> };

/** Datei erkennen: OSCAL (JSON, XML, Tabelle) oder freie Excel-Datei */
async function detect(buf: Buffer, filename: string): Promise<Kind> {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const base = filename.replace(/\.[^.]+$/, '');
  if (ext === 'json') return { kind: 'oscal', format: 'OSCAL JSON', catalog: readOscalJson(buf.toString('utf8')) };
  if (ext === 'xml') return { kind: 'oscal', format: 'OSCAL XML', catalog: readOscalXml(buf.toString('utf8')) };
  if (ext === 'csv') return { kind: 'oscal', format: 'LUEG-OSCAL-Tabelle (CSV)', catalog: readOscalCsv(buf.toString('utf8'), base) };
  if (ext !== 'xlsx') throw bad('Unterstützt werden OSCAL (.json, .xml), die LUEG-OSCAL-Tabelle (.xlsx, .csv) und Excel-Dateien (.xlsx)');
  const wb = await loadWorkbook(buf);
  const isTable = wb.worksheets.some((ws) => { const h: string[] = []; ws.getRow(1).eachCell((c) => { h.push(cellText(c.value)); }); return isOscalTable(h); });
  if (isTable) return { kind: 'oscal', format: 'LUEG-OSCAL-Tabelle (Excel)', catalog: await readOscalXlsx(wb, base) };
  return { kind: 'excel', format: 'Excel mit Importprofil', wb };
}

/** OSCAL-Katalog der hochgeladenen Datei; Excel wird mit der Zuordnung umgewandelt */
async function catalogOf(token: string, tenantId: string, mapping: Mapping | undefined, meta: { name?: string; version?: string }) {
  const f = getFile(token, tenantId);
  const d = await detect(f.buf, f.filename);
  if (d.kind === 'oscal') return { ...d, filename: f.filename, catalog: d.catalog };
  if (!mapping) throw bad('Bitte zuerst die Spalten zuordnen');
  const parsed = applyMapping(d.wb, mapping);
  if (!parsed.items.length) throw bad('Mit dieser Zuordnung wurden keine Einträge gefunden');
  const catalog = parsedToOscal(parsed, { title: meta.name?.trim() || f.filename.replace(/\.[^.]+$/, ''), version: meta.version?.trim() || '1',
    remarks: `Umgewandelt aus ${f.filename} mit LUEG (Importprofil).` });
  return { ...d, filename: f.filename, catalog, warnings: parsed.warnings };
}

/** Verknuepfungsziel vorschlagen: Katalog, auf den die Links zeigen (z.B. ISO 27002 fuer ISO 27001 Anhang A) */
async function suggestLink(db: Db, cat: Catalog, annex: boolean) {
  const rels = new Set<string>();
  const walk = (n: any) => { for (const l of n.links ?? []) for (const m of `${l.rel ?? ''} ${l.href ?? ''}`.matchAll(/(\d{4,5})/g)) rels.add(m[1]); for (const c of [...(n.groups ?? []), ...(n.controls ?? [])]) walk(c); };
  walk(cat);
  if (annex && /27001/.test(cat.metadata.title)) rels.add('27002');
  const own = cat.metadata.title.match(/\d{4,5}/)?.[0];
  if (own) rels.delete(own);
  if (!rels.size) return null;
  const fws = (await db.query(`SELECT v.id, f.name FROM framework_version v JOIN framework f ON f.id = v.framework_id ORDER BY v.version DESC`)).rows;
  return fws.find((f) => [...rels].some((r) => f.name.includes(r)))?.id ?? null;
}

const send = (reply: FastifyReply, buf: Buffer, filename: string, type: string) => {
  reply.header('Content-Type', type);
  reply.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  return reply.send(buf);
};
export async function sendOscal(reply: FastifyReply, cat: Catalog, base: string, format: string) {
  const name = base.replace(/[^\wÄÖÜäöü.()-]+/g, '_');
  if (format === 'xml') return send(reply, writeOscalXml(cat), `${name}.oscal.xml`, 'application/xml; charset=utf-8');
  if (format === 'xlsx') return send(reply, await writeOscalXlsx(cat), `${name}_oscal-tabelle.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  if (format === 'csv') return send(reply, writeOscalCsv(cat), `${name}_oscal-tabelle.csv`, 'text/csv; charset=utf-8');
  return send(reply, writeOscalJson(cat), `${name}.oscal.json`, 'application/json; charset=utf-8');
}

export async function catalogMappingRoutes(app: FastifyInstance) {
  // 1) Datei pruefen: OSCAL direkt, Excel mit Spalten, Beispielwerten und Zuordnung (aus Profil oder erkannt)
  app.post('/api/catalog/inspect', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    try {
      let buf: Buffer | null = null, filename = '', language: 'de' | 'en' = 'de';
      for await (const part of req.parts()) {
        if (part.type === 'file') { buf = await part.toBuffer(); filename = part.filename; } else if (part.fieldname === 'language' && part.value === 'en') language = 'en';
      }
      if (!buf) return reply.code(400).send({ error: 'Keine Datei erhalten' });
      const d = await detect(buf, filename);
      const token = putFile(buf, filename, req.session!.tenantId);
      if (d.kind === 'oscal') {
        const m = d.catalog.metadata;
        return { token, filename, kind: 'oscal', format: d.format, meta: { title: m.title, version: m.version, language: m.props?.find((p) => p.name === 'language')?.value ?? language } };
      }
      const sheets = inspect(d.wb);
      if (!sheets.length) return reply.code(400).send({ error: 'Die Datei enthält keine Daten' });
      const suggested = suggest(sheets, language);
      const profile = await tx(req, (db) => matchProfile(db, sheets, suggested));
      return { token, filename, kind: 'excel', format: d.format, sheets, mapping: profile ? { ...profile.mapping, language } : suggested,
        profile: profile ? { id: profile.id, name: profile.name, builtin: profile.builtin } : null, fields: TEXT_FIELDS };
    } catch (e) { return fail(reply)(e as Error); }
  });

  // 2) Vorschau: Zahlen und Eintraege so, wie sie importiert werden (schreibt nichts)
  app.post('/api/catalog/preview', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { token: string; mapping?: Mapping; framework_version_id?: string | null; name?: string; version?: string; language?: string };
    try {
      const src = await catalogOf(b.token, req.session!.tenantId, b.mapping, b);
      const { parsed, links, annexLinks } = oscalToParsed(src.catalog, b.mapping?.language ?? b.language ?? 'de', src.filename);
      const warnings = [...(('warnings' in src && src.warnings) || []), ...parsed.warnings];
      return await tx(req, async (db) => {
        const existing = await existingCodes(db, b.framework_version_id || null);
        const lv = (l: string) => parsed.items.filter((i) => i.level === l).length;
        return {
          kind: src.kind, format: src.format, meta: { title: src.catalog.metadata.title, version: src.catalog.metadata.version, language: parsed.language },
          suggestedLink: await suggestLink(db, src.catalog, annexLinks), links,
          stats: { total: parsed.items.length, chapters: lv('chapter'), sections: lv('section'), controls: lv('control'),
            new: parsed.items.filter((i) => !existing.has(i.code)).length, updated: parsed.items.filter((i) => existing.has(i.code)).length,
            withText: parsed.items.filter((i) => i.summary || i.description || i.text).length, roles: new Set(parsed.items.flatMap((i) => i.roles.map((r) => r.code))).size },
          warnings: warnings.slice(0, 50),
          items: parsed.items.slice(0, 400).map((i) => ({ code: i.code, level: i.level, title: i.title, summary: i.summary?.slice(0, 400), description: i.description?.slice(0, 400),
            text: i.text?.slice(0, 400), purpose: i.purpose?.slice(0, 200), guidance: i.guidance?.slice(0, 200), other: i.other?.slice(0, 200), roles: i.roles.length,
            attributes: Object.keys(i.attributes).length, custom: i.custom && Object.keys(i.custom).length ? i.custom : undefined })),
        };
      });
    } catch (e) { return fail(reply)(e as Error); }
  });

  // 3) Excel in OSCAL umwandeln und herunterladen (json, xml, xlsx, csv)
  app.post('/api/catalog/convert', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { token: string; mapping?: Mapping; name?: string; version?: string; format?: string };
    try {
      const src = await catalogOf(b.token, req.session!.tenantId, b.mapping, b);
      return await sendOscal(reply, src.catalog, `${src.catalog.metadata.title}${src.catalog.metadata.version ? ` ${src.catalog.metadata.version}` : ''}`, b.format ?? 'json');
    } catch (e) { return fail(reply)(e as Error); }
  });

  // 4) Importieren (immer ueber OSCAL), optional Profil speichern und mit anderem Katalog verknuepfen
  app.post('/api/catalog/import', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { token: string; mapping?: Mapping; framework_version_id?: string | null; name?: string; version?: string; publisher?: string; language?: string;
      link_to?: string | null; save_profile?: { name: string } | null };
    try {
      const src = await catalogOf(b.token, req.session!.tenantId, b.mapping, b);
      const { parsed } = oscalToParsed(src.catalog, b.mapping?.language ?? b.language ?? 'de', src.filename);
      parsed.source = src.kind === 'oscal' ? `${src.filename} (${src.format})` : `${src.filename} (über OSCAL umgewandelt)`;
      if (!parsed.items.length) throw bad('Die Datei enthält keine Einträge');
      return await tx(req, async (db) => {
        const versionId = await writeCatalog(db, parsed, { versionId: b.framework_version_id || null, name: b.name, version: b.version, publisher: b.publisher });
        const linked = b.link_to && b.link_to !== versionId ? await linkCatalogs(db, versionId, b.link_to) : 0;
        let profile = null;
        if (src.kind === 'excel' && b.mapping && b.save_profile?.name?.trim()) {
          const sig = fingerprint(inspect(src.wb), b.mapping);
          profile = (await db.query(`INSERT INTO import_profile (tenant_id, name, signature, mapping, created_by, updated_by) VALUES (current_tenant(),$1,$2,$3,$4,$4)
            ON CONFLICT (tenant_id, name) DO UPDATE SET signature = EXCLUDED.signature, mapping = EXCLUDED.mapping, updated_by = EXCLUDED.updated_by RETURNING id, name`,
            [b.save_profile.name.trim(), sig, JSON.stringify(b.mapping), req.session!.userId])).rows[0];
        }
        return { frameworkVersionId: versionId, total: parsed.items.length, linked, profile, warnings: parsed.warnings.length };
      });
    } catch (e) { return fail(reply)(e as Error); }
  });

  app.get('/api/import-profiles', { preHandler: requireAuth }, async (req) => tx(req, async (db) => [
    ...(await db.query(`SELECT id, name, description, mapping, updated_at, false AS builtin FROM import_profile ORDER BY name`)).rows,
    ...BUILTIN_PROFILES.map((p, i) => ({ id: `builtin:${i}`, name: p.name, description: p.description, mapping: p.mapping, builtin: true })),
  ]));

  app.delete('/api/import-profiles/:id', { preHandler: [requireAuth, requireWrite] }, async (req) => tx(req, async (db) => {
    await db.query(`DELETE FROM import_profile WHERE id = $1`, [(req.params as { id: string }).id]);
    return { ok: true };
  }));
}
