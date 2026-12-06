import { useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { Badge, Button, Group, Paper, SegmentedControl, Stack, Table, Text, TextInput, Title, Tooltip } from '@mantine/core';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../api';
import { useApp } from '../ctx';
import { EntityModal, useRef } from '../components/fields';
import { ProtBadge } from '../components/Badges';
import { assetFields } from '../defs';

export function Assets() {
  const { le, leQuery, canWrite } = useApp();
  const nav = useNavigate();
  const groups = useRef('asset_group');
  const dims = useRef('classification_dimension');
  const [group, setGroup] = useState('alle');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const { data } = useApi<any[]>(`/api/assets${leQuery}`);
  const bcmGaps = new Set<string>(useApi<any>('/api/bcm/overview').data?.gapAssets ?? []);
  const rows = (data ?? []).filter((a) => group === 'alle' || a.asset_group_id === group)
    .filter((a) => !search || `${a.ref_code} ${a.name} ${a.description ?? ''} ${a.class_name ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  return (
    <Stack>
      <Group justify="space-between">
        <PageTitle>Schutzobjekte</PageTitle>
        {canWrite && <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>Neues Schutzobjekt</Button>}
      </Group>
      <Group justify="space-between">
        <SegmentedControl value={group} onChange={setGroup}
          data={[{ value: 'alle', label: 'Alle' }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
        <TextInput placeholder="Suchen" leftSection={<IconSearch size={14} />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
      </Group>
      <Paper withBorder>
        <Table striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Nr.</Table.Th><Table.Th>Name</Table.Th><Table.Th>Gruppe / Klasse</Table.Th><Table.Th>Owner</Table.Th><Table.Th>Gesellschaft</Table.Th>
              {dims.map((d) => <Table.Th key={d.id}><Tooltip label={d.name}><span>{d.code}</span></Tooltip></Table.Th>)}
              <Table.Th>Risiken</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((a) => (
              <Table.Tr key={a.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/schutzobjekte/${a.id}`)}>
                <Table.Td><Text size="sm" ff="monospace">{a.ref_code}</Text></Table.Td>
                <Table.Td><Group gap={6} wrap="nowrap"><Text size="sm" fw={500}>{a.name}</Text>{bcmGaps.has(a.id) && <Tooltip label="Ist-RTO/RPO erfüllt das vererbte Soll nicht"><Badge size="xs" color="red">BCM-Lücke</Badge></Tooltip>}</Group></Table.Td>
                <Table.Td><Text size="sm">{a.group_name}{a.class_name ? ` · ${a.class_name}` : ''}</Text></Table.Td>
                <Table.Td><Text size="sm">{a.owner_name}</Text></Table.Td>
                <Table.Td><Text size="sm">{a.legal_entity_name}</Text></Table.Td>
                {dims.map((d) => <Table.Td key={d.id}><ProtBadge value={a.protection[d.id]?.effective} inherited={a.protection[d.id]?.inherited} /></Table.Td>)}
                <Table.Td>{a.risk_count}</Table.Td>
              </Table.Tr>
            ))}
            {!rows.length && <Table.Tr><Table.Td colSpan={7 + dims.length}><Text c="dimmed" size="sm">Keine Schutzobjekte</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
      </Paper>
      <Text size="xs" c="dimmed">Schutzbedarf: dunkle Farbe = eigene Bewertung, helle Farbe mit ↓ = vom übergeordneten Schutzobjekt vererbt (Maximumprinzip).</Text>
      <EntityModal entity="asset" fields={assetFields()} opened={creating} onClose={() => setCreating(false)}
        initial={{ asset_group_id: group !== 'alle' ? group : null, legal_entity_id: le, lifecycle_status: 'active' }}
        title="Neues Schutzobjekt" onSaved={(row) => nav(`/schutzobjekte/${row.id}`)} />
    </Stack>
  );
}
