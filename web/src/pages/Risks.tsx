import { useState } from 'react';
import { Button, Group, Paper, Stack, Table, Text, TextInput, Title, SegmentedControl } from '@mantine/core';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../api';
import { useApp } from '../ctx';
import { EntityModal } from '../components/fields';
import { LevelBadge, StatusBadge } from '../components/Badges';
import { Heatmap } from './Dashboard';
import { F } from '../defs';

export function Risks() {
  const { le, leQuery, canWrite } = useApp();
  const nav = useNavigate();
  const { data } = useApi<any[]>(`/api/risks${leQuery}`);
  const model = useApi<any>('/api/risk-model').data;
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState('net');
  const rows = (data ?? []).filter((r) => !search || `${r.ref_code} ${r.title} ${r.scenario_text ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  const heat = rows.map((r) => ({ id: r.id, ref_code: r.ref_code, title: r.title,
    likelihood: view === 'net' ? r.net_l : r.gross_l, impact: view === 'net' ? r.net_i : r.gross_i })).filter((r) => r.likelihood);
  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Risiken</Title>
        {canWrite && <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>Neues Risiko</Button>}
      </Group>
      {model && (
        <Paper withBorder p="md">
          <Group justify="space-between" mb="xs">
            <Title order={4}>Risikomatrix</Title>
            <SegmentedControl size="xs" value={view} onChange={setView} data={[{ value: 'gross', label: 'Brutto' }, { value: 'net', label: 'Netto' }]} />
          </Group>
          <Heatmap model={model} risks={heat} onClick={(id) => nav(`/risiken/${id}`)} />
        </Paper>
      )}
      <Group justify="flex-end"><TextInput placeholder="Suchen" leftSection={<IconSearch size={14} />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} /></Group>
      <Paper withBorder>
        <Table striped highlightOnHover>
          <Table.Thead>
            <Table.Tr><Table.Th>Nr.</Table.Th><Table.Th>Risiko</Table.Th><Table.Th>Gesellschaft</Table.Th><Table.Th>Risk Owner</Table.Th><Table.Th>Status</Table.Th>
              <Table.Th>Brutto</Table.Th><Table.Th>Netto</Table.Th><Table.Th>Ziel</Table.Th><Table.Th>Offene Massn.</Table.Th></Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((r) => (
              <Table.Tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/risiken/${r.id}`)}>
                <Table.Td><Text size="sm" ff="monospace">{r.ref_code}</Text></Table.Td>
                <Table.Td><Text size="sm" fw={500}>{r.title}</Text>{r.scenario_name && <Text size="xs" c="dimmed">{r.scenario_name}</Text>}</Table.Td>
                <Table.Td><Text size="sm">{r.legal_entity_name}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.owner_name}</Text></Table.Td>
                <Table.Td><StatusBadge status={r.status} /></Table.Td>
                <Table.Td><LevelBadge label={r.gross_level} color={r.gross_color} score={r.gross_score} /></Table.Td>
                <Table.Td><LevelBadge label={r.net_level} color={r.net_color} score={r.net_score} /></Table.Td>
                <Table.Td><LevelBadge label={r.target_level} color={r.target_color} score={r.target_score} /></Table.Td>
                <Table.Td>{r.open_measures}</Table.Td>
              </Table.Tr>
            ))}
            {!rows.length && <Table.Tr><Table.Td colSpan={9}><Text c="dimmed" size="sm">Keine Risiken</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
      </Paper>
      <EntityModal entity="risk" fields={F.risk} opened={creating} onClose={() => setCreating(false)} title="Neues Risiko"
        initial={{ legal_entity_id: le, status: 'identified' }} onSaved={(row) => nav(`/risiken/${row.id}`)} />
    </Stack>
  );
}
