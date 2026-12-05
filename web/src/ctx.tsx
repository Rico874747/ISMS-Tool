import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { get } from './api';

export interface Me {
  user: { id: string; email: string; display_name: string };
  tenantId: string;
  role: string;
  tenants: { id: string; name: string; role: string; type: string; structure?: 'group' | 'single' }[];
  tenant?: { id: string; name: string; role: string; type: string; structure?: 'group' | 'single' };
  aiEnabled: boolean;
  aiReason?: string | null;
}

interface Ctx {
  me: Me | null;
  setMe: (m: Me | null) => void;
  le: string | null;           // gewaehlte Gesellschaft, null = konsolidierte Sicht
  setLe: (id: string | null) => void;
  canWrite: boolean;
  leQuery: string;             // "?le=..." oder ""
}

const AppCtx = createContext<Ctx>(null as unknown as Ctx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [le, setLeState] = useState<string | null>(localStorage.getItem('isms_le'));
  useEffect(() => { get<Me>('/api/auth/me').then(setMe).catch(() => setMe(null)).finally(() => setReady(true)); }, []);
  const setLe = (id: string | null) => { setLeState(id); if (id) localStorage.setItem('isms_le', id); else localStorage.removeItem('isms_le'); };
  if (!ready) return null;
  return (
    <AppCtx.Provider value={{ me, setMe, le, setLe, canWrite: !!me && me.role !== 'reader', leQuery: le ? `?le=${le}` : '' }}>
      {children}
    </AppCtx.Provider>
  );
}

export const useApp = () => useContext(AppCtx);
