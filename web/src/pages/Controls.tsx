import { useMemo, useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { Button, Group, Paper, Progress, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ControlFilterBar, decodeFilters, encodeFilters, localizeFacets, matchesFilters, type Filters } from '../components/ControlAttributes';
import { useApi } from '../api';
import { useApp } from '../ctx';
import { EntityModal } from '../components/fields';
import { StatusBadge } from '../components/Badges';
import { F, label } from '../defs';

export function Controls() {
  const { canWrite } = useApp();
  const nav = useNavigate();
  const { data } = useApi<any[]>('/api/controls');
  const attrs = useApi<any>('/api/controls/attributes').data;
  const facets = useMemo(() => localizeFacets(attrs?.facets ?? []), [attrs]);
  const [params, setParams] = useSearchParams();
  const filters = decodeFilters(params.get('f'));
  const setFilters = (f: Filters) => setParams(Object.keys(f).length ? { f: encodeFilters(f) } : {}, { replace: true });
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const all = data ?? [];
  const rows = all.filter((c) => (!search || `${c.ref_code} ${c.name} ${c.requirement_codes ?? ''}`.toLowerCase().includes(search.toLowerCase()))
    && matchesFilters(attrs?.controls?.[c.id], filters));
  return (
    <Stack>
      <Group justify="space-between">
        <div><PageTitle>Controls</PageTitle><Text size="sm" c="dimmed">Eigene Controls, einmal definiert, pro Schutzobjekt umgesetzt und auf beliebige Normanforderungen gemappt.</Text></div>
        {canWrite && <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>Neues Control</Button>}
      </Group>
      <Paper withBorder p="sm">
        <Group justify="space-between" align="flex-end">
          <ControlFilterBar facets={facets} filters={filters} onChange={setFilters} />
          <Group gap="sm" align="flex-end">
            <Text size="sm" c="dimmed" mb={6}>{rows.length} von {all.length}</Text>
            <TextInput placeholder="Suchen (auch Normcode, z.B. 5.15)" w={300} leftSection={<IconSearch size={14} />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
          </Group>
        </Group>
      </Paper>
      <Paper withBorder>
        <Table striped highlightOnHover>
          <Table.Thead><Table.Tr><Table.Th>Nr.</Table.Th><Table.Th>Control</Table.Th><Table.Th>Typ</Table.Th><Table.Th>Owner</Table.Th><Table.Th>Status</Table.Th><Table.Th>Anforderungen</Table.Th><Table.Th>Schutzobjekte</Table.Th><Table.Th>Risiken</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {rows.map((c) => (
              <Table.Tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/controls/${c.id}`)}>
                <Table.Td><Text size="sm" ff="monospace">{c.ref_code}</Text></Table.Td>
                <Table.Td><Text size="sm" fw={500}>{c.name}</Text></Table.Td>
                <Table.Td><Text size="xs">{[label('control_type', c.control_type), label('control_nature', c.nature)].filter(Boolean).join(', ')}</Text></Table.Td>
                <Table.Td><Text size="sm">{c.owner_name}</Text></Table.Td>
                <Table.Td><StatusBadge status={c.implementation_status} /></Table.Td>
                <Table.Td><Text size="xs" ff="monospace">{c.requirement_codes}</Text></Table.Td>
                <Table.Td w={140}>{c.impl_count > 0 ? <><Progress value={c.avg_fulfillment ?? 0} size="sm" /><Text size="xs" c="dimmed">{c.impl_count} · Ø {c.avg_fulfillment} %</Text></> : <Text size="xs" c="dimmed">–</Text>}</Table.Td>
                <Table.Td>{c.risk_count}</Table.Td>
              </Table.Tr>
            ))}
            {!rows.length && <Table.Tr><Table.Td colSpan={8}><Text c="dimmed" size="sm">{all.length ? 'Keine Controls passen zu Suche und Filter.' : 'Keine Controls. Tipp: Katalog importieren und unter «Kataloge und SoA» mit «Als Controls übernehmen» anlegen.'}</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
      </Paper>
      <EntityModal entity="control" fields={F.control} opened={creating} onClose={() => setCreating(false)} title="Neues Control"
        initial={{ implementation_status: 'planned' }} onSaved={(row) => nav(`/controls/${row.id}`)} />
    </Stack>
  );
}
