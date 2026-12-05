import type { Db } from './db.js';
import { ISO27002_2022_G0 } from './hazards.js';

/**
 * Gefaehrdungs-Vorschlaege fuer beliebige Kataloge, ohne KI (Entscheid Rico 2026-12-05), in dieser Reihenfolge:
 * 1. direkt: ISO/IEC 27002:2022 bzw. Anhang A der ISO/IEC 27001:2022 (A.x.y = 27002 x.y)
 * 2. Verknuepfung: verknuepfte Anforderung (requirement_mapping) mit 27002-Nummer oder bestaetigten Gefaehrdungen
 * 3. Referenz im Text: z.B. «ISO/IEC 27001:2022 A.5.9, A.5.32» oder «ISO 27002 8.13» in Text, Hinweisen, Zusatzfeldern
 * 4. Stichwoerter je elementarer Gefaehrdung G 0 (nur wenn 1-3 nichts liefern)
 * Alle Vorschlaege bleiben offen, bis ein Mensch sie bestaetigt.
 */

/** Stichwoerter je G 0 (Kleinbuchstaben, Teilwort), deutsch und englisch */
export const G0_KEYWORDS: Record<number, string[]> = {
  1: ['brand', 'feuer', 'fire', 'rauchmelder', 'löschanlage'],
  2: ['klima', 'temperatur', 'luftfeuchtigkeit', 'kühlung', 'climate', 'cooling', 'hvac'],
  3: ['wasser', 'überschwemmung', 'hochwasser', 'flood', 'water'],
  4: ['staub', 'korrosion', 'verschmutzung', 'dust'],
  5: ['naturkatastroph', 'erdbeben', 'unwetter', 'natural disaster', 'umweltbedrohung', 'environmental threat'],
  6: ['katastroph', 'umfeld', 'disaster'],
  7: ['grossereignis', 'pandemie', 'streik', 'pandemic'],
  8: ['strom', 'energieversorgung', 'usv', 'power supply', 'ups', 'versorgungseinrichtung', 'supporting utilit'],
  9: ['netzwerk', 'kommunikationsnetz', 'verkabelung', 'network', 'cabling', 'netzwerkdienst'],
  10: ['versorgungsnetz', 'versorgungseinrichtung', 'utilities', 'utility'],
  11: ['lieferant', 'dienstleister', 'drittpartei', 'dritte', 'auslagerung', 'outsourc', 'supplier', 'third part', 'cloud', 'lieferkette', 'supply chain', 'externe partner', 'external partner'],
  12: ['elektromagnet', 'störstrahlung', 'electromagnetic'],
  13: ['abstrahlung', 'emission', 'tempest'],
  14: ['spionage', 'ausspähen', 'vertraulich', 'confidential', 'espionage', 'informationsabfluss', 'data leakage', 'datenabfluss'],
  15: ['abhören', 'abhörsicher', 'verschlüsselung', 'kryptograph', 'encrypt', 'cryptograph', 'eavesdrop', 'übertragung', 'transfer'],
  16: ['diebstahl', 'theft', 'stolen', 'mobile geräte', 'mobile device', 'datenträger', 'media', 'laptop'],
  17: ['verlust von geräten', 'verlust', 'mobile geräte', 'mobile device', 'datenträger', 'loss of'],
  18: ['richtlinie', 'policy', 'policies', 'strategie', 'strategy', 'planung', 'planning', 'governance', 'rollen und verantwortlich', 'roles and responsibilit', 'management', 'überprüfung', 'review', 'verbesserung', 'improvement', 'prozess', 'process'],
  19: ['offenlegung', 'vertraulichkeit', 'klassifizierung', 'classification', 'kennzeichnung', 'labelling', 'disclosure', 'geheimhaltung', 'non-disclosure', 'datenschutz', 'privacy'],
  20: ['unzuverlässig', 'herkunft', 'beschaffung', 'acquisition', 'procurement', 'software-installation', 'lieferant', 'supplier', 'threat intelligence', 'bedrohungsinformation'],
  21: ['manipulation', 'integrität der software', 'konfiguration', 'configuration', 'änderung', 'change management', 'änderungsmanagement', 'firmware', 'tamper'],
  22: ['integrität', 'integrity', 'manipulation von informationen', 'datenintegrität', 'prüfsumme'],
  23: ['eindringen', 'angriff', 'attack', 'intrusion', 'unbefugt', 'unauthori', 'zugriffskontrolle', 'access control', 'firewall', 'perimeter', 'segmentierung', 'segmentation', 'netzwerksicherheit', 'network security', 'remote'],
  24: ['zerstörung', 'entsorgung', 'disposal', 'vernichtung', 'destruction'],
  25: ['ausfall', 'verfügbarkeit', 'availability', 'redundan', 'wiederherstell', 'recovery', 'kontinuität', 'continuity', 'notfall', 'resilien', 'failure'],
  26: ['fehlfunktion', 'wartung', 'maintenance', 'malfunction', 'kapazität', 'capacity', 'test'],
  27: ['ressourcen', 'kapazität', 'capacity', 'resource', 'budget', 'personal'],
  28: ['schwachstelle', 'vulnerab', 'patch', 'update', 'sicherheitslücke', 'entwicklung', 'development', 'code', 'software'],
  29: ['gesetz', 'regulator', 'rechtlich', 'legal', 'compliance', 'vertrag', 'contract', 'aufsicht', 'behörde', 'authorit', 'meldepflicht', 'datenschutz', 'privacy', 'lizenz', 'licen', 'geistiges eigentum', 'intellectual property'],
  30: ['zugriff', 'zugang', 'access', 'berechtigung', 'privileg', 'administrat', 'authentifiz', 'authentic', 'identit', 'benutzerkonto', 'user account'],
  31: ['fehlbedienung', 'bedienung', 'konfiguration', 'configuration', 'schulung', 'training', 'sensibilisierung', 'awareness', 'dokumentiert', 'betriebsverfahren', 'operating procedure'],
  32: ['berechtigung', 'privileg', 'missbrauch', 'misuse', 'funktionstrennung', 'aufgabentrennung', 'segregation', 'least privilege', 'administrat'],
  33: ['personal', 'mitarbeitende', 'mitarbeiter', 'schlüsselperson', 'stellvertretung', 'personnel', 'staff', 'human resource', 'employee'],
  34: ['anschlag', 'terror', 'physische sicherheit', 'physical security', 'gewalt'],
  35: ['erpressung', 'nötigung', 'korruption', 'bestechung', 'extortion', 'ransom', 'bribery', 'background', 'sicherheitsüberprüfung', 'screening'],
  36: ['identität', 'identity', 'passwort', 'password', 'authentifiz', 'authentic', 'anmeldung', 'login', 'credential', 'mehr-faktor', 'multi-factor', 'mfa'],
  37: ['protokollierung', 'logging', 'nachvollzieh', 'nachweis', 'beweis', 'evidence', 'signatur', 'signature', 'audit trail', 'non-repudiation'],
  38: ['personenbezogen', 'personal data', 'pii', 'datenschutz', 'privacy', 'personendaten'],
  39: ['schadsoftware', 'schadprogramm', 'malware', 'virus', 'viren', 'ransomware', 'antivirus', 'endpoint'],
  40: ['denial of service', 'dos', 'überlast', 'verfügbarkeit', 'availability', 'kapazität', 'capacity'],
  41: ['sabotage', 'insider'],
  42: ['social engineering', 'phishing', 'sensibilisierung', 'awareness', 'schulung', 'training', 'täuschung'],
  43: ['nachricht', 'message', 'e-mail', 'email', 'kommunikation', 'communication', 'replay', 'informationsübertragung'],
  44: ['räumlichkeit', 'gebäude', 'zutritt', 'physisch', 'physical', 'premises', 'building', 'perimeter', 'besucher', 'visitor', 'büro', 'office', 'rechenzentrum', 'data center'],
  45: ['backup', 'datensicherung', 'sicherungskopie', 'datenverlust', 'data loss', 'wiederherstell', 'restore', 'archiv', 'aufbewahrung', 'retention'],
  46: ['integrität', 'integrity', 'prüfsumme', 'checksum', 'validierung', 'validation'],
  47: ['seiteneffekt', 'kollateral', 'angriffe auf dritte', 'botnetz', 'botnet', 'incident', 'vorfall', 'vorfälle', 'ereignis', 'event', 'anomal', 'detektion', 'detection', 'überwachung', 'monitoring'],
};

export interface Suggestion { hazard: number; weight: number; origin: 'best_practice' | 'keyword'; basis: string }

const isoCode = (c: string) => c.replace(/^A\.?/i, '').trim();

/** Referenzen auf ISO 27001 Anhang A und ISO 27002 aus einem Text lesen */
export function isoRefs(text: string): string[] {
  const out = new Set<string>();
  for (const line of text.split(/\n|;/)) {
    if (/27001/.test(line)) for (const m of line.matchAll(/\bA\.?\s?(\d{1,2}\.\d{1,2})\b/g)) out.add(m[1]);
    const m2 = line.match(/27002(?::\d{4})?([^\n]*)/);
    if (m2) for (const m of m2[1].matchAll(/\b(\d{1,2}\.\d{1,2})\b/g)) if (ISO27002_2022_G0[m[1]]) out.add(m[1]);
  }
  return [...out].filter((c) => ISO27002_2022_G0[c]);
}

/** Stichwort-Treffer: hoechstens drei Gefaehrdungen mit den meisten Treffern */
export function keywordHazards(text: string, max = 3): { hazard: number; words: string[] }[] {
  const t = ` ${text.toLowerCase().replace(/\s+/g, ' ')} `;
  const hits: { hazard: number; words: string[] }[] = [];
  for (const [g, words] of Object.entries(G0_KEYWORDS)) {
    // Wortanfang muss passen (sonst trifft «wartung» auch «Erwartung»); kurze Woerter nur als ganzes Wort
    const found = words.filter((w) => new RegExp(`[^a-zäöüß]${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${w.length <= 4 ? '[^a-zäöüß]' : ''}`).test(t));
    if (found.length) hits.push({ hazard: Number(g), words: found });
  }
  return hits.sort((a, b) => b.words.length - a.words.length || a.hazard - b.hazard).slice(0, max);
}

function addTable(out: Map<number, Suggestion>, code: string, basis: string) {
  for (const [i, g] of (ISO27002_2022_G0[code] ?? []).entries()) {
    const w = i === 0 ? 3 : i === 1 ? 2 : 1;
    const cur = out.get(g);
    if (!cur || cur.weight < w) out.set(g, { hazard: g, weight: w, origin: 'best_practice', basis: cur && cur.basis !== basis ? `${cur.basis}; ${basis}` : basis });
  }
}

/** Vorschlaege je Anforderung eines Katalogs */
export async function suggestHazards(db: Db, fw: string): Promise<Map<string, Suggestion[]>> {
  const f = (await db.query(`SELECT f.name, f.code FROM framework_version v JOIN framework f ON f.id = v.framework_id WHERE v.id = $1`, [fw])).rows[0];
  const name = `${f?.code ?? ''} ${f?.name ?? ''}`;
  const is27002 = /27002/.test(name), is27001 = /27001/.test(name);
  const reqs = (await db.query(`SELECT q.id, q.code, q.custom_fields, t.title, t.text, t.summary, t.description, t.purpose, t.guidance, t.other_information
      FROM requirement q LEFT JOIN LATERAL (SELECT * FROM requirement_text t WHERE t.requirement_id = q.id ORDER BY (t.language = 'de') DESC LIMIT 1) t ON true
     WHERE q.framework_version_id = $1 AND q.level = 'control'`, [fw])).rows;
  // verknuepfte Anforderungen in beide Richtungen, mit Katalogname und bestaetigten Gefaehrdungen
  const links = (await db.query(`SELECT x.req_id, o.code, (ff.code || ' ' || ff.name) AS fw_name,
        coalesce((SELECT array_agg(substring(h.code from 'G 0\\.(\\d+)')::int) FROM control_hazard ch JOIN hazard h ON h.id = ch.hazard_id
          WHERE ch.requirement_id = o.id AND ch.confirmed_at IS NOT NULL AND h.code LIKE 'G 0.%'), '{}') AS confirmed
      FROM (SELECT source_requirement_id AS req_id, target_requirement_id AS other FROM requirement_mapping
            UNION SELECT target_requirement_id, source_requirement_id FROM requirement_mapping) x
      JOIN requirement q ON q.id = x.req_id AND q.framework_version_id = $1
      JOIN requirement o ON o.id = x.other JOIN framework_version fv ON fv.id = o.framework_version_id JOIN framework ff ON ff.id = fv.framework_id`, [fw])).rows;
  const byReq = new Map<string, any[]>();
  for (const l of links) byReq.set(l.req_id, [...(byReq.get(l.req_id) ?? []), l]);

  const result = new Map<string, Suggestion[]>();
  for (const r of reqs) {
    const out = new Map<number, Suggestion>();
    // 1) direkt
    if (is27002 && ISO27002_2022_G0[r.code]) addTable(out, r.code, 'Best Practice ISO 27002');
    else if (is27001 && /^A\./i.test(r.code) && ISO27002_2022_G0[isoCode(r.code)]) addTable(out, isoCode(r.code), `Best Practice ISO 27002 ${isoCode(r.code)}`);
    // 2) Verknuepfung
    for (const l of byReq.get(r.id) ?? []) {
      const c = isoCode(l.code);
      if ((/27002/.test(l.fw_name) || (/27001/.test(l.fw_name) && /^A\./i.test(l.code))) && ISO27002_2022_G0[c]) addTable(out, c, `über Verknüpfung mit ISO 27002 ${c}`);
      for (const g of l.confirmed ?? []) if (!out.has(g)) out.set(g, { hazard: g, weight: 2, origin: 'best_practice', basis: `über Verknüpfung mit ${l.code} (bestätigt)` });
    }
    // 3) Referenzen im Text
    const text = [r.text, r.summary, r.description, r.purpose, r.guidance, r.other_information, ...Object.values(r.custom_fields ?? {}).map(String)].filter(Boolean).join('\n');
    if (!out.size) for (const c of isoRefs(text)) addTable(out, c, `Referenz ISO 27001 A.${c} / ISO 27002 ${c}`);
    // 4) Stichwoerter
    if (!out.size) for (const k of keywordHazards(`${r.title ?? ''}\n${text}`)) out.set(k.hazard, { hazard: k.hazard, weight: 1, origin: 'keyword', basis: `Stichwort: ${k.words.slice(0, 3).join(', ')}` });
    if (out.size) result.set(r.id, [...out.values()].sort((a, b) => b.weight - a.weight).slice(0, 6));
  }
  return result;
}
