import type { FastifyInstance } from 'fastify';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { computeBcm, PARAMS, PARAM_LABEL, type Param } from '../bcm.js';

export async function bcmRoutes(app: FastifyInstance) {
  // BCM-Werte eines Schutzobjekts inkl. vererbtem Soll, Luecken und Hinweisen
  app.get('/api/assets/:id/bcm', { preHandler: requireAuth }, async (req) => {
    const { id } = req.params as { id: string };
    return tx(req, async (db) => {
      const { result } = await computeBcm(db, id);
      const levels = (await db.query('SELECT id, kind, label, value::float AS value, description FROM bcm_level ORDER BY kind, value')).rows;
      const groups = (await db.query(`SELECT b.parameter, b.role, g.name FROM bcm_applicability b JOIN asset_group g ON g.id = b.asset_group_id ORDER BY g.sort_order`)).rows;
      return { values: result[id] ?? [], levels, applicableIn: groups };
    });
  });

  // Wert setzen: eigener Wert (Soll bzw. Ist) und optional begruendete Abweichung vom vererbten Soll
  app.put('/api/assets/:id/bcm/:param', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, param } = req.params as { id: string; param: Param };
    if (!PARAMS.includes(param)) return reply.code(400).send({ error: 'Unbekannter Wert' });
    const b = req.body as { level_id?: string | null; target_override_level_id?: string | null; override_reason?: string | null };
    return tx(req, async (db) => {
      const a = (await db.query(`SELECT a.asset_group_id, b.role FROM asset a LEFT JOIN bcm_applicability b ON b.asset_group_id = a.asset_group_id AND b.parameter = $2 WHERE a.id = $1`, [id, param])).rows[0];
      if (!a) return reply.code(404).send({ error: 'Schutzobjekt nicht gefunden' });
      if (!a.role) return reply.code(400).send({ error: `${PARAM_LABEL[param]} gilt nicht für diese Schutzobjekt-Gruppe` });
      if (b.target_override_level_id && !b.override_reason?.trim()) return reply.code(400).send({ error: 'Bitte die Abweichung vom vererbten Soll begründen' });
      await db.query(`INSERT INTO asset_bcm (tenant_id, asset_id, parameter, level_id, target_override_level_id, override_reason)
        VALUES (current_tenant(), $1, $2, $3, $4, $5)
        ON CONFLICT (asset_id, parameter) DO UPDATE SET level_id = EXCLUDED.level_id, target_override_level_id = EXCLUDED.target_override_level_id, override_reason = EXCLUDED.override_reason`,
        [id, param, b.level_id || null, b.target_override_level_id || null, b.target_override_level_id ? b.override_reason!.trim() : null]);
      return { ok: true };
    });
  });

  // BCM-Sicht: alle Luecken und Hinweise
  app.get('/api/bcm/overview', { preHandler: requireAuth }, async (req) => {
    const { le } = req.query as { le?: string };
    return tx(req, async (db) => {
      const { result, assets } = await computeBcm(db);
      const inLe = le ? new Set((await db.query('SELECT id FROM asset WHERE legal_entity_id = $1', [le])).rows.map((r) => r.id)) : null;
      const rows = Object.entries(result).filter(([id]) => !inLe || inLe.has(id)).flatMap(([id, list]) => {
        const a = assets.get(id);
        return list.filter((v) => v.gap || v.warnings.length).map((v) => ({ asset_id: id, ref_code: a.ref_code, name: a.name, group_name: a.group_name,
          parameter: v.parameter, label: PARAM_LABEL[v.parameter], target: v.target?.label ?? null, actual: v.actual?.label ?? null, gap: v.gap,
          source: v.override ? 'Abweichung' : v.inherited ? `${v.inherited.ref_code} ${v.inherited.name}` : null, warnings: v.warnings }));
      });
      const gapAssets = [...new Set(rows.filter((r) => r.gap).map((r) => r.asset_id))];
      return { rows, gapAssets };
    });
  });
}
