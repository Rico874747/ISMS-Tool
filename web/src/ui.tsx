import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useMantineColorScheme } from '@mantine/core';
import { get, put } from './api';
import { isDaylight } from './sun';

export type Theme = 'light' | 'dark' | 'system' | 'sun';
export interface UiSettings {
  theme: Theme;
  location: { name: string; lat: number; lon: number };
  density: 'normal' | 'compact';
  fontScale: number;
  nav: { mode: 'full' | 'icons' | 'auto'; hidden: string[]; favorites: string[]; order: string[] };
}
export const DEFAULT_UI: UiSettings = {
  theme: 'light', location: { name: 'Bern', lat: 46.948, lon: 7.4474 }, density: 'normal', fontScale: 1,
  nav: { mode: 'full', hidden: [], favorites: [], order: [] },
};

interface UiCtx { ui: UiSettings; tenantHidden: string[]; save: (patch: Partial<UiSettings>) => Promise<void>; saveTenant: (hidden: string[]) => Promise<void> }
const Ctx = createContext<UiCtx>({ ui: DEFAULT_UI, tenantHidden: [], save: async () => undefined, saveTenant: async () => undefined });

/** Einstellungen laden (lokal zwischengespeichert, damit das Thema ohne Flackern startet) und Thema anwenden */
export function UiProvider({ children }: { children: ReactNode }) {
  const cached = (() => { try { return JSON.parse(localStorage.getItem('lueg_ui') ?? 'null'); } catch { return null; } })();
  const [ui, setUi] = useState<UiSettings>({ ...DEFAULT_UI, ...(cached ?? {}) });
  const [tenantHidden, setTenantHidden] = useState<string[]>([]);
  useEffect(() => {
    get<{ user: UiSettings; tenantHidden: string[] }>('/api/ui-settings').then((d) => { setUi(d.user); setTenantHidden(d.tenantHidden); localStorage.setItem('lueg_ui', JSON.stringify(d.user)); }).catch(() => undefined);
  }, []);
  const save = useCallback(async (patch: Partial<UiSettings>) => {
    const next = { ...ui, ...patch, nav: { ...ui.nav, ...(patch.nav ?? {}) } };
    setUi(next);
    localStorage.setItem('lueg_ui', JSON.stringify(next));
    await put('/api/ui-settings', next);
  }, [ui]);
  const saveTenant = useCallback(async (hidden: string[]) => { setTenantHidden(hidden); await put('/api/ui-settings/tenant', { hidden }); }, []);
  return <Ctx.Provider value={{ ui, tenantHidden, save, saveTenant }}><ThemeSync ui={ui} />{children}</Ctx.Provider>;
}

function ThemeSync({ ui }: { ui: UiSettings }) {
  const { setColorScheme } = useMantineColorScheme();
  useEffect(() => {
    const apply = () => {
      if (ui.theme === 'sun') setColorScheme(isDaylight(new Date(), ui.location.lat, ui.location.lon) ? 'light' : 'dark');
      else setColorScheme(ui.theme === 'system' ? 'auto' : ui.theme);
    };
    apply();
    const t = ui.theme === 'sun' ? window.setInterval(apply, 60_000) : undefined;
    return () => window.clearInterval(t);
  }, [ui.theme, ui.location.lat, ui.location.lon, setColorScheme]);
  useEffect(() => {
    document.documentElement.style.fontSize = `${Math.round(16 * ui.fontScale)}px`;
    document.documentElement.dataset.density = ui.density;
  }, [ui.fontScale, ui.density]);
  return null;
}

export const useUi = () => useContext(Ctx);
