import { useMemo, useState } from 'react';
import { ActionIcon, Badge, Button, CloseButton, Group, Menu, MultiSelect, Paper, Select, SimpleGrid, Stack, TagsInput, Text, Title, Tooltip } from '@mantine/core';
import { IconFilter, IconLock, IconPlus } from '@tabler/icons-react';
import { put, run, useApi } from '../api';
import { label } from '../defs';

/** Deutsche Bezeichnungen fuer die Katalog-Attribute (Werte bleiben im Original gespeichert) */
const ISO_DIM: Record<string, string> = {
  'Control type': 'Control-Typ (Katalog)', 'Information security properties': 'Schutzziele', 'Cybersecurity concepts': 'Cybersecurity-Konzepte',
  'Operational capabilities': 'Operative Fähigkeiten', 'Security domains': 'Sicherheitsdomänen',
};
const ISO_VAL: Record<string, string> = {
  Preventive: 'präventiv', Detective: 'detektiv', Corrective: 'korrektiv',
  Confidentiality: 'Vertraulichkeit', Integrity: 'Integrität', Availability: 'Verfügbarkeit',
  Identify: 'Identify (Identifizieren)', Protect: 'Protect (Schützen)', Detect: 'Detect (Erkennen)', Respond: 'Respond (Reagieren)', Recover: 'Recover (Wiederherstellen)',
  Governance: 'Governance', Asset_management: 'Asset-Management', Information_protection: 'Informationsschutz', Human_resource_security: 'Personalsicherheit',
  Physical_security: 'Physische Sicherheit', System_and_network_security: 'System- und Netzwerksicherheit', Application_security: 'Anwendungssicherheit',
  Secure_configuration: 'Sichere Konfiguration', Identity_and_access_management: 'Identitäts- und Zugangsmanagement',
  Threat_and_vulnerability_management: 'Bedrohungs- und Schwachstellenmanagement', Continuity: 'Kontinuität', Supplier_relationships_security: 'Lieferantensicherheit',
  Legal_and_compliance: 'Recht und Compliance', Information_security_event_management: 'Management von Sicherheitsereignissen',
  Information_security_assurance: 'Informationssicherheits-Assurance',
  Governance_and_Ecosystem: 'Governance und Ökosystem', Protection: 'Schutz', Defence: 'Verteidigung', Resilience: 'Resilienz',
};
const MODEL_LABELS: Record<string, string> = { origin: 'control_origin', status: 'control_status', type: 'control_type', nature: 'control_nature' };

export const isoDimLabel = (d: string) => ISO_DIM[d] ?? d;
export const isoValLabel = (v: string) => ISO_VAL[v] ?? v.replace(/_/g, ' ');

export interface Facet { key: string; label: string; group: string; values: { value: string; label: string; count: number }[] }

/** Bezeichnungen der Filter-Dimensionen und -Werte ins Deutsche */
export function localizeFacets(facets: Facet[]): Facet[] {
  return facets.map((f) => {
    if (f.key.startsWith('iso:')) return { ...f, label: isoDimLabel(f.label), values: f.values.map((v) => ({ ...v, label: isoValLabel(v.value) })) };
    const lg = MODEL_LABELS[f.key];
    if (lg) return { ...f, values: f.values.map((v) => ({ ...v, label: label(lg as any, v.value) || v.label })) };
    return f;
  });
}

export const CONTROL_GROUPS: { key: string; label: string }[] = [
  { key: 'catalog', label: 'Aus dem Katalog (schreibgeschützt)' }, { key: 'model', label: 'Aus dem Modell' }, { key: 'custom', label: 'Eigene Attribute' },
];

export type Filters = Record<string, string[]>;

/** Filterzeile: Dimensionen hinzufügen, je Dimension Mehrfachauswahl (oder), zwischen Dimensionen und */
export function ControlFilterBar({ facets, filters, onChange, groups = CONTROL_GROUPS }: { facets: Facet[]; filters: Filters; onChange: (f: Filters) => void; groups?: { key: string; label: string }[] }) {
  const active = Object.keys(filters);
  const byKey = new Map(facets.map((f) => [f.key, f]));
  return (
    <Group gap="xs" align="flex-end">
      <Menu shadow="md" width={300} position="bottom-start">
        <Menu.Target><Button variant="light" leftSection={<IconFilter size={16} />}>Filter hinzufügen</Button></Menu.Target>
        <Menu.Dropdown mah={420} style={{ overflowY: 'auto' }}>
          {groups.map((g) => {
            const list = facets.filter((f) => f.group === g.key && !active.includes(f.key));
            if (!list.length) return null;
            return (
              <div key={g.key}>
                <Menu.Label>{g.label}</Menu.Label>
                {list.map((f) => <Menu.Item key={f.key} onClick={() => onChange({ ...filters, [f.key]: [] })}>{f.label}</Menu.Item>)}
              </div>
            );
          })}
        </Menu.Dropdown>
      </Menu>
      {active.map((k) => {
        const f = byKey.get(k);
        if (!f) return null;
        return (
          <Group key={k} gap={2} wrap="nowrap" align="flex-end">
            <MultiSelect size="xs" w={240} label={<Group gap={4}>{f.group === 'catalog' && <IconLock size={11} />}{f.label}</Group>} aria-label={`Filter ${f.label}`}
              placeholder="Werte wählen" searchable clearable value={filters[k]} autoFocus={!filters[k].length}
              data={f.values.filter((v) => v.count > 0 || filters[k].includes(v.value)).map((v) => ({ value: v.value, label: `${v.label} (${v.count})` }))}
              onChange={(vals) => onChange({ ...filters, [k]: vals })} />
            <CloseButton size="sm" mb={4} aria-label={`Filter ${f.label} entfernen`} onClick={() => { const n = { ...filters }; delete n[k]; onChange(n); }} />
          </Group>
        );
      })}
      {active.length > 0 && <Button variant="subtle" size="xs" onClick={() => onChange({})}>Alle Filter entfernen</Button>}
    </Group>
  );
}

/** Filter anwenden: je Dimension mindestens ein Wert (oder), alle Dimensionen (und) */
export function matchesFilters(attrs: Record<string, string[]> | undefined, filters: Filters) {
  return Object.entries(filters).every(([k, vals]) => !vals.length || (attrs?.[k] ?? []).some((v) => vals.includes(v)));
}

/** Filter in der Adresse (z.B. ?f=iso:Control type=Preventive|Detective;custom:...=hoch) */
export const encodeFilters = (f: Filters) => Object.entries(f).map(([k, v]) => `${k}=${v.join('|')}`).join(';');
export function decodeFilters(s: string | null): Filters {
  if (!s) return {};
  return Object.fromEntries(s.split(';').filter(Boolean).map((p) => { const i = p.lastIndexOf('='); return [p.slice(0, i), p.slice(i + 1).split('|').filter(Boolean)]; }));
}

/** Eigene Attribute bearbeiten (Control oder Massnahme) */
export function CustomAttributeEditor({ url, canWrite, dims, reload }: { url: string; canWrite: boolean; dims: any[]; reload: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const save = async (dimId: string, values: string[]) => {
    setBusy(dimId);
    await run(() => put(`${url}/${dimId}`, { values }), reload);
    setBusy(null);
  };
  return (
    <>
      {dims.map((d: any) => {
        const common = { size: 'xs' as const, label: d.name, description: d.description ?? undefined, disabled: !canWrite || busy === d.id };
        if (!d.options.length) return <TagsInput key={d.id} {...common} aria-label={d.name} value={d.values} maxTags={d.multi ? undefined : 1} onChange={(v) => save(d.id, v)} />;
        return d.multi
          ? <MultiSelect key={d.id} {...common} aria-label={d.name} data={d.options} value={d.values} searchable clearable onChange={(v) => save(d.id, v)} />
          : <Select key={d.id} {...common} aria-label={d.name} data={d.options} value={d.values[0] ?? null} clearable onChange={(v) => save(d.id, v ? [v] : [])} />;
      })}
      {!dims.length && <Text size="xs" c="dimmed">Noch keine eigenen Attribute definiert (Stammdaten › Attribute)</Text>}
    </>
  );
}

/** Attribute am Control: Katalog schreibgeschuetzt, eigene Attribute bearbeitbar */
export function ControlAttributesPanel({ controlId, canWrite }: { controlId: string; canWrite: boolean }) {
  const { data, reload } = useApi<any>(`/api/controls/${controlId}/attributes`);
  const custom = useMemo(() => data?.custom ?? [], [data]);
  if (!data) return null;
  return (
    <Paper withBorder p="md">
      <Title order={4} mb="xs">Attribute</Title>
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
        <Stack gap={6}>
          <Group gap={4}><IconLock size={14} /><Text size="sm" fw={600}>Aus dem Katalog</Text></Group>
          {data.catalog.map((a: any) => (
            <Group key={a.dimension} gap={4} align="flex-start" wrap="nowrap">
              <Text size="xs" c="dimmed" w={160} style={{ flexShrink: 0 }}>{isoDimLabel(a.dimension)}</Text>
              <Group gap={4}>{a.values.map((v: string) => <Badge key={v} size="sm" variant="light" color="indigo">{isoValLabel(v)}</Badge>)}</Group>
            </Group>
          ))}
          {!data.catalog.length && <Text size="xs" c="dimmed">Keine Katalog-Attribute (eigenes Control ohne Normbezug)</Text>}
        </Stack>
        <Stack gap={6}>
          <Group gap={4} justify="space-between"><Text size="sm" fw={600}>Eigene Attribute</Text>
            <Tooltip label="Dimensionen pflegen Sie unter Stammdaten › Attribute; sie gelten für alle Mandanten"><ActionIcon variant="subtle" size="sm" component="a" href="/stammdaten/attribute"><IconPlus size={14} /></ActionIcon></Tooltip></Group>
          <CustomAttributeEditor url={`/api/controls/${controlId}/attributes`} canWrite={canWrite} dims={custom} reload={reload} />
        </Stack>
      </SimpleGrid>
    </Paper>
  );
}
