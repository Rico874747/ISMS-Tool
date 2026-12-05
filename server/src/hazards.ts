import { withAdmin, type Db } from './db.js';

/**
 * BSI IT-Grundschutz: 47 elementare Gefaehrdungen G 0 (frei verfuegbar, BSI).
 * Standard-Gefaehrdungskatalog jedes Mandanten, schreibgeschuetzt (F-I4, F-I6).
 */
export const BSI_G0: [string, string, string][] = [
  ['G 0.1', 'Feuer', 'natural'], ['G 0.2', 'Ungünstige klimatische Bedingungen', 'natural'], ['G 0.3', 'Wasser', 'natural'],
  ['G 0.4', 'Verschmutzung, Staub, Korrosion', 'natural'], ['G 0.5', 'Naturkatastrophen', 'natural'], ['G 0.6', 'Katastrophen im Umfeld', 'natural'],
  ['G 0.7', 'Grossereignisse im Umfeld', 'organizational'], ['G 0.8', 'Ausfall oder Störung der Stromversorgung', 'technical'],
  ['G 0.9', 'Ausfall oder Störung von Kommunikationsnetzen', 'technical'], ['G 0.10', 'Ausfall oder Störung von Versorgungsnetzen', 'technical'],
  ['G 0.11', 'Ausfall oder Störung von Dienstleistungsunternehmen', 'organizational'], ['G 0.12', 'Elektromagnetische Störstrahlung', 'technical'],
  ['G 0.13', 'Abfangen kompromittierender Strahlung', 'human_deliberate'], ['G 0.14', 'Ausspähen von Informationen (Spionage)', 'human_deliberate'],
  ['G 0.15', 'Abhören', 'human_deliberate'], ['G 0.16', 'Diebstahl von Geräten, Datenträgern oder Dokumenten', 'human_deliberate'],
  ['G 0.17', 'Verlust von Geräten, Datenträgern oder Dokumenten', 'human_negligent'], ['G 0.18', 'Fehlplanung oder fehlende Anpassung', 'organizational'],
  ['G 0.19', 'Offenlegung schützenswerter Informationen', 'human_negligent'], ['G 0.20', 'Informationen oder Produkte aus unzuverlässiger Quelle', 'organizational'],
  ['G 0.21', 'Manipulation von Hard- oder Software', 'human_deliberate'], ['G 0.22', 'Manipulation von Informationen', 'human_deliberate'],
  ['G 0.23', 'Unbefugtes Eindringen in IT-Systeme', 'human_deliberate'], ['G 0.24', 'Zerstörung von Geräten oder Datenträgern', 'human_deliberate'],
  ['G 0.25', 'Ausfall von Geräten oder Systemen', 'technical'], ['G 0.26', 'Fehlfunktion von Geräten oder Systemen', 'technical'],
  ['G 0.27', 'Ressourcenmangel', 'organizational'], ['G 0.28', 'Software-Schwachstellen oder -Fehler', 'technical'],
  ['G 0.29', 'Verstoss gegen Gesetze oder Regelungen', 'organizational'], ['G 0.30', 'Unberechtigte Nutzung oder Administration von Geräten und Systemen', 'human_deliberate'],
  ['G 0.31', 'Fehlerhafte Nutzung oder Administration von Geräten und Systemen', 'human_negligent'], ['G 0.32', 'Missbrauch von Berechtigungen', 'human_deliberate'],
  ['G 0.33', 'Personalausfall', 'organizational'], ['G 0.34', 'Anschlag', 'human_deliberate'], ['G 0.35', 'Nötigung, Erpressung oder Korruption', 'human_deliberate'],
  ['G 0.36', 'Identitätsdiebstahl', 'human_deliberate'], ['G 0.37', 'Abstreiten von Handlungen', 'human_deliberate'],
  ['G 0.38', 'Missbrauch personenbezogener Daten', 'human_deliberate'], ['G 0.39', 'Schadprogramme', 'human_deliberate'],
  ['G 0.40', 'Verhinderung von Diensten (Denial of Service)', 'human_deliberate'], ['G 0.41', 'Sabotage', 'human_deliberate'],
  ['G 0.42', 'Social Engineering', 'human_deliberate'], ['G 0.43', 'Einspielen von Nachrichten', 'human_deliberate'],
  ['G 0.44', 'Unbefugtes Eindringen in Räumlichkeiten', 'human_deliberate'], ['G 0.45', 'Datenverlust', 'technical'],
  ['G 0.46', 'Integritätsverlust schützenswerter Informationen', 'technical'], ['G 0.47', 'Schädliche Seiteneffekte IT-gestützter Angriffe', 'human_deliberate'],
];

/**
 * Vorschlag nach Best Practice: ISO/IEC 27002:2022 Control -> elementare Gefaehrdungen G 0 (Nummern).
 * Eigene fachliche Zuordnung von LUEG (nur Nummern, keine Normtexte). Gilt erst nach Bestaetigung durch einen Menschen.
 */
export const ISO27002_2022_G0: Record<string, number[]> = {
  '5.1': [18, 29], '5.2': [18, 29, 32], '5.3': [32, 22, 30], '5.4': [18, 29], '5.5': [29, 18], '5.6': [28, 18], '5.7': [23, 39, 28, 42],
  '5.8': [18, 28], '5.9': [17, 16, 18], '5.10': [19, 31, 30], '5.11': [16, 17, 19], '5.12': [19, 14, 18], '5.13': [19, 17],
  '5.14': [15, 19, 22, 43], '5.15': [30, 32, 23], '5.16': [36, 30], '5.17': [36, 30, 42], '5.18': [32, 30], '5.19': [11, 20, 19],
  '5.20': [11, 29, 19], '5.21': [20, 21, 28], '5.22': [11, 20], '5.23': [11, 19, 18], '5.24': [18, 45, 39], '5.25': [18, 23],
  '5.26': [39, 23, 45], '5.27': [18], '5.28': [37, 22], '5.29': [8, 9, 11, 25, 33], '5.30': [8, 9, 25, 45, 1, 3], '5.31': [29, 38],
  '5.32': [29], '5.33': [45, 22, 17], '5.34': [38, 19, 29], '5.35': [18, 29], '5.36': [29, 31], '5.37': [31, 18],
  '6.1': [41, 35, 32], '6.2': [19, 29], '6.3': [42, 31, 39, 19], '6.4': [32, 29], '6.5': [32, 30, 19], '6.6': [19, 14], '6.7': [16, 17, 15, 23], '6.8': [18, 23],
  '7.1': [44, 16, 34], '7.2': [44, 16], '7.3': [44, 14, 16], '7.4': [44, 16, 41], '7.5': [1, 3, 5, 6, 2], '7.6': [44, 14], '7.7': [14, 19],
  '7.8': [2, 4, 12, 13], '7.9': [16, 17], '7.10': [17, 16, 19, 45], '7.11': [8, 10, 2], '7.12': [9, 15, 12], '7.13': [25, 26], '7.14': [19, 24],
  '8.1': [39, 16, 23], '8.2': [32, 30], '8.3': [30, 19], '8.4': [21, 22, 28], '8.5': [36, 23], '8.6': [27, 40], '8.7': [39, 47], '8.8': [28, 23],
  '8.9': [31, 26, 28], '8.10': [19, 38], '8.11': [19, 38], '8.12': [19, 14], '8.13': [45, 39, 25], '8.14': [25, 8, 9, 26], '8.15': [37, 23, 32],
  '8.16': [23, 40, 39], '8.17': [37, 26], '8.18': [30, 32], '8.19': [39, 20, 21], '8.20': [23, 15, 40], '8.21': [9, 11, 23], '8.22': [23, 47, 39],
  '8.23': [39, 42], '8.24': [14, 15, 19, 22], '8.25': [28, 18], '8.26': [28, 22], '8.27': [28, 18], '8.28': [28], '8.29': [28, 26],
  '8.30': [20, 11, 28], '8.31': [31, 22, 26], '8.32': [31, 26, 18], '8.33': [19, 38], '8.34': [25, 30],
};

/** Standardkatalog BSI G 0 im Mandanten anlegen und vervollstaendigen (idempotent). */
export async function ensureDefaultHazardCatalog(db: Db, tenantId: string) {
  let cat = (await db.query(`SELECT id FROM hazard_catalog WHERE tenant_id = $1 AND code = 'BSI-G0'`, [tenantId])).rows[0];
  if (!cat) {
    cat = (await db.query(`INSERT INTO hazard_catalog (tenant_id, code, name, publisher, version, is_default, read_only)
      VALUES ($1,'BSI-G0','BSI elementare Gefährdungen G 0','BSI','IT-Grundschutz-Kompendium',true,true) RETURNING id`, [tenantId])).rows[0];
  }
  for (const [code, name, category] of BSI_G0) {
    const r = await db.query(`UPDATE hazard SET hazard_catalog_id = $3, name = $4 WHERE tenant_id = $1 AND code = $2 AND hazard_catalog_id IS NULL`, [tenantId, code, cat.id, name]);
    if (!r.rowCount && !(await db.query(`SELECT 1 FROM hazard WHERE tenant_id = $1 AND code = $2`, [tenantId, code])).rowCount) {
      await db.query(`INSERT INTO hazard (tenant_id, code, name, category, source, hazard_catalog_id) VALUES ($1,$2,$3,$4,'BSI Elementare Gefährdungen',$5)`, [tenantId, code, name, category, cat.id]);
    }
  }
  return cat.id as string;
}

/** Beim Start: alle Mandanten mit dem Standardkatalog versorgen. */
export async function ensureHazardCatalogs() {
  await withAdmin(async (db) => {
    const tenants = (await db.query(`SELECT id FROM tenant`)).rows;
    for (const t of tenants) await ensureDefaultHazardCatalog(db, t.id);
  });
}
