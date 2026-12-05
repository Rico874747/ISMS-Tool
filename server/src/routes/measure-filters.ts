import type { FastifyInstance } from 'fastify';
import { requireAuth, tx } from '../auth.js';

/**
 * Filter fuer Massnahmen (von Rico 2026-12-05 freigegeben):
 * Steuerung und Termine, Herkunft, Kontext und eigene Attribute. Werte je Massnahme, Filter im Client.
 */
type Group = 'control' | 'origin' | 'context' | 'custom';
type Facet = { key: string; label: string; group: Group; values: Map<string, { label: string; count: number }> };

const LEVEL_ORDER = ['tief', 'mittel', 'hoch', 'sehr hoch'];

export async function measureFilterRoutes(app: FastifyInstance) {
  app.get('/api/measures/attributes', { preHandler: requireAuth }, async (req) => tx(req, async (db) => {
    const facets = new Map<string, Facet>();
    const measures: Record<string, Record<string, string[]>> = {};
    const def = (key: string, label: string, group: Group, values: [string, string][] = []) => {
      if (!facets.has(key)) facets.set(key, { key, label, group, values: new Map(values.map(([v, l]) => [v, { label: l, count: 0 }])) });
    };
    const known = new Set<string>();
    const add = (mid: string, key: string, value: string | null | undefined, valueLabel?: string | null) => {
      if (value == null || value === '' || !known.has(mid)) return;   // archivierte Massnahmen nicht zaehlen
      const f = facets.get(key)!;
      const list = ((measures[mid] ??= {})[key] ??= []);
      if (list.includes(value)) return;
      list.push(value);
      const v = f.values.get(value) ?? { label: valueLabel ?? value, count: 0 };
      v.count++;
      f.values.set(value, v);
    };
    // Reihenfolge = Reihenfolge im Menue «Filter hinzufuegen»
    def('status', 'Status', 'control', [['proposed', 'vorgeschlagen'], ['open', 'offen'], ['in_progress', 'in Arbeit'], ['postponed', 'verschoben'], ['done', 'erledigt'], ['cancelled', 'abgelehnt / verworfen']]);
    def('priority', 'Priorität', 'control', [['1', 'hoch'], ['2', 'mittel'], ['3', 'tief']]);
    def('due', 'Termin', 'control', [['overdue', 'überfällig'], ['30d', 'fällig in 30 Tagen'], ['quarter', 'dieses Quartal'], ['later', 'später'], ['none', 'ohne Termin']]);
    def('responsible', 'Zuständigkeit', 'control');
    def('mine', 'Meine Massnahmen', 'control', [['yes', 'mir zugewiesen']]);
    def('progress', 'Fortschritt', 'control', [['0', '0 %'], ['1-49', '1 bis 49 %'], ['50-99', '50 bis 99 %'], ['100', '100 %']]);
    def('source', 'Quelle', 'origin', [['risk', 'Risiko'], ['interview', 'Interview'], ['audit', 'Audit'], ['pentest', 'Pentest'], ['incident', 'Incident'],
      ['management_review', 'Management-Review'], ['own', 'eigene Massnahme']]);
    def('risk_view', 'Risikoanalyse', 'origin');
    def('interview', 'Interview', 'origin');
    def('control', 'Control', 'origin');
    def('requirement', 'Normanforderung', 'origin');
    def('legal_entity', 'Gesellschaft', 'context');
    def('asset_group', 'Schutzobjekt-Gruppe', 'context');
    def('asset', 'Schutzobjekt', 'context');
    def('risk_level', 'Risikohöhe', 'context', LEVEL_ORDER.map((l) => [l, l]));
    def('nature', 'Typ', 'context', [['technical', 'technisch'], ['organizational', 'organisatorisch'], ['people', 'personell'], ['physical', 'physisch']]);
    def('created', 'Erstellt', 'context', [['7d', 'letzte 7 Tage'], ['30d', 'letzte 30 Tage'], ['90d', 'letzte 90 Tage'], ['older', 'älter']]);
    def('updated', 'Zuletzt geändert', 'context', [['7d', 'letzte 7 Tage'], ['30d', 'letzte 30 Tage'], ['90d', 'letzte 90 Tage'], ['older', 'älter']]);

    const userId = req.session!.userId;
    const rows = (await db.query(`
      SELECT m.id, m.status, m.priority, m.due_date, m.progress_pct, m.source, m.legal_entity_id, le.name AS le_name, m.responsible_id, m.responsible_person_id,
             coalesce(p.name, u.display_name) AS resp_name, (m.responsible_id = $1 OR p.user_id = $1) AS mine,
             (m.due_date < current_date) AS overdue, (m.due_date BETWEEN current_date AND current_date + 30) AS d30,
             (date_trunc('quarter', m.due_date) = date_trunc('quarter', current_date)) AS quarter,
             now() - m.created_at AS created_age, now() - m.updated_at AS updated_age
        FROM measure m LEFT JOIN legal_entity le ON le.id = m.legal_entity_id
        LEFT JOIN person p ON p.id = m.responsible_person_id LEFT JOIN app_user u ON u.id = m.responsible_id
       WHERE m.archived_at IS NULL`, [userId])).rows;
    const age = (iv: { days?: number; hours?: number } | null) => {
      const d = (iv?.days ?? 0) + (iv?.hours ?? 0) / 24;
      return d <= 7 ? '7d' : d <= 30 ? '30d' : d <= 90 ? '90d' : 'older';
    };
    for (const m of rows) known.add(m.id);
    for (const m of rows) {
      const open = !['done', 'cancelled'].includes(m.status);
      add(m.id, 'status', m.status);
      add(m.id, 'priority', m.priority == null ? null : String(m.priority));
      if (!m.due_date) add(m.id, 'due', 'none');
      else {
        if (m.overdue && open) add(m.id, 'due', 'overdue');
        if (m.d30) add(m.id, 'due', '30d');
        if (m.quarter) add(m.id, 'due', 'quarter');
        if (!m.overdue && !m.d30 && !m.quarter) add(m.id, 'due', 'later');
      }
      if (m.responsible_person_id || m.responsible_id) add(m.id, 'responsible', m.responsible_person_id ?? m.responsible_id, m.resp_name);
      else add(m.id, 'responsible', '-', 'ohne Zuständigkeit');
      if (m.mine) add(m.id, 'mine', 'yes');
      const pr = m.progress_pct ?? 0;
      add(m.id, 'progress', pr === 0 ? '0' : pr < 50 ? '1-49' : pr < 100 ? '50-99' : '100');
      add(m.id, 'source', m.source);
      add(m.id, 'legal_entity', m.legal_entity_id, m.le_name);
      add(m.id, 'created', age(m.created_age));
      add(m.id, 'updated', age(m.updated_age));
    }
    // Herkunft: Risiken (mit Risikoanalyse und Risikohoehe), Interviews, Controls, Normanforderungen
    for (const r of (await db.query(`SELECT rm.measure_id, v.id AS view_id, v.name AS view_name,
        (SELECT coalesce(n.risk_level, g.risk_level) FROM (SELECT 1) x
           LEFT JOIN LATERAL (SELECT a.risk_level FROM risk_assessment a JOIN risk_analysis an ON an.id = a.risk_analysis_id WHERE a.risk_id = r.id AND a.type = 'net' ORDER BY an.period_start DESC NULLS LAST LIMIT 1) n ON true
           LEFT JOIN LATERAL (SELECT a.risk_level FROM risk_assessment a JOIN risk_analysis an ON an.id = a.risk_analysis_id WHERE a.risk_id = r.id AND a.type = 'gross' ORDER BY an.period_start DESC NULLS LAST LIMIT 1) g ON true) AS level
      FROM risk_measure rm JOIN risk r ON r.id = rm.risk_id AND r.archived_at IS NULL LEFT JOIN risk_view v ON v.id = r.risk_view_id`)).rows) {
      add(r.measure_id, 'risk_view', r.view_id, r.view_name);
      add(r.measure_id, 'risk_level', r.level);
    }
    const interviews = (await db.query(`SELECT DISTINCT am.measure_id, i.id, i.ref_code, i.title, i.interview_date, i.created_at
      FROM interview_answer_measure am JOIN interview_answer a ON a.id = am.answer_id JOIN interview i ON i.id = a.interview_id`)).rows;
    for (const r of interviews) add(r.measure_id, 'interview', r.id, `${r.ref_code ?? ''} ${r.title}`.trim());
    for (const r of (await db.query(`SELECT cm.measure_id, c.id, c.ref_code, c.name, c.nature FROM control_measure cm JOIN control c ON c.id = cm.control_id AND c.archived_at IS NULL`)).rows) {
      add(r.measure_id, 'control', r.id, `${r.ref_code ?? ''} ${r.name}`.trim());
      add(r.measure_id, 'nature', r.nature);
    }
    for (const r of (await db.query(`SELECT DISTINCT cm.measure_id, q.id, q.code, f.name AS fw FROM control_measure cm
        JOIN (SELECT control_id, requirement_id FROM control_requirement UNION SELECT id, source_requirement_id FROM control WHERE source_requirement_id IS NOT NULL) x ON x.control_id = cm.control_id
        JOIN requirement q ON q.id = x.requirement_id JOIN framework_version v ON v.id = q.framework_version_id JOIN framework f ON f.id = v.framework_id`)).rows) {
      add(r.measure_id, 'requirement', r.id, `${r.fw} ${r.code}`);
    }
    // Schutzobjekte: ueber Risiken und ueber die Umsetzung der Controls
    for (const r of (await db.query(`SELECT DISTINCT x.measure_id, a.id, a.ref_code, a.name, g.code AS gcode, g.name AS gname FROM (
        SELECT rm.measure_id, ra.asset_id FROM risk_measure rm JOIN risk_asset ra ON ra.risk_id = rm.risk_id
        UNION SELECT cm.measure_id, ci.asset_id FROM control_measure cm JOIN control_implementation ci ON ci.control_id = cm.control_id) x
      JOIN asset a ON a.id = x.asset_id AND a.archived_at IS NULL JOIN asset_group g ON g.id = a.asset_group_id`)).rows) {
      add(r.measure_id, 'asset', r.id, `${r.ref_code ?? ''} ${r.name}`.trim());
      add(r.measure_id, 'asset_group', r.gcode, r.gname);
    }
    // Eigene Attribute fuer Massnahmen
    const dims = (await db.query(`SELECT * FROM attribute_dimension WHERE archived_at IS NULL AND 'measure' = ANY(applies_to) ORDER BY sort_order, name`)).rows;
    for (const d of dims) def(`custom:${d.id}`, d.name, 'custom', (d.options as string[]).map((o) => [o, o]));
    for (const r of (await db.query(`SELECT a.measure_id, a.dimension_id, a.value FROM measure_attribute a
        JOIN attribute_dimension d ON d.id = a.dimension_id AND d.archived_at IS NULL AND 'measure' = ANY(d.applies_to)`)).rows) {
      add(r.measure_id, `custom:${r.dimension_id}`, r.value);
    }
    const latest = interviews.sort((a, b) => String(b.interview_date ?? b.created_at).localeCompare(String(a.interview_date ?? a.created_at)))[0];
    return {
      measures,
      latestInterview: latest ? { id: latest.id, label: `${latest.ref_code ?? ''} ${latest.title}`.trim() } : null,
      facets: [...facets.values()].map((f) => ({ key: f.key, label: f.label, group: f.group,
        values: [...f.values.entries()].map(([value, v]) => ({ value, label: v.label, count: v.count })) })),
    };
  }));
}
