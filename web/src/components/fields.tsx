import { useEffect, useState, type ReactNode } from 'react';
import { Button, Checkbox, Group, Modal, NumberInput, Select, Stack, TextInput, Textarea, ColorInput, Text } from '@mantine/core';
import { get, post, put, run } from '../api';

export type FieldType = 'text' | 'textarea' | 'number' | 'select' | 'ref' | 'date' | 'bool' | 'color' | 'list';

export interface FieldDef {
  key: string;
  label: string;
  type?: FieldType;
  options?: (string | { value: string; label: string })[];
  ref?: string;                                // Entitaet fuer Auswahl
  refLabel?: (row: any) => string;
  refFilter?: (row: any, values: Record<string, any>) => boolean;
  required?: boolean;
  table?: boolean;                             // in Tabelle zeigen (Standard: true)
  description?: string;
  min?: number;
  max?: number;
}

// Einfacher Cache fuer Auswahllisten
const cache = new Map<string, Promise<any[]>>();
export function invalidateRefs(entity?: string) {
  if (entity) cache.delete(entity); else cache.clear();
}
export function loadRef(entity: string) {
  if (!cache.has(entity)) cache.set(entity, get<any[]>(`/api/e/${entity}`).catch((e) => { cache.delete(entity); throw e; }));
  return cache.get(entity)!;
}
export function useRef(entity: string | undefined) {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { if (entity) loadRef(entity).then(setRows).catch(() => setRows([])); }, [entity]);
  return rows;
}

export const defaultLabel = (r: any) => [r.ref_code ?? r.code, r.name ?? r.display_name ?? r.title ?? r.label].filter(Boolean).join(' ');

export function FieldInput({ f, value, onChange, values }: { f: FieldDef; value: any; onChange: (v: any) => void; values: Record<string, any> }) {
  const rows = useRef(f.type === 'ref' ? f.ref : undefined);
  const common = { label: f.label, required: f.required, description: f.description };
  switch (f.type ?? 'text') {
    case 'textarea':
      return <Textarea {...common} autosize minRows={3} maxRows={12} value={value ?? ''} onChange={(e) => onChange(e.currentTarget.value)} />;
    case 'number':
      return <NumberInput {...common} min={f.min} max={f.max} value={value ?? ''} onChange={(v) => onChange(v === '' ? null : Number(v))} />;
    case 'select':
      return <Select {...common} clearable data={f.options ?? []} value={value !== null && value !== undefined ? String(value) : null} onChange={onChange} />;
    case 'ref': {
      const data = rows.filter((r) => !f.refFilter || f.refFilter(r, values)).map((r) => ({ value: r.id, label: (f.refLabel ?? defaultLabel)(r) }));
      return <Select {...common} searchable clearable data={data} value={value ?? null} onChange={onChange} nothingFoundMessage="Keine Treffer" />;
    }
    case 'date':
      return <TextInput {...common} type="date" value={value ? String(value).slice(0, 10) : ''} onChange={(e) => onChange(e.currentTarget.value || null)} />;
    case 'bool':
      return <Checkbox mt="md" label={f.label} description={f.description} checked={!!value} onChange={(e) => onChange(e.currentTarget.checked)} />;
    case 'color':
      return <ColorInput {...common} value={value ?? ''} onChange={onChange} />;
    case 'list':
      return <TextInput {...common} value={Array.isArray(value) ? value.join(', ') : value ?? ''}
        onChange={(e) => { const t = e.currentTarget.value; onChange(t.endsWith(',') || t.endsWith(', ') ? t : t.split(',').map((x) => x.trim()).filter(Boolean)); }}
        onBlur={(e) => onChange(e.currentTarget.value.split(',').map((x) => x.trim()).filter(Boolean))} />;
    default:
      return <TextInput {...common} value={value ?? ''} onChange={(e) => onChange(e.currentTarget.value)} />;
  }
}

/** Anzeige eines Feldwerts in Tabellen */
export function FieldValue({ f, value }: { f: FieldDef; value: any }) {
  const rows = useRef(f.type === 'ref' ? f.ref : undefined);
  if (value === null || value === undefined || value === '') return <Text c="dimmed" size="sm">–</Text>;
  if (f.type === 'ref') {
    const r = rows.find((x) => x.id === value);
    return <Text size="sm">{r ? (f.refLabel ?? defaultLabel)(r) : '…'}</Text>;
  }
  if (Array.isArray(value)) return <Text size="sm" lineClamp={2}>{value.join(', ')}</Text>;
  if (f.type === 'bool') return <Text size="sm">{value ? 'ja' : 'nein'}</Text>;
  if (f.type === 'select') {
    const o = f.options?.find((x) => (typeof x === 'string' ? x : x.value) === String(value));
    return <Text size="sm">{o && typeof o !== 'string' ? o.label : String(value)}</Text>;
  }
  if (f.type === 'color') return <div style={{ width: 18, height: 18, borderRadius: 4, background: value }} />;
  if (f.type === 'date') return <Text size="sm">{formatDate(value)}</Text>;
  const s = String(value);
  return <Text size="sm" lineClamp={2}>{s}</Text>;
}

export function formatDate(v: any) {
  if (!v) return '';
  const d = new Date(v);
  return isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('de-CH');
}

/** Modal zum Erfassen oder Bearbeiten eines Objekts der generischen API */
export function EntityModal({ entity, fields, opened, onClose, initial, onSaved, title, fixed, note }: {
  entity: string; fields: FieldDef[]; opened: boolean; onClose: () => void; initial?: any; onSaved?: (row: any) => void;
  title?: string; fixed?: Record<string, any>; note?: ReactNode;
}) {
  const [values, setValues] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (opened) setValues({ ...(initial ?? {}) }); }, [opened, initial]);
  const save = async () => {
    const missing = fields.filter((f) => f.required && (values[f.key] === undefined || values[f.key] === null || values[f.key] === ''));
    if (missing.length) { alertMissing(missing); return; }
    setBusy(true);
    const body: Record<string, any> = { ...fixed };
    for (const f of fields) body[f.key] = values[f.key] ?? null;
    let saved: any;
    const ok = await run(async () => {
      saved = initial?.id ? await put(`/api/e/${entity}/${initial.id}`, body) : await post(`/api/e/${entity}`, body);
    });
    setBusy(false);
    if (ok) { invalidateRefs(entity); onSaved?.(saved); onClose(); }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={title ?? (initial?.id ? 'Bearbeiten' : 'Neu erfassen')} size="lg">
      <Stack gap="sm">
        {!initial?.id && note}
        {fields.map((f) => (
          <FieldInput key={f.key} f={f} value={values[f.key]} values={values} onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))} />
        ))}
        <Group justify="flex-end" mt="md">
          <Button variant="default" onClick={onClose}>Abbrechen</Button>
          <Button onClick={save} loading={busy}>Speichern</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function alertMissing(missing: FieldDef[]) {
  run(async () => { throw new Error(`Bitte ausfüllen: ${missing.map((m) => m.label).join(', ')}`); });
}
