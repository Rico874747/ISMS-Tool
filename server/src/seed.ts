import { withAdmin, withTenant, nextRef, type Db } from './db.js';
import { hashPassword } from './auth.js';
import { config } from './config.js';
import { copyTenantContent } from './tenant-copy.js';
import { ensureDefaultHazardCatalog } from './hazards.js';
import { createSizedModel, DEFAULT_LEVELS, ensureDefaultRiskView } from './risk-models.js';

type Row = Record<string, any>;
const one = async (db: Db, sql: string, params: unknown[]): Promise<Row> => (await db.query(sql, params)).rows[0];

export const LEVEL_COLORS: Record<string, string> = { tief: '#2f9e44', mittel: '#f59f00', hoch: '#f76707', 'sehr hoch': '#e03131' };

/** Standard-Stammdaten fuer einen neuen Mandanten (Datenmodell v1.0). Alles ist danach im Tool anpassbar. */
/** Erste Gesellschaft: Holding einer Gruppe oder einzige Gesellschaft einer Einzelfirma (ohne Gruppenfelder). */
export async function insertMainEntity(db: Db, T: string, e: MainEntity) {
  const single = e.single ?? false;
  const le = await one(db, `INSERT INTO legal_entity (tenant_id, name, country, is_group_holding, group_importance, employee_class) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [T, e.name, e.country || 'CH', !single, single ? null : 3, e.employee_class ?? null]);
  await db.query(`INSERT INTO company_profile (tenant_id, legal_entity_id, industry) VALUES ($1,$2,$3)`, [T, le.id, e.industry ?? null]);
  return le.id as string;
}
export interface MainEntity { name: string; country?: string | null; industry?: string | null; employee_class?: number | null; single?: boolean }

export async function seedTenantDefaults(db: Db, tenantId: string, main: string | MainEntity) {
  const T = tenantId;
  const le = { id: await insertMainEntity(db, T, typeof main === 'string' ? { name: main } : main) };

  const scale = async (name: string, type: string, levels: [number, string, string, string][]) => {
    const s = await one(db, `INSERT INTO scale (tenant_id, name, type) VALUES ($1,$2,$3) RETURNING id`, [T, name, type]);
    for (const [value, label, description, color] of levels) {
      await db.query(`INSERT INTO scale_level (tenant_id, scale_id, value, label, description, color) VALUES ($1,$2,$3,$4,$5,$6)`, [T, s.id, value, label, description, color]);
    }
    return s.id as string;
  };
  const lScale = await scale('Eintrittswahrscheinlichkeit', 'likelihood', [
    [1, 'selten', 'seltener als alle 10 Jahre', '#2f9e44'], [2, 'möglich', 'alle 3 bis 10 Jahre', '#f59f00'],
    [3, 'wahrscheinlich', 'alle 1 bis 3 Jahre', '#f76707'], [4, 'häufig', 'mehrmals pro Jahr', '#e03131']]);
  const iScale = await scale('Auswirkung', 'impact', [
    [1, 'gering', 'kaum spürbar, intern behebbar', '#2f9e44'], [2, 'mittel', 'spürbar, begrenzte Wirkung nach aussen', '#f59f00'],
    [3, 'hoch', 'erheblich, Kunden oder Behörden betroffen', '#f76707'], [4, 'sehr hoch', 'existenzbedrohend oder schwere Personenschäden', '#e03131']]);
  const cScale = await scale('Schutzbedarf', 'classification', [
    [1, 'tief', 'keine besonderen Anforderungen', '#2f9e44'], [2, 'mittel', 'normale Anforderungen', '#f59f00'],
    [3, 'hoch', 'erhöhte Anforderungen', '#f76707'], [4, 'sehr hoch', 'höchste Anforderungen', '#e03131']]);
  await scale('Erfüllungsgrad', 'fulfillment', [
    [0, 'nicht erfüllt', '0 %', '#e03131'], [1, 'ansatzweise', '25 %', '#f76707'], [2, 'teilweise', '50 %', '#f59f00'],
    [3, 'weitgehend', '75 %', '#74b816'], [4, 'vollständig', '100 %', '#2f9e44']]);

  // Risikomatrix: Stufe je Zelle "W,A"
  const matrix: Record<string, string> = {};
  for (let l = 1; l <= 4; l++) for (let i = 1; i <= 4; i++) {
    const s = l * i;
    matrix[`${l},${i}`] = s >= 12 ? 'sehr hoch' : s >= 8 ? 'hoch' : s >= 4 ? 'mittel' : 'tief';
  }
  const rm = await one(db, `INSERT INTO risk_model (tenant_id, name, version, likelihood_scale_id, impact_scale_id, matrix, appetite_score, acceptance_authority, status, valid_from, level_defs, description)
    VALUES ($1,'Standard-Risikomodell',1,$2,$3,$4,6,$5,'active',current_date,$6,'Matrix 4×4, Stufen tief bis sehr hoch') RETURNING id`,
    [T, lScale, iScale, JSON.stringify(matrix), JSON.stringify({ tief: 'Risk Owner', mittel: 'Risk Owner', hoch: 'CISO', 'sehr hoch': 'Geschäftsleitung' }), JSON.stringify(DEFAULT_LEVELS)]);
  const impacts: [string, string][] = [['operational', 'Operativ'], ['legal', 'Rechtlich / Compliance'], ['financial', 'Finanziell'],
    ['reputation', 'Reputation'], ['privacy', 'Datenschutz / Privacy'], ['safety', 'Personenschäden']];
  for (const [i, [code, name]] of impacts.entries()) {
    await db.query(`INSERT INTO impact_category (tenant_id, risk_model_id, code, name, sort_order) VALUES ($1,$2,$3,$4,$5)`, [T, rm.id, code, name, i]);
  }

  const scheme = await one(db, `INSERT INTO classification_scheme (tenant_id, name) VALUES ($1,'Schutzbedarf') RETURNING id`, [T]);
  const dims: [string, string][] = [['C', 'Vertraulichkeit'], ['I', 'Integrität'], ['A', 'Verfügbarkeit'], ['AU', 'Authentizität'], ['N', 'Nachvollziehbarkeit'], ['DS', 'Datenschutz']];
  for (const [i, [code, name]] of dims.entries()) {
    await db.query(`INSERT INTO classification_dimension (tenant_id, scheme_id, code, name, scale_id, sort_order) VALUES ($1,$2,$3,$4,$5,$6)`, [T, scheme.id, code, name, cScale, i]);
  }

  const roles: [string, string][] = [['CISO', 'CISO'], ['ISO', 'Informationssicherheitsbeauftragte/r'], ['RO', 'Risk Owner'], ['CO', 'Control Owner'],
    ['DSB', 'Datenschutzberater/in'], ['BCM', 'BCM-Verantwortliche/r'], ['GL', 'Geschäftsleitung'], ['AUD', 'Auditor/in']];
  for (const [code, name] of roles) await db.query(`INSERT INTO org_role (tenant_id, code, name) VALUES ($1,$2,$3)`, [T, code, name]);

  // Fuenf Schutzobjekt-Gruppen (feste Codes), Klassen, Zusatzfelder
  const groups: [string, string, [string, string, string, string[]?][], string[]][] = [
    ['process', 'Prozesse', [['process_owner_unit', 'Verantwortliche Einheit', 'text']], ['Kernprozess', 'Führungsprozess', 'Unterstützungsprozess']],
    ['information', 'Informationen', [['data_categories', 'Datenkategorien', 'text'], ['personal_data', 'Personendaten', 'boolean'], ['retention', 'Aufbewahrung', 'text']], ['Kundendaten', 'Personaldaten', 'Finanzdaten', 'Geschäftsgeheimnisse']],
    ['application', 'Applikationen', [['vendor', 'Hersteller', 'text'], ['version', 'Version', 'text'], ['hosting', 'Betrieb', 'select', ['On-Premises', 'SaaS', 'IaaS/PaaS', 'Hybrid']]], ['Fachapplikation', 'Bürokommunikation', 'Webanwendung']],
    ['system', 'Systeme / Services / Plattformen', [['hostname', 'Hostname', 'text'], ['os', 'Betriebssystem', 'text'], ['environment', 'Umgebung', 'select', ['Produktion', 'Test', 'Entwicklung']]], ['Server', 'Cloud-Service', 'Netzwerkkomponente', 'Client', 'OT-Komponente']],
    ['infrastructure', 'Infrastrukturen', [['address', 'Adresse', 'text'], ['tier', 'Tier / Klasse', 'text']], ['Gebäude', 'Raum', 'Rechenzentrum']],
  ];
  const gid: Record<string, string> = {};
  for (const [i, [code, name, fields, classes]] of groups.entries()) {
    const g = await one(db, `INSERT INTO asset_group (tenant_id, code, name, sort_order) VALUES ($1,$2,$3,$4) RETURNING id`, [T, code, name, i + 1]);
    gid[code] = g.id;
    for (const [j, [key, label, type, options]] of fields.entries()) {
      await db.query(`INSERT INTO asset_field_definition (tenant_id, asset_group_id, key, label, data_type, options, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [T, g.id, key, label, type, options ? JSON.stringify(options) : null, j]);
    }
    for (const c of classes) await db.query(`INSERT INTO asset_class (tenant_id, asset_group_id, name) VALUES ($1,$2,$3)`, [T, g.id, c]);
  }

  // Beziehungstypen: vom fachlichen zum tragenden Objekt; Schutzbedarf fliesst Quelle -> Ziel, Controls Ziel -> Quelle
  const rel: [string, string, string, string, boolean][] = [
    ['process', 'information', 'nutzt Information', 'wird genutzt von', true],
    ['process', 'application', 'wird unterstützt durch', 'unterstützt', true],
    ['information', 'application', 'wird verarbeitet in', 'verarbeitet', true],
    ['application', 'system', 'läuft auf', 'betreibt', true],
    ['system', 'system', 'hängt ab von', 'wird benötigt von', true],
    ['system', 'infrastructure', 'befindet sich in', 'beherbergt', true],
    ['application', 'application', 'tauscht Daten aus mit', 'tauscht Daten aus mit', false],
  ];
  for (const [s, t, name, rev, prop] of rel) {
    await db.query(`INSERT INTO asset_relation_type (tenant_id, source_group_id, target_group_id, name, reverse_name, propagates_protection_need, propagates_controls) VALUES ($1,$2,$3,$4,$5,$6,$6)`,
      [T, gid[s], gid[t], name, rev, prop]);
  }

  // Elementare Gefaehrdungen BSI G 0 als schreibgeschuetzter Standardkatalog
  await ensureDefaultHazardCatalog(db, T);

  const scenarios: [string, string][] = [
    ['Ransomware-Angriff über Phishing', 'Angreifer verschaffen sich über eine Phishing-Mail Zugang, verschlüsseln Systeme und drohen mit der Veröffentlichung von Daten.'],
    ['Ausfall eines kritischen Cloud- oder IT-Dienstleisters', 'Ein Dienstleister fällt längere Zeit aus, Geschäftsprozesse stehen still.'],
    ['Datenabfluss durch Innentäter', 'Eine berechtigte Person entwendet vertrauliche Informationen.'],
    ['Kompromittierung über die Lieferkette', 'Ein Lieferant oder eine Software-Aktualisierung bringt Schadcode in die eigene Umgebung.'],
    ['Ausnutzung einer ungepatchten Schwachstelle', 'Eine öffentlich bekannte Schwachstelle in einem exponierten System wird aktiv ausgenutzt.'],
    ['Übernahme privilegierter Konten', 'Zugangsdaten von Administratoren werden gestohlen und missbraucht.'],
    ['Ausfall des Rechenzentrums', 'Brand, Wasser oder Stromausfall legen das Rechenzentrum lahm.'],
    ['Fehlkonfiguration in der Cloud', 'Daten werden durch eine fehlerhafte Freigabe öffentlich zugänglich.'],
    ['Störung der Betriebstechnik (OT)', 'Ein Angriff oder Fehler beeinträchtigt die Steuerung von Produktions- oder Versorgungsanlagen.'],
    ['Unbeabsichtigte Offenlegung von Personendaten', 'Personendaten werden fehlgeleitet oder unberechtigt zugänglich gemacht.'],
  ];
  for (const [name, desc] of scenarios) await db.query(`INSERT INTO scenario_template (tenant_id, name, description) VALUES ($1,$2,$3)`, [T, name, desc]);
  return le.id as string;
}

/** Beispieldaten, damit der Prototyp sofort etwas zeigt. */
async function seedDemo(db: Db, T: string, holdingId: string, adminUserId: string) {
  const netz = await one(db, `INSERT INTO legal_entity (tenant_id, name, parent_id, group_importance, country) VALUES ($1,'Muster Netz AG',$2,3,'CH') RETURNING id`, [T, holdingId]);
  const it = await one(db, `INSERT INTO legal_entity (tenant_id, name, parent_id, group_importance, country) VALUES ($1,'Muster Informatik AG',$2,2,'CH') RETURNING id`, [T, holdingId]);
  await db.query(`UPDATE company_profile SET industry='Energieversorgung (Netz, Vertrieb)', size='ca. 450 Mitarbeitende, 3 Gesellschaften',
    regulatory_context='DSG, StromVG/StromVV, IKT-Minimalstandard, ISO/IEC 27001', technology_landscape='Microsoft 365, SAP IS-U, OT-Leitsystem, eigenes Rechenzentrum' WHERE legal_entity_id=$1`, [holdingId]);
  for (const [id, ind] of [[netz.id, 'Netzbetrieb Strom (OT)'], [it.id, 'Interner IT-Dienstleister']]) {
    await db.query(`INSERT INTO company_profile (tenant_id, legal_entity_id, industry) VALUES ($1,$2,$3)`, [T, id, ind]);
  }
  const user = async (name: string, email: string) => {
    const id = (await one(db, `INSERT INTO app_user (tenant_id, email, display_name) VALUES ($1,$2,$3) RETURNING id`, [T, email, name])).id as string;
    await db.query(`INSERT INTO person (tenant_id, name, email, user_id) VALUES ($1,$2,$3,$4)`, [T, name, email, id]);
    return id;
  };
  const ciso = adminUserId;
  const cio = await user('Marco Brunner', 'marco.brunner@muster.example');
  const ops = await user('Sandra Meier', 'sandra.meier@muster.example');
  const role = async (code: string) => (await one(db, `SELECT id FROM org_role WHERE code = $1`, [code])).id;
  await db.query(`INSERT INTO org_role_assignment (tenant_id, org_role_id, user_id) VALUES ($1,$2,$3)`, [T, await role('CISO'), ciso]);
  await db.query(`INSERT INTO org_role_assignment (tenant_id, org_role_id, user_id, legal_entity_id) VALUES ($1,$2,$3,$4)`, [T, await role('RO'), cio, it.id]);
  await db.query(`INSERT INTO org_role_assignment (tenant_id, org_role_id, user_id, legal_entity_id) VALUES ($1,$2,$3,$4)`, [T, await role('RO'), ops, netz.id]);

  const grp = async (code: string) => (await one(db, `SELECT id FROM asset_group WHERE code = $1`, [code])).id;
  const cls = async (name: string) => (await one(db, `SELECT id FROM asset_class WHERE name = $1`, [name])).id;
  const PREFIX: Record<string, string> = { process: 'PRZ', information: 'INF', application: 'APP', system: 'SYS', infrastructure: 'INFRA' };
  const asset = async (g: string, c: string, name: string, le: string, owner: string, desc: string, custom: Row = {}) =>
    (await one(db, `INSERT INTO asset (tenant_id, legal_entity_id, ref_code, asset_group_id, asset_class_id, name, description, owner_id, custom_fields) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [T, le, await nextRef(db, T, PREFIX[g]), await grp(g), await cls(c), name, desc, owner, JSON.stringify(custom)])).id as string;
  const pAbr = await asset('process', 'Kernprozess', 'Energieabrechnung', netz.id, ops, 'Abrechnung von Netznutzung und Energie an Endkunden', {});
  const iKd = await asset('information', 'Kundendaten', 'Kundenstammdaten und Verbrauchsdaten', netz.id, ops, 'Adressen, Zählerstände, Lastgänge', { personal_data: true });
  const aErp = await asset('application', 'Fachapplikation', 'Abrechnungssystem (ERP)', it.id, cio, 'Zentrales ERP mit Abrechnungsmodul', { vendor: 'SAP', hosting: 'On-Premises' });
  const sDb = await asset('system', 'Server', 'Datenbank-Cluster Produktion', it.id, cio, 'Datenbank-Cluster für das ERP', { environment: 'Produktion' });
  const rz = await asset('infrastructure', 'Rechenzentrum', 'Rechenzentrum Nord', it.id, cio, 'Primärer Standort');

  const lvl = async (dimCode: string, v: number) => (await one(db, `SELECT sl.id FROM classification_dimension d JOIN scale_level sl ON sl.scale_id = d.scale_id AND sl.value = $2 WHERE d.code = $1`, [dimCode, v])).id;
  const dim = async (code: string) => (await one(db, `SELECT id FROM classification_dimension WHERE code = $1`, [code])).id;
  const classify = async (a: string, code: string, v: number) =>
    db.query(`INSERT INTO asset_classification (tenant_id, asset_id, dimension_id, own_level_id) VALUES ($1,$2,$3,$4)`, [T, a, await dim(code), await lvl(code, v)]);
  await classify(pAbr, 'A', 3);
  await classify(iKd, 'C', 3); await classify(iKd, 'DS', 4); await classify(iKd, 'I', 3);
  await classify(aErp, 'A', 2);

  const relate = async (s: string, t: string, name: string) => db.query(
    `INSERT INTO asset_relation (tenant_id, source_asset_id, target_asset_id, relation_type_id) VALUES ($1,$2,$3,(SELECT id FROM asset_relation_type WHERE name = $4))`, [T, s, t, name]);
  await relate(pAbr, iKd, 'nutzt Information');
  await relate(pAbr, aErp, 'wird unterstützt durch');
  await relate(iKd, aErp, 'wird verarbeitet in');
  await relate(aErp, sDb, 'läuft auf');
  await relate(sDb, rz, 'befindet sich in');

  const control = async (name: string, desc: string, type: string, nature: string, status: string, crit: string) => {
    const c = await one(db, `INSERT INTO control (tenant_id, ref_code, name, description, control_type, nature, owner_id, implementation_status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [T, await nextRef(db, T, 'CTL'), name, desc, type, nature, cio, status]);
    await db.query(`INSERT INTO acceptance_criterion (tenant_id, control_id, text, verification_method) VALUES ($1,$2,$3,'technical_test')`, [T, c.id, crit]);
    return c.id as string;
  };
  const cMfa = await control('Mehrfaktor-Authentisierung', 'MFA für alle Fernzugriffe und privilegierten Konten', 'preventive', 'technical', 'partial', 'MFA aktiv für 100 % der Admin-Konten und Fernzugriffe');
  const cBak = await control('Offline-Datensicherung', 'Tägliche, unveränderliche Sicherung mit Wiederherstellungstest', 'corrective', 'technical', 'implemented', 'Wiederherstellungstest mindestens jährlich erfolgreich');
  const cAw = await control('Phishing-Awareness', 'Schulung und simulierte Phishing-Kampagnen', 'preventive', 'people', 'implemented', 'Klickrate unter 5 %, Melderate über 50 %');
  await db.query(`INSERT INTO control_implementation (tenant_id, control_id, asset_id, status, fulfillment_pct) VALUES ($1,$2,$3,'partial',60),($1,$4,$3,'implemented',90),($1,$2,$5,'partial',50),($1,$6,$7,'implemented',100)`,
    [T, cMfa, aErp, cBak, sDb, cAw, pAbr]);

  const rmodel = await one(db, `SELECT id FROM risk_model WHERE status = 'active' LIMIT 1`, []);
  const a24 = await one(db, `INSERT INTO risk_analysis (tenant_id, legal_entity_id, name, period_start, period_end, risk_model_id, status, frozen, approved_by, approved_at)
    VALUES ($1,$2,'Bewertung 2024','2024-01-01','2024-12-31',$3,'approved',true,$4,'2024-12-15') RETURNING id`, [T, netz.id, rmodel.id, ciso]);
  const a26 = await one(db, `INSERT INTO risk_analysis (tenant_id, legal_entity_id, name, period_start, period_end, risk_model_id, status)
    VALUES ($1,$2,'Bewertung 2026','2026-01-01','2026-12-31',$3,'in_progress') RETURNING id`, [T, netz.id, rmodel.id]);

  const tpl = await one(db, `SELECT id FROM scenario_template WHERE name LIKE 'Ransomware%'`, []);
  const risk = await one(db, `INSERT INTO risk (tenant_id, legal_entity_id, ref_code, title, scenario_template_id, scenario_text, risk_owner_id, status, treatment_option) VALUES ($1,$2,$3,$4,$5,$6,$7,'assessed','mitigate') RETURNING id`,
    [T, netz.id, await nextRef(db, T, 'RSK'), 'Ransomware legt Energieabrechnung lahm', tpl.id,
      'Über eine Phishing-Mail an Mitarbeitende der Muster Netz AG gelangt Schadsoftware ins Netz. Die Angreifer verschlüsseln das Abrechnungssystem und die Datenbank und drohen, Kunden- und Verbrauchsdaten zu veröffentlichen. Die Abrechnung an rund 60 000 Endkunden fällt mehrere Wochen aus.', ops]);
  for (const a of [pAbr, iKd, aErp, sDb]) await db.query(`INSERT INTO risk_asset (tenant_id, risk_id, asset_id) VALUES ($1,$2,$3)`, [T, risk.id, a]);
  for (const code of ['G 0.39', 'G 0.42', 'G 0.28']) {
    await db.query(`INSERT INTO risk_hazard (tenant_id, risk_id, hazard_id, relevance) VALUES ($1,$2,(SELECT id FROM hazard WHERE code = $3),'high')`, [T, risk.id, code]);
  }
  await db.query(`INSERT INTO risk_control (tenant_id, risk_id, control_id, effect, expected_reduction) VALUES ($1,$2,$3,'likelihood',1),($1,$2,$4,'impact',1),($1,$2,$5,'likelihood',1)`, [T, risk.id, cMfa, cBak, cAw]);

  const L = async (v: number, mid = rmodel.id) => (await one(db, `SELECT sl.id FROM risk_model m JOIN scale_level sl ON sl.scale_id = m.likelihood_scale_id AND sl.value = $1 WHERE m.id = $2`, [v, mid])).id;
  const I = async (v: number, mid = rmodel.id) => (await one(db, `SELECT sl.id FROM risk_model m JOIN scale_level sl ON sl.scale_id = m.impact_scale_id AND sl.value = $1 WHERE m.id = $2`, [v, mid])).id;
  const assess = async (analysis: string, type: string, l: number, i: number, level: string, why: string, at: string) =>
    (await one(db, `INSERT INTO risk_assessment (tenant_id, risk_id, risk_analysis_id, type, likelihood_level_id, impact_level_id, score, risk_level, rationale, assessed_by, assessed_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [T, risk.id, analysis, type, await L(l), await I(i), l * i, level, why, ciso, at])).id as string;
  await assess(a24.id, 'gross', 3, 4, 'sehr hoch', 'Bewertung 2024', '2024-11-20');
  await assess(a24.id, 'net', 3, 3, 'hoch', 'Bewertung 2024', '2024-11-20');
  const g26 = await assess(a26.id, 'gross', 4, 4, 'sehr hoch', 'Bedrohungslage verschärft (Angriffe auf Energieversorger)', new Date().toISOString());
  const imp = async (code: string, v: number, d: string) => db.query(
    `INSERT INTO risk_impact (tenant_id, risk_assessment_id, impact_category_id, level_id, description) VALUES ($1,$2,(SELECT id FROM impact_category WHERE code = $3),$4,$5)`, [T, g26, code, await I(v), d]);
  await imp('operational', 4, 'Abrechnung über Wochen nicht möglich');
  await imp('privacy', 3, 'Veröffentlichung von Verbrauchsdaten');
  await imp('reputation', 3, 'Medienberichte, Vertrauensverlust bei Kunden');
  await imp('legal', 3, 'Meldepflicht an EDÖB und BACS');

  const m = await one(db, `INSERT INTO measure (tenant_id, legal_entity_id, ref_code, title, description, type, responsible_id, due_date, priority, status, progress_pct)
    VALUES ($1,$2,$3,'MFA für alle Admin-Konten ausrollen','Restliche 40 % der privilegierten Konten auf MFA umstellen','improvement',$4, current_date + 60, 1,'in_progress',40) RETURNING id`,
    [T, netz.id, await nextRef(db, T, 'MSN'), cio]);
  await db.query(`INSERT INTO risk_measure (tenant_id, risk_id, measure_id) VALUES ($1,$2,$3)`, [T, risk.id, m.id]);
  await db.query(`INSERT INTO control_measure (tenant_id, control_id, measure_id) VALUES ($1,$2,$3)`, [T, cMfa, m.id]);

  // BCM-Werte: Prozess gibt Soll vor, Applikation/System liefern Ist (ERP mit Luecke bei RTO und RPO)
  await db.query('SELECT isms.seed_bcm_defaults($1)', [T]);
  const bl = async (label: string) => (await one(db, `SELECT id FROM bcm_level WHERE tenant_id = $1 AND label = $2`, [T, label])).id;
  const bcm = async (asset: string, p: string, label: string) => db.query(`INSERT INTO asset_bcm (tenant_id, asset_id, parameter, level_id) VALUES ($1,$2,$3,$4)`, [T, asset, p, await bl(label)]);
  await bcm(pAbr, 'mtpd', '1 Woche'); await bcm(pAbr, 'mbco', '50 % (eingeschränkt)'); await bcm(pAbr, 'rto', '72 Stunden'); await bcm(pAbr, 'rpo', '24 Stunden');
  await bcm(iKd, 'rpo', '8 Stunden');
  await bcm(aErp, 'rto', '1 Woche'); await bcm(aErp, 'rpo', '24 Stunden');
  await bcm(sDb, 'rto', '24 Stunden'); await bcm(sDb, 'rpo', '4 Stunden');

  // Beispiel-BIA fuer den Prozess Energieabrechnung (Entwurf, Schritte 1 bis 5 erfasst)
  const rm = (await one(db, `SELECT risk_model_id FROM risk_view WHERE tenant_id = $1 AND is_default`, [T])).risk_model_id;
  const pOps = (await one(db, `SELECT id FROM person WHERE tenant_id = $1 AND user_id = $2`, [T, ops])).id;
  const pCiso = (await one(db, `SELECT id FROM person WHERE tenant_id = $1 AND user_id = $2`, [T, ciso])).id;
  const bia = await one(db, `INSERT INTO bia (tenant_id, ref_code, legal_entity_id, asset_id, title, owner_person_id, bcm_person_id, purpose, objectives, outputs, customers, peak_times,
      risk_model_id, tolerance_level, impact_note, mtpd_level_id, rto_level_id, rpo_level_id, mbco_level_id, current_step, created_by)
    VALUES ($1,$2,$3,$4,'BIA Energieabrechnung',$5,$6,$7,$8,$9,$10,$11,$12,3,$13,$14,$15,$16,$17,'parameter',$18) RETURNING id`,
    [T, await nextRef(db, T, 'BIA'), netz.id, pAbr, pOps, pCiso,
      'Verbrauch messen, abrechnen und Rechnungen an rund 60 000 Endkunden versenden.',
      'Monatliche Rechnungsstellung termingerecht; korrekte Abrechnung nach StromVV; Liquidität sichern.',
      'Rechnungen, Zwischenabrechnungen, Mahnungen, Auskünfte an Kunden', 'Endkunden, Finanzabteilung, Regulator (ElCom)',
      'Monatsende und Jahresabschluss (Dezember/Januar)', rm,
      'Ab 3 Tagen Rückstau, der in einer Woche nicht mehr aufgeholt werden kann; Liquiditätsengpass nach 2 Wochen.',
      await bl('1 Woche'), await bl('72 Stunden'), await bl('24 Stunden'), await bl('50 % (eingeschränkt)'), ciso]);
  for (const [kind, asset, name, nq, mq, key, sub, need] of [
    ['staff', null, 'Team Abrechnung', 6, 2, false, 'Mitarbeitende Kundendienst (geschult)', '72 Stunden'],
    ['staff', null, 'Fachverantwortliche SAP IS-U', 1, 1, true, 'externer SAP-Partner', '24 Stunden'],
    ['application', aErp, 'Abrechnungssystem (ERP)', null, null, false, null, '72 Stunden'],
    ['information', iKd, 'Kundenstammdaten und Verbrauchsdaten', null, null, false, null, '24 Stunden'],
    ['supplier', null, 'Druck- und Versanddienstleister', null, null, false, 'Ersatzanbieter im Rahmenvertrag', '1 Woche'],
  ] as const) {
    await db.query(`INSERT INTO bia_resource (tenant_id, bia_id, kind, asset_id, name, normal_qty, min_qty, key_person, substitute, needed_level_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [T, bia.id, kind, asset, name, nq, mq, key, sub, await bl(need)]);
  }
  const cats = (await db.query(`SELECT id, code FROM impact_category WHERE risk_model_id = $1`, [rm])).rows;
  const curve: Record<string, number[]> = { operational: [1, 1, 1, 2, 2, 3, 4, 4], legal: [1, 1, 1, 1, 2, 2, 3, 4], financial: [1, 1, 1, 1, 2, 2, 3, 4], reputation: [1, 1, 1, 1, 2, 3, 3, 4], privacy: [1, 1, 1, 1, 1, 1, 1, 1], safety: [1, 1, 1, 1, 1, 1, 1, 1] };
  const tl = (await db.query(`SELECT id FROM bcm_level WHERE tenant_id = $1 AND kind = 'time' ORDER BY value`, [T])).rows;
  for (const c of cats) for (const [n, t] of tl.entries()) {
    const v = curve[c.code]?.[n];
    if (v) await db.query(`INSERT INTO bia_impact (tenant_id, bia_id, impact_category_id, time_level_id, level_value) VALUES ($1,$2,$3,$4,$5)`, [T, bia.id, c.id, t.id, v]);
  }
  await db.query(`INSERT INTO bia_strategy (tenant_id, bia_id, kind, description, prerequisites, ready) VALUES
    ($1,$2,'workaround','Akontorechnungen auf Basis Vorjahresverbrauch statt Ist-Abrechnung','Export der Vorjahreswerte monatlich offline ablegen',false),
    ($1,$2,'restore','ERP aus Backup in Ausweich-Rechenzentrum wiederherstellen','Restore-Test mindestens jährlich',true)`, [T, bia.id]);
  for (const [phase, desc, who, timing] of [
    ['immediate', 'Ausfall an Notfallorganisation melden und Lage beurteilen', pOps, 'innert 1 Stunde'],
    ['emergency', 'Akontorechnungen aus Offline-Export erstellen und versenden', pOps, 'ab Tag 3'],
    ['recovery', 'ERP wiederherstellen und Verbrauchsdaten nachladen', pCiso, 'innert 72 Stunden'],
    ['normalization', 'Ist-Abrechnung nachholen und Differenzen ausgleichen', pOps, 'innert 2 Wochen'],
  ] as const) {
    await db.query(`INSERT INTO bia_procedure_step (tenant_id, bia_id, phase, description, responsible_person_id, timing) VALUES ($1,$2,$3,$4,$5,$6)`, [T, bia.id, phase, desc, who, timing]);
  }

  // Zweite, fachspezifische Risikoanalyse mit eigenem Modell 5x5 (Projekt)
  const m55 = await createSizedModel(db, T, { name: 'Projektrisiken 5×5', size: '5x5', status: 'active', description: 'Feineres Modell für Projekte und Produkte' });
  const pv = await one(db, `INSERT INTO risk_view (tenant_id, name, kind, description, legal_entity_id, risk_model_id, owner_id) VALUES ($1,'Projekt Smart-Meter-Rollout','project',$2,$3,$4,$5) RETURNING id`,
    [T, 'Risiken des Rollouts von 60 000 Smart Metern bis 2027', netz.id, m55, ciso]);
  const pa = await one(db, `INSERT INTO risk_analysis (tenant_id, legal_entity_id, risk_view_id, name, period_start, period_end, risk_model_id, status)
    VALUES ($1,$2,$3,'Bewertung 2026','2026-01-01','2026-12-31',$4,'in_progress') RETURNING id`, [T, netz.id, pv.id, m55]);
  const pr = await one(db, `INSERT INTO risk (tenant_id, legal_entity_id, risk_view_id, ref_code, title, scenario_text, risk_owner_id, status, treatment_option) VALUES ($1,$2,$3,$4,$5,$6,$7,'assessed','mitigate') RETURNING id`,
    [T, netz.id, pv.id, await nextRef(db, T, 'RSK'), 'Manipulierte Firmware auf Smart Metern',
      'Ein Lieferant liefert Smart Meter mit manipulierter oder verwundbarer Firmware. Angreifer könnten Messwerte verfälschen oder Geräte aus der Ferne abschalten.', ciso]);
  await db.query(`INSERT INTO risk_assessment (tenant_id, risk_id, risk_analysis_id, type, likelihood_level_id, impact_level_id, score, risk_level, rationale, assessed_by, assessed_at)
    VALUES ($1,$2,$3,'gross',$4,$5,15,'hoch','Lieferkette nur teilweise geprüft',$6, now())`, [T, pr.id, pa.id, await L(3, m55), await I(5, m55), ciso]);
}

export interface NewTenantOptions {
  type?: 'customer' | 'consulting' | 'demo' | 'template';
  /** Stammdaten (Skalen, Risikomodell, Gruppen, Rollen ...) aus diesem Mandanten kopieren statt Standard */
  templateTenantId?: string | null;
  /** Kataloge, die mitkopiert werden (aus der Vorlage bzw. dem Quellmandanten) */
  catalogSourceTenantId?: string | null;
  catalogVersionIds?: string[];
  /** Controls, Akzeptanzkriterien und Anwendbarkeitsregeln der Vorlage mitkopieren */
  copyControls?: boolean;
  licenseNote?: string | null;
  /** Gesellschaften; die erste ist die Holding bzw. die einzige Gesellschaft (einfache Form) */
  legalEntities?: string[];
  /** Struktur: Konzerngruppe oder Einzelfirma (F-M1) */
  structure?: 'group' | 'single';
  industry?: string | null;
  /** Holding bzw. einzige Gesellschaft mit Angaben */
  main?: MainEntity | null;
  /** Tochtergesellschaften einer Gruppe; parent = Index einer frueheren Tochter, sonst Holding */
  subsidiaries?: Subsidiary[];
  /** Mandatsangaben (nur Beratungsmandat) */
  engagement?: { title: string; start_date?: string | null; end_date?: string | null; contact?: { name: string; function?: string | null; email?: string | null } | null } | null;
  /** Kundenkontakte ohne Login (Interviewpartner, Aufgabentraeger) */
  contacts?: { name: string; function?: string | null; email?: string | null }[];
  ownerIdentityId?: string | null;
  demo?: boolean;
}

/** Login-Identitaet holen oder anlegen (eine je E-Mail, gilt fuer alle Mandanten). */
export async function ensureIdentity(db: Db, email: string, displayName: string, passwordHash?: string | null) {
  const e = email.toLowerCase().trim();
  const found = await one(db, `SELECT id, password_hash FROM identity WHERE email = $1`, [e]);
  if (found) {
    if (passwordHash && !found.password_hash) await db.query(`UPDATE identity SET password_hash = $1 WHERE id = $2`, [passwordHash, found.id]);
    return { id: found.id as string, created: false };
  }
  const r = await one(db, `INSERT INTO identity (email, display_name, password_hash) VALUES ($1,$2,$3) RETURNING id`, [e, displayName || e, passwordHash ?? null]);
  return { id: r.id as string, created: true };
}

/** Identitaet in einen Mandanten aufnehmen: app_user, Mitgliedschaft, Systemrolle. */
export async function addMember(db: Db, tenantId: string, identityId: string, role: string, invitedBy?: string | null) {
  const i = await one(db, `SELECT email, display_name FROM identity WHERE id = $1`, [identityId]);
  const u = await one(db, `INSERT INTO app_user (tenant_id, email, display_name, identity_id) VALUES ($1,$2,$3,$4)
    ON CONFLICT (tenant_id, email) DO UPDATE SET identity_id = EXCLUDED.identity_id, archived_at = NULL, active = true RETURNING id`,
    [tenantId, i.email, i.display_name, identityId]);
  await db.query(`INSERT INTO tenant_membership (identity_id, tenant_id, app_user_id, invited_by) VALUES ($1,$2,$3,$4)
    ON CONFLICT (identity_id, tenant_id) DO UPDATE SET app_user_id = EXCLUDED.app_user_id, valid_until = NULL`, [identityId, tenantId, u.id, invitedBy ?? null]);
  await db.query(`INSERT INTO person (tenant_id, name, email, user_id) SELECT $1, $2, $3, $4 WHERE NOT EXISTS (SELECT 1 FROM person WHERE user_id = $4)`,
    [tenantId, i.display_name, i.email, u.id]);
  await db.query(`DELETE FROM role_assignment WHERE user_id = $1`, [u.id]);
  await db.query(`INSERT INTO role_assignment (tenant_id, user_id, role_id) VALUES ($1,$2,(SELECT id FROM role WHERE name = $3 AND tenant_id IS NULL))`, [tenantId, u.id, role]);
  return u.id as string;
}

/** Neuen Mandanten anlegen: Standard-Stammdaten oder Kopie einer Vorlage, optional Kataloge (Lizenz vorausgesetzt). */
export interface Subsidiary { name: string; country?: string | null; parent?: number | null; ownership_pct?: number | null; group_importance?: number | null; consolidation?: string | null; employee_class?: number | null }

export async function createTenant(name: string, adminIdentityId: string, opt: NewTenantOptions = {}) {
  const slug = name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Math.random().toString(36).slice(2, 6);
  const entities = (opt.legalEntities ?? []).map((s) => s.trim()).filter(Boolean);
  const type = opt.demo ? 'demo' : opt.type ?? 'customer';
  return withAdmin(async (db) => {
    const structure = opt.structure ?? 'group';
    const single = structure === 'single';
    const t = await one(db, `INSERT INTO tenant (name, slug, type, owner_identity_id, created_from_template_id, license_note, structure, industry) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [name, slug, type, opt.ownerIdentityId ?? null, opt.templateTenantId ?? null, opt.licenseNote ?? null, structure, opt.industry ?? opt.main?.industry ?? null]);
    const T = t.id as string;
    const userId = await addMember(db, T, adminIdentityId, 'admin');
    let copied: Record<string, number> = {};
    // Mandantenkontext fuer Audit-Trail und current_tenant()-Defaults
    await db.query(`SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)`, [T, userId]);
    let holding: string;
    const main: MainEntity = { ...(opt.main ?? { name: opt.demo ? 'Muster Holding AG' : entities[0] ?? name }), single };
    if (!main.industry) main.industry = opt.industry ?? null;
    if (opt.templateTenantId) {
      holding = await insertMainEntity(db, T, main);
      copied = await copyTenantContent(db, opt.templateTenantId, T, { masterData: true, catalogVersionIds: [], controls: false });
    } else {
      holding = await seedTenantDefaults(db, T, main);
    }
    // Tochtergesellschaften (nur Gruppe): aus der einfachen Namensliste oder mit Angaben
    const subs: Subsidiary[] = single ? [] : opt.subsidiaries?.length ? opt.subsidiaries : entities.slice(1).map((n) => ({ name: n, group_importance: 2 }));
    const subIds: string[] = [];
    for (const sub of subs) {
      if (!sub.name?.trim()) continue;
      const parent = sub.parent != null && subIds[sub.parent] ? subIds[sub.parent] : holding;
      const r = await one(db, `INSERT INTO legal_entity (tenant_id, name, parent_id, country, ownership_pct, group_importance, consolidation, employee_class)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [T, sub.name.trim(), parent, sub.country || 'CH', sub.ownership_pct ?? null, sub.group_importance ?? 2, sub.consolidation || 'full', sub.employee_class ?? null]);
      await db.query(`INSERT INTO company_profile (tenant_id, legal_entity_id, industry) VALUES ($1,$2,$3)`, [T, r.id, main.industry ?? null]);
      subIds.push(r.id);
    }
    // Kundenkontakte ohne Login und Mandatsangaben
    const addPerson = async (c: { name: string; function?: string | null; email?: string | null }) => (await one(db,
      `INSERT INTO person (tenant_id, name, function, email, legal_entity_id, is_task_owner) VALUES ($1,$2,$3,$4,$5,true) RETURNING id`,
      [T, c.name.trim(), c.function || null, c.email || null, holding])).id as string;
    for (const c of opt.contacts ?? []) if (c.name?.trim()) await addPerson(c);
    if (opt.engagement?.title?.trim()) {
      const contact = opt.engagement.contact?.name?.trim() ? await addPerson(opt.engagement.contact) : null;
      await db.query(`INSERT INTO engagement (tenant_id, partner_identity_id, title, start_date, end_date, client_contact_person_id) VALUES ($1,$2,$3,$4,$5,$6)`,
        [T, opt.ownerIdentityId ?? adminIdentityId, opt.engagement.title.trim(), opt.engagement.start_date || null, opt.engagement.end_date || null, contact]);
    }
    const catalogs = opt.catalogVersionIds ?? [];
    const src = opt.catalogSourceTenantId ?? opt.templateTenantId;
    if (src && (catalogs.length || opt.copyControls)) {
      Object.assign(copied, await copyTenantContent(db, src, T, { masterData: false, catalogVersionIds: catalogs, controls: !!opt.copyControls }));
    }
    await ensureDefaultHazardCatalog(db, T);
    await ensureDefaultRiskView(db, T, main.name);
    await db.query('SELECT isms.seed_bcm_defaults($1)', [T]);
    if (opt.demo) await seedDemo(db, T, holding, userId);
    return { tenantId: T, userId, copied };
  });
}

/** Erststart: Mandant mit Admin-Konto anlegen, falls noch keiner existiert. */
export async function bootstrap() {
  const n = await withAdmin(async (db) => (await db.query('SELECT count(*)::int AS n FROM tenant')).rows[0].n);
  if (n > 0) return;
  const identity = await withAdmin(async (db) => ensureIdentity(db, config.adminEmail,
    config.demoData ? 'Anna Keller (CISO)' : 'Administrator', await hashPassword(config.adminPassword)));
  await createTenant(config.demoData ? 'Muster Gruppe (Demo)' : 'Mein Unternehmen', identity.id, { demo: config.demoData, type: config.demoData ? 'demo' : 'customer' });
  console.log(`Erststart: Mandant angelegt, Login ${config.adminEmail}`);
}
