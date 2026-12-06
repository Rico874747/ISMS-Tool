import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ActionIcon, Alert, Badge, Button, Group, Modal, NumberInput, Paper, Select, SimpleGrid, Stack, Table, Text, TextInput, Title, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconCheck, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { del, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { formatDate, useRef } from '../components/fields';
import { PrintButton } from '../components/PrintButton';
import { AREA_COLORS, radarMultiSvg } from '../components/radar';
import { fmt } from './Assessments';

type Member = { interview_id: string; weight: number };

/** Liste der Konsolidierungen (z.B. IT und OT eines Energieversorgers) */
export function Consolidations() {
  const { canWrite, leQuery } = useApp();
  const nav = useNavigate();
  const { data } = useApi<any[]>(`/api/maturity-consolidations${leQuery}`);
  const [creating, setCreating] = useState(false);
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <Text size="sm" c="dimmed" maw={760}>Mehrere Bereichs-Assessments (z.B. IT und OT) zu einer Gesamtbewertung zusammenführen: je Kategorie gewichteter Mittelwert, danach Funktion und Gesamt. Erfüllt, wenn der Mittelwert das Soll erreicht; liegt ein Bereich unter Soll oder weichen die Bereiche um 1 Tier oder mehr ab, erscheint ein Hinweis.</Text>
        {canWrite && <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setCreating(true)}>Neue Konsolidierung</Button>}
      </Group>
      <Table striped highlightOnHover verticalSpacing={4}>
        <Table.Thead><Table.Tr><Table.Th>Nr.</Table.Th><Table.Th>Konsolidierung</Table.Th><Table.Th>Bereiche</Table.Th><Table.Th>Gesellschaft</Table.Th><Table.Th>Gesamt</Table.Th><Table.Th>Soll</Table.Th><Table.Th>erfüllt</Table.Th><Table.Th>Hinweise</Table.Th></Table.Tr></Table.Thead>
        <Table.Tbody>
          {(data ?? []).map((r) => (
            <Table.Tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/assessments/konsolidierung/${r.id}`)}>
              <Table.Td><Text size="sm" ff="monospace">{r.ref_code}</Text></Table.Td>
              <Table.Td>{r.title}</Table.Td>
              <Table.Td><Group gap={4}>{r.areas.map((a: string) => <Badge key={a} variant="outline" size="sm">{a}</Badge>)}</Group></Table.Td>
              <Table.Td>{r.legal_entity_name}</Table.Td>
              <Table.Td>{fmt(r.ist)}</Table.Td><Table.Td>{fmt(r.soll)}</Table.Td>
              <Table.Td>{r.fulfilled == null ? '–' : r.fulfilled ? <Text c="teal" size="sm">ja</Text> : <Text c="red" size="sm">nein</Text>}</Table.Td>
              <Table.Td>{r.warnings ? <Badge color="orange" variant="light" leftSection={<IconAlertTriangle size={12} />}>{r.warnings}</Badge> : ''}</Table.Td>
            </Table.Tr>
          ))}
          {!data?.length && <Table.Tr><Table.Td colSpan={8}><Text c="dimmed" size="sm">Noch keine Konsolidierungen</Text></Table.Td></Table.Tr>}
        </Table.Tbody>
      </Table>
      {creating && <ConsolidationForm onClose={() => setCreating(false)} />}
    </Paper>
  );
}

function MemberEditor({ leId, members, onChange }: { leId: string | null; members: Member[]; onChange: (m: Member[]) => void }) {
  const list = useApi<any[]>('/api/interviews?scale=maturity');
  const opts = (list.data ?? []).filter((a) => !leId || a.legal_entity_id === leId);
  const label = (a: any) => `${a.ref_code} ${a.title}${a.area ? ` (${a.area})` : ''}`;
  return (
    <Stack gap={6}>
      <Text size="sm" fw={500}>Bereichs-Assessments und Gewichte</Text>
      {members.map((m, i) => (
        <Group key={i} gap="xs" wrap="nowrap">
          <Select style={{ flex: 1 }} size="xs" searchable data={opts.filter((a) => a.id === m.interview_id || !members.some((x) => x.interview_id === a.id)).map((a) => ({ value: a.id, label: label(a) }))}
            value={m.interview_id || null} onChange={(v) => onChange(members.map((x, j) => (j === i ? { ...x, interview_id: v ?? '' } : x)))} placeholder="Assessment wählen" />
          <NumberInput size="xs" w={90} min={0.1} max={100} step={0.5} decimalScale={2} value={m.weight} onChange={(v) => onChange(members.map((x, j) => (j === i ? { ...x, weight: Number(v) || 1 } : x)))} />
          <ActionIcon variant="subtle" color="red" disabled={members.length <= 2} onClick={() => onChange(members.filter((_, j) => j !== i))} aria-label="entfernen"><IconTrash size={14} /></ActionIcon>
        </Group>
      ))}
      <Group><Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => onChange([...members, { interview_id: '', weight: 1 }])}>Bereich</Button>
        <Text size="xs" c="dimmed">Gleiche Gewichte = einfacher Mittelwert (Standard)</Text></Group>
    </Stack>
  );
}

function ConsolidationForm({ onClose }: { onClose: () => void }) {
  const { le } = useApp();
  const nav = useNavigate();
  const entities = useRef('legal_entity');
  const [title, setTitle] = useState('');
  const [leSel, setLe] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([{ interview_id: '', weight: 1 }, { interview_id: '', weight: 1 }]);
  const leId = leSel ?? le ?? entities[0]?.id ?? null;
  const valid = title.trim() && leId && members.filter((m) => m.interview_id).length >= 2;
  const save = () => run(async () => {
    const r = await post('/api/maturity-consolidations', { title, legal_entity_id: leId, members: members.filter((m) => m.interview_id) });
    onClose(); nav(`/assessments/konsolidierung/${r.consolidation.id}`);
  });
  return (
    <Modal opened onClose={onClose} title="Neue Konsolidierung" size="lg">
      <Stack gap="sm">
        <TextInput label="Titel" required placeholder="z.B. IKT-Minimalstandard 2026 IT/OT" value={title} onChange={(e) => setTitle(e.currentTarget.value)} />
        <Select label="Gesellschaft" required data={entities.map((e) => ({ value: e.id, label: e.name }))} value={leId} onChange={setLe} allowDeselect={false} />
        <MemberEditor leId={leId} members={members} onChange={setMembers} />
        <Group justify="flex-end"><Button variant="default" onClick={onClose}>Abbrechen</Button><Button disabled={!valid} onClick={save}>Anlegen</Button></Group>
      </Stack>
    </Modal>
  );
}

function Fulfilled({ v }: { v: boolean | null }) {
  if (v == null) return <Text size="sm">–</Text>;
  return v ? <Text c="teal" size="sm" fw={600}>ja</Text> : <Text c="red" size="sm" fw={600}>nein</Text>;
}

function Warn({ w }: { w: string[] }) {
  if (!w.length) return null;
  return <Tooltip multiline w={280} label={w.join(' · ')}><IconAlertTriangle size={16} color="var(--mantine-color-orange-6)" /></Tooltip>;
}

/** Vergleichstabelle: je Zeile Bereiche, konsolidiert, Soll, erfuellt, Hinweise */
function CompareTable({ head, rows, areas }: { head: string; rows: any[]; areas: { id: string; label: string }[] }) {
  return (
    <Table verticalSpacing={4} striped>
      <Table.Thead><Table.Tr>
        <Table.Th>{head}</Table.Th>
        {areas.map((a, i) => <Table.Th key={a.id} ta="right" style={{ color: AREA_COLORS[i % AREA_COLORS.length] }}>{a.label}</Table.Th>)}
        <Table.Th ta="right">konsolidiert</Table.Th><Table.Th ta="right">Soll</Table.Th><Table.Th>erfüllt</Table.Th><Table.Th w={28} />
      </Table.Tr></Table.Thead>
      <Table.Tbody>
        {rows.map((r) => (
          <Table.Tr key={r.code} fw={r.bold ? 700 : undefined} bg={r.warnings.length ? 'orange.0' : undefined}>
            <Table.Td>{r.label ?? r.title}</Table.Td>
            {areas.map((a) => { const v = r.areas.find((x: any) => x.id === a.id); return <Table.Td key={a.id} ta="right" c={v?.ist != null && v.ist < v.soll ? 'red' : undefined}>{fmt(v?.ist)}</Table.Td>; })}
            <Table.Td ta="right" fw={700}>{fmt(r.ist)}</Table.Td><Table.Td ta="right">{fmt(r.soll)}</Table.Td>
            <Table.Td><Fulfilled v={r.fulfilled} /></Table.Td><Table.Td><Warn w={r.warnings} /></Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function MultiRadar({ axes, rows, areas, size = 340 }: { axes: string[]; rows: any[]; areas: { id: string; label: string }[]; size?: number }) {
  const series: { label: string; color: string; values: (number | null)[]; dash?: string; fill?: boolean; width?: number }[] = [
    { label: 'Soll', color: '#e8590c', dash: '4 3', values: rows.map((r) => r.soll) },
    ...areas.map((a, i) => ({ label: a.label, color: AREA_COLORS[i % AREA_COLORS.length], values: rows.map((r) => r.areas.find((x: any) => x.id === a.id)?.ist ?? null), width: 1.3 })),
    { label: 'konsolidiert', color: '#212529', values: rows.map((r) => r.ist), fill: true, width: 2 },
  ];
  return (
    <Stack gap={2} align="center">
      <div className="lueg-chart" dangerouslySetInnerHTML={{ __html: radarMultiSvg(axes, series, size) }} />
      <Group gap="md">{series.map((s) => <Text key={s.label} size="xs"><span style={{ color: s.color }}>{s.dash ? '┄' : '■'}</span> {s.label}</Text>)}</Group>
    </Stack>
  );
}

const short = (t: string) => t.replace(/\s*\(.*\)\s*$/, '');

export function ConsolidationDetail() {
  const { cid } = useParams();
  const nav = useNavigate();
  const { canWrite } = useApp();
  const { data, setData } = useApi<any>(`/api/maturity-consolidations/${cid}`);
  const [editing, setEditing] = useState<Member[] | null>(null);
  if (!data) return null;
  const c = data.consolidation, r = data.result;
  const areas = r.areas.map((a: any) => ({ id: a.id, label: a.label }));
  const saveMembers = () => editing && run(async () => { setData(await put(`/api/maturity-consolidations/${cid}`, { members: editing.filter((m) => m.interview_id) })); setEditing(null); });
  const remove = () => run(async () => { await del(`/api/maturity-consolidations/${cid}`); nav('/assessments/t/konsolidierung'); });
  return (
    <Stack gap="sm">
      <Group justify="space-between" align="start">
        <div>
          <Title order={3}>{c.ref_code} {c.title}</Title>
          <Text size="sm" c="dimmed">{c.legal_entity_name} · konsolidierte Bewertung aus {areas.length} Bereichen</Text>
        </div>
        <Group>
          {canWrite && <Button size="xs" variant="default" onClick={() => setEditing(data.members.map((m: any) => ({ interview_id: m.interview_id, weight: m.weight })))}>Bereiche und Gewichte</Button>}
          {canWrite && <Button size="xs" variant="subtle" color="red" onClick={remove}>Löschen</Button>}
          <PrintButton type="maturity_consolidated" size="xs" params={() => ({ id: cid })} />
        </Group>
      </Group>

      <Paper withBorder p="sm">
        <Group gap="xl" mb="xs">
          <Text size="sm">Gesamtreife konsolidiert <b>{fmt(r.overall.ist)}</b> · Soll {fmt(r.overall.soll)}</Text>
          {r.overall.fulfilled == null ? <Badge color="gray" variant="light">noch nicht bewertet</Badge> : r.overall.fulfilled ? <Badge color="teal" leftSection={<IconCheck size={12} />}>erfüllt</Badge> : <Badge color="red" leftSection={<IconX size={12} />}>nicht erfüllt</Badge>}
          {r.warnings > 0 && <Badge color="orange" variant="light" leftSection={<IconAlertTriangle size={12} />}>{r.warnings} Hinweise</Badge>}
        </Group>
        {r.overall.warnings.length > 0 && <Alert color="orange" icon={<IconAlertTriangle size={16} />} mb="xs" title={r.overall.fulfilled ? 'Erfüllt nur im Mittel' : 'Hinweis'}>{r.overall.warnings.join(' · ')}</Alert>}
        <Table verticalSpacing={4}>
          <Table.Thead><Table.Tr><Table.Th>Bereich</Table.Th><Table.Th>Assessment</Table.Th><Table.Th ta="right">Gewicht</Table.Th><Table.Th ta="right">Gesamt</Table.Th><Table.Th ta="right">Soll</Table.Th><Table.Th>erfüllt</Table.Th><Table.Th>bewertet</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {r.areas.map((a: any, i: number) => {
              const m = data.members.find((x: any) => x.interview_id === a.id);
              return (
                <Table.Tr key={a.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/assessments/${a.id}`)}>
                  <Table.Td><Text fw={600} c={AREA_COLORS[i % AREA_COLORS.length]}>{a.label}</Text></Table.Td>
                  <Table.Td>{m?.ref_code} {m?.title}{m?.interview_date ? ` (${formatDate(m.interview_date)})` : ''}</Table.Td>
                  <Table.Td ta="right">{a.weight}</Table.Td>
                  <Table.Td ta="right">{fmt(a.overall.ist)}</Table.Td><Table.Td ta="right">{fmt(a.overall.soll)}</Table.Td>
                  <Table.Td><Fulfilled v={a.overall.fulfilled} /></Table.Td>
                  <Table.Td>{a.overall.rated + a.overall.na} / {a.overall.total}{!a.complete && <Badge ml={6} size="xs" color="orange" variant="light">unvollständig</Badge>}</Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Paper>

      <Paper withBorder p="md">
        <Title order={4} mb="sm">Gesamtreife je Funktion</Title>
        <SimpleGrid cols={{ base: 1, lg: 2 }}>
          <CompareTable head="Funktion" areas={areas} rows={[...r.functions.map((f: any) => ({ ...f, label: `${f.code} ${short(f.title)}` })), { ...r.overall, label: 'Gesamt', bold: true }]} />
          <MultiRadar areas={areas} axes={r.functions.map((f: any) => `${f.code} ${short(f.title)}`)} rows={r.functions} />
        </SimpleGrid>
      </Paper>
      {r.functions.map((f: any) => (
        <Paper key={f.code} withBorder p="md">
          <Title order={4} mb="sm">{f.code} {f.title}</Title>
          <SimpleGrid cols={{ base: 1, lg: 2 }}>
            <CompareTable head="Kategorie" areas={areas} rows={[...f.categories.map((x: any) => ({ ...x, label: `${x.code} ${x.title}` })), { ...f, label: `${f.code} gesamt`, bold: true }]} />
            <MultiRadar areas={areas} axes={f.categories.map((x: any) => short(x.title))} rows={f.categories} size={320} />
          </SimpleGrid>
        </Paper>
      ))}

      {editing && (
        <Modal opened onClose={() => setEditing(null)} title="Bereiche und Gewichte" size="lg">
          <Stack>
            <MemberEditor leId={c.legal_entity_id} members={editing} onChange={setEditing} />
            <Group justify="flex-end"><Button variant="default" onClick={() => setEditing(null)}>Abbrechen</Button><Button disabled={editing.filter((m) => m.interview_id).length < 2} onClick={saveMembers}>Speichern</Button></Group>
          </Stack>
        </Modal>
      )}
    </Stack>
  );
}

