import { Card, Grid, Group, SimpleGrid, Stack, Table, Text, Title, Tooltip, Badge, Paper } from '@mantine/core';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../api';
import { useApp } from '../ctx';
import { LevelBadge } from '../components/Badges';
import { formatDate } from '../components/fields';

export function Heatmap({ model, risks, onClick }: { model: any; risks: any[]; onClick?: (id: string) => void }) {
  const L = [...model.likelihood].reverse();
  const I = model.impact;
  const colors: Record<string, string> = Object.fromEntries((model.levels ?? []).map((x: any) => [x.label, x.color]));
  const colorFor = (l: number, i: number) => colors[model.matrix?.[`${l},${i}`]] ?? '#dee2e6';
  return (
    <Table withTableBorder withColumnBorders style={{ tableLayout: 'fixed' }}>
      <Table.Tbody>
        {L.map((l: any) => (
          <Table.Tr key={l.value}>
            <Table.Td w={110}><Text size="xs" fw={600}>{l.value} {l.label}</Text></Table.Td>
            {I.map((i: any) => {
              const here = risks.filter((r) => r.likelihood === l.value && r.impact === i.value);
              return (
                <Table.Td key={i.value} style={{ background: colorFor(l.value, i.value), opacity: here.length ? 1 : 0.35, height: 56, verticalAlign: 'top' }}>
                  <Group gap={4}>
                    {here.map((r) => (
                      <Tooltip key={r.id} label={r.title}>
                        <Badge size="sm" color="dark" variant="filled" style={{ cursor: 'pointer' }} onClick={() => onClick?.(r.id)}>{r.ref_code}</Badge>
                      </Tooltip>
                    ))}
                  </Group>
                </Table.Td>
              );
            })}
          </Table.Tr>
        ))}
        <Table.Tr>
          <Table.Td><Text size="xs" c="dimmed">W ↑ / A →</Text></Table.Td>
          {I.map((i: any) => <Table.Td key={i.value}><Text size="xs" fw={600} ta="center">{i.value} {i.label}</Text></Table.Td>)}
        </Table.Tr>
      </Table.Tbody>
    </Table>
  );
}

export function Dashboard() {
  const { leQuery } = useApp();
  const nav = useNavigate();
  const { data } = useApi<any>(`/api/dashboard${leQuery}`);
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
      <Title order={2}>Übersicht</Title>
      <SimpleGrid cols={{ base: 2, md: 6 }}>
        {kpi('Schutzobjekte', c.assets, undefined, '/schutzobjekte')}
        {kpi('Risiken', c.risks, undefined, '/risiken')}
        {kpi('Nicht bewertet', c.unassessed_risks, c.unassessed_risks ? 'orange' : undefined, '/risiken')}
        {kpi('Controls', c.controls, undefined, '/controls')}
        {kpi('Offene Massnahmen', c.open_measures, undefined, '/massnahmen')}
        {kpi('Überfällig', c.overdue_measures, c.overdue_measures ? 'red' : undefined, '/massnahmen')}
      </SimpleGrid>
      <Grid>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="xs">Risikolage (netto, sonst brutto)</Title>
            <Heatmap model={data.model} risks={data.risks} onClick={(id) => nav(`/risiken/${id}`)} />
            {data.model.appetite && <Text size="xs" c="dimmed" mt="xs">Risikoappetit: Score bis {data.model.appetite}</Text>}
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
