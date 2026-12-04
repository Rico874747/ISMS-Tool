import { useCallback, useEffect, useState } from 'react';
import { notifications } from '@mantine/notifications';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = any>(url: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    credentials: 'same-origin',
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (res.status === 401 && !url.includes('/auth/')) window.location.href = '/login';
    throw new ApiError(res.status, data?.error ?? `Fehler ${res.status}`);
  }
  return data as T;
}

export const get = <T = any>(url: string) => api<T>(url);
export const post = <T = any>(url: string, body?: unknown) => api<T>(url, { method: 'POST', body: body ?? {} });
export const put = <T = any>(url: string, body: unknown) => api<T>(url, { method: 'PUT', body });
export const del = <T = any>(url: string) => api<T>(url, { method: 'DELETE' });

export function notifyError(e: unknown) {
  notifications.show({ color: 'red', title: 'Fehler', message: e instanceof Error ? e.message : String(e) });
}
export function notifyOk(message: string) {
  notifications.show({ color: 'green', message });
}

/** Laedt Daten von url; reload() laedt neu. url null = nicht laden. */
export function useApi<T = any>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setLoading(true);
    get<T>(url).then((d) => { if (alive) setData(d); }).catch(notifyError).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [url, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, reload, setData };
}

/** Hilfsfunktion: Aktion ausfuehren, Fehler melden, danach optional neu laden. */
export async function run(fn: () => Promise<unknown>, after?: () => void, okMessage?: string) {
  try {
    await fn();
    if (okMessage) notifyOk(okMessage);
    after?.();
    return true;
  } catch (e) {
    notifyError(e);
    return false;
  }
}
