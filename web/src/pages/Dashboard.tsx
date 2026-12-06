import { useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { Badge, Card, Grid, Group, SimpleGrid, Stack, Table, Text, Title, Paper } from '@mantine/core';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../api';
import { useApp } from '../ctx';
import { LevelBadge } from '../components/Badges';
import { formatDate } from '../components/fields';
import { Heatmap, RiskViewSelect } from '../components/RiskMatrix';
import { PrintButton } from '../components/PrintButton';

export { Heatmap };

export function Dashboard() {
  const { le, leQuery } = useApp();
  const nav = useNavigate();
  // Startseite zeigt die Standard-Risikoanalyse; umschaltbar auf jede andere
  const [viewId, setViewId] = useState<string | null>(null);
  const sep = leQuery ? '&' : '?';
  const { data } = useApi<any>(`/api/dashboard${leQuery}${viewId ? `${sep}view=${viewId}` : ''}`);
  const bcm = useApi<any>(`/api/bcm/overview${leQuery}`).data;
  if (!data) return null;
  const c = data.counts;
  const years = [...new Set(data.trend.map((t: any) => t.year))] as number[];
  const top = [...data.risks].sort((a, b) => b.score - a.score).slice(0, 8);
  const kpi = (label: string, value: number, color?: string, to?: string) => (
    <Card withBorder p="md" style={{ cursor: to ? 'pointer' : undefined }} onClick={() => to && nav(to)}>
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>{label}</Text>
      <Text size="xl" fw={700} c={color}>{value}</Text>
    </Card>
  );
  return (
    <Stack>
      <Group justify="space-between">
        <PageTitle>Übersicht</PageTitle>
        <Group>
          <RiskViewSelect value={viewId ?? data.view?.id ?? null} onChange={setViewId} />
          <PrintButton type="risk_report" params={() => ({ view: data.view?.id, le })} />
        </Group>
      </Group>
      <SimpleGrid cols={{ base: 2, md: 6 }}>
        {kpi('Schutzobjekte', c.assets, undefined, '/schutzobjekte')}
        {kpi('Risiken', c.risks, undefined, `/risiken${data.view ? `?sicht=${data.view.id}` : ''}`)}
        {kpi('Nicht bewertet', c.unassessed_risks, c.unassessed_risks ? 'orange' : undefined, '/risiken')}
        {kpi('Controls', c.controls, undefined, '/controls')}
        {kpi('Offene Massnahmen', c.open_measures, undefined, '/massnahmen')}
        {kpi('Überfällig', c.overdue_measures, c.overdue_measures ? 'red' : undefined, '/massnahmen')}
      </SimpleGrid>
      <Grid>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Paper withBorder p="md">
            <Group justify="space-between" mb="xs">
              <Title order={4}>Risikolage {data.view?.name ? `«${data.view.name}»` : ''}</Title>
              <Group gap={4}>{data.view?.is_default && <Badge variant="light">Standard</Badge>}<Text size="xs" c="dimmed">netto, sonst brutto</Text></Group>
            </Group>
            <Heatmap model={data.model} risks={data.risks} onClick={(id) => nav(`/risiken/${id}`)} />
            {data.otherModel > 0 && <Text size="xs" c="orange" mt={4}>{data.otherModel} Risiken sind nach einer anderen Modellversion bewertet und hier nicht eingezeichnet.</Text>}
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Paper withBorder p="md" h="100%">
            <Title order={4} mb="xs">Höchste Risiken</Title>
            <Table highlightOnHover>
              <Table.Tbody>
                {top.map((r: any) => (
                  <Table.Tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/risiken/${r.id}`)}>
                    <Table.Td><Text size="sm" ff="monospace">{r.ref_code}</Text></Table.Td>
                    <Table.Td><Text size="sm">{r.title}</Text></Table.Td>
                    <Table.Td w={130} ta="right"><LevelBadge label={r.level_label} color={r.level_color} score={r.score} title={r.kind === "net" ? "netto" : "brutto"} /></Table.Td>
                  </Table.Tr>
                ))}
                {!top.length && <Table.Tr><Table.Td><Text c="dimmed" size="sm">Noch keine bewerteten Risiken</Text></Table.Td></Table.Tr>}
              </Table.Tbody>
            </Table>
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="xs">Trend: durchschnittlicher Risikoscore pro Jahr</Title>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Jahr</Table.Th><Table.Th>Brutto</Table.Th><Table.Th>Netto</Table.Th><Table.Th>Ziel</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>
                {years.map((y) => {
                  const v = (k: string) => data.trend.find((t: any) => t.year === y && t.kind === k);
                  const cell = (k: string) => { const t = v(k); return t ? `${t.avg_score} (${t.risks} Risiken)` : '–'; };
                  return <Table.Tr key={y}><Table.Td>{y}</Table.Td><Table.Td>{cell('gross')}</Table.Td><Table.Td>{cell('net')}</Table.Td><Table.Td>{cell('target')}</Table.Td></Table.Tr>;
                })}
              </Table.Tbody>
            </Table>
          </Paper>
        </Grid.Col>
        <Grid.Col span={12}>
          <Paper withBorder p="md">
            <Group justify="space-between" mb="xs">
              <Title order={4}>Kontinuität (BCM): Lücken und Hinweise</Title>
              {bcm && <Badge color={bcm.gapAssets.length ? 'red' : 'green'} variant="light">{bcm.gapAssets.length} Schutzobjekte mit Lücke</Badge>}
            </Group>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Schutzobjekt</Table.Th><Table.Th>Wert</Table.Th><Table.Th>Soll</Table.Th><Table.Th>Ist</Table.Th><Table.Th>Soll aus</Table.Th><Table.Th>Hinweis</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>
                {(bcm?.rows ?? []).map((r: any) => (
                  <Table.Tr key={r.asset_id + r.parameter} style={{ cursor: 'pointer' }} onClick={() => nav(`/schutzobjekte/${r.asset_id}`)}>
                    <Table.Td><Text size="sm">{r.ref_code} {r.name}</Text><Text size="xs" c="dimmed">{r.group_name}</Text></Table.Td>
                    <Table.Td><Text size="sm" fw={600}>{r.label}</Text></Table.Td>
                    <Table.Td><Text size="sm">{r.target ?? '–'}</Text></Table.Td>
                    <Table.Td>{r.gap ? <Badge color="red" variant="light">{r.actual}</Badge> : <Text size="sm">{r.actual ?? '–'}</Text>}</Table.Td>
                    <Table.Td><Text size="xs" c="dimmed">{r.source ?? '–'}</Text></Table.Td>
                    <Table.Td><Text size="xs" c={r.gap ? 'red' : 'orange'}>{r.gap ? 'Ist erfüllt Soll nicht' : r.warnings.join('; ')}</Text></Table.Td>
                  </Table.Tr>
                ))}
                {bcm && !bcm.rows.length && <Table.Tr><Table.Td colSpan={6}><Text c="dimmed" size="sm">Keine Lücken</Text></Table.Td></Table.Tr>}
              </Table.Tbody>
            </Table>
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="xs">Fällige Massnahmen (nächste 30 Tage)</Title>
            <Table>
              <Table.Tbody>
                {data.upcomingMeasures.map((m: any) => (
                  <Table.Tr key={m.id}>
                    <Table.Td><Text size="sm" ff="monospace">{m.ref_code}</Text></Table.Td>
                    <Table.Td><Text size="sm">{m.title}</Text></Table.Td>
                    <Table.Td><Text size="sm">{m.responsible_name}</Text></Table.Td>
                    <Table.Td><Text size="sm" c={new Date(m.due_date) < new Date() ? 'red' : undefined}>{formatDate(m.due_date)}</Text></Table.Td>
                  </Table.Tr>
                ))}
                {!data.upcomingMeasures.length && <Table.Tr><Table.Td><Text c="dimmed" size="sm">Keine</Text></Table.Td></Table.Tr>}
              </Table.Tbody>
            </Table>
          </Paper>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
