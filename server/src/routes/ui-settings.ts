import type { FastifyInstance } from 'fastify';
import { requireAuth, tx } from '../auth.js';

/**
 * Anpassung der Oberflaeche (Entscheid Rico 2026-12-06): je Person und Mandant (Thema, Standort fuer Sonnenauf-/untergang,
 * Menue-Anzeige, ausgeblendete Funktionen, Favoriten, Reihenfolge) und Vorgabe der Administration je Mandant.
 * Ausblenden aendert nur die Ansicht, nicht die Berechtigungen.
 */

const THEMES = ['light', 'dark', 'system', 'sun'];
const NAV_MODES = ['full', 'icons', 'auto'];
const DENSITY = ['normal', 'compact'];
const key = (v: unknown) => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v);
const keys = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter(key))].slice(0, 60) as string[] : []);

export function cleanUserSettings(b: any) {
  const loc = b?.location;
  const lat = Number(loc?.lat), lon = Number(loc?.lon);
  return {
    theme: THEMES.includes(b?.theme) ? b.theme : 'light',
    location: loc && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
      ? { name: String(loc.name ?? '').slice(0, 80), lat, lon } : { name: 'Bern', lat: 46.948, lon: 7.4474 },
    density: DENSITY.includes(b?.density) ? b.density : 'normal',
    fontScale: [0.9, 1, 1.1, 1.2].includes(Number(b?.fontScale)) ? Number(b.fontScale) : 1,
    nav: {
      mode: NAV_MODES.includes(b?.nav?.mode) ? b.nav.mode : 'full',
      hidden: keys(b?.nav?.hidden),
      favorites: keys(b?.nav?.favorites),
      order: keys(b?.nav?.order),
    },
  };
}

export async function uiSettingRoutes(app: FastifyInstance) {
  app.get('/api/ui-settings', { preHandler: requireAuth }, async (req) => tx(req, async (db) => {
    const u = (await db.query(`SELECT ui_settings FROM app_user WHERE id = $1`, [req.session!.userId])).rows[0];
    const t = (await db.query(`SELECT hidden_modules FROM tenant_ui_setting`)).rows[0];
    return { user: cleanUserSettings(u?.ui_settings ?? {}), tenantHidden: t?.hidden_modules ?? [] };
  }));

  // eigene Einstellungen (jede Rolle, auch Lesende)
  app.put('/api/ui-settings', { preHandler: requireAuth }, async (req) => tx(req, async (db) => {
    const s = cleanUserSettings(req.body);
    await db.query(`UPDATE app_user SET ui_settings = $2 WHERE id = $1`, [req.session!.userId, JSON.stringify(s)]);
    return { user: s };
  }));

  // Vorgabe fuer alle im Mandanten (nur Administration)
  app.put('/api/ui-settings/tenant', { preHandler: requireAuth }, async (req, reply) => {
    if (req.session!.role !== 'admin') return reply.code(403).send({ error: 'Nur für Administratorinnen und Administratoren' });
    const hidden = keys((req.body as any)?.hidden).filter((k) => k !== 'einstellungen');
    return tx(req, async (db) => {
      await db.query(`INSERT INTO tenant_ui_setting (tenant_id, hidden_modules, updated_by) VALUES (current_tenant(), $1, $2)
        ON CONFLICT (tenant_id) DO UPDATE SET hidden_modules = EXCLUDED.hidden_modules, updated_by = EXCLUDED.updated_by, updated_at = now()`, [hidden, req.session!.userId]);
      return { tenantHidden: hidden };
    });
  });
}
