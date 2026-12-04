import type { FastifyInstance } from 'fastify';
import { withTenant, nextRef, audit, type Db } from '../db.js';
import { requireAuth, requireWrite } from '../auth.js';
import { getProvider } from './providers.js';
import { activeModel } from '../routes/risks.js';

type Kind = 'description' | 'hazards' | 'impacts' | 'controls';

const SYSTEM = `Du bist ein erfahrener Berater für Informationssicherheit und Risikomanagement (ISO/IEC 27001, 27005, BSI IT-Grundschutz) in der Schweiz.
Du unterstützt eine CISO bei einer szenariobasierten Risikoanalyse. Schreibe sachlich, konkret und auf das beschriebene Unternehmen bezogen.
Schreibe Schweizer Hochdeutsch: kein «ß», sondern «ss». Erfinde keine Fakten über das Unternehmen; triff vorsichtige Annahmen und kennzeichne sie.
Deine Antworten sind Vorschläge; eine Person entscheidet über die Übernahme.`;

async function context(db: Db, riskId: string) {
  const risk = (await db.query(`SELECT r.*, st.name AS scenario_name, st.description AS scenario_desc, le.name AS legal_entity_name, le.industry
    FROM risk r LEFT JOIN scenario_template st ON st.id = r.scenario_template_id LEFT JOIN legal_entity le ON le.id = r.legal_entity_id WHERE r.id = $1`, [riskId])).rows[0];
  if (!risk) throw new Error('Risiko nicht gefunden');
  const profile = (await db.query('SELECT * FROM company_profile LIMIT 1')).rows[0] ?? {};
  const assets = (await db.query(`SELECT a.ref_code, a.name, a.description, g.name AS gruppe FROM risk_asset ra JOIN asset a ON a.id = ra.asset_id JOIN asset_group g ON g.id = a.group_id WHERE ra.risk_id = $1`, [riskId])).rows;
  const lines = [
    `Risiko: ${risk.title}`,
    risk.scenario_name ? `Szenario-Vorlage: ${risk.scenario_name} – ${risk.scenario_desc ?? ''}` : '',
    risk.description ? `Beschreibung: ${risk.description}` : '',
    risk.legal_entity_name ? `Gesellschaft: ${risk.legal_entity_name}${risk.industry ? ` (Branche: ${risk.industry})` : ''}` : '',
    `Unternehmensprofil: ${JSON.stringify(Object.fromEntries(Object.entries(profile).filter(([k, v]) => v && !['id', 'tenant_id'].includes(k))))}`,
    `Betroffene Schutzobjekte:\n${assets.map((a) => `- ${a.ref_code} ${a.name} (${a.gruppe})${a.description ? ': ' + a.description : ''}`).join('\n') || '- keine erfasst'}`,
  ];
  return { risk, text: lines.filter(Boolean).join('\n') };
}

async function buildRequest(db: Db, kind: Kind, ctx: string) {
  switch (kind) {
    case 'description':
      return {
        user: `${ctx}\n\nFormuliere das Risikoszenario in Prosa (4 bis 8 Sätze), bezogen auf dieses Unternehmen: Auslöser, Ablauf, betroffene Schutzobjekte und Folgen.`,
        schema: { type: 'object', additionalProperties: false, required: ['description', 'assumptions'],
          properties: { description: { type: 'string' }, assumptions: { type: 'string', description: 'Getroffene Annahmen, kurz' } } },
      };
    case 'hazards': {
      const hz = (await db.query('SELECT code, name FROM hazard ORDER BY code')).rows;
      return {
        user: `${ctx}\n\nGefährdungskatalog:\n${hz.map((h) => `${h.code ?? ''} ${h.name}`).join('\n')}\n\nWähle die 3 bis 8 relevantesten Gefährdungen aus dem Katalog (Code exakt übernehmen) und begründe kurz.`,
        schema: { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: {
          type: 'object', additionalProperties: false, required: ['code', 'relevance', 'rationale'],
          properties: { code: { type: 'string' }, relevance: { type: 'string', enum: ['hoch', 'mittel', 'tief'] }, rationale: { type: 'string' } } } } } },
      };
    }
    case 'impacts': {
      const cats = (await db.query('SELECT name FROM impact_category ORDER BY sort_order')).rows.map((c) => c.name);
      const model = await activeModel(db);
      return {
        user: `${ctx}\n\nAuswirkungskategorien: ${cats.join(', ')}\nAuswirkungsskala: ${model.impact.map((l) => `${l.value} = ${l.label} (${l.description ?? ''})`).join('; ')}\n\nBeurteile für jede relevante Kategorie die mögliche Auswirkung im Schadensfall (ohne Controls) qualitativ. Keine Frankenbeträge. Kategorie exakt wie angegeben benennen.`,
        schema: { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: {
          type: 'object', additionalProperties: false, required: ['category', 'level', 'description'],
          properties: { category: { type: 'string', enum: cats }, level: { type: 'integer' }, description: { type: 'string' } } } } } },
      };
    }
    case 'controls': {
      const ctl = (await db.query('SELECT ref_code, name FROM control WHERE archived_at IS NULL ORDER BY ref_code LIMIT 300')).rows;
      const reqs = (await db.query(`SELECT q.code, q.title FROM requirement q WHERE q.is_control ORDER BY q.sort_order LIMIT 200`)).rows;
      return {
        user: `${ctx}\n\nVorhandene Controls:\n${ctl.map((c) => `${c.ref_code} ${c.name}`).join('\n') || 'keine'}\n\nAnforderungen aus importierten Katalogen:\n${reqs.map((r) => `${r.code} ${r.title}`).join('\n') || 'keine'}\n\nSchlage 4 bis 8 Controls vor, die dieses Risiko wirksam steuern. Nutze wenn möglich vorhandene Controls (existing_ref = Ref-Code), sonst neue (existing_ref leer). Gib an, ob das Control die Wahrscheinlichkeit oder die Auswirkung senkt, um wie viele Stufen (1 oder 2), und welche Katalog-Anforderungen (Codes) es abdeckt.`,
        schema: { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: {
          type: 'object', additionalProperties: false, required: ['existing_ref', 'name', 'description', 'effect', 'reduction', 'rationale', 'requirement_codes'],
          properties: { existing_ref: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' },
            effect: { type: 'string', enum: ['likelihood', 'impact'] }, reduction: { type: 'integer', enum: [1, 2] }, rationale: { type: 'string' },
            requirement_codes: { type: 'array', items: { type: 'string' } } } } } } },
      };
    }
  }
}

export async function aiRoutes(app: FastifyInstance) {
  app.post('/api/risks/:id/ai', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { kind } = req.body as { kind: Kind };
    if (!['description', 'hazards', 'impacts', 'controls'].includes(kind)) return reply.code(400).send({ error: 'Unbekannter Vorschlagstyp' });
    const provider = getProvider();
    if (!provider) return reply.code(400).send({ error: 'Keine KI konfiguriert. Bitte AI_PROVIDER und Schlüssel in der Datei .env setzen.' });
    const s = req.session!;
    // Kontext lesen (kurze Transaktion), KI aufrufen (ausserhalb), Ergebnis speichern
    const prep = await withTenant(s.tenantId, async (db) => {
      const ctx = await context(db, id);
      return buildRequest(db, kind, ctx.text);
    });
    const started = Date.now();
    let result;
    try {
      result = await provider.generateJson<Record<string, unknown>>({ system: SYSTEM, user: prep.user, schema: prep.schema });
    } catch (e) {
      await withTenant(s.tenantId, (db) => db.query(`INSERT INTO ai_request_log (tenant_id, use_case, provider, model, latency_ms, status, error, user_id) VALUES ($1,$2,$3,$4,$5,'Fehler',$6,$7)`,
        [s.tenantId, kind, provider.name, provider.model, Date.now() - started, (e as Error).message, s.userId]));
      return reply.code(502).send({ error: `KI-Aufruf fehlgeschlagen: ${(e as Error).message}` });
    }
    return withTenant(s.tenantId, async (db) => {
      const log = (await db.query(`INSERT INTO ai_request_log (tenant_id, use_case, provider, model, input_tokens, output_tokens, latency_ms, status, user_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'ok',$8) RETURNING id`,
        [s.tenantId, kind, provider.name, result.model, result.inputTokens ?? null, result.outputTokens ?? null, Date.now() - started, s.userId])).rows[0];
      const items = kind === 'description' ? [result.data] : ((result.data.items as unknown[]) ?? []);
      // alte, nicht entschiedene Vorschlaege desselben Typs ersetzen
      await db.query(`UPDATE ai_suggestion SET status = 'ersetzt' WHERE risk_id = $1 AND kind = $2 AND status = 'vorgeschlagen'`, [id, kind]);
      for (const it of items) {
        await db.query(`INSERT INTO ai_suggestion (tenant_id, risk_id, kind, content, request_log_id) VALUES ($1,$2,$3,$4,$5)`,
          [s.tenantId, id, kind, JSON.stringify(it), log.id]);
      }
      return { count: items.length };
    });
  });

  app.post('/api/ai-suggestions/:id/:decision', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, decision } = req.params as { id: string; decision: string };
    if (!['accept', 'reject'].includes(decision)) return reply.code(400).send({ error: 'Ungültig' });
    const edited = (req.body ?? {}) as Record<string, unknown>;
    const s = req.session!;
    return withTenant(s.tenantId, async (db) => {
      const sug = (await db.query('SELECT * FROM ai_suggestion WHERE id = $1', [id])).rows[0];
      if (!sug || sug.status !== 'vorgeschlagen') return reply.code(404).send({ error: 'Vorschlag nicht gefunden oder bereits entschieden' });
      if (decision === 'accept') {
        const c = { ...sug.content, ...edited } as Record<string, any>;
        const riskId = sug.risk_id;
        if (sug.kind === 'description') {
          await db.query('UPDATE risk SET description = $1, updated_at = now() WHERE id = $2', [c.description, riskId]);
        } else if (sug.kind === 'hazards') {
          const h = (await db.query('SELECT id FROM hazard WHERE code = $1 LIMIT 1', [c.code])).rows[0];
          if (!h) return reply.code(400).send({ error: `Gefährdung ${c.code} nicht im Katalog` });
          await db.query(`INSERT INTO risk_hazard (tenant_id, risk_id, hazard_id, relevance, rationale, origin) VALUES ($1,$2,$3,$4,$5,'KI-Vorschlag')
            ON CONFLICT (risk_id, hazard_id) DO UPDATE SET relevance = EXCLUDED.relevance, rationale = EXCLUDED.rationale`, [s.tenantId, riskId, h.id, c.relevance, c.rationale]);
        } else if (sug.kind === 'impacts') {
          const cat = (await db.query('SELECT id FROM impact_category WHERE name = $1', [c.category])).rows[0];
          if (!cat) return reply.code(400).send({ error: `Kategorie ${c.category} unbekannt` });
          await db.query(`INSERT INTO risk_impact (tenant_id, risk_id, impact_category_id, level_value, description, origin) VALUES ($1,$2,$3,$4,$5,'KI-Vorschlag')
            ON CONFLICT (risk_id, impact_category_id) DO UPDATE SET level_value = EXCLUDED.level_value, description = EXCLUDED.description, origin = EXCLUDED.origin`,
            [s.tenantId, riskId, cat.id, c.level, c.description]);
        } else if (sug.kind === 'controls') {
          let controlId: string | undefined;
          if (c.existing_ref) controlId = (await db.query('SELECT id FROM control WHERE ref_code = $1 AND archived_at IS NULL', [c.existing_ref])).rows[0]?.id;
          if (!controlId) {
            controlId = (await db.query(`INSERT INTO control (tenant_id, ref_code, name, description, implementation_status) VALUES ($1,$2,$3,$4,'geplant') RETURNING id`,
              [s.tenantId, await nextRef(db, s.tenantId, 'CTL'), c.name, c.description])).rows[0].id;
            for (const code of (c.requirement_codes ?? []) as string[]) {
              const q = (await db.query('SELECT id FROM requirement WHERE code = $1 AND is_control LIMIT 1', [code])).rows[0];
              if (q) await db.query(`INSERT INTO control_requirement (tenant_id, control_id, requirement_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [s.tenantId, controlId, q.id]);
            }
          }
          await db.query(`INSERT INTO risk_control (tenant_id, risk_id, control_id, effect, reduction, rationale, origin) VALUES ($1,$2,$3,$4,$5,$6,'KI-Vorschlag')
            ON CONFLICT (risk_id, control_id) DO UPDATE SET effect = EXCLUDED.effect, reduction = EXCLUDED.reduction, rationale = EXCLUDED.rationale`,
            [s.tenantId, riskId, controlId, c.effect, c.reduction, c.rationale]);
        }
      }
      await db.query(`UPDATE ai_suggestion SET status = $1, decided_at = now(), decided_by = $2 WHERE id = $3`,
        [decision === 'accept' ? 'übernommen' : 'verworfen', s.userId, id]);
      await audit(db, s.tenantId, s.userId, 'ai_suggestion', id, decision);
      return { ok: true };
    });
  });
}
