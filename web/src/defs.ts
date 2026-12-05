import type { FieldDef } from './components/fields';

/** Auswahlwerte: in der Datenbank englische Codes (Datenmodell v1.0), in der Oberflaeche deutsche Bezeichnungen */
type Opt = { value: string; label: string };
const opts = (m: Record<string, string>): Opt[] => Object.entries(m).map(([value, label]) => ({ value, label }));

export const LABELS: Record<string, Record<string, string>> = {
  control_status: { planned: 'geplant', partial: 'teilweise', implemented: 'umgesetzt', not_applicable: 'nicht anwendbar' },
  control_type: { preventive: 'präventiv', detective: 'detektiv', corrective: 'korrektiv' },
  control_nature: { organizational: 'organisatorisch', technical: 'technisch', physical: 'physisch', people: 'personell' },
  automation: { manual: 'manuell', semi: 'teilautomatisiert', automatic: 'automatisiert' },
  risk_status: { identified: 'identifiziert', assessed: 'bewertet', in_treatment: 'in Behandlung', accepted: 'akzeptiert', closed: 'geschlossen' },
  treatment: { mitigate: 'mindern', avoid: 'vermeiden', transfer: 'übertragen', accept: 'akzeptieren' },
  measure_status: { proposed: 'vorgeschlagen', open: 'offen', in_progress: 'in Arbeit', done: 'erledigt', cancelled: 'verworfen' },
  measure_type: { new_control: 'neues Control', improvement: 'Verbesserung', correction: 'Korrektur' },
  priority: { '1': 'hoch', '2': 'mittel', '3': 'tief' },
  lifecycle: { planned: 'in Planung', active: 'in Betrieb', retiring: 'in Ablösung', retired: 'ausser Betrieb' },
  hazard_category: { natural: 'Naturereignis / Umwelt', technical: 'technisch', human_deliberate: 'menschlich, vorsätzlich', human_negligent: 'menschlich, fahrlässig', organizational: 'organisatorisch' },
  relevance: { high: 'hoch', medium: 'mittel', low: 'tief' },
  effect: { likelihood: 'Wahrscheinlichkeit', impact: 'Auswirkung', both: 'beides' },
  verification: { interview: 'Interview', document: 'Dokumentenprüfung', technical_test: 'technischer Test', scan: 'Scan', automatic: 'automatisch' },
  consolidation: { full: 'voll', proportional: 'anteilig', info_only: 'nur zur Information' },
  scale_type: { likelihood: 'Eintrittswahrscheinlichkeit', impact: 'Auswirkung', classification: 'Schutzbedarf', fulfillment: 'Erfüllungsgrad', maturity: 'Reifegrad', effectiveness: 'Wirksamkeit', other: 'andere' },
  data_type: { text: 'Text', number: 'Zahl', date: 'Datum', select: 'Auswahl', multiselect: 'Mehrfachauswahl', boolean: 'Ja/Nein', url: 'Link', person: 'Person', asset_ref: 'Schutzobjekt' },
  framework_type: { standard: 'Norm / Standard', law: 'Gesetz', regulation: 'Verordnung / Rundschreiben', internal: 'intern', other: 'andere' },
  origin: { manual: 'manuell', ai_suggestion: 'KI-Vorschlag' },
  analysis_status: { in_progress: 'in Arbeit', completed: 'abgeschlossen', approved: 'genehmigt' },
  control_origin: { catalog: 'Katalog', own: 'eigen', ai: 'KI' },
  impl_origin: { manual: 'manuell', rule: 'Regel', inherited: 'geerbt', ai: 'KI' },
  rule_mode: { mandatory: 'Pflicht (automatisch zuordnen)', suggest: 'Vorschlag (Mensch entscheidet)' },
  interview_status: { planned: 'geplant', in_progress: 'in Durchführung', in_review: 'im Review', completed: 'abgeschlossen' },
  item_source: { requirement: 'Katalog', control: 'eigenes Control', measure: 'Massnahme', custom: 'eigener Prüfpunkt' },
  build_mode: { manual: 'manuell', rule: 'Filterregel', mixed: 'gemischt' },
  answer_status: { open: 'offen', done: 'beantwortet', skipped: 'übersprungen' },
  hazard_origin: { best_practice: 'Best-Practice-Vorschlag', ai: 'KI-Vorschlag', manual: 'manuell' },
  raci: { R: 'Responsible (Durchführung)', A: 'Accountable (Rechenschaft)', C: 'Consulted (Mitwirkung)', I: 'Informed (Information)' },
  tenant_structure: { group: 'Konzerngruppe', single: 'Einzelfirma' },
  engagement_status: { running: 'laufend', completed: 'abgeschlossen' },
  tenant_type: { customer: 'eigene Organisation', consulting: 'Beratungsmandat', template: 'Vorlage', demo: 'Demo' },
};
export const label = (group: keyof typeof LABELS, v?: string | number | null) => (v === null || v === undefined ? '' : LABELS[group][String(v)] ?? String(v));
export const O = Object.fromEntries(Object.entries(LABELS).map(([k, m]) => [k, opts(m)])) as Record<keyof typeof LABELS, Opt[]>;

const userRef = (key: string, label: string, description?: string): FieldDef => ({ key, label, type: 'ref', ref: 'app_user', refLabel: (p) => p.display_name, description });
const leRef: FieldDef = { key: 'legal_entity_id', label: 'Gesellschaft', type: 'ref', ref: 'legal_entity', refLabel: (r) => r.name };

export const F = {
  legalEntity: [
    { key: 'name', label: 'Name', required: true },
    { key: 'parent_id', label: 'Übergeordnete Gesellschaft', type: 'ref', ref: 'legal_entity', refLabel: (r: any) => r.name },
    { key: 'country', label: 'Land' },
    { key: 'group_importance', label: 'Bedeutung B für die Gruppe', type: 'select', options: ['1', '2', '3'], description: '1 unterstützend, 2 wichtig, 3 geschäftskritisch (Gewicht in der Gruppensicht)' },
    { key: 'employee_class', label: 'Grössenklasse Mitarbeitende (optional)', type: 'select', options: ['1', '2', '3'], table: false },
    { key: 'ownership_pct', label: 'Beteiligung (%)', type: 'number', min: 0, max: 100, table: false },
    { key: 'consolidation', label: 'Konsolidierung', type: 'select', options: O.consolidation, table: false },
    { key: 'is_group_holding', label: 'Holding / Gruppenobergesellschaft', type: 'bool' },
  ] as FieldDef[],
  firm: [
    { key: 'name', label: 'Firmenname', required: true },
    { key: 'country', label: 'Land' },
    { key: 'employee_class', label: 'Grössenklasse Mitarbeitende (optional)', type: 'select', options: ['1', '2', '3'] },
  ] as FieldDef[],
  engagement: [
    { key: 'title', label: 'Auftrag', required: true },
    { key: 'start_date', label: 'Beginn', type: 'date' },
    { key: 'end_date', label: 'Geplantes Ende', type: 'date' },
    { key: 'client_contact_person_id', label: 'Ansprechperson beim Kunden', type: 'ref', ref: 'person', refLabel: (r: any) => r.name },
    { key: 'status', label: 'Status', type: 'select', options: O.engagement_status },
  ] as FieldDef[],
  person: [
    { key: 'name', label: 'Name', required: true },
    { key: 'function', label: 'Funktion' },
    { key: 'email', label: 'E-Mail' },
    { key: 'legal_entity_id', label: 'Gesellschaft', type: 'ref', ref: 'legal_entity', refLabel: (r: any) => r.name },
    { key: 'is_task_owner', label: 'Aufgabenträger ohne Login', type: 'bool', description: 'z.B. Interviewpartner, Zuständige für Massnahmen' },
  ] as FieldDef[],
  hazardCatalog: [
    { key: 'code', label: 'Kürzel', required: true },
    { key: 'name', label: 'Gefährdungskatalog', required: true },
    { key: 'publisher', label: 'Herausgeber' },
    { key: 'version', label: 'Version' },
    { key: 'is_default', label: 'Standard in Interviews', type: 'bool' },
  ] as FieldDef[],
  user: [
    { key: 'display_name', label: 'Name', required: true },
    { key: 'email', label: 'E-Mail', required: true },
    { key: 'active', label: 'aktiv', type: 'bool' },
  ] as FieldDef[],
  roleAssignment: [
    userRef('user_id', 'Person'),
    { key: 'org_role_id', label: 'Rolle', type: 'ref', ref: 'org_role', refLabel: (r: any) => `${r.code} ${r.name}` },
    { ...leRef, description: 'leer = für die ganze Gruppe' },
    userRef('deputy_user_id', 'Stellvertretung'),
    { key: 'valid_from', label: 'gültig ab', type: 'date', table: false },
    { key: 'valid_to', label: 'gültig bis', type: 'date', table: false },
  ] as FieldDef[],
  orgRole: [
    { key: 'code', label: 'Kürzel', required: true },
    { key: 'name', label: 'Rolle', required: true },
    { key: 'description', label: 'Aufgaben und Verantwortung', type: 'textarea' },
  ] as FieldDef[],
  hazard: [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Gefährdung', required: true },
    { key: 'category', label: 'Kategorie', type: 'select', options: O.hazard_category },
    { key: 'description', label: 'Beschreibung', type: 'textarea', table: false },
    { key: 'source', label: 'Quelle' },
    { key: 'hazard_catalog_id', label: 'Katalog', type: 'ref', ref: 'hazard_catalog', refLabel: (r: any) => r.name, table: false },
  ] as FieldDef[],
  scenario: [
    { key: 'name', label: 'Szenario', required: true },
    { key: 'description', label: 'Beschreibung', type: 'textarea' },
  ] as FieldDef[],
  impactCategory: [
    { key: 'code', label: 'Code', required: true, description: 'z.B. operational, legal, reputation' },
    { key: 'name', label: 'Auswirkungskategorie', required: true },
    { key: 'weight', label: 'Gewicht', type: 'number', table: false },
    { key: 'sort_order', label: 'Reihenfolge', type: 'number' },
  ] as FieldDef[],
  dimension: [
    { key: 'code', label: 'Kürzel', required: true },
    { key: 'name', label: 'Dimension', required: true },
    { key: 'scheme_id', label: 'Klassifizierungsschema', type: 'ref', ref: 'classification_scheme', refLabel: (r: any) => r.name, required: true, table: false },
    { key: 'scale_id', label: 'Skala', type: 'ref', ref: 'scale', refLabel: (r: any) => r.name, required: true },
    { key: 'inherits_via_dependency', label: 'Wird über Abhängigkeiten vererbt (Maximumprinzip)', type: 'bool' },
    { key: 'sort_order', label: 'Reihenfolge', type: 'number' },
  ] as FieldDef[],
  assetClass: [
    { key: 'asset_group_id', label: 'Gruppe', type: 'ref', ref: 'asset_group', refLabel: (r: any) => r.name, required: true },
    { key: 'name', label: 'Klasse / Kategorie', required: true },
    { key: 'parent_id', label: 'Übergeordnete Klasse', type: 'ref', ref: 'asset_class', refLabel: (r: any) => r.name,
      refFilter: (r: any, v: any) => !v.asset_group_id || r.asset_group_id === v.asset_group_id },
  ] as FieldDef[],
  relationType: [
    { key: 'source_group_id', label: 'von Gruppe', type: 'ref', ref: 'asset_group', refLabel: (r: any) => r.name, required: true },
    { key: 'name', label: 'Beziehung (vorwärts)', required: true, description: 'z.B. «läuft auf»' },
    { key: 'target_group_id', label: 'zu Gruppe', type: 'ref', ref: 'asset_group', refLabel: (r: any) => r.name, required: true },
    { key: 'reverse_name', label: 'Beziehung (rückwärts)', description: 'z.B. «betreibt»' },
    { key: 'propagates_protection_need', label: 'Schutzbedarf wird vererbt', type: 'bool' },
    { key: 'propagates_controls', label: 'Controls wirken nach oben', type: 'bool' },
  ] as FieldDef[],
  companyProfile: [
    { key: 'industry', label: 'Branche' },
    { key: 'size', label: 'Grösse (Mitarbeitende, Standorte)' },
    { key: 'locations', label: 'Standorte', type: 'textarea' },
    { key: 'regulatory_context', label: 'Regulatorisches Umfeld', type: 'textarea', description: 'z.B. DSG, FINMA, DORA, NIS2, StromVV' },
    { key: 'critical_processes', label: 'Kritische Geschäftsprozesse', type: 'textarea' },
    { key: 'technology_landscape', label: 'Technologielandschaft', type: 'textarea', description: 'z.B. Microsoft 365, SAP, OT-Leitsystem, Cloud-Anbieter' },
    { key: 'risk_appetite_statement', label: 'Risikoappetit (Aussage der Geschäftsleitung)', type: 'textarea' },
  ] as FieldDef[],
  control: [
    { key: 'name', label: 'Control', required: true },
    { key: 'description', label: 'Beschreibung', type: 'textarea', table: false },
    { key: 'control_type', label: 'Art', type: 'select', options: O.control_type },
    { key: 'nature', label: 'Typ', type: 'select', options: O.control_nature },
    userRef('owner_id', 'Control Owner'),
    { key: 'implementation_status', label: 'Umsetzungsstatus', type: 'select', options: O.control_status },
    { key: 'automation', label: 'Automatisierung', type: 'select', options: O.automation, table: false },
    { key: 'test_frequency', label: 'Prüfrhythmus', type: 'select', options: ['monatlich', 'quartalsweise', 'halbjährlich', 'jährlich', 'alle 2 Jahre'], table: false },
    { ...leRef, label: 'Gesellschaft (leer = gruppenweit)', table: false },
  ] as FieldDef[],
  rule: [
    { key: 'asset_group_id', label: 'Schutzobjekt-Gruppe', type: 'ref', ref: 'asset_group', refLabel: (r: any) => r.name, required: true },
    { key: 'asset_class_id', label: 'nur Klasse (inkl. Unterklassen)', type: 'ref', ref: 'asset_class', refLabel: (r: any) => r.name,
      refFilter: (r: any, v: Record<string, any>) => !v.asset_group_id || r.asset_group_id === v.asset_group_id },
    { key: 'min_protection_level', label: 'ab Schutzbedarf', type: 'select', options: ['1', '2', '3', '4'], description: 'höchster wirksamer Wert über alle Dimensionen' },
    { key: 'mode', label: 'Modus', type: 'select', options: O.rule_mode, required: true },
    { key: 'notes', label: 'Bemerkung', table: false },
  ] as FieldDef[],
  criterion: [
    { key: 'text', label: 'Akzeptanzkriterium', type: 'textarea', required: true, description: 'Wann gilt das Control als ausreichend umgesetzt?' },
    { key: 'asset_class_id', label: 'nur für Klasse', type: 'ref', ref: 'asset_class', refLabel: (r: any) => r.name },
    { key: 'min_protection_level', label: 'ab Schutzbedarf', type: 'select', options: ['1', '2', '3', '4'] },
    { key: 'threshold', label: 'Schwellwert', description: 'z.B. 100 % der Admin-Konten' },
    { key: 'verification_method', label: 'Prüfmethode', type: 'select', options: O.verification },
  ] as FieldDef[],
  risk: [
    { key: 'title', label: 'Titel', required: true },
    { ...leRef, required: true },
    { key: 'scenario_template_id', label: 'Szenario-Vorlage', type: 'ref', ref: 'scenario_template', refLabel: (r: any) => r.name },
    { key: 'scenario_text', label: 'Szenario in Prosa (bezogen auf das Unternehmen)', type: 'textarea' },
    userRef('risk_owner_id', 'Risk Owner'),
    { key: 'status', label: 'Status', type: 'select', options: O.risk_status },
    { key: 'treatment_option', label: 'Behandlung', type: 'select', options: O.treatment },
    { key: 'next_review_at', label: 'Nächste Überprüfung', type: 'date' },
  ] as FieldDef[],
  measure: [
    { key: 'title', label: 'Massnahme', required: true },
    { key: 'description', label: 'Beschreibung', type: 'textarea', table: false },
    { ...leRef, required: true },
    userRef('responsible_id', 'Verantwortlich (Login)'),
    { key: 'responsible_person_id', label: 'Zuständig (Person)', type: 'ref', ref: 'person', refLabel: (r: any) => r.name },
    { key: 'due_date', label: 'Termin', type: 'date' },
    { key: 'priority', label: 'Priorität', type: 'select', options: O.priority },
    { key: 'status', label: 'Status', type: 'select', options: O.measure_status },
    { key: 'progress_pct', label: 'Fortschritt (%)', type: 'number', min: 0, max: 100 },
    { key: 'type', label: 'Art', type: 'select', options: O.measure_type, table: false },
    { key: 'completed_at', label: 'Erledigt am', type: 'date', table: false },
  ] as FieldDef[],
  framework: [
    { key: 'name', label: 'Name', required: true },
    { key: 'code', label: 'Kürzel', required: true },
    { key: 'publisher', label: 'Herausgeber' },
    { key: 'type', label: 'Art', type: 'select', options: O.framework_type, required: true },
    { key: 'jurisdiction', label: 'Geltungsraum' },
  ] as FieldDef[],
};

export const GROUP_PREFIX: Record<string, string> = { process: 'PRZ', information: 'INF', application: 'APP', system: 'SYS', infrastructure: 'INFRA' };

export function assetFields(): FieldDef[] {
  return [
    { key: 'name', label: 'Name', required: true },
    { key: 'asset_group_id', label: 'Gruppe', type: 'ref', ref: 'asset_group', refLabel: (r) => r.name, required: true },
    { key: 'asset_class_id', label: 'Klasse / Kategorie', type: 'ref', ref: 'asset_class', refLabel: (r) => r.name, refFilter: (r, v) => !v.asset_group_id || r.asset_group_id === v.asset_group_id },
    { key: 'description', label: 'Beschreibung', type: 'textarea' },
    { key: 'legal_entity_id', label: 'Gesellschaft', type: 'ref', ref: 'legal_entity', refLabel: (r) => r.name, required: true },
    { key: 'owner_id', label: 'Verantwortlich (Owner)', type: 'ref', ref: 'app_user', refLabel: (p) => p.display_name },
    { key: 'custodian_id', label: 'Betreuer/in (Custodian)', type: 'ref', ref: 'app_user', refLabel: (p) => p.display_name },
    { key: 'lifecycle_status', label: 'Lebenszyklus', type: 'select', options: O.lifecycle },
    { key: 'external_ref', label: 'Externe Referenz (CMDB-ID)' },
    { key: 'next_review_at', label: 'Nächste Überprüfung', type: 'date' },
  ];
}
