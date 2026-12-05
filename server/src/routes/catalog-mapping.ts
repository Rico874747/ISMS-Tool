// Import-Assistent: Datei pruefen, Spalten zuordnen, Vorschau, Import; Importprofile
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { existingCodes, writeCatalog } from './catalog-import.js';
import { applyMapping, fingerprint, fingerprintScore, getFile, inspect, loadWorkbook, putFile, suggest, TEXT_FIELDS, type Mapping, type SheetInfo } from '../catalog/mapping.js';
import { BUILTIN_PROFILES } from '../catalog/builtin-profiles.js';

const fail = (reply: FastifyReply) => (e: Error & { statusCode?: number }) => reply.code(e.statusCode ?? 500).send({ error: e.message });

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

/** Anforderungen mit gleicher Nummer verknuepfen (z.B. ISO 27001 Anhang A.5.1 = ISO 27002 5.1) */
async function linkCatalogs(db: Db, sourceVersion: string, targetVersion: string) {
  // Verknuepft nur Anhang-A-Nummern (A.5.1 <-> 5.1); gleiche Kapitelnummern ohne «A.» bedeuten in verschiedenen Normen Verschiedenes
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

export async function catalogMappingRoutes(app: FastifyInstance) {
  // 1) Datei pruefen: Blaetter, Spalten, Beispielwerte, Vorschlag (aus Profil oder erkannt)
  app.post('/api/catalog/inspect', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    try {
      let buf: Buffer | null = null, filename = '', language: 'de' | 'en' = 'de';
      for await (const part of req.parts()) {
        if (part.type === 'file') { buf = await part.toBuffer(); filename = part.filename; } else if (part.fieldname === 'language' && part.value === 'en') language = 'en';
      }
      if (!buf) return reply.code(400).send({ error: 'Keine Datei erhalten' });
      const wb = await loadWorkbook(buf);
      const sheets = inspect(wb);
      if (!sheets.length) return reply.code(400).send({ error: 'Die Datei enthält keine Daten' });
      const token = putFile(buf, filename, req.session!.tenantId);
      const suggested = suggest(sheets, language);
      const profile = await tx(req, (db) => matchProfile(db, sheets, suggested));
      // Die LUEG-Importvorlage (Blatt «Katalog» mit «Übergeordneter Code» und Attributspalten) wird mit dem bisherigen Verfahren eingelesen
      const legacy = sheets.some((s) => s.name === 'Katalog' && s.columns.some((c) => /^übergeordneter code$/i.test(c.header.trim()))) ? 'LUEG-Importvorlage' : null;
      return { token, filename, legacy, sheets, mapping: profile ? { ...profile.mapping, language } : suggested, profile: profile ? { id: profile.id, name: profile.name, builtin: profile.builtin } : null,
        fields: TEXT_FIELDS };
    } catch (e) { return fail(reply)(e as Error); }
  });

  // 2) Zuordnung anwenden: Vorschau und Zahlen (schreibt nichts)
  app.post('/api/catalog/map-preview', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { token: string; mapping: Mapping; framework_version_id?: string | null };
    try {
      const f = getFile(b.token, req.session!.tenantId);
      const parsed = applyMapping(await loadWorkbook(f.buf), b.mapping);
      const existing = await tx(req, (db) => existingCodes(db, b.framework_version_id || null));
      const lv = (l: string) => parsed.items.filter((i) => i.level === l).length;
      return {
        stats: { total: parsed.items.length, chapters: lv('chapter'), sections: lv('section'), controls: lv('control'),
          new: parsed.items.filter((i) => !existing.has(i.code)).length, updated: parsed.items.filter((i) => existing.has(i.code)).length,
          withText: parsed.items.filter((i) => i.summary || i.description || i.text).length, roles: new Set(parsed.items.flatMap((i) => i.roles.map((r) => r.code))).size },
        warnings: parsed.warnings.slice(0, 50),
        items: parsed.items.slice(0, 400).map((i) => ({ code: i.code, level: i.level, title: i.title, summary: i.summary?.slice(0, 400), description: i.description?.slice(0, 400),
          text: i.text?.slice(0, 300), purpose: i.purpose?.slice(0, 200), guidance: i.guidance?.slice(0, 200), other: i.other?.slice(0, 200), roles: i.roles.length, attributes: Object.keys(i.attributes).length,
          custom: i.custom && Object.keys(i.custom).length ? i.custom : undefined })),
      };
    } catch (e) { return fail(reply)(e as Error); }
  });

  // 3) Importieren, optional Profil speichern und mit anderem Katalog verknuepfen
  app.post('/api/catalog/map-import', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const b = req.body as { token: string; mapping: Mapping; framework_version_id?: string | null; name?: string; version?: string; publisher?: string;
      link_to?: string | null; save_profile?: { name: string; id?: string | null } | null };
    try {
      const f = getFile(b.token, req.session!.tenantId);
      const wb = await loadWorkbook(f.buf);
      const parsed = applyMapping(wb, b.mapping);
      parsed.source = `${f.filename} (Spaltenzuordnung)`;
      if (!parsed.items.length) throw Object.assign(new Error('Mit dieser Zuordnung wurden keine Einträge gefunden'), { statusCode: 400 });
      return await tx(req, async (db) => {
        const versionId = await writeCatalog(db, parsed, { versionId: b.framework_version_id || null, name: b.name, version: b.version, publisher: b.publisher });
        const linked = b.link_to && b.link_to !== versionId ? await linkCatalogs(db, versionId, b.link_to) : 0;
        let profile = null;
        if (b.save_profile?.name?.trim()) {
          const sig = fingerprint(inspect(wb), b.mapping);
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
