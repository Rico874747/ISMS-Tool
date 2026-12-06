import fs from 'node:fs';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { migrate } from './migrate.js';
import { bootstrap } from './seed.js';
import { ensureHazardCatalogs } from './hazards.js';
import { authRoutes } from './auth.js';
import { crudRoutes } from './crud.js';
import { riskRoutes } from './routes/risks.js';
import { riskModelRoutes } from './routes/risk-models.js';
import { controlAttributeRoutes } from './routes/control-attributes.js';
import { measureFilterRoutes } from './routes/measure-filters.js';
import { bcmRoutes } from './routes/bcm.js';
import { reportRoutes } from './routes/reports.js';
import { reportLayoutRoutes } from './routes/report-layouts.js';
import { biaRoutes } from './routes/bia.js';
import { assetRoutes } from './routes/assets.js';
import { catalogRoutes } from './routes/catalog.js';
import { catalogMappingRoutes } from './routes/catalog-mapping.js';
import { controlCatalogRoutes } from './routes/controls-catalog.js';
import { interviewRoutes } from './routes/interviews.js';
import { hazardMatrixRoutes } from './routes/hazard-matrix.js';
import { aiRoutes } from './ai/routes.js';
import { aiSettingsRoutes } from './ai/settings.js';
import { uiSettingRoutes } from './routes/ui-settings.js';
import { pool } from './db.js';

async function waitForDb() {
  for (let i = 0; i < 30; i++) {
    try { await pool.query('SELECT 1'); return; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  }
  throw new Error('Datenbank nicht erreichbar');
}

async function main() {
  await waitForDb();
  await migrate();
  await bootstrap();
  await ensureHazardCatalogs();

  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'warn' }, bodyLimit: 20 * 1024 * 1024 });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 20 * 1024 * 1024 } });

  app.setErrorHandler((err, _req, reply) => {
    app.log.error(err);
    const e = err as { statusCode?: number; message: string; code?: string };
    // Datenbankfehler verstaendlich machen
    if (e.code === '23505') return reply.code(409).send({ error: 'Eintrag existiert bereits' });
    if (e.code === '23514' && !e.message.includes('constraint')) return reply.code(400).send({ error: e.message });
    if (e.code === '23503') return reply.code(409).send({ error: 'Eintrag wird noch verwendet oder Verweis ungültig' });
    if (e.code === '23502') return reply.code(400).send({ error: 'Bitte alle Pflichtfelder ausfüllen' + ((e as any).column ? ` (Feld «${(e as any).column}»)` : '') });
    return reply.code(e.statusCode ?? 500).send({ error: e.message });
  });

  app.get('/api/health', async () => ({ ok: true }));
  await app.register(authRoutes);
  await app.register(crudRoutes);
  await app.register(riskRoutes);
  await app.register(riskModelRoutes);
  await app.register(controlAttributeRoutes);
  await app.register(measureFilterRoutes);
  await app.register(bcmRoutes);
  await app.register(assetRoutes);
  await app.register(catalogRoutes);
  await app.register(catalogMappingRoutes);
  await app.register(controlCatalogRoutes);
  await app.register(interviewRoutes);
  await app.register(hazardMatrixRoutes);
  await app.register(biaRoutes);
  await app.register(reportRoutes);
  await app.register(reportLayoutRoutes);
  await app.register(aiRoutes);
  await app.register(aiSettingsRoutes);
  await app.register(uiSettingRoutes);

  if (fs.existsSync(config.webDist)) {
    await app.register(fastifyStatic, { root: config.webDist });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Nicht gefunden' });
      return reply.sendFile('index.html');
    });
  }

  await app.listen({ port: config.port, host: '0.0.0.0' });
  console.log(`LUEG läuft auf http://localhost:${config.port}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
