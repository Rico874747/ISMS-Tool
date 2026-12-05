import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ActionIcon, Anchor, Badge, Button, Group, Modal, MultiSelect, NumberInput, Paper, Select, Stack, Table, Text, Textarea, Title, Tooltip } from '@mantine/core';
import { IconCheck, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { useApi, put, post, del, run } from '../api';
import { useApp } from '../ctx';
import { invalidateRefs, useRef } from './fields';
import { label, O } from '../defs';

const ORIGIN_COLOR: Record<string, string> = { manual: 'gray', rule: 'indigo', inherited: 'teal', ai: 'grape' };

/** Controls am Schutzobjekt: ISO-Nummer, Status, Erfüllungsgrad, Kriterien, Herkunft; Vorschläge aus Regeln; Zuordnung aus Katalog. */
export function AssetControls({ assetId, data, reload }: { assetId: string; data: any; reload: () => void }) {
  const nav = useNavigate();
  const { canWrite } = useApp();
  const controls = useRef('control');
  const [adding, setAdding] = useState(false);
  const [reject, setReject] = useState<any | null>(null);
  const decide = (s: any, decision: 'accept' | 'not_applicable', reason?: string) =>
    run(() => post(`/api/assets/${assetId}/suggestions`, { control_id: s.control_id, rule_id: s.rule_id, decision, reason }), () => { setReject(null); reload(); });
  const acceptAll = () => run(async () => { for (const s of data.suggestions) await post(`/api/assets/${assetId}/suggestions`, { control_id: s.control_id, rule_id: s.rule_id, decision: 'accept' }); }, reload, 'Vorschläge übernommen');
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <Title order={4}>Controls an diesem Schutzobjekt</Title>
        {canWrite && <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setAdding(true)}>Control zuordnen</Button>}
      </Group>
      <Table>
        <Table.Thead><Table.Tr><Table.Th>Norm</Table.Th><Table.Th>Control</Table.Th><Table.Th>Status</Table.Th><Table.Th>Erfüllung %</Table.Th><Table.Th>Herkunft</Table.Th><Table.Th /></Table.Tr></Table.Thead>
        <Table.Tbody>
          {data.controls.map((c: any) => (
            <Table.Tr key={c.id}>
              <Table.Td w={70}><Text size="xs" ff="monospace">{c.requirement_codes ?? '–'}</Text></Table.Td>
              <Table.Td><Anchor size="sm" onClick={() => nav(`/controls/${c.control_id}`)}>{c.ref_code} {c.name}</Anchor>
                {c.acceptance_criteria && <Text size="xs" c="dimmed">Kriterium: {c.acceptance_criteria}</Text>}
                {c.implementation_description && <Text size="xs" c="dimmed">{c.implementation_description}</Text>}</Table.Td>
              <Table.Td w={140}><Select size="xs" disabled={!canWrite} data={O.control_status} value={c.status} onChange={(v) => run(() => put(`/api/e/control_implementation/${c.id}`, { status: v }), reload)} /></Table.Td>
              <Table.Td w={95}><NumberInput size="xs" min={0} max={100} step={10} disabled={!canWrite || c.status === 'not_applicable'} defaultValue={c.fulfillment_pct ?? undefined}
                onBlur={(e) => run(() => put(`/api/e/control_implementation/${c.id}`, { fulfillment_pct: e.currentTarget.value === '' ? null : Number(e.currentTarget.value) }), reload)} /></Table.Td>
              <Table.Td w={80}><Badge size="xs" variant="light" color={ORIGIN_COLOR[c.origin] ?? 'gray'}>{label('impl_origin', c.origin)}</Badge></Table.Td>
              <Table.Td w={36}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => del(`/api/e/control_implementation/${c.id}`), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
            </Table.Tr>
          ))}
          {!data.controls.length && <Table.Tr><Table.Td colSpan={6}><Text size="sm" c="dimmed">Noch keine Controls zugeordnet.</Text></Table.Td></Table.Tr>}
        </Table.Tbody>
      </Table>

      {data.suggestions?.length > 0 && <Paper withBorder p="sm" mt="md" bg="indigo.0">
        <Group justify="space-between" mb={6}>
          <div><Text size="sm" fw={600}>Vorschläge aus Anwendbarkeitsregeln ({data.suggestions.length})</Text>
            <Text size="xs" c="dimmed">Diese Controls gelten laut Regel für {data.asset.group_name}. Übernehmen oder begründet als nicht anwendbar festhalten.</Text></div>
          {canWrite && <Button size="xs" variant="light" onClick={acceptAll}>Alle übernehmen</Button>}
        </Group>
        <Stack gap={2} mah={320} style={{ overflowY: 'auto' }}>
          {data.suggestions.map((s: any) => (
            <Group key={s.control_id} justify="space-between" wrap="nowrap">
              <Text size="sm"><Text span ff="monospace" size="xs" mr={6}>{s.requirement_codes ?? s.ref_code}</Text>{s.name.replace(/^[\d.]+\s/, '')}
                {s.class_name && <Text span size="xs" c="dimmed"> (Klasse {s.class_name})</Text>}{s.min_protection_level && <Text span size="xs" c="dimmed"> (ab Schutzbedarf {s.min_protection_level})</Text>}</Text>
              {canWrite && <Group gap={4} wrap="nowrap">
                <Tooltip label="Übernehmen"><ActionIcon variant="light" color="green" onClick={() => decide(s, 'accept')}><IconCheck size={14} /></ActionIcon></Tooltip>
                <Tooltip label="Nicht anwendbar"><ActionIcon variant="light" color="gray" onClick={() => setReject(s)}><IconX size={14} /></ActionIcon></Tooltip>
              </Group>}
            </Group>
          ))}
        </Stack>
      </Paper>}

      {data.inheritedControls.length > 0 && <>
        <Text size="sm" fw={600} mt="md">Mitwirkende Controls von tragenden Schutzobjekten</Text>
        {data.inheritedControls.map((c: any) => (
          <Text size="sm" key={c.id}>{c.ref_code} {c.name} <Text span c="dimmed" size="xs">über {c.from_asset_ref} {c.from_asset_name}{c.fulfillment_pct != null ? `, ${c.fulfillment_pct} %` : ''}</Text></Text>
        ))}
      </>}

      <Modal opened={!!reject} onClose={() => setReject(null)} title="Nicht anwendbar">
        {reject && <RejectForm s={reject} onSave={(reason) => decide(reject, 'not_applicable', reason)} />}
      </Modal>
      {adding && <AddControlModal assetId={assetId} existing={data.controls.map((c: any) => c.control_id)} controls={controls}
        onClose={() => setAdding(false)} onDone={() => { setAdding(false); invalidateRefs('control'); reload(); }} />}
    </Paper>
  );
}

function RejectForm({ s, onSave }: { s: any; onSave: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return <Stack>
    <Text size="sm">{s.requirement_codes} {s.name}</Text>
    <Textarea label="Begründung" required autosize minRows={2} placeholder="z.B. keine Eigenentwicklung, durch Dienstleister abgedeckt" value={reason} onChange={(e) => setReason(e.currentTarget.value)} />
    <Group justify="flex-end"><Button disabled={!reason.trim()} onClick={() => onSave(reason)}>Festhalten</Button></Group>
  </Stack>;
}

/** «ISO x.y» direkt zuordnen: Anforderung aus dem Katalog (Control wird bei Bedarf angelegt) oder bestehendes Control */
function AddControlModal({ assetId, existing, controls, onClose, onDone }: { assetId: string; existing: string[]; controls: any[]; onClose: () => void; onDone: () => void }) {
  const reqs = useApi<any[]>('/api/requirements').data ?? [];
  const [reqIds, setReqIds] = useState<string[]>([]);
  const [ctlIds, setCtlIds] = useState<string[]>([]);
  const save = () => run(() => post(`/api/assets/${assetId}/controls`, { requirement_ids: reqIds, control_ids: ctlIds }), onDone, 'Zugeordnet');
  return (
    <Modal opened onClose={onClose} title="Control zuordnen" size="lg">
      <Stack>
        <MultiSelect label="Aus Katalog" description="Suche nach Nummer oder Titel, z.B. 8.13. Fehlt das Control noch, wird es 1:1 aus der Anforderung angelegt."
          searchable clearable data={reqs.map((q) => ({ value: q.id, label: `${q.code} ${q.title ?? ''} (${q.framework_name})` }))} value={reqIds} onChange={setReqIds} maxDropdownHeight={300} />
        <MultiSelect label="Bestehendes Control" searchable clearable data={controls.filter((c) => !existing.includes(c.id)).map((c) => ({ value: c.id, label: `${c.ref_code} ${c.name}` }))}
          value={ctlIds} onChange={setCtlIds} maxDropdownHeight={300} />
        <Group justify="flex-end"><Button disabled={!reqIds.length && !ctlIds.length} onClick={save}>Zuordnen ({reqIds.length + ctlIds.length})</Button></Group>
      </Stack>
    </Modal>
  );
}
