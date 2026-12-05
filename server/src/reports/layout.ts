// Berichtsvorlagen: Aufbau der Einstellungen, Vorgaben und Bereinigung

export type FooterField = 'text_date' | 'text' | 'date' | 'confidentiality' | 'page' | 'title' | 'tenant' | 'custom' | 'none';
export type HeaderText = 'tenant_title' | 'tenant' | 'title' | 'custom' | 'none';
export type ProductNote = 'both' | 'logo' | 'slogan' | 'none';

export interface Layout {
  page: { size: 'A4' | 'LETTER'; margins: 'narrow' | 'normal' | 'wide' };
  cover: { enabled: boolean; logo: 'left' | 'right' | 'both' | 'none'; logo_height: number; show_facts: boolean; distribution: string | null; version_label: string | null };
  header: { enabled: boolean; logo_left_id: string | null; logo_right_id: string | null; logo_left_height: number; logo_right_height: number; text: HeaderText; custom_text: string | null; line: boolean; first_page: boolean };
  footer: { enabled: boolean; left: FooterField; center: FooterField; right: FooterField; text: string | null; custom_text: string | null; product_note: ProductNote; line: boolean };
  style: { primary: string; accent: string; font: 'default' | 'custom'; font_regular_id: string | null; font_bold_id: string | null; font_size: number; table: 'zebra' | 'lines' | 'grid' };
  issuer: { name: string | null; details: string | null };
  content: { facts: boolean; watermark_draft: boolean; sections: Record<string, Record<string, boolean>> };
}

export const DEFAULT_LAYOUT: Layout = {
  page: { size: 'A4', margins: 'normal' },
  cover: { enabled: false, logo: 'left', logo_height: 70, show_facts: true, distribution: null, version_label: null },
  header: { enabled: true, logo_left_id: null, logo_right_id: null, logo_left_height: 38, logo_right_height: 38, text: 'tenant_title', custom_text: null, line: true, first_page: true },
  footer: { enabled: true, left: 'text_date', center: 'confidentiality', right: 'page', text: null, custom_text: null, product_note: 'both', line: true },
  style: { primary: '#0F2A44', accent: '#14B8A6', font: 'default', font_regular_id: null, font_bold_id: null, font_size: 9, table: 'zebra' },
  issuer: { name: null, details: null },
  content: { facts: true, watermark_draft: true, sections: {} },
};

/** Abschnitte je Berichtsart, die sich ein- und ausblenden lassen */
export const SECTIONS: Record<string, [string, string][]> = {
  risk_report: [['overview', 'Übersicht mit Kennzahlen'], ['heatmap', 'Heatmap'], ['top', 'Top-Risiken bzw. Register'], ['trend', 'Entwicklung'], ['acceptances', 'Akzeptierte Restrisiken'], ['signatures', 'Kenntnisnahme (Unterschriften)']],
  risk_sheet: [['scenario', 'Risikoszenario'], ['assessment', 'Bewertung'], ['heatmap', 'Heatmap'], ['impacts', 'Auswirkungen'], ['assets', 'Schutzobjekte'], ['hazards', 'Gefährdungen'], ['controls', 'Controls'], ['measures', 'Massnahmen'], ['acceptance', 'Restrisiko-Akzeptanz'], ['signatures', 'Unterschriften']],
  soa: [['kpis', 'Kennzahlen'], ['signatures', 'Freigabe (Unterschriften)']],
  interview: [['kpis', 'Kennzahlen'], ['notes', 'Notizen'], ['items', 'Ergebnis je Prüfpunkt'], ['measures', 'Massnahmen'], ['signatures', 'Bestätigung (Unterschriften)']],
  measures: [['kpis', 'Kennzahlen']],
  bia: [['kpis', 'Kennzahlen'], ['process', 'Geschäftsprozess'], ['resources', 'Ressourcen'], ['impacts', 'Schadensanalyse'], ['parameters', 'Wiederanlaufparameter'], ['strategy', 'Notfallstrategie'], ['procedure', 'Notfallablauf'], ['signatures', 'Prüfung und Genehmigung (Unterschriften)']],
  bia_overview: [['kpis', 'Kennzahlen']],
  maturity: [['kpis', 'Kennzahlen'], ['method', 'Bewertungsmethode und Skala'], ['overview', 'Gesamtreife mit Netzdiagramm'], ['functions', 'Funktionen mit Netzdiagrammen'], ['activities', 'Bewertung je Aktivität'], ['measures', 'Massnahmen'], ['signatures', 'Bestätigung (Unterschriften)']],
  maturity_consolidated: [['kpis', 'Kennzahlen'], ['areas', 'Bereiche'], ['overview', 'Gesamtreife je Funktion'], ['functions', 'Funktionen mit Netzdiagrammen'], ['deviations', 'Abweichungen'], ['signatures', 'Bestätigung (Unterschriften)']],
};

export const REPORT_TYPES: Record<string, string> = {
  risk_report: 'Risikobericht', risk_sheet: 'Risiko-Detailblatt', soa: 'SoA', interview: 'Interview-Bericht', measures: 'Massnahmenliste', bia: 'BIA-Bericht', bia_overview: 'BIA-Übersicht', maturity: 'Assessment-Bericht', maturity_consolidated: 'Konsolidiertes Assessment',
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const str = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null);
const num = (v: unknown, min: number, max: number, d: number) => { const n = Number(v); return Number.isFinite(n) && v !== null && v !== '' ? Math.min(max, Math.max(min, Math.round(n))) : d; };
export const LOGO_LIMITS = { header: [16, 80], cover: [30, 140] } as const;
const FIELDS: FooterField[] = ['text_date', 'text', 'date', 'confidentiality', 'page', 'title', 'tenant', 'custom', 'none'];

/** Gespeicherte (ggf. unvollstaendige) Einstellungen mit Vorgaben ergaenzen und bereinigen */
export function normalizeLayout(raw: any): Layout {
  const r = raw ?? {};
  const d = DEFAULT_LAYOUT;
  const sections: Record<string, Record<string, boolean>> = {};
  for (const [type, list] of Object.entries(SECTIONS)) {
    sections[type] = {};
    for (const [k] of list) sections[type][k] = bool(r.content?.sections?.[type]?.[k], true);
  }
  return {
    page: { size: pick(r.page?.size, ['A4', 'LETTER'] as const, d.page.size), margins: pick(r.page?.margins, ['narrow', 'normal', 'wide'] as const, d.page.margins) },
    cover: { enabled: bool(r.cover?.enabled, d.cover.enabled), logo: pick(r.cover?.logo, ['left', 'right', 'both', 'none'] as const, d.cover.logo),
      logo_height: num(r.cover?.logo_height, LOGO_LIMITS.cover[0], LOGO_LIMITS.cover[1], d.cover.logo_height),
      show_facts: bool(r.cover?.show_facts, true), distribution: str(r.cover?.distribution, 1000), version_label: str(r.cover?.version_label, 100) },
    header: { enabled: bool(r.header?.enabled, true), logo_left_id: uuid(r.header?.logo_left_id), logo_right_id: uuid(r.header?.logo_right_id),
      logo_left_height: num(r.header?.logo_left_height, LOGO_LIMITS.header[0], LOGO_LIMITS.header[1], d.header.logo_left_height),
      logo_right_height: num(r.header?.logo_right_height, LOGO_LIMITS.header[0], LOGO_LIMITS.header[1], d.header.logo_right_height),
      text: pick(r.header?.text, ['tenant_title', 'tenant', 'title', 'custom', 'none'] as const, d.header.text), custom_text: str(r.header?.custom_text, 200),
      line: bool(r.header?.line, true), first_page: bool(r.header?.first_page, true) },
    footer: { enabled: bool(r.footer?.enabled, true), left: pick(r.footer?.left, FIELDS, d.footer.left), center: pick(r.footer?.center, FIELDS, d.footer.center),
      right: pick(r.footer?.right, FIELDS, d.footer.right), text: str(r.footer?.text, 300), custom_text: str(r.footer?.custom_text, 300),
      product_note: pick(r.footer?.product_note, ['both', 'logo', 'slogan', 'none'] as const, d.footer.product_note), line: bool(r.footer?.line, true) },
    style: { primary: HEX.test(r.style?.primary) ? r.style.primary : d.style.primary, accent: HEX.test(r.style?.accent) ? r.style.accent : d.style.accent,
      font: pick(r.style?.font, ['default', 'custom'] as const, 'default'), font_regular_id: uuid(r.style?.font_regular_id), font_bold_id: uuid(r.style?.font_bold_id),
      font_size: Math.min(12, Math.max(7, Number(r.style?.font_size) || d.style.font_size)), table: pick(r.style?.table, ['zebra', 'lines', 'grid'] as const, 'zebra') },
    issuer: { name: str(r.issuer?.name, 200), details: str(r.issuer?.details, 1000) },
    content: { facts: bool(r.content?.facts, true), watermark_draft: bool(r.content?.watermark_draft, true), sections },
  };
}

/** Bild- und Schrift-IDs, die eine Vorlage verwendet */
export function layoutAssetIds(l: Layout) {
  return [l.header.logo_left_id, l.header.logo_right_id, l.style.font_regular_id, l.style.font_bold_id].filter(Boolean) as string[];
}
