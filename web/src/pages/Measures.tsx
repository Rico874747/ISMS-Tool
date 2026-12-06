import { useMemo, useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { ActionIcon, Badge, Button, Group, Modal, Paper, Progress, Stack, Table, Text, TextInput, Title, Tooltip } from '@mantine/core';
import { IconAdjustmentsHorizontal, IconPencil, IconPlus, IconSearch } from '@tabler/icons-react';
import { useSearchParams } from 'react-router-dom';
import { useApi } from '../api';
import { useApp } from '../ctx';
import { EntityModal, formatDate } from '../components/fields';
import { StatusBadge } from '../components/Badges';
import { ControlFilterBar, CustomAttributeEditor, decodeFilters, encodeFilters, localizeFacets, matchesFilters, type Filters } from '../components/ControlAttributes';
import { PrintButton } from '../components/PrintButton';
import { F, label } from '../defs';

const GROUPS = [
  { key: 'control', label: 'Steuerung und Termine' }, { key: 'origin', label: 'Herkunft' },
  { key: 'context', label: 'Kontext' }, { key: 'custom', label: 'Eigene Attribute' },
];
const OPEN = ['proposed', 'open', 'in_progress', 'postponed'];
const PRIO_COLOR: Record<string, string> = { '1': 'red', '2': 'yellow', '3': 'gray' };

export function Measures() {
  const { le, leQuery, canWrite } = useApp();
  const { data, reload } = useApi<any[]>(`/api/measures${leQuery}`);
  const attrsApi = useApi<any>('/api/measures/attributes');
  const attrs = attrsApi.data;
  const [params, setParams] = useSearchParams();
  const filters = decodeFilters(params.get('f'));
  const from = params.get('von') ?? '';
  const to = params.get('bis') ?? '';
  const update = (f: Filters, v = from, b = to) => {
    const p: Record<string, string> = {};
    if (Object.keys(f).length) p.f = encodeFilters(f);
    if (v) p.von = v;
    if (b) p.bis = b;
    setParams(p, { replace: true });
  };
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const [attrFor, setAttrFor] = useState<any | null>(null);
  const facets = attrs?.facets ?? [];

  // Vordefinierte Ansichten
  const presets = useMemo(() => [
    { label: 'Alle', f: {} as Filters },
    { label: 'Meine überfälligen', f: { mine: ['yes'], due: ['overdue'] } },
    { label: 'Hohe Priorität offen', f: { priority: ['1'], status: OPEN } },
    ...(attrs?.latestInterview ? [{ label: 'Aus letztem Interview', f: { interview: [attrs.latestInterview.id] }, tip: attrs.latestInterview.label }] : []),
    { label: 'Zu hohen Risiken', f: { risk_level: ['hoch', 'sehr hoch'], status: OPEN } },
  ], [attrs]);
  const same = (a: Filters, b: Filters) => encodeFilters(a) === encodeFilters(b) && !from && !to;

  const all = data ?? [];
  const rows = all.filter((m) => (!search || `${m.ref_code} ${m.title} ${m.description ?? ''} ${m.responsible_name ?? ''}`.toLowerCase().includes(search.toLowerCase()))
    && matchesFilters(attrs?.measures?.[m.id], filters)
    && (!from || (m.due_date && m.due_date.slice(0, 10) >= from)) && (!to || (m.due_date && m.due_date.slice(0, 10) <= to)));
  const refresh = () => { reload(); attrsApi.reload(); };
  // Beschreibung des aktiven Filters fuer den Ausdruck
  const filterLabel = () => {
    const byKey = new Map(localizeFacets(facets).map((f: any) => [f.key, f]));
    const parts = Object.entries(filters).map(([k, vs]) => {
      const f: any = byKey.get(k);
      return `${f?.label ?? k}: ${(vs as string[]).map((v) => f?.values.find((x: any) => x.value === v)?.label ?? (k === 'status' ? label('measure_status', v) : k === 'priority' ? label('priority', v) : v)).join(' oder ')}`;
    });
    if (from || to) parts.push(`Termin ${from ? `ab ${from.split('-').reverse().join('.')}` : ''}${from && to ? ' ' : ''}${to ? `bis ${to.split('-').reverse().join('.')}` : ''}`);
    if (search) parts.push(`Suche «${search}»`);
    const preset = presets.find((p) => same(filters, p.f) && p.label !== 'Alle');
    if (preset && !search) return `Ansicht «${preset.label}»`;
    return parts.join('; ');
  };
  const today = new Date().toISOString().slice(0, 10);

  return (
    <Stack>
      <Group justify="space-between">
        <div><PageTitle>Massnahmen</PageTitle><Text size="sm" c="dimmed">Massnahmen aus Risiken, Controls, Audits und Interviews mit Zuständigen und Terminen</Text></div>
        <Group>
          <PrintButton type="measures" disabled={!rows.length} params={() => ({ ids: rows.map((m) => m.id), filterLabel: filterLabel(), le })} />
          {canWrite && <Button leftSection={<IconPlus size={16} />} onClick={() => setEdit({ legal_entity_id: le, status: 'open', priority: '2', source: 'own', type: 'improvement' })}>Neue Massnahme</Button>}
        </Group>
      </Group>
      <Group gap="xs">
        {presets.map((p) => {
          const b = <Button key={p.label} size="xs" radius="xl" variant={same(filters, p.f) ? 'filled' : 'default'} onClick={() => update(p.f, '', '')}>{p.label}</Button>;
          return 'tip' in p && p.tip ? <Tooltip key={p.label} label={p.tip}>{b}</Tooltip> : b;
        })}
      </Group>
      <Paper withBorder p="sm">
        <Group justify="space-between" align="flex-end">
          <ControlFilterBar facets={facets} filters={filters} onChange={(f) => update(f)} groups={GROUPS} />
          <Group gap="sm" align="flex-end">
            <TextInput size="xs" type="date" label="Termin von" w={140} value={from} onChange={(e) => update(filters, e.currentTarget.value, to)} />
            <TextInput size="xs" type="date" label="bis" w={140} value={to} onChange={(e) => update(filters, from, e.currentTarget.value)} />
            <Text size="sm" c="dimmed" mb={6}>{rows.length} von {all.length}</Text>
            <TextInput placeholder="Suchen" w={220} leftSection={<IconSearch size={14} />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
          </Group>
        </Group>
      </Paper>
      <Paper withBorder>
        <Table striped highlightOnHover>
          <Table.Thead><Table.Tr><Table.Th>Nr.</Table.Th><Table.Th>Massnahme</Table.Th><Table.Th>Quelle</Table.Th><Table.Th>Gesellschaft</Table.Th><Table.Th>Zuständig</Table.Th>
            <Table.Th>Termin</Table.Th><Table.Th>Priorität</Table.Th><Table.Th>Status</Table.Th><Table.Th>Fortschritt</Table.Th><Table.Th /></Table.Tr></Table.Thead>
          <Table.Tbody>
            {rows.map((m) => {
              const overdue = m.due_date && m.due_date.slice(0, 10) < today && OPEN.includes(m.status);
              return (
                <Table.Tr key={m.id} style={{ cursor: canWrite ? 'pointer' : undefined }} onClick={() => canWrite && setEdit(m)}>
                  <Table.Td><Text size="sm" ff="monospace">{m.ref_code}</Text></Table.Td>
                  <Table.Td>
                    <Text size="sm" fw={500}>{m.title}</Text>
                    <Group gap={4}>
                      {m.risks.map((r: any) => <Badge key={r.id} size="xs" variant="light" color="red">{r.ref_code}</Badge>)}
                      {m.controls.map((c: any) => <Badge key={c.id} size="xs" variant="light" color="indigo">{c.ref_code}</Badge>)}
                    </Group>
                  </Table.Td>
                  <Table.Td><Text size="xs">{label('measure_source', m.source)}</Text></Table.Td>
                  <Table.Td><Text size="sm">{m.legal_entity_name}</Text></Table.Td>
                  <Table.Td><Text size="sm">{m.responsible_name ?? '–'}</Text></Table.Td>
                  <Table.Td><Text size="sm" c={overdue ? 'red' : undefined} fw={overdue ? 600 : undefined}>{formatDate(m.due_date)}</Text></Table.Td>
                  <Table.Td miw={90}>{m.priority && <Badge maw="none" size="sm" variant="dot" color={PRIO_COLOR[String(m.priority)]}>{label('priority', m.priority)}</Badge>}</Table.Td>
                  <Table.Td miw={130}><StatusBadge status={m.status} /></Table.Td>
                  <Table.Td w={110}><Progress value={m.progress_pct ?? 0} size="sm" /><Text size="xs" c="dimmed">{m.progress_pct ?? 0} %</Text></Table.Td>
                  <Table.Td onClick={(e) => e.stopPropagation()}>
                    <Group gap={2} wrap="nowrap">
                      {canWrite && <ActionIcon variant="subtle" aria-label={`${m.ref_code} bearbeiten`} onClick={() => setEdit(m)}><IconPencil size={16} /></ActionIcon>}
                      <Tooltip label="Eigene Attribute (z.B. Aufwand, Kosten)"><ActionIcon variant="subtle" aria-label={`${m.ref_code} Attribute`} onClick={() => setAttrFor(m)}><IconAdjustmentsHorizontal size={16} /></ActionIcon></Tooltip>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              );
            })}
            {!rows.length && <Table.Tr><Table.Td colSpan={10}><Text c="dimmed" size="sm">{all.length ? 'Keine Massnahmen passen zu Suche und Filter.' : 'Noch keine Massnahmen'}</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
      </Paper>
      <EntityModal entity="measure" fields={F.measure} opened={!!edit} onClose={() => setEdit(null)} initial={edit ?? undefined}
        title={edit?.id ? `${edit.ref_code} bearbeiten` : 'Neue Massnahme'} onSaved={refresh} />
      <MeasureAttributes measure={attrFor} onClose={() => { setAttrFor(null); attrsApi.reload(); }} canWrite={canWrite} />
    </Stack>
  );
}

function MeasureAttributes({ measure, onClose, canWrite }: { measure: any | null; onClose: () => void; canWrite: boolean }) {
  const { data, reload } = useApi<any>(measure ? `/api/measures/${measure.id}/attributes` : null);
  return (
    <Modal opened={!!measure} onClose={onClose} title={measure ? `Attribute ${measure.ref_code}` : ''}>
      <Stack gap="sm">
        {data && measure && <CustomAttributeEditor url={`/api/measures/${measure.id}/attributes`} canWrite={canWrite} dims={data.custom} reload={reload} />}
        <Group justify="flex-end"><Button variant="default" onClick={onClose}>Schliessen</Button></Group>
      </Stack>
    </Modal>
  );
}
