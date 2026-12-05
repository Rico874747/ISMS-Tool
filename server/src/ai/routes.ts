import type { FastifyInstance } from 'fastify';
import { nextRef, type Db } from '../db.js';
import { requireAuth, requireWrite, tx } from '../auth.js';
import { resolveProvider } from './providers.js';
import { currentAnalysis, modelForRisk } from '../routes/risks.js';

type Kind = 'description' | 'hazards' | 'impacts' | 'controls';

/** Vorschlagsart -> KI-Anwendungsfall (ai_use_case) und Zieltyp (ai_suggestion.target_type) */
const KIND: Record<Kind, { useCase: string; target: string }> = {
  description: { useCase: 'risk_description', target: 'risk_description' },
  hazards: { useCase: 'hazard_suggestion', target: 'hazard' },
  impacts: { useCase: 'impact_suggestion', target: 'impact' },
  controls: { useCase: 'control_suggestion', target: 'control' },
};

const SYSTEM = `Du bist ein erfahrener Berater für Informationssicherheit und Risikomanagement (ISO/IEC 27001, 27005, BSI IT-Grundschutz) in der Schweiz.
Du unterstützt eine CISO bei einer szenariobasierten Risikoanalyse. Schreibe sachlich, konkret und auf das beschriebene Unternehmen bezogen.
Schreibe Schweizer Hochdeutsch: kein «ß», sondern «ss». Erfinde keine Fakten über das Unternehmen; triff vorsichtige Annahmen und kennzeichne sie.
Deine Antworten sind Vorschläge; eine Person entscheidet über die Übernahme.`;

async function context(db: Db, riskId: string) {
  const risk = (await db.query(`SELECT r.*, st.name AS scenario_name, st.description AS scenario_desc, le.name AS legal_entity_name
    FROM risk r LEFT JOIN scenario_template st ON st.id = r.scenario_template_id LEFT JOIN legal_entity le ON le.id = r.legal_entity_id WHERE r.id = $1`, [riskId])).rows[0];
  if (!risk) throw new Error('Risiko nicht gefunden');
  // Profil der Gesellschaft, ergaenzt um das Profil der Gruppe
  const profiles = (await db.query(`SELECT p.*, le.name AS gesellschaft FROM company_profile p JOIN legal_entity le ON le.id = p.legal_entity_id
    WHERE p.legal_entity_id = $1 OR le.is_group_holding ORDER BY (p.legal_entity_id = $1) DESC`, [risk.legal_entity_id])).rows;
  const fmt = (p: Record<string, unknown>) => JSON.stringify(Object.fromEntries(Object.entries(p).filter(([k, v]) => v && !['tenant_id', 'legal_entity_id', 'updated_at', 'updated_by'].includes(k))));
  const assets = (await db.query(`SELECT a.ref_code, a.name, a.description, g.name AS gruppe FROM risk_asset ra JOIN asset a ON a.id = ra.asset_id
    JOIN asset_group g ON g.id = a.asset_group_id WHERE ra.risk_id = $1`, [riskId])).rows;
  const lines = [
    `Risiko: ${risk.title}`,
    risk.scenario_name ? `Szenario-Vorlage: ${risk.scenario_name} – ${risk.scenario_desc ?? ''}` : '',
    risk.scenario_text ? `Szenario: ${risk.scenario_text}` : '',
    risk.legal_entity_name ? `Gesellschaft: ${risk.legal_entity_name}` : '',
    ...profiles.map((p) => `Unternehmensprofil ${p.gesellschaft}: ${fmt(p)}`),
    `Betroffene Schutzobjekte:\n${assets.map((a) => `- ${a.ref_code} ${a.name} (${a.gruppe})${a.description ? ': ' + a.description : ''}`).join('\n') || '- keine erfasst'}`,
  ];
  return { risk, text: lines.filter(Boolean).join('\n') };
}

async function buildRequest(db: Db, kind: Kind, ctx: string, riskId: string) {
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
          properties: { code: { type: 'string' }, relevance: { type: 'string', enum: ['high', 'medium', 'low'] }, rationale: { type: 'string' } } } } } },
      };
    }
    case 'impacts': {
      const model = await modelForRisk(db, (await db.query('SELECT legal_entity_id, risk_view_id FROM risk WHERE id = $1', [riskId])).rows[0]);
      const cats = (await db.query('SELECT code, name FROM impact_category WHERE risk_model_id = $1 ORDER BY sort_order', [model.id])).rows;
      return {
        user: `${ctx}\n\nAuswirkungskategorien (Code = Name): ${cats.map((c) => `${c.code} = ${c.name}`).join(', ')}\nAuswirkungsskala: ${model.impact.map((l) => `${l.value} = ${l.label} (${l.description ?? ''})`).join('; ')}\n\nBeurteile für jede relevante Kategorie die mögliche Auswirkung im Schadensfall (ohne Controls) qualitativ. Keine Frankenbeträge. Kategorie mit ihrem Code angeben.`,
        schema: { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: {
          type: 'object', additionalProperties: false, required: ['category', 'level', 'description'],
          properties: { category: { type: 'string', enum: cats.map((c) => c.code) }, level: { type: 'integer' }, description: { type: 'string' } } } } } },
      };
    }
    case 'controls': {
      const ctl = (await db.query('SELECT ref_code, name FROM control WHERE archived_at IS NULL ORDER BY ref_code LIMIT 300')).rows;
      const reqs = (await db.query(`SELECT q.code, t.title FROM requirement q JOIN LATERAL (SELECT title FROM requirement_text x WHERE x.requirement_id = q.id
        ORDER BY (x.language = 'de') DESC LIMIT 1) t ON true WHERE q.level = 'control' ORDER BY q.sort_order LIMIT 200`)).rows;
      return {
        user: `${ctx}\n\nVorhandene Controls:\n${ctl.map((c) => `${c.ref_code} ${c.name}`).join('\n') || 'keine'}\n\nAnforderungen aus importierten Katalogen:\n${reqs.map((r) => `${r.code} ${r.title}`).join('\n') || 'keine'}\n\nSchlage 4 bis 8 Controls vor, die dieses Risiko wirksam steuern. Nutze wenn möglich vorhandene Controls (existing_ref = Ref-Code), sonst neue (existing_ref leer). Gib an, ob das Control die Wahrscheinlichkeit, die Auswirkung oder beides senkt, um wie viele Stufen (1 oder 2), und welche Katalog-Anforderungen (Codes) es abdeckt.`,
        schema: { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: {
          type: 'object', additionalProperties: false, required: ['existing_ref', 'name', 'description', 'effect', 'reduction', 'rationale', 'requirement_codes'],
          properties: { existing_ref: { type: 'string' }, name: { type: 'string' }, description: { type: 'string' },
            effect: { type: 'string', enum: ['likelihood', 'impact', 'both'] }, reduction: { type: 'integer', enum: [1, 2] }, rationale: { type: 'string' },
            requirement_codes: { type: 'array', items: { type: 'string' } } } } } } },
      };
    }
  }
}

export async function aiRoutes(app: FastifyInstance) {
  app.post('/api/risks/:id/ai', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { kind } = req.body as { kind: Kind };
    if (!KIND[kind]) return reply.code(400).send({ error: 'Unbekannter Vorschlagstyp' });
    const resolved = await resolveProvider(req.session!.tenantId);
    const provider = resolved.provider;
    if (!provider) return reply.code(400).send({ error: resolved.reason ?? 'Keine KI eingerichtet (Verwaltung › KI).' });
    const s = req.session!;
    // Kontext lesen (kurze Transaktion), KI aufrufen (ausserhalb), Ergebnis speichern
    const prep = await tx(req, async (db) => buildRequest(db, kind, (await context(db, id)).text, id));
    const started = Date.now();
    let result;
    try {
      result = await provider.generateJson<Record<string, unknown>>({ system: SYSTEM, user: prep.user, schema: prep.schema });
    } catch (e) {
      await tx(req, (db) => db.query(`INSERT INTO ai_request_log (tenant_id, use_case_code, model_name, latency_ms, status, error, user_id) VALUES (current_tenant(),$1,$2,$3,'error',$4,$5)`,
        [KIND[kind].useCase, `${provider.name}/${provider.model}`, Date.now() - started, (e as Error).message, s.userId]));
      return reply.code(502).send({ error: `KI-Aufruf fehlgeschlagen: ${(e as Error).message}` });
    }
    return tx(req, async (db) => {
      const log = (await db.query(`INSERT INTO ai_request_log (tenant_id, use_case_code, model_name, input_tokens, output_tokens, latency_ms, status, user_id)
        VALUES (current_tenant(),$1,$2,$3,$4,$5,'ok',$6) RETURNING id`,
        [KIND[kind].useCase, `${provider.name}/${result.model}`, result.inputTokens ?? null, result.outputTokens ?? null, Date.now() - started, s.userId])).rows[0];
      const items = kind === 'description' ? [result.data] : ((result.data.items as Record<string, unknown>[]) ?? []);
      // alte, nicht entschiedene Vorschlaege desselben Typs ersetzen
      await db.query(`UPDATE ai_suggestion SET status = 'rejected', decided_by = $3, decided_at = now() WHERE target_risk_id = $1 AND target_type = $2 AND status = 'proposed'`,
        [id, KIND[kind].target, s.userId]);
      for (const it of items) {
        await db.query(`INSERT INTO ai_suggestion (tenant_id, target_type, target_risk_id, ai_request_log_id, content, rationale) VALUES (current_tenant(),$1,$2,$3,$4,$5)`,
          [KIND[kind].target, id, log.id, JSON.stringify(it), (it.rationale ?? it.assumptions ?? null) as string | null]);
      }
      return { count: items.length };
    });
  });

  app.post('/api/ai-suggestions/:id/:decision', { preHandler: [requireAuth, requireWrite] }, async (req, reply) => {
    const { id, decision } = req.params as { id: string; decision: string };
    if (!['accept', 'reject'].includes(decision)) return reply.code(400).send({ error: 'Ungültig' });
    const edited = (req.body ?? {}) as Record<string, unknown>;
    const s = req.session!;
    return tx(req, async (db) => {
      const sug = (await db.query('SELECT * FROM ai_suggestion WHERE id = $1', [id])).rows[0];
      if (!sug || sug.status !== 'proposed') return reply.code(404).send({ error: 'Vorschlag nicht gefunden oder bereits entschieden' });
      let draft: Record<string, unknown> | null = null;
      const c = { ...sug.content, ...edited } as Record<string, any>;
      const wasEdited = Object.entries(edited).some(([k, v]) => JSON.stringify(sug.content[k]) !== JSON.stringify(v));
      if (decision === 'accept') {
        const riskId = sug.target_risk_id;
        if (sug.target_type === 'risk_description') {
          await db.query('UPDATE risk SET scenario_text = $1 WHERE id = $2', [c.description, riskId]);
        } else if (sug.target_type === 'hazard') {
          const h = (await db.query('SELECT id FROM hazard WHERE code = $1 LIMIT 1', [c.code])).rows[0];
          if (!h) return reply.code(400).send({ error: `Gefährdung ${c.code} nicht im Katalog` });
          await db.query(`INSERT INTO risk_hazard (tenant_id, risk_id, hazard_id, relevance, rationale, origin) VALUES (current_tenant(),$1,$2,$3,$4,'ai_suggestion')
            ON CONFLICT (risk_id, hazard_id) DO UPDATE SET relevance = EXCLUDED.relevance, rationale = EXCLUDED.rationale`, [riskId, h.id, c.relevance, c.rationale]);
        } else if (sug.target_type === 'impact') {
          const risk = (await db.query('SELECT legal_entity_id, risk_view_id FROM risk WHERE id = $1', [riskId])).rows[0];
          const model = await modelForRisk(db, risk);
          const cat = (await db.query('SELECT id FROM impact_category WHERE risk_model_id = $1 AND (code = $2 OR name = $2)', [model.id, c.category])).rows[0];
          if (!cat) return reply.code(400).send({ error: `Kategorie ${c.category} unbekannt` });
          const lv = model.impact.find((x) => x.value === Number(c.level));
          if (!lv) return reply.code(400).send({ error: `Stufe ${c.level} gibt es in der Auswirkungsskala nicht` });
          const analysis = await currentAnalysis(db, risk, false);
          const gross = analysis ? (await db.query(`SELECT id FROM risk_assessment WHERE risk_id = $1 AND risk_analysis_id = $2 AND type = 'gross'`, [riskId, analysis.id])).rows[0] : null;
          if (gross) {
            await db.query(`INSERT INTO risk_impact (tenant_id, risk_assessment_id, impact_category_id, level_id, description, origin) VALUES (current_tenant(),$1,$2,$3,$4,'ai_suggestion')
              ON CONFLICT (risk_assessment_id, impact_category_id) DO UPDATE SET level_id = EXCLUDED.level_id, description = EXCLUDED.description, origin = EXCLUDED.origin`,
              [gross.id, cat.id, lv.id, c.description]);
          } else {
            // noch keine Brutto-Bewertung: Wert wird ins Formular uebernommen und mit der Bewertung gespeichert
            draft = { impact_category_id: cat.id, level_value: lv.value, description: c.description, origin: 'ai_suggestion' };
          }
        } else if (sug.target_type === 'control') {
          let controlId: string | undefined;
          if (c.existing_ref) controlId = (await db.query('SELECT id FROM control WHERE ref_code = $1 AND archived_at IS NULL', [c.existing_ref])).rows[0]?.id;
          if (!controlId) {
            controlId = (await db.query(`INSERT INTO control (tenant_id, ref_code, name, description, implementation_status) VALUES (current_tenant(),$1,$2,$3,'planned') RETURNING id`,
              [await nextRef(db, s.tenantId, 'CTL'), c.name, c.description])).rows[0].id;
            for (const code of (c.requirement_codes ?? []) as string[]) {
              const q = (await db.query(`SELECT id FROM requirement WHERE code = $1 AND level = 'control' LIMIT 1`, [code])).rows[0];
              if (q) await db.query(`INSERT INTO control_requirement (tenant_id, control_id, requirement_id) VALUES (current_tenant(),$1,$2) ON CONFLICT DO NOTHING`, [controlId, q.id]);
            }
          }
          await db.query(`INSERT INTO risk_control (tenant_id, risk_id, control_id, effect, expected_reduction, origin) VALUES (current_tenant(),$1,$2,$3,$4,'ai_suggestion')
            ON CONFLICT (risk_id, control_id) DO UPDATE SET effect = EXCLUDED.effect, expected_reduction = EXCLUDED.expected_reduction`,
            [riskId, controlId, c.effect, c.reduction]);
        }
      }
      await db.query(`UPDATE ai_suggestion SET status = $1, content = $2, decided_at = now(), decided_by = $3 WHERE id = $4`,
        [decision === 'reject' ? 'rejected' : wasEdited ? 'edited' : 'accepted', JSON.stringify(c), s.userId, id]);
      return { ok: true, draft };
    });
  });
}
