import { useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { Button, Group, Paper, Stack, Table, Text, TextInput, Title, SegmentedControl } from '@mantine/core';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApi } from '../api';
import { useApp } from '../ctx';
import { EntityModal } from '../components/fields';
import { LevelBadge, StatusBadge } from '../components/Badges';
import { Heatmap, RiskViewSelect } from '../components/RiskMatrix';
import { F } from '../defs';
import { PrintButton } from '../components/PrintButton';

export function Risks() {
  const { le, leQuery, canWrite } = useApp();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const views = useApi<any[]>('/api/risk-views').data;
  // gewaehlte Risikoanalyse (Standard, falls nichts gewaehlt); '' = alle
  const viewParam = params.get('sicht');
  const viewId = viewParam === 'alle' ? null : viewParam ?? views?.find((v) => v.is_default)?.id ?? null;
  const setView2 = (v: string | null) => setParams(v ? { sicht: v } : { sicht: 'alle' }, { replace: true });
  const sep = leQuery ? '&' : '?';
  const { data } = useApi<any[]>(views ? `/api/risks${leQuery}${viewId ? `${sep}view=${viewId}` : ''}` : null);
  const model = useApi<any>(viewId ? `/api/risk-model?view=${viewId}` : null).data;
  const current = views?.find((v) => v.id === viewId);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState('net');
  const rows = (data ?? []).filter((r) => !search || `${r.ref_code} ${r.title} ${r.scenario_text ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  const heat = rows.map((r) => ({ id: r.id, ref_code: r.ref_code, title: r.title,
    likelihood: view === 'net' ? r.net_l : r.gross_l, impact: view === 'net' ? r.net_i : r.gross_i, m: view === 'net' ? r.net_m : r.gross_m }))
    .filter((r) => r.likelihood && r.m === model?.id);
  return (
    <Stack>
      <Group justify="space-between">
        <PageTitle>Risiken</PageTitle>
        <Group>
          <RiskViewSelect value={viewId} onChange={setView2} all />
          <PrintButton type="risk_report" params={() => ({ view: viewId, le })} />
          {canWrite && <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>Neues Risiko</Button>}
        </Group>
      </Group>
      {current?.description && <Text size="sm" c="dimmed">{current.description}</Text>}
      {model && viewId && (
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
            <Table.Tr><Table.Th>Nr.</Table.Th><Table.Th>Risiko</Table.Th>{!viewId && <Table.Th>Risikoanalyse</Table.Th>}<Table.Th>Gesellschaft</Table.Th><Table.Th>Risk Owner</Table.Th><Table.Th>Status</Table.Th>
              <Table.Th>Brutto</Table.Th><Table.Th>Netto</Table.Th><Table.Th>Ziel</Table.Th><Table.Th>Offene Massn.</Table.Th></Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((r) => (
              <Table.Tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/risiken/${r.id}`)}>
                <Table.Td><Text size="sm" ff="monospace">{r.ref_code}</Text></Table.Td>
                <Table.Td><Text size="sm" fw={500}>{r.title}</Text>{r.scenario_name && <Text size="xs" c="dimmed">{r.scenario_name}</Text>}</Table.Td>
                {!viewId && <Table.Td><Text size="sm">{r.risk_view_name}</Text></Table.Td>}
                <Table.Td><Text size="sm">{r.legal_entity_name}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.owner_name}</Text></Table.Td>
                <Table.Td><StatusBadge status={r.status} /></Table.Td>
                <Table.Td><LevelBadge label={r.gross_level} color={r.gross_color} score={r.gross_score} /></Table.Td>
                <Table.Td><LevelBadge label={r.net_level} color={r.net_color} score={r.net_score} /></Table.Td>
                <Table.Td><LevelBadge label={r.target_level} color={r.target_color} score={r.target_score} /></Table.Td>
                <Table.Td>{r.open_measures}</Table.Td>
              </Table.Tr>
            ))}
            {!rows.length && <Table.Tr><Table.Td colSpan={viewId ? 9 : 10}><Text c="dimmed" size="sm">Keine Risiken</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
      </Paper>
      <EntityModal entity="risk" fields={F.risk} opened={creating} onClose={() => setCreating(false)} title="Neues Risiko"
        initial={{ legal_entity_id: current?.legal_entity_id ?? le, risk_view_id: viewId ?? views?.find((v) => v.is_default)?.id, status: 'identified' }} onSaved={(row) => nav(`/risiken/${row.id}`)} />
    </Stack>
  );
}
