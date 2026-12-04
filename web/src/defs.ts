import type { FieldDef } from './components/fields';

export const CONTROL_STATUS = ['geplant', 'teilweise', 'umgesetzt', 'nicht anwendbar'];
export const CONTROL_TYPES = ['präventiv', 'detektiv', 'korrektiv'];
export const CONTROL_NATURE = ['organisatorisch', 'technisch', 'physisch', 'personell'];
export const RISK_STATUS = ['Entwurf', 'In Bewertung', 'Bewertet', 'In Behandlung', 'Akzeptiert', 'Geschlossen'];
export const TREATMENT = ['mindern', 'vermeiden', 'übertragen', 'akzeptieren'];
export const MEASURE_STATUS = ['offen', 'in Arbeit', 'erledigt', 'verworfen'];
export const PRIORITY = ['tief', 'mittel', 'hoch', 'kritisch'];
export const LIFECYCLE = ['in Planung', 'in Betrieb', 'in Ablösung', 'ausser Betrieb'];

const personRef = (key: string, label: string): FieldDef => ({ key, label, type: 'ref', ref: 'person', refLabel: (p) => p.name });
const leRef: FieldDef = { key: 'legal_entity_id', label: 'Gesellschaft', type: 'ref', ref: 'legal_entity', refLabel: (r) => r.name };

export const F = {
  legalEntity: [
    { key: 'name', label: 'Name', required: true },
    { key: 'short_name', label: 'Kurzname' },
    { key: 'parent_id', label: 'Übergeordnete Gesellschaft', type: 'ref', ref: 'legal_entity', refLabel: (r: any) => r.name },
    { key: 'industry', label: 'Branche' },
    { key: 'country', label: 'Land' },
    { key: 'group_importance', label: 'Bedeutung für die Gruppe', type: 'select', options: ['1', '2', '3'], description: '1 unterstützend, 2 wichtig, 3 geschäftskritisch' },
    { key: 'is_group_holding', label: 'Holding / Gruppenobergesellschaft', type: 'bool' },
    { key: 'notes', label: 'Bemerkungen', type: 'textarea', table: false },
  ] as FieldDef[],
  person: [
    { key: 'name', label: 'Name', required: true },
    { key: 'job_title', label: 'Funktion' },
    { key: 'email', label: 'E-Mail' },
    leRef,
  ] as FieldDef[],
  personRole: [
    personRef('person_id', 'Person'),
    { key: 'org_role_id', label: 'Rolle', type: 'ref', ref: 'org_role', refLabel: (r: any) => r.name },
    { ...leRef, description: 'leer = für die ganze Gruppe' },
    personRef('deputy_id', 'Stellvertretung'),
  ] as FieldDef[],
  orgRole: [
    { key: 'name', label: 'Rolle', required: true },
    { key: 'description', label: 'Aufgaben und Verantwortung', type: 'textarea' },
    { key: 'sort_order', label: 'Reihenfolge', type: 'number', table: false },
  ] as FieldDef[],
  hazard: [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Gefährdung', required: true },
    { key: 'category', label: 'Kategorie', type: 'select', options: ['Naturereignis / Umwelt', 'technisch', 'menschlich-vorsätzlich', 'menschlich-fahrlässig', 'organisatorisch'] },
    { key: 'description', label: 'Beschreibung', type: 'textarea', table: false },
    { key: 'source', label: 'Quelle' },
  ] as FieldDef[],
  scenario: [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Szenario', required: true },
    { key: 'description', label: 'Beschreibung', type: 'textarea' },
  ] as FieldDef[],
  impactCategory: [
    { key: 'name', label: 'Auswirkungskategorie', required: true },
    { key: 'description', label: 'Beschreibung', type: 'textarea' },
    { key: 'sort_order', label: 'Reihenfolge', type: 'number' },
  ] as FieldDef[],
  dimension: [
    { key: 'code', label: 'Kürzel', required: true },
    { key: 'name', label: 'Dimension', required: true },
    { key: 'scale_id', label: 'Skala', type: 'ref', ref: 'scale', refLabel: (r: any) => r.name, required: true },
    { key: 'inherits', label: 'Wird über Abhängigkeiten vererbt', type: 'bool' },
    { key: 'sort_order', label: 'Reihenfolge', type: 'number' },
  ] as FieldDef[],
  assetClass: [
    { key: 'group_id', label: 'Gruppe', type: 'ref', ref: 'asset_group', refLabel: (r: any) => r.name, required: true },
    { key: 'name', label: 'Klasse / Kategorie', required: true },
    { key: 'parent_id', label: 'Übergeordnete Klasse', type: 'ref', ref: 'asset_class', refLabel: (r: any) => r.name,
      refFilter: (r: any, v: any) => !v.group_id || r.group_id === v.group_id },
    { key: 'description', label: 'Beschreibung', type: 'textarea', table: false },
  ] as FieldDef[],
  relationType: [
    { key: 'name', label: 'Beziehung (vorwärts)', required: true, description: 'z.B. «läuft auf»' },
    { key: 'inverse_name', label: 'Beziehung (rückwärts)', description: 'z.B. «betreibt»' },
    { key: 'inherits_protection', label: 'Schutzbedarf wird entlang dieser Beziehung vererbt', type: 'bool' },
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
    { key: 'control_type', label: 'Art', type: 'select', options: CONTROL_TYPES },
    { key: 'nature', label: 'Typ', type: 'select', options: CONTROL_NATURE },
    personRef('owner_id', 'Control Owner'),
    { key: 'implementation_status', label: 'Umsetzungsstatus', type: 'select', options: CONTROL_STATUS },
    { key: 'acceptance_criteria', label: 'Akzeptanzkriterien', type: 'textarea', table: false, description: 'Wann gilt das Control als ausreichend umgesetzt?' },
    { key: 'test_frequency', label: 'Prüfrhythmus', type: 'select', options: ['monatlich', 'quartalsweise', 'halbjährlich', 'jährlich', 'alle 2 Jahre'], table: false },
  ] as FieldDef[],
  risk: [
    { key: 'title', label: 'Titel', required: true },
    leRef,
    { key: 'scenario_template_id', label: 'Szenario-Vorlage', type: 'ref', ref: 'scenario_template', refLabel: (r: any) => `${r.code ?? ''} ${r.name}` },
    { key: 'description', label: 'Szenario in Prosa (bezogen auf das Unternehmen)', type: 'textarea' },
    personRef('risk_owner_id', 'Risk Owner'),
    { key: 'status', label: 'Status', type: 'select', options: RISK_STATUS },
    { key: 'treatment_option', label: 'Behandlung', type: 'select', options: TREATMENT },
    { key: 'next_review_at', label: 'Nächste Überprüfung', type: 'date' },
  ] as FieldDef[],
  measure: [
    { key: 'title', label: 'Massnahme', required: true },
    { key: 'description', label: 'Beschreibung', type: 'textarea', table: false },
    leRef,
    personRef('responsible_id', 'Verantwortlich'),
    { key: 'due_date', label: 'Termin', type: 'date' },
    { key: 'priority', label: 'Priorität', type: 'select', options: PRIORITY },
    { key: 'status', label: 'Status', type: 'select', options: MEASURE_STATUS },
    { key: 'progress_pct', label: 'Fortschritt (%)', type: 'number', min: 0, max: 100 },
    { key: 'measure_type', label: 'Art', type: 'select', options: ['Neues Control', 'Verbesserung', 'Korrektur'], table: false },
    { key: 'risk_id', label: 'Risiko', type: 'ref', ref: 'risk', table: false },
    { key: 'control_id', label: 'Control', type: 'ref', ref: 'control', table: false },
    { key: 'asset_id', label: 'Schutzobjekt', type: 'ref', ref: 'asset', table: false },
  ] as FieldDef[],
};

export function assetFields(): FieldDef[] {
  return [
    { key: 'name', label: 'Name', required: true },
    { key: 'group_id', label: 'Gruppe', type: 'ref', ref: 'asset_group', refLabel: (r) => r.name, required: true },
    { key: 'class_id', label: 'Klasse / Kategorie', type: 'ref', ref: 'asset_class', refLabel: (r) => r.name, refFilter: (r, v) => !v.group_id || r.group_id === v.group_id },
    { key: 'description', label: 'Beschreibung', type: 'textarea' },
    { key: 'legal_entity_id', label: 'Gesellschaft', type: 'ref', ref: 'legal_entity', refLabel: (r) => r.name },
    { key: 'owner_id', label: 'Verantwortlich (Owner)', type: 'ref', ref: 'person', refLabel: (p) => p.name },
    { key: 'lifecycle_status', label: 'Lebenszyklus', type: 'select', options: LIFECYCLE },
  ];
}
