import type { ComponentType } from 'react';
import {
  IconDashboard, IconBox, IconAlertTriangle, IconHeartbeat, IconShieldCheck, IconBook, IconChecklist, IconGridDots, IconMessages, IconTable, IconRadar, IconDatabase, IconSettings,
} from '@tabler/icons-react';

export interface Module { key: string; to: string; label: string; icon: ComponentType<{ size?: number | string; stroke?: number }>; description: string; fixed?: boolean }

/** Funktionen der Menueleiste; key bleibt stabil (gespeichert in den Einstellungen) */
export const MODULES: Module[] = [
  { key: 'uebersicht', to: '/', label: 'Übersicht', icon: IconDashboard, description: 'Cockpit mit Kennzahlen und Risikolage' },
  { key: 'schutzobjekte', to: '/schutzobjekte', label: 'Schutzobjekte', icon: IconBox, description: 'Prozesse, Informationen, Applikationen, Systeme, Infrastruktur' },
  { key: 'controls', to: '/controls', label: 'Controls', icon: IconShieldCheck, description: 'Eigene Controls und Umsetzung je Schutzobjekt' },
  { key: 'risiken', to: '/risiken', label: 'Risiken', icon: IconAlertTriangle, description: 'Risikoanalysen, Bewertung, Akzeptanz' },
  { key: 'bia', to: '/bia', label: 'BIA', icon: IconHeartbeat, description: 'Business Impact Analyse' },
  { key: 'interviews', to: '/interviews', label: 'Interviews', icon: IconMessages, description: 'Gap-Analyse im Gespräch' },
  { key: 'assessments', to: '/assessments', label: 'Assessments', icon: IconRadar, description: 'Reifegrad, z.B. IKT-Minimalstandard, IT/OT' },
  { key: 'massnahmen', to: '/massnahmen', label: 'Massnahmen', icon: IconChecklist, description: 'Massnahmen aus allen Quellen' },
  { key: 'kataloge', to: '/kataloge', label: 'Kataloge und SoA', icon: IconBook, description: 'Normkataloge, Import, Erklärung zur Anwendbarkeit' },
  { key: 'erfuellungsmatrix', to: '/erfuellungsmatrix', label: 'Erfüllungsmatrix', icon: IconGridDots, description: 'Controls × Schutzobjekte' },
  { key: 'gefaehrdungsmatrix', to: '/gefaehrdungsmatrix', label: 'Gefährdungsmatrix', icon: IconTable, description: 'Anforderungen × Gefährdungen' },
  { key: 'stammdaten', to: '/stammdaten', label: 'Stammdaten', icon: IconDatabase, description: 'Organisation, Rollen, Risikomodell, Klassen, BCM, Berichte' },
];

/** immer sichtbar, unten in der Menueleiste */
export const SETTINGS_MODULE: Module = { key: 'einstellungen', to: '/einstellungen', label: 'Einstellungen', icon: IconSettings, description: 'Darstellung, Menü, Organisation', fixed: true };

export const moduleForPath = (path: string) => [SETTINGS_MODULE, ...MODULES].find((m) => (m.to === '/' ? path === '/' : path.startsWith(m.to)))
  ?? (path.startsWith('/verwaltung') ? SETTINGS_MODULE : undefined);
