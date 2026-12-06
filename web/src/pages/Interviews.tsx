import { useState } from 'react';
import { IconMessages, IconTemplate } from '@tabler/icons-react';
import { PageTitle } from '../components/PageTitle';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, Group, Modal, MultiSelect, Paper, Progress, Select, Stack, Table, Tabs, Text, TextInput, Textarea, Title } from '@mantine/core';
import { IconPlus, IconListCheck } from '@tabler/icons-react';
import { post, run, useApi } from '../api';
import { useApp } from '../ctx';
import { formatDate, invalidateRefs, useRef } from '../components/fields';
import { label } from '../defs';

const STATUS_COLOR: Record<string, string> = { planned: 'gray', in_progress: 'blue', in_review: 'orange', completed: 'green' };

/** Interviews fuer die Gap-Analyse und Checklisten-Vorlagen */
export function Interviews() {
  const { tab } = useParams();
  const nav = useNavigate();
  return (
    <Stack>
      <PageTitle>Interviews</PageTitle>
      <Tabs value={tab ?? 'liste'} onChange={(v) => nav(v === 'liste' ? '/interviews' : `/interviews/t/${v}`)} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="liste" leftSection={<IconMessages size={14} />}>Interviews</Tabs.Tab>
          <Tabs.Tab value="vorlagen" leftSection={<IconTemplate size={14} />}>Checklisten-Vorlagen</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="liste" pt="md"><InterviewList /></Tabs.Panel>
        <Tabs.Panel value="vorlagen" pt="md"><Templates /></Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

function InterviewList() {
  const { canWrite, leQuery } = useApp();
  const nav = useNavigate();
  const { data } = useApi<any[]>(`/api/interviews${leQuery}`);
  const [creating, setCreating] = useState(false);
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <Text size="sm" c="dimmed">Gap-Analyse im Gespräch: Befund, Erfüllungsgrad je Gesellschaft, Massnahmen mit Zuständigkeit und Termin. Ergebnisse gelten ab dem Speichern.</Text>
        {canWrite && <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setCreating(true)}>Neues Interview</Button>}
      </Group>
      <Table striped highlightOnHover verticalSpacing={4}>
        <Table.Thead><Table.Tr>
          <Table.Th>Nr.</Table.Th><Table.Th>Interview</Table.Th><Table.Th>Gesellschaft</Table.Th><Table.Th>Schutzobjekt</Table.Th><Table.Th>Datum</Table.Th>
          <Table.Th>Status</Table.Th><Table.Th w={180}>Fortschritt</Table.Th><Table.Th>Ø Erfüllung</Table.Th>
        </Table.Tr></Table.Thead>
        <Table.Tbody>
          {(data ?? []).map((r) => (
            <Table.Tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/interviews/${r.id}`)}>
              <Table.Td><Text size="sm" ff="monospace">{r.ref_code}</Text></Table.Td>
              <Table.Td>{r.title}</Table.Td>
              <Table.Td>{r.legal_entity_name}</Table.Td>
              <Table.Td>{r.asset_name ?? ''}</Table.Td>
              <Table.Td>{formatDate(r.interview_date)}</Table.Td>
              <Table.Td><Badge variant="light" color={STATUS_COLOR[r.status]}>{label('interview_status', r.status)}</Badge></Table.Td>
              <Table.Td><Group gap={6} wrap="nowrap"><Progress value={r.items ? (100 * r.answered) / r.items : 0} w={100} /><Text size="xs">{r.answered}/{r.items}</Text></Group></Table.Td>
              <Table.Td>{r.avg_fulfillment != null ? `${r.avg_fulfillment} %` : ''}</Table.Td>
            </Table.Tr>
          ))}
          {!data?.length && <Table.Tr><Table.Td colSpan={8}><Text c="dimmed" size="sm">Noch keine Interviews</Text></Table.Td></Table.Tr>}
        </Table.Tbody>
      </Table>
      <NewInterview opened={creating} onClose={() => setCreating(false)} />
    </Paper>
  );
}

function NewInterview({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { le } = useApp();
  const nav = useNavigate();
  const templates = useApi<any[]>(opened ? '/api/checklists' : null);
  const entities = useRef('legal_entity');
  const persons = useRef('person');
  const catalogs = useRef('hazard_catalog');
  const assets = useApi<any[]>(opened ? '/api/assets' : null);
  const [v, setV] = useState<Record<string, any>>({});
  const set = (k: string, x: any) => setV((s) => ({ ...s, [k]: x }));
  const leId = v.legal_entity_id ?? le ?? entities[0]?.id ?? null;
  const catIds: string[] = v.hazard_catalog_ids ?? catalogs.filter((c) => c.is_default).map((c) => c.id);
  const save = () => run(async () => {
    const iv = await post('/api/interviews', { ...v, legal_entity_id: leId, hazard_catalog_ids: catIds });
    onClose(); setV({});
    nav(v.template_checklist_id ? `/interviews/${iv.id}` : `/checklisten/${iv.checklist_id}`);
  });
  return (
    <Modal opened={opened} onClose={onClose} title="Neues Interview" size="lg">
      <Stack gap="sm">
        <TextInput label="Titel" required placeholder="z.B. Gap-Analyse IT-Betrieb" value={v.title ?? ''} onChange={(e) => set('title', e.currentTarget.value)} />
        <Select label="Checkliste aus Vorlage" description="leer = Checkliste danach von Grund auf zusammenstellen" clearable
          data={(templates.data ?? []).map((t) => ({ value: t.id, label: `${t.name} (${t.items} Punkte)` }))} value={v.template_checklist_id ?? null} onChange={(x) => set('template_checklist_id', x)} />
        <Group grow>
          <Select label="Gesellschaft" required data={entities.map((e) => ({ value: e.id, label: e.name }))} value={leId} onChange={(x) => set('legal_entity_id', x)} allowDeselect={false} />
          <TextInput label="Datum" type="date" value={v.interview_date ?? ''} onChange={(e) => set('interview_date', e.currentTarget.value || null)} />
        </Group>
        <Select label="Schutzobjekt (optional)" description="Erfüllungsgrad wird dann auch an der Umsetzung beim Schutzobjekt gespeichert" searchable clearable
          data={(assets.data ?? []).filter((a) => !leId || a.legal_entity_id === leId).map((a) => ({ value: a.id, label: `${a.ref_code ?? ''} ${a.name}`.trim() }))}
          value={v.asset_id ?? null} onChange={(x) => set('asset_id', x)} />
        <MultiSelect label="Interviewpartner" searchable data={persons.map((p) => ({ value: p.id, label: p.function ? `${p.name} (${p.function})` : p.name }))}
          value={v.participant_person_ids ?? []} onChange={(x) => set('participant_person_ids', x)} />
        <MultiSelect label="Gefährdungskataloge" description="Standard: BSI Elementare Gefährdungen (G 0)" data={catalogs.map((c) => ({ value: c.id, label: c.name }))} value={catIds} onChange={(x) => set('hazard_catalog_ids', x)} />
        <Textarea label="Notizen" autosize minRows={2} value={v.notes ?? ''} onChange={(e) => set('notes', e.currentTarget.value)} />
        <Group justify="flex-end"><Button variant="default" onClick={onClose}>Abbrechen</Button><Button disabled={!v.title?.trim() || !leId} onClick={save}>Anlegen</Button></Group>
      </Stack>
    </Modal>
  );
}

function Templates() {
  const { canWrite } = useApp();
  const nav = useNavigate();
  const { data } = useApi<any[]>('/api/checklists');
  const [name, setName] = useState('');
  const create = () => run(async () => { const c = await post('/api/checklists', { name }); invalidateRefs('checklist'); nav(`/checklisten/${c.id}`); });
  return (
    <Paper withBorder p="md">
      <Text size="sm" c="dimmed" mb="sm">Wiederverwendbare Checklisten. Ein Interview übernimmt eine Kopie als feste Liste; spätere Änderungen an der Vorlage verändern laufende Interviews nicht.</Text>
      {canWrite && <Group mb="sm"><TextInput size="xs" placeholder="Name der neuen Vorlage" value={name} onChange={(e) => setName(e.currentTarget.value)} w={320} />
        <Button size="xs" leftSection={<IconPlus size={14} />} disabled={!name.trim()} onClick={create}>Vorlage anlegen</Button></Group>}
      <Table striped highlightOnHover verticalSpacing={4}>
        <Table.Thead><Table.Tr><Table.Th>Vorlage</Table.Th><Table.Th>Aufbau</Table.Th><Table.Th>Punkte</Table.Th><Table.Th /></Table.Tr></Table.Thead>
        <Table.Tbody>
          {(data ?? []).map((t) => (
            <Table.Tr key={t.id}>
              <Table.Td>{t.name}</Table.Td><Table.Td>{label('build_mode', t.build_mode)}</Table.Td><Table.Td>{t.items}</Table.Td>
              <Table.Td><Button size="xs" variant="subtle" leftSection={<IconListCheck size={14} />} onClick={() => nav(`/checklisten/${t.id}`)}>Bearbeiten</Button></Table.Td>
            </Table.Tr>
          ))}
          {!data?.length && <Table.Tr><Table.Td colSpan={4}><Text c="dimmed" size="sm">Noch keine Vorlagen</Text></Table.Td></Table.Tr>}
        </Table.Tbody>
      </Table>
    </Paper>
  );
}
