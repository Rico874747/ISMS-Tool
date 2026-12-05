import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ActionIcon, Anchor, Badge, Button, Grid, Group, Modal, NumberInput, Paper, Select, Stack, Table, Text, Textarea, Title, Tooltip } from '@mantine/core';
import { IconAdjustments, IconArrowLeft, IconEdit, IconTrash, IconPlus } from '@tabler/icons-react';
import { useApi, put, post, del, run } from '../api';
import { useApp } from '../ctx';
import { EntityModal, FieldInput, useRef, type FieldDef } from '../components/fields';
import { LevelBadge, ProtBadge, StatusBadge } from '../components/Badges';
import { assetFields, O } from '../defs';

const FIELD_TYPE: Record<string, string> = { text: 'text', number: 'number', date: 'date', select: 'select', boolean: 'bool', url: 'text', multiselect: 'list', asset_ref: 'text' };

export function AssetDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { canWrite } = useApp();
  const { data, reload } = useApi<any>(`/api/assets/${id}/full`);
  const levels = useRef('scale_level');
  const relTypes = useRef('asset_relation_type');
  const allAssets = useApi<any[]>('/api/assets').data ?? [];
  const controls = useRef('control');
  const [editing, setEditing] = useState(false);
  const [custom, setCustom] = useState<Record<string, any>>({});
  const [rel, setRel] = useState<{ type?: string | null; target?: string | null; dir: string }>({ dir: 'out' });
  const [newCtl, setNewCtl] = useState<string | null>(null);
  const [adj, setAdj] = useState<any | null>(null);
  useEffect(() => { if (data) setCustom(data.asset.custom_fields ?? {}); }, [data]);
  if (!data) return null;
  const a = data.asset;
  const customFields: FieldDef[] = data.fields.map((f: any) => f.data_type === 'person'
    ? { key: f.key, label: f.label, type: 'ref', ref: 'app_user', refLabel: (p: any) => p.display_name, required: f.required }
    : { key: f.key, label: f.label, type: (FIELD_TYPE[f.data_type] ?? 'text') as FieldDef['type'], options: f.options ?? undefined, required: f.required });
  const levelOptions = (scaleId?: string) => levels.filter((l) => !scaleId || l.scale_id === scaleId).map((l) => ({ value: String(l.value), label: `${l.value} ${l.label}` }));

  const setClass = (c: any, patch: Record<string, any>) =>
    run(() => put(`/api/assets/${id}/classification`, { dimension_id: c.dimension_id, level_value: c.own_value, adjustment: c.adjustment, adjusted_value: c.adjusted_value, adjustment_reason: c.adjustment_reason, ...patch }), reload);
  const outTypes = relTypes.filter((t) => t.source_group_id === a.asset_group_id);
  const inTypes = relTypes.filter((t) => t.target_group_id === a.asset_group_id);
  const selType = relTypes.find((t) => t.id === rel.type);
  const otherGroup = selType ? (rel.dir === 'out' ? selType.target_group_id : selType.source_group_id) : null;
  const addRelation = () => {
    if (!rel.type || !rel.target) return;
    const body = rel.dir === 'out' ? { source_asset_id: id, target_asset_id: rel.target, relation_type_id: rel.type } : { source_asset_id: rel.target, target_asset_id: id, relation_type_id: rel.type };
    run(() => post('/api/e/asset_relation', body), () => { setRel({ dir: rel.dir }); reload(); });
  };
  const archive = () => window.confirm('Schutzobjekt archivieren?') && run(() => del(`/api/e/asset/${id}`), () => nav('/schutzobjekte'), 'Archiviert');

  return (
    <Stack>
      <Group justify="space-between">
        <Group>
          <ActionIcon variant="subtle" onClick={() => nav('/schutzobjekte')}><IconArrowLeft /></ActionIcon>
          <div>
            <Text size="sm" c="dimmed" ff="monospace">{a.ref_code} · {a.group_name}</Text>
            <Title order={2}>{a.name}</Title>
          </div>
        </Group>
        {canWrite && <Group><Button variant="default" leftSection={<IconEdit size={16} />} onClick={() => setEditing(true)}>Bearbeiten</Button>
          <Button variant="subtle" color="red" onClick={archive}>Archivieren</Button></Group>}
      </Group>
      {a.description && <Text>{a.description}</Text>}
      <Grid>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="sm">Schutzbedarf</Title>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Dimension</Table.Th><Table.Th>Eigene Bewertung</Table.Th><Table.Th>Wirksam</Table.Th><Table.Th>Herkunft</Table.Th><Table.Th /></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.classification.map((c: any) => (
                  <Table.Tr key={c.dimension_id}>
                    <Table.Td><Text size="sm">{c.name}</Text></Table.Td>
                    <Table.Td w={150}>
                      <Select size="xs" clearable disabled={!canWrite} data={levelOptions(c.scale_id)} value={c.own_value ? String(c.own_value) : null}
                        onChange={(v) => setClass(c, { level_value: v ? Number(v) : null })} placeholder="–" />
                    </Table.Td>
                    <Table.Td><ProtBadge value={c.effective_value} inherited={!!c.source_asset_id && c.adjustment === 'none'} /></Table.Td>
                    <Table.Td>
                      {c.adjustment && c.adjustment !== 'none'
                        ? <Text size="xs">angepasst ({c.adjustment === 'cumulation' ? 'Kumulation' : c.adjustment === 'distribution' ? 'Verteilung' : 'andere'}): {c.adjustment_reason}</Text>
                        : c.source_asset_id
                          ? <Text size="xs" c="dimmed">vererbt von <Anchor size="xs" onClick={() => nav(`/schutzobjekte/${c.source_asset_id}`)}>{c.source_ref} {c.source_name}</Anchor></Text>
                          : null}
                    </Table.Td>
                    <Table.Td w={40}>{canWrite && <Tooltip label="Kumulation oder Verteilung begründet anpassen"><ActionIcon variant="subtle" onClick={() => setAdj({ ...c, adjustment: c.adjustment ?? 'none' })}><IconAdjustments size={16} /></ActionIcon></Tooltip>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 6 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="sm">Weitere Angaben</Title>
            {customFields.length === 0 && <Text size="sm" c="dimmed">Für diese Gruppe sind keine Zusatzfelder definiert (Stammdaten › Schutzobjekt-Klassen).</Text>}
            <Stack gap="xs">
              {customFields.map((f) => <FieldInput key={f.key} f={f} value={custom[f.key]} values={custom} onChange={(v) => setCustom((s) => ({ ...s, [f.key]: v }))} />)}
            </Stack>
            {customFields.length > 0 && canWrite && <Button mt="sm" size="xs" onClick={() => run(() => put(`/api/e/asset/${id}`, { custom_fields: custom }), reload, 'Gespeichert')}>Zusatzfelder speichern</Button>}
          </Paper>
        </Grid.Col>
        <Grid.Col span={12}>
          <Paper withBorder p="md">
            <Title order={4} mb="sm">Beziehungen</Title>
            <Table>
              <Table.Tbody>
                {[...data.outgoing.map((r: any) => ({ ...r, other: r.target_asset_id })), ...data.incoming.map((r: any) => ({ ...r, other: r.source_asset_id }))].map((r: any) => (
                  <Table.Tr key={r.id}>
                    <Table.Td w={220}><Text size="sm" c="dimmed">{r.type_name}</Text></Table.Td>
                    <Table.Td><Anchor size="sm" onClick={() => nav(`/schutzobjekte/${r.other}`)}>{r.ref_code} {r.name}</Anchor> <Badge size="xs" variant="light">{r.group_name}</Badge></Table.Td>
                    <Table.Td w={140}>{r.inherits_protection && <Text size="xs" c="dimmed">vererbt Schutzbedarf</Text>}</Table.Td>
                    <Table.Td w={40}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => del(`/api/e/asset_relation/${r.id}`), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {canWrite && (
              <Group mt="sm" align="end">
                <Select size="xs" w={170} label="Richtung" data={[{ value: 'out', label: 'Dieses Objekt …' }, { value: 'in', label: '… dieses Objekt' }]} value={rel.dir} onChange={(v) => setRel({ dir: v ?? 'out' })} />
                <Select size="xs" w={240} label="Beziehung" data={(rel.dir === 'out' ? outTypes : inTypes).map((t) => ({ value: t.id, label: rel.dir === 'out' ? t.name : (t.reverse_name ?? t.name) }))} value={rel.type ?? null} onChange={(v) => setRel({ ...rel, type: v, target: null })} />
                <Select size="xs" w={300} label="Schutzobjekt" searchable disabled={!otherGroup} data={allAssets.filter((x) => x.id !== id && x.asset_group_id === otherGroup).map((x) => ({ value: x.id, label: `${x.ref_code} ${x.name}` }))} value={rel.target ?? null} onChange={(v) => setRel({ ...rel, target: v })} />
                <Button size="xs" leftSection={<IconPlus size={14} />} onClick={addRelation}>Verknüpfen</Button>
              </Group>
            )}
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="sm">Controls an diesem Schutzobjekt</Title>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Control</Table.Th><Table.Th>Status</Table.Th><Table.Th>Erfüllungsgrad %</Table.Th><Table.Th /></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.controls.map((c: any) => (
                  <Table.Tr key={c.id}>
                    <Table.Td><Anchor size="sm" onClick={() => nav(`/controls/${c.control_id}`)}>{c.ref_code} {c.name}</Anchor>
                      {c.acceptance_criteria && <Text size="xs" c="dimmed">Kriterium: {c.acceptance_criteria}</Text>}</Table.Td>
                    <Table.Td w={150}><Select size="xs" disabled={!canWrite} data={O.control_status} value={c.status} onChange={(v) => run(() => put(`/api/e/control_implementation/${c.id}`, { status: v }), reload)} /></Table.Td>
                    <Table.Td w={110}><NumberInput size="xs" min={0} max={100} step={10} disabled={!canWrite} defaultValue={c.fulfillment_pct}
                      onBlur={(e) => run(() => put(`/api/e/control_implementation/${c.id}`, { fulfillment_pct: Number(e.currentTarget.value) || 0 }), reload)} /></Table.Td>
                    <Table.Td w={40}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => del(`/api/e/control_implementation/${c.id}`), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {canWrite && <Group mt="sm" align="end">
              <Select size="xs" w={340} searchable placeholder="Control zuordnen" data={controls.filter((c) => !data.controls.some((x: any) => x.control_id === c.id)).map((c) => ({ value: c.id, label: `${c.ref_code} ${c.name}` }))} value={newCtl} onChange={setNewCtl} />
              <Button size="xs" disabled={!newCtl} onClick={() => run(() => post('/api/e/control_implementation', { control_id: newCtl, asset_id: id }), () => { setNewCtl(null); reload(); })}>Zuordnen</Button>
            </Group>}
            {data.inheritedControls.length > 0 && <>
              <Text size="sm" fw={600} mt="md">Mitwirkende Controls von tragenden Schutzobjekten</Text>
              {data.inheritedControls.map((c: any) => (
                <Text size="sm" key={c.id}>{c.ref_code} {c.name} <Text span c="dimmed" size="xs">über {c.from_asset_ref} {c.from_asset_name}, {c.fulfillment_pct} %</Text></Text>
              ))}
            </>}
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="sm">Risiken</Title>
            {data.risks.map((r: any) => (
              <Group key={r.id} justify="space-between" mb={4}>
                <Anchor size="sm" onClick={() => nav(`/risiken/${r.id}`)}>{r.ref_code} {r.title}</Anchor>
                <LevelBadge label={r.net?.level_label} color={r.net?.level_color} score={r.net?.score} />
              </Group>
            ))}
            {!data.risks.length && <Text size="sm" c="dimmed">Keine Risiken verknüpft</Text>}
            <Title order={4} mt="md" mb="sm">Massnahmen</Title>
            {data.measures.map((m: any) => <Group key={m.id} justify="space-between"><Text size="sm">{m.ref_code} {m.title}</Text><StatusBadge status={m.status} /></Group>)}
            {!data.measures.length && <Text size="sm" c="dimmed">Keine</Text>}
          </Paper>
        </Grid.Col>
      </Grid>
      <EntityModal entity="asset" fields={assetFields()} opened={editing} initial={a} onClose={() => setEditing(false)} onSaved={reload} />
      <Modal opened={!!adj} onClose={() => setAdj(null)} title={`Schutzbedarf anpassen: ${adj?.name ?? ''}`}>
        {adj && <Stack gap="sm">
          <Text size="sm" c="dimmed">Nach dem Maximumprinzip ergibt sich {adj.inherited_level ? `vererbt Stufe ${adj.inherited_level}` : 'kein vererbter Wert'}. Bei Kumulation (mehrere Objekte zusammen wiegen schwerer) oder Verteilung (redundante Systeme) kann der Wert begründet angepasst werden.</Text>
          <Select label="Anpassung" data={[{ value: 'none', label: 'keine' }, { value: 'cumulation', label: 'Kumulation (erhöhen)' }, { value: 'distribution', label: 'Verteilung (senken)' }, { value: 'other', label: 'andere' }]}
            value={adj.adjustment} onChange={(v) => setAdj({ ...adj, adjustment: v ?? 'none' })} allowDeselect={false} />
          {adj.adjustment !== 'none' && <>
            <Select label="Angepasster Schutzbedarf" data={levelOptions(adj.scale_id)} value={adj.adjusted_value ? String(adj.adjusted_value) : null} onChange={(v) => setAdj({ ...adj, adjusted_value: v ? Number(v) : null })} />
            <Textarea label="Begründung" required autosize minRows={2} value={adj.adjustment_reason ?? ''} onChange={(e) => setAdj({ ...adj, adjustment_reason: e.currentTarget.value })} />
          </>}
          <Group justify="flex-end"><Button onClick={async () => { if (await setClass(adj, {})) setAdj(null); }}>Speichern</Button></Group>
        </Stack>}
      </Modal>
    </Stack>
  );
}

