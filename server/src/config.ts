// Zentrale Konfiguration aus Umgebungsvariablen (.env bzw. docker-compose.yml)
export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://isms:isms@localhost:5432/isms',
  sessionSecret: process.env.SESSION_SECRET ?? 'bitte-in-.env-aendern',
  adminEmail: process.env.ADMIN_EMAIL ?? 'admin@example.ch',
  adminPassword: process.env.ADMIN_PASSWORD ?? 'admin',
  demoData: (process.env.DEMO_DATA ?? 'true') === 'true',
  ai: {
    // anthropic | openai_compatible | none
    provider: process.env.AI_PROVIDER ?? (process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'none'),
    model: process.env.AI_MODEL ?? 'claude-opus-5-5',
    baseUrl: process.env.AI_BASE_URL ?? '',
    apiKey: process.env.AI_API_KEY ?? '',
  },
  webDist: process.env.WEB_DIST ?? new URL('../../web/dist', import.meta.url).pathname,
};
