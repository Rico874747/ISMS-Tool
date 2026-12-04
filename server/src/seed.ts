import { withAdmin, withTenant, nextRef, type Db } from './db.js';
import { hashPassword } from './auth.js';
import { config } from './config.js';

/** Standard-Stammdaten fuer einen neuen Mandanten. Alles ist danach im Tool anpassbar. */
export async function seedTenantDefaults(db: Db, tenantId: string) {
  const ins = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows[0];

  // Skalen
  const scale = async (code: string, name: string, kind: string, levels: [number, string, string, string][]) => {
    const s = await ins(`INSERT INTO scale (tenant_id, code, name, kind) VALUES ($1,$2,$3,$4) RETURNING id`, [tenantId, code, name, kind]);
    for (const [value, label, description, color] of levels) {
      await db.query(`INSERT INTO scale_level (tenant_id, scale_id, value, label, description, color) VALUES ($1,$2,$3,$4,$5,$6)`,
        [tenantId, s.id, value, label, description, color]);
    }
    return s.id as string;
  };
  const lScale = await scale('W', 'Eintrittswahrscheinlichkeit', 'likelihood', [
    [1, 'selten', 'seltener als alle 10 Jahre', '#2f9e44'],
    [2, 'möglich', 'alle 3 bis 10 Jahre', '#f59f00'],
    [3, 'wahrscheinlich', 'alle 1 bis 3 Jahre', '#f76707'],
    [4, 'häufig', 'mehrmals pro Jahr', '#e03131'],
  ]);
  const iScale = await scale('A', 'Auswirkung', 'impact', [
    [1, 'gering', 'kaum spürbar, intern behebbar', '#2f9e44'],
    [2, 'mittel', 'spürbar, begrenzte Wirkung nach aussen', '#f59f00'],
    [3, 'hoch', 'erheblich, Kunden oder Behörden betroffen', '#f76707'],
    [4, 'sehr hoch', 'existenzbedrohend oder schwere Personenschäden', '#e03131'],
  ]);
  const cScale = await scale('S', 'Schutzbedarf', 'classification', [
    [1, 'tief', 'keine besonderen Anforderungen', '#2f9e44'],
    [2, 'mittel', 'normale Anforderungen', '#f59f00'],
    [3, 'hoch', 'erhöhte Anforderungen', '#f76707'],
    [4, 'sehr hoch', 'höchste Anforderungen', '#e03131'],
  ]);
  await scale('E', 'Erfüllungsgrad', 'fulfillment', [
    [0, 'nicht erfüllt', '0 %', '#e03131'],
    [1, 'ansatzweise', '25 %', '#f76707'],
    [2, 'teilweise', '50 %', '#f59f00'],
    [3, 'weitgehend', '75 %', '#74b816'],
    [4, 'vollständig', '100 %', '#2f9e44'],
  ]);

  await db.query(
    `INSERT INTO risk_model (tenant_id, name, version, likelihood_scale_id, impact_scale_id, level_thresholds, appetite_score)
     VALUES ($1, 'Standard-Risikomodell', '1.0', $2, $3, $4, 6)`,
    [tenantId, lScale, iScale, JSON.stringify([
      { min_score: 1, label: 'tief', color: '#2f9e44' },
      { min_score: 4, label: 'mittel', color: '#f59f00' },
      { min_score: 8, label: 'hoch', color: '#f76707' },
      { min_score: 12, label: 'sehr hoch', color: '#e03131' },
    ])],
  );

  const impacts = ['Operativ', 'Rechtlich / Compliance', 'Finanziell', 'Reputation', 'Datenschutz / Privacy', 'Personenschäden'];
  for (const [i, n] of impacts.entries()) {
    await db.query(`INSERT INTO impact_category (tenant_id, name, sort_order) VALUES ($1,$2,$3)`, [tenantId, n, i]);
  }

  const dims: [string, string, boolean][] = [
    ['C', 'Vertraulichkeit', true], ['I', 'Integrität', true], ['A', 'Verfügbarkeit', true],
    ['AU', 'Authentizität', true], ['N', 'Nachvollziehbarkeit', true], ['DS', 'Datenschutz', true],
  ];
  for (const [i, [code, name, inh]] of dims.entries()) {
    await db.query(`INSERT INTO classification_dimension (tenant_id, code, name, scale_id, inherits, sort_order) VALUES ($1,$2,$3,$4,$5,$6)`,
      [tenantId, code, name, cScale, inh, i]);
  }

  const roles = ['CISO', 'Informationssicherheitsbeauftragte/r (ISO)', 'Risk Owner', 'Control Owner',
    'Datenschutzberater/in (DSB)', 'BCM-Verantwortliche/r', 'Geschäftsleitung', 'Auditor/in'];
  for (const [i, n] of roles.entries()) await db.query(`INSERT INTO org_role (tenant_id, name, sort_order) VALUES ($1,$2,$3)`, [tenantId, n, i]);

  // Fuenf Schutzobjekt-Gruppen mit Beispielklassen und Zusatzfeldern
  const groups: [string, string, string, unknown[], string[]][] = [
    ['PROC', 'Prozesse', 'PRZ', [{ key: 'process_owner_unit', label: 'Verantwortliche Einheit', type: 'text' }, { key: 'rto_hours', label: 'RTO (Stunden)', type: 'number' }, { key: 'rpo_hours', label: 'RPO (Stunden)', type: 'number' }], ['Kernprozess', 'Führungsprozess', 'Unterstützungsprozess']],
    ['INFO', 'Informationen', 'INF', [{ key: 'data_categories', label: 'Datenkategorien', type: 'text' }, { key: 'personal_data', label: 'Personendaten', type: 'bool' }, { key: 'retention', label: 'Aufbewahrung', type: 'text' }], ['Kundendaten', 'Personaldaten', 'Finanzdaten', 'Geschäftsgeheimnisse']],
    ['APP', 'Applikationen', 'APP', [{ key: 'vendor', label: 'Hersteller', type: 'text' }, { key: 'version', label: 'Version', type: 'text' }, { key: 'hosting', label: 'Betrieb', type: 'select', options: ['On-Premises', 'SaaS', 'IaaS/PaaS', 'Hybrid'] }], ['Fachapplikation', 'Bürokommunikation', 'Webanwendung']],
    ['SYS', 'Systeme / Services / Plattformen', 'SYS', [{ key: 'hostname', label: 'Hostname', type: 'text' }, { key: 'os', label: 'Betriebssystem', type: 'text' }, { key: 'environment', label: 'Umgebung', type: 'select', options: ['Produktion', 'Test', 'Entwicklung'] }], ['Server', 'Cloud-Service', 'Netzwerkkomponente', 'Client', 'OT-Komponente']],
    ['INFRA', 'Infrastrukturen', 'INFRA', [{ key: 'address', label: 'Adresse', type: 'text' }, { key: 'tier', label: 'Tier / Klasse', type: 'text' }], ['Gebäude', 'Raum', 'Rechenzentrum']],
  ];
  for (const [i, [code, name, prefix, fields, classes]] of groups.entries()) {
    const g = await ins(`INSERT INTO asset_group (tenant_id, code, name, ref_prefix, field_schema, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [tenantId, code, name, prefix, JSON.stringify(fields), i]);
    for (const c of classes) await db.query(`INSERT INTO asset_class (tenant_id, group_id, name) VALUES ($1,$2,$3)`, [tenantId, g.id, c]);
  }

  const relTypes: [string, string, boolean][] = [
    ['nutzt Information', 'wird genutzt von', true],
    ['wird unterstützt durch', 'unterstützt', true],
    ['wird verarbeitet in', 'verarbeitet', true],
    ['läuft auf', 'betreibt', true],
    ['befindet sich in', 'beherbergt', true],
    ['ist verbunden mit', 'ist verbunden mit', false],
  ];
  for (const [n, inv, inh] of relTypes) {
    await db.query(`INSERT INTO asset_relation_type (tenant_id, name, inverse_name, inherits_protection) VALUES ($1,$2,$3,$4)`, [tenantId, n, inv, inh]);
  }

  // Auswahl elementarer Gefaehrdungen (BSI IT-Grundschutz, frei verfuegbar)
  const hazards: [string, string, string][] = [
    ['G 0.1', 'Feuer', 'Naturereignis / Umwelt'], ['G 0.2', 'Ungünstige klimatische Bedingungen', 'Naturereignis / Umwelt'],
    ['G 0.4', 'Verschmutzung, Staub, Korrosion', 'Naturereignis / Umwelt'], ['G 0.8', 'Ausfall oder Störung der Stromversorgung', 'technisch'],
    ['G 0.9', 'Ausfall oder Störung von Kommunikationsnetzen', 'technisch'], ['G 0.11', 'Ausfall oder Störung von Dienstleistungsunternehmen', 'organisatorisch'],
    ['G 0.14', 'Ausspähen von Informationen (Spionage)', 'menschlich-vorsätzlich'], ['G 0.15', 'Abhören', 'menschlich-vorsätzlich'],
    ['G 0.16', 'Diebstahl von Geräten, Datenträgern oder Dokumenten', 'menschlich-vorsätzlich'], ['G 0.18', 'Fehlplanung oder fehlende Anpassung', 'organisatorisch'],
    ['G 0.19', 'Offenlegung schützenswerter Informationen', 'menschlich-fahrlässig'], ['G 0.20', 'Informationen oder Produkte aus unzuverlässiger Quelle', 'organisatorisch'],
    ['G 0.21', 'Manipulation von Hard- oder Software', 'menschlich-vorsätzlich'], ['G 0.22', 'Manipulation von Informationen', 'menschlich-vorsätzlich'],
    ['G 0.23', 'Unbefugtes Eindringen in IT-Systeme', 'menschlich-vorsätzlich'], ['G 0.25', 'Ausfall von Geräten oder Systemen', 'technisch'],
    ['G 0.26', 'Fehlfunktion von Geräten oder Systemen', 'technisch'], ['G 0.28', 'Software-Schwachstellen oder -Fehler', 'technisch'],
    ['G 0.29', 'Verstoss gegen Gesetze oder Regelungen', 'organisatorisch'], ['G 0.30', 'Unberechtigte Nutzung oder Administration von Geräten und Systemen', 'menschlich-vorsätzlich'],
    ['G 0.31', 'Fehlerhafte Nutzung oder Administration von Geräten und Systemen', 'menschlich-fahrlässig'], ['G 0.32', 'Missbrauch von Berechtigungen', 'menschlich-vorsätzlich'],
    ['G 0.33', 'Personalausfall', 'organisatorisch'], ['G 0.36', 'Identitätsdiebstahl', 'menschlich-vorsätzlich'],
    ['G 0.39', 'Schadprogramme', 'menschlich-vorsätzlich'], ['G 0.40', 'Verhinderung von Diensten (Denial of Service)', 'menschlich-vorsätzlich'],
    ['G 0.42', 'Social Engineering', 'menschlich-vorsätzlich'], ['G 0.43', 'Einspielen von Nachrichten', 'menschlich-vorsätzlich'],
    ['G 0.45', 'Datenverlust', 'technisch'], ['G 0.46', 'Integritätsverlust schützenswerter Informationen', 'technisch'],
  ];
  for (const [code, name, cat] of hazards) {
    await db.query(`INSERT INTO hazard (tenant_id, code, name, category, source) VALUES ($1,$2,$3,$4,'BSI Elementare Gefährdungen')`, [tenantId, code, name, cat]);
  }

  const scenarios: [string, string, string][] = [
    ['SZ-01', 'Ransomware-Angriff über Phishing', 'Angreifer verschaffen sich über eine Phishing-Mail Zugang, verschlüsseln Systeme und drohen mit der Veröffentlichung von Daten.'],
    ['SZ-02', 'Ausfall eines kritischen Cloud- oder IT-Dienstleisters', 'Ein Dienstleister fällt längere Zeit aus, Geschäftsprozesse stehen still.'],
    ['SZ-03', 'Datenabfluss durch Innentäter', 'Eine berechtigte Person entwendet vertrauliche Informationen.'],
    ['SZ-04', 'Kompromittierung über die Lieferkette', 'Ein Lieferant oder eine Software-Aktualisierung bringt Schadcode in die eigene Umgebung.'],
    ['SZ-05', 'Ausnutzung einer ungepatchten Schwachstelle', 'Eine öffentlich bekannte Schwachstelle in einem exponierten System wird aktiv ausgenutzt.'],
    ['SZ-06', 'Übernahme privilegierter Konten', 'Zugangsdaten von Administratoren werden gestohlen und missbraucht.'],
    ['SZ-07', 'Ausfall des Rechenzentrums', 'Brand, Wasser oder Stromausfall legen das Rechenzentrum lahm.'],
    ['SZ-08', 'Fehlkonfiguration in der Cloud', 'Daten werden durch eine fehlerhafte Freigabe öffentlich zugänglich.'],
    ['SZ-09', 'Störung der Betriebstechnik (OT)', 'Ein Angriff oder Fehler beeinträchtigt die Steuerung von Produktions- oder Versorgungsanlagen.'],
    ['SZ-10', 'Unbeabsichtigte Offenlegung von Personendaten', 'Personendaten werden fehlgeleitet oder unberechtigt zugänglich gemacht.'],
  ];
  for (const [code, name, desc] of scenarios) {
    await db.query(`INSERT INTO scenario_template (tenant_id, code, name, description) VALUES ($1,$2,$3,$4)`, [tenantId, code, name, desc]);
  }

  await db.query(`INSERT INTO company_profile (tenant_id) VALUES ($1)`, [tenantId]);
}

/** Beispieldaten, damit der Prototyp sofort etwas zeigt. */
async function seedDemo(db: Db, tenantId: string) {
  const one = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows[0];
  const holding = await one(`INSERT INTO legal_entity (tenant_id, name, short_name, is_group_holding, group_importance, industry) VALUES ($1,'Muster Holding AG','Holding',true,3,'Energie') RETURNING id`, [tenantId]);
  const netz = await one(`INSERT INTO legal_entity (tenant_id, name, short_name, parent_id, group_importance, industry) VALUES ($1,'Muster Netz AG','Netz',$2,3,'Energie (OT)') RETURNING id`, [tenantId, holding.id]);
  const it = await one(`INSERT INTO legal_entity (tenant_id, name, short_name, parent_id, group_importance, industry) VALUES ($1,'Muster Informatik AG','Informatik',$2,2,'IT-Dienstleister') RETURNING id`, [tenantId, holding.id]);

  const person = async (name: string, title: string, le: string) =>
    (await one(`INSERT INTO person (tenant_id, name, job_title, legal_entity_id) VALUES ($1,$2,$3,$4) RETURNING id`, [tenantId, name, title, le])).id as string;
  const ciso = await person('Anna Keller', 'CISO Gruppe', holding.id);
  const cio = await person('Marco Brunner', 'Leiter Informatik', it.id);
  const ops = await person('Sandra Meier', 'Leiterin Netzbetrieb', netz.id);
  const roleId = async (n: string) => (await one(`SELECT id FROM org_role WHERE name = $1`, [n])).id;
  await db.query(`INSERT INTO person_role (tenant_id, person_id, org_role_id) VALUES ($1,$2,$3)`, [tenantId, ciso, await roleId('CISO')]);
  await db.query(`INSERT INTO person_role (tenant_id, person_id, org_role_id, legal_entity_id) VALUES ($1,$2,$3,$4)`, [tenantId, cio, await roleId('Risk Owner'), it.id]);
  await db.query(`INSERT INTO person_role (tenant_id, person_id, org_role_id, legal_entity_id) VALUES ($1,$2,$3,$4)`, [tenantId, ops, await roleId('Risk Owner'), netz.id]);

  const grp = async (code: string) => (await one(`SELECT id, ref_prefix FROM asset_group WHERE code = $1`, [code]));
  const cls = async (name: string) => (await one(`SELECT id FROM asset_class WHERE name = $1`, [name])).id;
  const asset = async (g: string, c: string, name: string, le: string, owner: string, desc: string) => {
    const gr = await grp(g);
    return (await one(`INSERT INTO asset (tenant_id, legal_entity_id, ref_code, name, description, group_id, class_id, owner_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [tenantId, le, await nextRef(db, tenantId, gr.ref_prefix), name, desc, gr.id, await cls(c), owner])).id as string;
  };
  const pAbr = await asset('PROC', 'Kernprozess', 'Energieabrechnung', netz.id, ops, 'Abrechnung von Netznutzung und Energie an Endkunden');
  const iKd = await asset('INFO', 'Kundendaten', 'Kundenstammdaten und Verbrauchsdaten', netz.id, ops, 'Adressen, Zählerstände, Lastgänge');
  const aErp = await asset('APP', 'Fachapplikation', 'Abrechnungssystem (ERP)', it.id, cio, 'Zentrales ERP mit Abrechnungsmodul');
  const sDb = await asset('SYS', 'Server', 'Datenbank-Cluster Produktion', it.id, cio, 'PostgreSQL-Cluster für ERP');
  const rz = await asset('INFRA', 'Rechenzentrum', 'Rechenzentrum Nord', it.id, cio, 'Primärer Standort');

  const dim = async (code: string) => (await one(`SELECT id FROM classification_dimension WHERE code = $1`, [code])).id;
  const cls2 = async (a: string, code: string, v: number, why: string) =>
    db.query(`INSERT INTO asset_classification (tenant_id, asset_id, dimension_id, level_value, rationale) VALUES ($1,$2,$3,$4,$5)`, [tenantId, a, await dim(code), v, why]);
  await cls2(pAbr, 'A', 3, 'Abrechnung muss innert 3 Tagen wieder laufen');
  await cls2(iKd, 'C', 3, 'Personendaten, teilweise besonders schützenswert (Verbrauchsprofile)');
  await cls2(iKd, 'DS', 4, 'Rückschlüsse auf Lebensgewohnheiten möglich');
  await cls2(iKd, 'I', 3, 'Falsche Zählerstände führen zu Fehlabrechnungen');
  await cls2(aErp, 'A', 2, 'Eigenbewertung Applikation');

  const rel = async (s: string, t: string, type: string) => db.query(
    `INSERT INTO asset_relation (tenant_id, source_asset_id, target_asset_id, relation_type_id) VALUES ($1,$2,$3,(SELECT id FROM asset_relation_type WHERE name = $4))`, [tenantId, s, t, type]);
  await rel(pAbr, iKd, 'nutzt Information');
  await rel(pAbr, aErp, 'wird unterstützt durch');
  await rel(iKd, aErp, 'wird verarbeitet in');
  await rel(aErp, sDb, 'läuft auf');
  await rel(sDb, rz, 'befindet sich in');

  const control = async (name: string, desc: string, type: string, nature: string, status: string, crit: string) =>
    (await one(`INSERT INTO control (tenant_id, ref_code, name, description, control_type, nature, owner_id, implementation_status, acceptance_criteria) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [tenantId, await nextRef(db, tenantId, 'CTL'), name, desc, type, nature, cio, status, crit])).id as string;
  const cMfa = await control('Mehrfaktor-Authentisierung', 'MFA für alle Fernzugriffe und privilegierten Konten', 'präventiv', 'technisch', 'teilweise', 'MFA aktiv für 100 % der Admin-Konten und Fernzugriffe');
  const cBak = await control('Offline-Datensicherung', 'Tägliche, unveränderliche Sicherung mit Wiederherstellungstest', 'korrektiv', 'technisch', 'umgesetzt', 'Wiederherstellungstest mindestens jährlich erfolgreich');
  const cAw = await control('Phishing-Awareness', 'Schulung und simulierte Phishing-Kampagnen', 'präventiv', 'personell', 'umgesetzt', 'Klickrate unter 5 %, Melderate über 50 %');
  await db.query(`INSERT INTO control_implementation (tenant_id, control_id, asset_id, status, fulfillment_pct) VALUES ($1,$2,$3,'teilweise',60),($1,$4,$3,'umgesetzt',90),($1,$2,$5,'teilweise',50)`, [tenantId, cMfa, aErp, cBak, sDb]);

  const tpl = await one(`SELECT id FROM scenario_template WHERE code = 'SZ-01'`, []);
  const risk = await one(`INSERT INTO risk (tenant_id, legal_entity_id, ref_code, title, scenario_template_id, description, risk_owner_id, status, treatment_option) VALUES ($1,$2,$3,$4,$5,$6,$7,'In Bewertung','mindern') RETURNING id`,
    [tenantId, netz.id, await nextRef(db, tenantId, 'RSK'), 'Ransomware legt Energieabrechnung lahm', tpl.id,
      'Über eine Phishing-Mail an Mitarbeitende der Muster Netz AG gelangt Schadsoftware ins Netz. Die Angreifer verschlüsseln das Abrechnungssystem und die Datenbank und drohen, Kunden- und Verbrauchsdaten zu veröffentlichen. Die Abrechnung an rund 60 000 Endkunden fällt mehrere Wochen aus.', ops]);
  for (const a of [pAbr, iKd, aErp, sDb]) await db.query(`INSERT INTO risk_asset (tenant_id, risk_id, asset_id) VALUES ($1,$2,$3)`, [tenantId, risk.id, a]);
  for (const code of ['G 0.39', 'G 0.42', 'G 0.28']) {
    await db.query(`INSERT INTO risk_hazard (tenant_id, risk_id, hazard_id, relevance) VALUES ($1,$2,(SELECT id FROM hazard WHERE code = $3),'hoch')`, [tenantId, risk.id, code]);
  }
  const imp = async (name: string, v: number, d: string) => db.query(
    `INSERT INTO risk_impact (tenant_id, risk_id, impact_category_id, level_value, description) VALUES ($1,$2,(SELECT id FROM impact_category WHERE name = $3),$4,$5)`, [tenantId, risk.id, name, v, d]);
  await imp('Operativ', 4, 'Abrechnung über Wochen nicht möglich');
  await imp('Datenschutz / Privacy', 3, 'Veröffentlichung von Verbrauchsdaten');
  await imp('Reputation', 3, 'Medienberichte, Vertrauensverlust bei Kunden');
  await imp('Rechtlich / Compliance', 3, 'Meldepflicht an EDÖB und BACS');
  await db.query(`INSERT INTO risk_control (tenant_id, risk_id, control_id, effect, reduction) VALUES ($1,$2,$3,'likelihood',1),($1,$2,$4,'impact',1),($1,$2,$5,'likelihood',1)`, [tenantId, risk.id, cMfa, cBak, cAw]);
  // Historie: Bewertung aus der Analyse 2024 und aktuelle Brutto-Bewertung
  await db.query(`INSERT INTO risk_assessment (tenant_id, risk_id, kind, likelihood, impact, score, level_label, level_color, rationale, assessed_by, assessed_at)
    VALUES ($1,$2,'gross',3,4,12,'sehr hoch','#e03131','Risikoanalyse 2024','Anna Keller', now() - interval '2 years'),
           ($1,$2,'net',3,3,9,'hoch','#f76707','Risikoanalyse 2024','Anna Keller', now() - interval '2 years'),
           ($1,$2,'gross',4,4,16,'sehr hoch','#e03131','Bedrohungslage verschärft (Angriffe auf Energieversorger)','Anna Keller', now())`, [tenantId, risk.id]);

  await db.query(`INSERT INTO measure (tenant_id, legal_entity_id, ref_code, title, description, responsible_id, due_date, priority, status, progress_pct, risk_id, control_id)
    VALUES ($1,$2,$3,'MFA für alle Admin-Konten ausrollen','Restliche 40 % der privilegierten Konten auf MFA umstellen',$4, current_date + 60,'hoch','in Arbeit',40,$5,$6)`,
    [tenantId, netz.id, await nextRef(db, tenantId, 'MSN'), cio, risk.id, cMfa]);
}

/** Erststart: Admin-Konto und Demo-Mandant anlegen, falls noch keine Mandanten existieren. */
export async function bootstrap() {
  const created = await withAdmin(async (db) => {
    const n = (await db.query('SELECT count(*)::int AS n FROM tenant')).rows[0].n;
    if (n > 0) return null;
    const user = (await db.query(
      `INSERT INTO app_user (email, display_name, password_hash) VALUES ($1, 'Administrator', $2)
       ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`,
      [config.adminEmail.toLowerCase(), await hashPassword(config.adminPassword)])).rows[0];
    const t = (await db.query(`INSERT INTO tenant (name, slug) VALUES ($1, $2) RETURNING id`,
      [config.demoData ? 'Muster Gruppe (Demo)' : 'Mein Unternehmen', config.demoData ? 'demo' : 'default'])).rows[0];
    await db.query(`INSERT INTO user_tenant (user_id, tenant_id, role) VALUES ($1,$2,'admin')`, [user.id, t.id]);
    return t.id as string;
  });
  if (!created) return;
  await withTenant(created, async (db) => {
    await seedTenantDefaults(db, created);
    if (config.demoData) await seedDemo(db, created);
  });
  console.log(`Erststart: Mandant angelegt, Login ${config.adminEmail}`);
}
