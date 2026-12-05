import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ActionIcon, Anchor, Badge, Button, Grid, Group, MultiSelect, NumberInput, Paper, Select, Stack, Table, Text, Title, Spoiler } from '@mantine/core';
import { IconArrowLeft, IconEdit, IconTrash } from '@tabler/icons-react';
import { useApi, put, post, del, run } from '../api';
import { useApp } from '../ctx';
import { EntityModal, useRef } from '../components/fields';
import { StatusBadge } from '../components/Badges';
import { F, O, label } from '../defs';
import { CrudPage } from '../components/CrudPage';
import { ControlAttributesPanel } from '../components/ControlAttributes';

export function ControlDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { canWrite } = useApp();
  const { data, reload } = useApi<any>(`/api/controls/${id}/full`);
  const reqs = useApi<any[]>('/api/requirements').data ?? [];
  const assets = useApi<any[]>('/api/assets').data ?? [];
  const groups = useRef('asset_group');
  const [editing, setEditing] = useState(false);
  const [newReq, setNewReq] = useState<string | null>(null);
  const [rollout, setRollout] = useState<string[]>([]);
  if (!data) return null;
  const c = data.control;
  const avg = data.implementations.length ? Math.round(data.implementations.reduce((s: number, i: any) => s + (i.fulfillment_pct ?? 0), 0) / data.implementations.length) : null;
  const notYet = assets.filter((a) => !data.implementations.some((i: any) => i.asset_id === a.id));
  const archive = () => window.confirm('Control archivieren?') && run(() => del(`/api/e/control/${id}`), () => nav('/controls'), 'Archiviert');
  return (
    <Stack>
      <Group justify="space-between">
        <Group>
          <ActionIcon variant="subtle" onClick={() => nav('/controls')}><IconArrowLeft /></ActionIcon>
          <div><Text size="sm" c="dimmed" ff="monospace">{c.ref_code} · {[label('control_type', c.control_type), label('control_nature', c.nature)].filter(Boolean).join(', ')}</Text><Title order={2}>{c.name}</Title></div>
          <StatusBadge status={c.implementation_status} />
          <Badge variant="outline" color={c.origin === 'catalog' ? 'indigo' : 'gray'}>{c.origin === 'catalog' ? 'aus Katalog' : label('control_origin', c.origin)}</Badge>
        </Group>
        {canWrite && <Group><Button variant="default" leftSection={<IconEdit size={16} />} onClick={() => setEditing(true)}>Bearbeiten</Button><Button variant="subtle" color="red" onClick={archive}>Archivieren</Button></Group>}
      </Group>
      {c.description && <Text style={{ whiteSpace: 'pre-wrap' }}>{c.description}</Text>}
      {c.custom_fields?.responsible_roles?.length > 0 && <Text size="sm"><b>Durchführung (R):</b> {c.custom_fields.responsible_roles.map((r: any) => r.name ?? r.code).join(', ')}</Text>}
      <ControlAttributesPanel controlId={id!} canWrite={canWrite} />
      <Grid>
        <Grid.Col span={12}>
          <CrudPage entity="acceptance_criterion" query={`?control_id=${id}`} fixed={{ control_id: id }} fields={F.criterion} title="Akzeptanzkriterien"
            description="Wann gilt das Control an einem Schutzobjekt als ausreichend umgesetzt? Optional abhängig von Klasse oder Schutzbedarf." />
        </Grid.Col>
        <Grid.Col span={12}>
          <CrudPage entity="control_applicability_rule" query={`?control_id=${id}`} fixed={{ control_id: id, mode: 'suggest' }} fields={F.rule} title="Anwendbarkeitsregeln"
            description="Für welche Schutzobjekte gilt dieses Control? «Pflicht» ordnet automatisch zu, auch später erfasste Schutzobjekte. «Vorschlag» erscheint am Schutzobjekt zur Entscheidung."
            onChange={reload} />
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Paper withBorder p="md">
            <Group justify="space-between" mb="sm"><Title order={4}>Umsetzung je Schutzobjekt</Title>{avg !== null && <Text size="sm">Ø Erfüllungsgrad {avg} % auf {data.implementations.length} Objekt(en)</Text>}</Group>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Schutzobjekt</Table.Th><Table.Th>Status</Table.Th><Table.Th>Erfüllung %</Table.Th><Table.Th /></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.implementations.map((i: any) => (
                  <Table.Tr key={i.id}>
                    <Table.Td><Anchor size="sm" onClick={() => nav(`/schutzobjekte/${i.asset_id}`)}>{i.asset_ref} {i.asset_name}</Anchor><Text size="xs" c="dimmed">{i.group_name} · {label('impl_origin', i.origin)}</Text></Table.Td>
                    <Table.Td w={150}><Select size="xs" disabled={!canWrite} data={O.control_status} value={i.status} onChange={(v) => run(() => put(`/api/e/control_implementation/${i.id}`, { status: v }), reload)} /></Table.Td>
                    <Table.Td w={110}><NumberInput size="xs" min={0} max={100} step={10} disabled={!canWrite} defaultValue={i.fulfillment_pct} onBlur={(e) => run(() => put(`/api/e/control_implementation/${i.id}`, { fulfillment_pct: Number(e.currentTarget.value) || 0 }), reload)} /></Table.Td>
                    <Table.Td w={40}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => del(`/api/e/control_implementation/${i.id}`), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {canWrite && <Stack gap={4} mt="sm">
              <Text size="sm" fw={600}>Auf mehrere Schutzobjekte ausrollen</Text>
              <Group gap="xs">{groups.map((g) => <Button key={g.id} size="compact-xs" variant="light" onClick={() => setRollout(notYet.filter((a) => a.asset_group_id === g.id).map((a) => a.id))}>alle {g.name}</Button>)}</Group>
              <Group align="end">
                <MultiSelect w={480} searchable clearable data={notYet.map((a) => ({ value: a.id, label: `${a.ref_code} ${a.name}` }))} value={rollout} onChange={setRollout} placeholder="Schutzobjekte wählen" />
                <Button disabled={!rollout.length} onClick={() => run(() => post(`/api/controls/${id}/rollout`, { asset_ids: rollout }), () => { setRollout([]); reload(); }, 'Zugeordnet')}>Zuordnen ({rollout.length})</Button>
              </Group>
            </Stack>}
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="sm">Erfüllt Anforderungen</Title>
            {data.requirements.map((r: any) => (
              <Paper key={r.requirement_id} withBorder p="xs" mb="xs">
                <Group justify="space-between" wrap="nowrap">
                  <Text size="sm"><b>{r.code}</b> {r.title} <Text span size="xs" c="dimmed">({r.framework_name}{r.coverage ? `, ${r.coverage === 'full' ? 'vollständig' : 'teilweise'}` : ''})</Text></Text>
                  {canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => del(`/api/link/control_requirement?control_id=${id}&requirement_id=${r.requirement_id}`), reload)}><IconTrash size={14} /></ActionIcon>}
                </Group>
                {(r.text || r.guidance || r.summary || r.description) && <Spoiler maxHeight={0} showLabel="Normtext anzeigen" hideLabel="ausblenden">
                  {r.summary && <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}><b>Kurzfassung:</b> {r.summary}</Text>}
                  {r.description && r.description !== r.summary && <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}><b>Beschreibung:</b> {r.description}</Text>}
                  {r.text && <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}><b>Massnahme:</b> {r.text}</Text>}
                  {r.purpose && <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}><b>Zweck:</b> {r.purpose}</Text>}
                  {r.guidance && <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}><b>Umsetzungshinweise:</b> {r.guidance}</Text>}
                </Spoiler>}
              </Paper>
            ))}
            {canWrite && <Group mt="sm">
              <Select w={300} size="xs" searchable placeholder="Anforderung zuordnen" data={reqs.filter((q) => !data.requirements.some((r: any) => r.requirement_id === q.id)).map((q) => ({ value: q.id, label: `${q.code} ${q.title} (${q.framework_name})` }))} value={newReq} onChange={setNewReq} />
              <Button size="xs" disabled={!newReq} onClick={() => run(() => put('/api/link/control_requirement', { control_id: id, requirement_id: newReq, coverage: 'full' }), () => { setNewReq(null); reload(); })}>Zuordnen</Button>
            </Group>}
            <Title order={4} mt="md" mb="sm">Steuert Risiken</Title>
            {data.risks.map((r: any) => <Anchor key={r.risk_id} size="sm" display="block" onClick={() => nav(`/risiken/${r.risk_id}`)}>{r.ref_code} {r.title} <Text span size="xs" c="dimmed">({label('effect', r.effect)} −{r.reduction})</Text></Anchor>)}
            {!data.risks.length && <Text size="sm" c="dimmed">Keine</Text>}
            <Title order={4} mt="md" mb="sm">Massnahmen</Title>
            {data.measures.map((m: any) => <Group key={m.id} justify="space-between"><Text size="sm">{m.ref_code} {m.title}</Text><StatusBadge status={m.status} /></Group>)}
            {!data.measures.length && <Text size="sm" c="dimmed">Keine</Text>}
          </Paper>
        </Grid.Col>
      </Grid>
      <EntityModal entity="control" fields={F.control} opened={editing} initial={c} onClose={() => setEditing(false)} onSaved={reload} />
    </Stack>
  );
}
