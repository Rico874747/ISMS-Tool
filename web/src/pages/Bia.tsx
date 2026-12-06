import { useEffect, useMemo, useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ActionIcon, Alert, Badge, Button, Checkbox, Grid, Group, Modal, NumberInput, Paper, Select, SimpleGrid, Stack, Switch, Table, Text, TextInput, Textarea, Title, Tooltip,
} from '@mantine/core';
import {
  IconAlertTriangle, IconArrowLeft, IconArrowRight, IconChartHistogram, IconCheck, IconClipboardText, IconCopy, IconFileDescription, IconFirstAidKit, IconLink,
  IconPencil, IconPlus, IconSend, IconTrash, IconUsersGroup, IconClockHour4, IconArrowBackUp,
} from '@tabler/icons-react';
import { del, notifyError, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { formatDate, useRef } from '../components/fields';
import { ProcessSteps } from '../components/ProcessSteps';
import { PrintButton } from '../components/PrintButton';
import { O, label } from '../defs';

const STATUS_COLOR: Record<string, string> = { draft: 'gray', in_review: 'yellow', approved: 'teal', superseded: 'gray' };
const GROUP_TO_KIND: Record<string, string> = { application: 'application', system: 'system', infrastructure: 'infrastructure', information: 'information', process: 'downstream' };
const KIND_GROUP: Record<string, string | null> = { application: 'application', system: 'system', infrastructure: 'infrastructure', information: 'information', upstream: 'process', downstream: 'process' };

function BiaStatus({ status }: { status: string }) {
  return <Badge variant="light" color={STATUS_COLOR[status] ?? 'gray'} maw="none" style={{ flexShrink: 0 }}>{label('bia_status', status)}</Badge>;
}

// ------------------------------------------------------------------ Liste
export function BiaList() {
  const { canWrite, leQuery } = useApp();
  const nav = useNavigate();
  const { data } = useApi<any[]>(`/api/bias${leQuery}`);
  const [creating, setCreating] = useState(false);
  const [all, setAll] = useState(false);
  const rows = (data ?? []).filter((r) => all || r.is_latest);
  return (
    <Stack>
      <Group justify="space-between">
        <div><PageTitle>Business Impact Analyse</PageTitle>
          <Text size="sm" c="dimmed">Je Geschäftsprozess: beschreiben, Ressourcen, Schaden über die Zeit, MTPD/RTO/RPO/MBCO, Notfallmassnahmen, Freigabe</Text></div>
        <Group>
          <PrintButton type="bia_overview" params={() => ({})} disabled={!rows.length} />
          {canWrite && <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>Neue BIA</Button>}
        </Group>
      </Group>
      <Paper withBorder>
        <Group justify="flex-end" p="xs"><Switch size="xs" label="auch frühere Versionen" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} /></Group>
        <Table striped highlightOnHover>
          <Table.Thead><Table.Tr><Table.Th>Nr.</Table.Th><Table.Th>Geschäftsprozess</Table.Th><Table.Th>Gesellschaft</Table.Th><Table.Th>Prozesseigner</Table.Th>
            <Table.Th>MTPD</Table.Th><Table.Th>RTO</Table.Th><Table.Th>RPO</Table.Th><Table.Th>MBCO</Table.Th><Table.Th>Status</Table.Th><Table.Th>Überprüfung</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {rows.map((r) => (
              <Table.Tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/bia/${r.id}`)}>
                <Table.Td><Text size="sm" ff="monospace">{r.ref_code}</Text><Text size="xs" c="dimmed">Version {r.version_no}</Text></Table.Td>
                <Table.Td><Text size="sm" fw={500}>{r.asset_name}</Text><Text size="xs" c="dimmed">{r.asset_ref}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.legal_entity_name}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.owner_name ?? '–'}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.mtpd ?? '–'}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.rto ?? '–'}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.rpo ?? '–'}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.mbco ?? '–'}</Text></Table.Td>
                <Table.Td><Group gap={4} wrap="nowrap"><BiaStatus status={r.status} />{r.gaps > 0 && <Badge color="red" variant="filled" maw="none">{r.gaps} Lücken</Badge>}</Group></Table.Td>
                <Table.Td><Text size="sm" c={r.next_review_at && r.next_review_at.slice(0, 10) < new Date().toISOString().slice(0, 10) ? 'red' : undefined}>{formatDate(r.next_review_at) || '–'}</Text></Table.Td>
              </Table.Tr>
            ))}
            {!rows.length && <Table.Tr><Table.Td colSpan={10}><Text size="sm" c="dimmed">Noch keine BIA erfasst. Mit «Neue BIA» einen Geschäftsprozess wählen.</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
      </Paper>
      <NewBia opened={creating} onClose={() => setCreating(false)} onCreated={(id) => nav(`/bia/${id}`)} />
    </Stack>
  );
}

function NewBia({ opened, onClose, onCreated }: { opened: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const assets = useApi<any[]>(opened ? '/api/e/asset' : null).data ?? [];
  const groups = useRef('asset_group');
  const persons = useRef('person');
  const proc = groups.find((g) => g.code === 'process')?.id;
  const [v, setV] = useState<any>({});
  useEffect(() => { if (opened) setV({}); }, [opened]);
  const procs = assets.filter((a) => a.asset_group_id === proc).map((a) => ({ value: a.id, label: `${a.ref_code} ${a.name}` }));
  const personOpts = persons.map((p) => ({ value: p.id, label: p.function ? `${p.name} (${p.function})` : p.name }));
  return (
    <Modal opened={opened} onClose={onClose} title="Neue Business Impact Analyse">
      <Stack>
        <Select label="Geschäftsprozess" required searchable data={procs} value={v.asset_id ?? null} onChange={(x) => setV({ ...v, asset_id: x })}
          description="Prozesse stammen aus den Schutzobjekten (Gruppe Prozesse). Vorhandene BCM-Werte werden übernommen." />
        <Select label="Prozessverantwortliche/r (genehmigt)" searchable clearable data={personOpts} value={v.owner_person_id ?? null} onChange={(x) => setV({ ...v, owner_person_id: x })} />
        <Select label="Prüfung/Review BCM-Verantwortliche/r" searchable clearable data={personOpts} value={v.bcm_person_id ?? null} onChange={(x) => setV({ ...v, bcm_person_id: x })} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Abbrechen</Button>
          <Button disabled={!v.asset_id} onClick={async () => { try { const r = await post('/api/bias', v); onClose(); onCreated(r.id); } catch (e) { notifyError(e); } }}>Anlegen</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

// ------------------------------------------------------------------ Workflow-Maske
export function BiaDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { canWrite } = useApp();
  const { data, reload } = useApi<any>(`/api/bias/${id}/full`);
  const persons = useRef('person');
  const [step, setStep] = useState<string | null>(null);
  useEffect(() => { setStep(null); }, [id]);
  useEffect(() => { if (data && data.bia.id === id && !step) setStep(data.bia.current_step ?? 'prozess'); }, [data, step, id]);
  if (!data || !step || data.bia.id !== id) return null;
  const b = data.bia;
  const ro = !canWrite || b.status === 'approved' || b.status === 'superseded';
  const personOpts = persons.map((p) => ({ value: p.id, label: p.function ? `${p.name} (${p.function})` : p.name }));
  const go = (s: string) => { setStep(s); if (canWrite) put(`/api/bias/${id}`, { current_step: s }).catch(() => undefined); };
  const order: string[] = data.steps_order;
  const next = () => { const i = order.indexOf(step); if (i < order.length - 1) go(order[i + 1]); };
  const steps = [
    { value: 'prozess', label: 'Prozess', icon: <IconFileDescription size={22} />, done: data.done.prozess },
    { value: 'ressourcen', label: 'Ressourcen', icon: <IconUsersGroup size={22} />, done: data.done.ressourcen, count: data.resources.length },
    { value: 'schaden', label: 'Schaden über Zeit', icon: <IconChartHistogram size={22} />, done: data.done.schaden },
    { value: 'parameter', label: 'MTPD · RTO · RPO', icon: <IconClockHour4 size={22} />, done: data.done.parameter, count: data.gaps.length || null },
    { value: 'notfall', label: 'Notfallmassnahmen', icon: <IconFirstAidKit size={22} />, done: data.done.notfall, count: data.strategies.length + data.steps.length || null },
    { value: 'freigabe', label: 'Prüfung, Genehmigung', icon: <IconClipboardText size={22} />, done: data.done.freigabe },
  ];
  const props = { data, id: id!, ro, reload, personOpts, next };
  return (
    <Stack>
      <Group justify="space-between" align="flex-start">
        <Group align="flex-start">
          <ActionIcon variant="subtle" onClick={() => nav('/bia')} mt={4}><IconArrowLeft /></ActionIcon>
          <div>
            <Group gap="xs"><Text size="sm" c="dimmed" ff="monospace">{b.ref_code}</Text><Badge variant="outline" size="sm">Version {b.version_no}</Badge><BiaStatus status={b.status} />
              {data.gaps.length > 0 && <Badge color="red" variant="filled" maw="none">{data.gaps.length} BCM-Lücken</Badge>}</Group>
            <Title order={2}>{b.title}</Title>
            <Text size="sm" c="dimmed">Prozess {b.asset_ref} {b.asset_name} · {b.legal_entity_name}{b.owner_name ? ` · Prozessverantwortlich ${b.owner_name}` : ''}</Text>
          </div>
        </Group>
        <Group>
          {data.versions.length > 1 && <Select size="xs" w={190} value={b.id} allowDeselect={false} onChange={(v) => { if (v) { setStep(null); nav(`/bia/${v}`); } }}
            data={data.versions.map((v: any) => ({ value: v.id, label: `Version ${v.version_no} (${label('bia_status', v.status)})` }))} />}
          <PrintButton type="bia" params={() => ({ id })} />
          {canWrite && b.status === 'approved' && <Button variant="light" leftSection={<IconCopy size={16} />}
            onClick={() => run(async () => { const n = await post(`/api/bias/${id}/new-version`); setStep(null); nav(`/bia/${n.id}`); }, undefined, 'Neue Version angelegt')}>Neue Version</Button>}
          {canWrite && b.status === 'draft' && <Tooltip label="Entwurf löschen"><ActionIcon variant="subtle" color="red" size="lg"
            onClick={() => window.confirm('Diesen Entwurf löschen?') && run(() => del(`/api/bias/${id}`), () => nav('/bia'))}><IconTrash size={18} /></ActionIcon></Tooltip>}
        </Group>
      </Group>
      {ro && canWrite && <Alert color="teal" icon={<IconCheck />}>Diese Version ist {label('bia_status', b.status)} und schreibgeschützt. Für die Überprüfung «Neue Version» anlegen.</Alert>}
      {b.status === 'draft' && b.review_note && b.reviewed_at && <Alert color="orange" title="Zur Überarbeitung zurückgewiesen">{b.review_note}</Alert>}
      <Paper withBorder p="md" radius="md"><ProcessSteps steps={steps} value={step} onChange={go} /></Paper>
      {step === 'prozess' && <StepProcess {...props} />}
      {step === 'ressourcen' && <StepResources {...props} />}
      {step === 'schaden' && <StepImpact {...props} />}
      {step === 'parameter' && <StepParameters {...props} />}
      {step === 'notfall' && <StepEmergency {...props} />}
      {step === 'freigabe' && <StepApproval {...props} />}
    </Stack>
  );
}

type StepProps = { data: any; id: string; ro: boolean; reload: () => void; personOpts: { value: string; label: string }[]; next: () => void };

function SaveBar({ ro, onSave, next, dirty }: { ro: boolean; onSave: () => Promise<unknown>; next: () => void; dirty?: boolean }) {
  return (
    <Group justify="flex-end" mt="md">
      {!ro && <Button variant={dirty === false ? 'default' : 'filled'} onClick={() => run(onSave, undefined, 'Gespeichert')}>Speichern</Button>}
      <Button variant="light" rightSection={<IconArrowRight size={16} />} onClick={async () => { if (!ro && dirty !== false) { if (!(await run(onSave))) return; } next(); }}>Weiter</Button>
    </Group>
  );
}

// 1 Prozess beschreiben
function StepProcess({ data, id, ro, reload, personOpts, next }: StepProps) {
  const b = data.bia;
  const [v, setV] = useState<any>({});
  const [dirty, setDirty] = useState(false);
  useEffect(() => { setV({ title: b.title, owner_person_id: b.owner_person_id, bcm_person_id: b.bcm_person_id, purpose: b.purpose, objectives: b.objectives, outputs: b.outputs, customers: b.customers, peak_times: b.peak_times }); setDirty(false); }, [b]);
  const set = (k: string, x: unknown) => { setV((o: any) => ({ ...o, [k]: x })); setDirty(true); };
  const ta = (k: string, l: string, d: string, req = false) => (
    <Textarea label={l} description={d} required={req} autosize minRows={2} value={v[k] ?? ''} readOnly={ro} onChange={(e) => set(k, e.currentTarget.value)} />
  );
  return (
    <Paper withBorder p="md">
      <Title order={4} mb="xs">Geschäftsprozess beschreiben</Title>
      <Text size="sm" c="dimmed" mb="md">Der Prozesseigner beschreibt, wozu der Prozess dient und was er liefert. Diese Angaben sind die Grundlage für die Bewertung der Ausfallfolgen.</Text>
      <Grid>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <Stack>
            <TextInput label="Bezeichnung der BIA" value={v.title ?? ''} readOnly={ro} onChange={(e) => set('title', e.currentTarget.value)} />
            <Select label="Prozessverantwortliche/r (genehmigt)" searchable clearable data={personOpts} value={v.owner_person_id ?? null} readOnly={ro} onChange={(x) => set('owner_person_id', x)} />
            <Select label="Prüfung/Review BCM-Verantwortliche/r" searchable clearable data={personOpts} value={v.bcm_person_id ?? null} readOnly={ro} onChange={(x) => set('bcm_person_id', x)} />
            {ta('peak_times', 'Spitzenzeiten und kritische Termine', 'z.B. Monatsende, Jahresabschluss, Saison; in diesen Zeiten wirkt ein Ausfall stärker')}
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <Stack>
            {ta('purpose', 'Zweck', 'Wozu dient der Prozess?', true)}
            {ta('objectives', 'Ziele', 'Was soll erreicht werden, z.B. Termine, Qualität, gesetzliche Pflichten', true)}
            {ta('outputs', 'Produkte und Leistungen', 'Was liefert der Prozess?')}
            {ta('customers', 'Empfänger', 'Interne und externe Kunden, Behörden')}
          </Stack>
        </Grid.Col>
      </Grid>
      <SaveBar ro={ro} dirty={dirty} next={next} onSave={async () => { await put(`/api/bias/${id}`, v); setDirty(false); reload(); }} />
    </Paper>
  );
}

// 2 Ressourcen und Abhaengigkeiten
function StepResources({ data, id, ro, reload, next }: StepProps) {
  const [edit, setEdit] = useState<any | null>(null);
  const groups = useRef('asset_group');
  const assets = useApi<any[]>('/api/e/asset').data ?? [];
  const byKind = (k: string) => data.resources.filter((r: any) => r.kind === k);
  const linked = new Set(data.resources.map((r: any) => r.asset_id).filter(Boolean));
  const missing = data.dependents.filter((d: any) => !linked.has(d.asset_id));
  const importDeps = () => run(async () => {
    for (const d of missing) {
      const a = assets.find((x) => x.id === d.asset_id);
      const g = groups.find((x) => x.id === a?.asset_group_id)?.code;
      await post(`/api/bias/${id}/resources`, { kind: GROUP_TO_KIND[g] ?? 'other', asset_id: d.asset_id, name: d.name });
    }
  }, reload, `${missing.length} Abhängigkeiten übernommen`);
  const kinds = (O.bia_resource_kind as { value: string }[]).map((o) => o.value);
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="xs">
        <div><Title order={4}>Ressourcen und Abhängigkeiten</Title>
          <Text size="sm" c="dimmed">Was braucht der Prozess im Normalbetrieb und was mindestens im Notbetrieb? Personal, IT, Gebäude, Informationen, Lieferanten und Spezialisten, andere Prozesse.</Text></div>
        {!ro && missing.length > 0 && <Button variant="light" leftSection={<IconLink size={16} />} onClick={importDeps}>{missing.length} Abhängigkeiten aus Schutzobjekten übernehmen</Button>}
      </Group>
      <Stack gap="md" mt="md">
        {kinds.map((k) => (
          <div key={k}>
            <Group justify="space-between" mb={4}>
              <Text fw={600} size="sm">{label('bia_resource_kind', k)} <Text span c="dimmed" size="xs">({byKind(k).length})</Text></Text>
              {!ro && <Button size="compact-xs" variant="subtle" leftSection={<IconPlus size={12} />} onClick={() => setEdit({ kind: k })}>hinzufügen</Button>}
            </Group>
            {byKind(k).length > 0 && (
              <Table withTableBorder verticalSpacing={4} style={{ tableLayout: 'fixed' }}>
                <Table.Thead><Table.Tr><Table.Th>Ressource</Table.Th><Table.Th w={90}>Normal</Table.Th><Table.Th w={110}>Notbetrieb min.</Table.Th>
                  <Table.Th w={280}>Stellvertretung / Alternative</Table.Th><Table.Th w={130}>benötigt nach</Table.Th><Table.Th w={70} /></Table.Tr></Table.Thead>
                <Table.Tbody>
                  {byKind(k).map((r: any) => (
                    <Table.Tr key={r.id}>
                      <Table.Td><Group gap={6}><Text size="sm" fw={500}>{r.name}</Text>{r.asset_ref && <Badge size="xs" variant="light">{r.asset_ref}</Badge>}
                        {r.key_person && <Badge size="xs" color="orange" variant="light" maw="none">Schlüsselperson</Badge>}</Group>
                        {r.description && <Text size="xs" c="dimmed">{r.description}</Text>}</Table.Td>
                      <Table.Td><Text size="sm">{r.normal_qty ?? '–'}</Text></Table.Td>
                      <Table.Td><Text size="sm">{r.min_qty ?? '–'}</Text></Table.Td>
                      <Table.Td><Text size="sm">{r.substitute ?? '–'}</Text></Table.Td>
                      <Table.Td><Text size="sm">{r.needed_label ?? '–'}</Text></Table.Td>
                      <Table.Td>{!ro && <Group gap={2} wrap="nowrap">
                        <ActionIcon size="sm" variant="subtle" onClick={() => setEdit(r)}><IconPencil size={14} /></ActionIcon>
                        <ActionIcon size="sm" variant="subtle" color="red" onClick={() => run(() => del(`/api/bias/${id}/resources/${r.id}`), reload)}><IconTrash size={14} /></ActionIcon>
                      </Group>}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            )}
          </div>
        ))}
      </Stack>
      <ResourceModal value={edit} onClose={() => setEdit(null)} id={id} reload={reload} levels={data.levels} assets={assets} groups={groups} />
      <SaveBar ro next={next} onSave={async () => undefined} dirty={false} />
    </Paper>
  );
}

function ResourceModal({ value, onClose, id, reload, levels, assets, groups }: { value: any; onClose: () => void; id: string; reload: () => void; levels: any[]; assets: any[]; groups: any[] }) {
  const [v, setV] = useState<any>({});
  useEffect(() => { if (value) setV({ ...value }); }, [value]);
  if (!value) return null;
  const gcode = KIND_GROUP[v.kind];
  const gid = groups.find((g) => g.code === gcode)?.id;
  const assetOpts = gcode ? assets.filter((a) => a.asset_group_id === gid).map((a) => ({ value: a.id, label: `${a.ref_code} ${a.name}` })) : [];
  const staff = v.kind === 'staff';
  const save = async () => {
    const body = { kind: v.kind, asset_id: v.asset_id || null, name: v.name, description: v.description, normal_qty: v.normal_qty ?? null, min_qty: v.min_qty ?? null,
      key_person: !!v.key_person, substitute: v.substitute, needed_level_id: v.needed_level_id || null };
    if (v.id) await put(`/api/bias/${id}/resources/${v.id}`, body); else await post(`/api/bias/${id}/resources`, body);
  };
  return (
    <Modal opened onClose={onClose} title={`${label('bia_resource_kind', v.kind)}: ${v.id ? 'bearbeiten' : 'hinzufügen'}`} size="lg">
      <Stack>
        {gcode && <Select label="Schutzobjekt" searchable clearable data={assetOpts} value={v.asset_id ?? null}
          onChange={(x) => setV({ ...v, asset_id: x, name: v.name || assets.find((a) => a.id === x)?.name })} description="Verknüpfung, damit RTO/RPO an die Systeme vererbt werden" />}
        <TextInput label={staff ? 'Rolle bzw. Team' : v.kind === 'supplier' ? 'Lieferant bzw. Spezialist' : 'Bezeichnung'} required value={v.name ?? ''} onChange={(e) => setV({ ...v, name: e.currentTarget.value })} />
        <Textarea label="Beschreibung" autosize minRows={2} value={v.description ?? ''} onChange={(e) => setV({ ...v, description: e.currentTarget.value })}
          description={v.kind === 'supplier' ? 'Leistung, Vertrag/SLA, Erreichbarkeit im Notfall' : undefined} />
        <SimpleGrid cols={2}>
          <NumberInput label={staff ? 'Personen im Normalbetrieb' : 'Menge normal'} min={0} value={v.normal_qty ?? ''} onChange={(x) => setV({ ...v, normal_qty: x === '' ? null : x })} />
          <NumberInput label={staff ? 'Mindestbesetzung Notbetrieb' : 'Mindestbedarf Notbetrieb'} min={0} value={v.min_qty ?? ''} onChange={(x) => setV({ ...v, min_qty: x === '' ? null : x })} />
        </SimpleGrid>
        <TextInput label={staff ? 'Stellvertretung' : 'Alternative'} value={v.substitute ?? ''} onChange={(e) => setV({ ...v, substitute: e.currentTarget.value })} />
        <Select label="Benötigt spätestens nach" clearable data={levels.filter((l) => l.kind === 'time').map((l) => ({ value: l.id, label: l.label }))} value={v.needed_level_id ?? null}
          onChange={(x) => setV({ ...v, needed_level_id: x })} />
        {staff && <Checkbox label="Schlüsselperson (Wissen nur bei wenigen Personen)" checked={!!v.key_person} onChange={(e) => setV({ ...v, key_person: e.currentTarget.checked })} />}
        <Group justify="flex-end"><Button variant="default" onClick={onClose}>Abbrechen</Button>
          <Button disabled={!v.name?.trim()} onClick={() => run(save, () => { onClose(); reload(); }, 'Gespeichert')}>Speichern</Button></Group>
      </Stack>
    </Modal>
  );
}

// 3 Schadensanalyse ueber die Zeit
function StepImpact({ data, id, ro, reload, next }: StepProps) {
  const { categories, levels } = data.impactModel;
  const times = data.levels.filter((l: any) => l.kind === 'time');
  const key = (c: string, t: string) => `${c}|${t}`;
  const [cells, setCells] = useState<Record<string, number | null>>({});
  const [tol, setTol] = useState<number>(data.tolerance);
  const [note, setNote] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    setCells(Object.fromEntries(data.impacts.map((i: any) => [key(i.impact_category_id, i.time_level_id), i.level_value])));
    setTol(data.tolerance); setNote(data.bia.impact_note ?? ''); setDirty(false);
  }, [data]);
  const color = (v: number | null | undefined) => {
    const l = levels.find((x: any) => x.value === v);
    return l ? (l.color ?? data.impactModel.model.levelDefs.find((d: any) => d.label === l.label)?.color ?? null) : null;
  };
  // Vorschlag lokal berechnen (gleiche Regel wie Server)
  const proposal = useMemo(() => {
    const list = Object.entries(cells).filter(([, v]) => v != null);
    if (!list.length) return null;
    for (const t of times) if (list.some(([k, v]) => k.endsWith(`|${t.id}`) && (v as number) >= tol)) return { label: t.label, reached: true };
    return { label: times[times.length - 1]?.label, reached: false };
  }, [cells, tol, times]);
  // Werte nach rechts uebernehmen: Schaden nimmt mit der Zeit nicht ab
  const setCell = (c: string, ti: number, v: number | null) => {
    const n = { ...cells, [key(c, times[ti].id)]: v };
    if (v != null) for (let j = ti + 1; j < times.length; j++) { const k = key(c, times[j].id); if (n[k] == null || (n[k] as number) < v) n[k] = v; }
    setCells(n); setDirty(true);
  };
  const save = async () => {
    await put(`/api/bias/${id}/impacts`, { impacts: Object.entries(cells).map(([k, v]) => { const [c, t] = k.split('|'); return { impact_category_id: c, time_level_id: t, level_value: v }; }) });
    await put(`/api/bias/${id}`, { tolerance_level: tol, impact_note: note });
    setDirty(false); reload();
  };
  const opts = levels.map((l: any) => ({ value: String(l.value), label: `${l.value} ${l.label}` }));
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" align="flex-start">
        <div><Title order={4}>Schadensanalyse über die Zeit</Title>
          <Text size="sm" c="dimmed" maw={760}>Wie gross ist der Schaden, wenn der Prozess ausfällt, nach 1 Stunde, 4 Stunden, 1 Tag usw.? Die Kategorien und Stufen stammen aus dem Risikomodell
            «{data.impactModel.model.name}». Ein Wert wird nach rechts übernommen, weil der Schaden mit der Zeit nicht kleiner wird.</Text></div>
        <Paper withBorder p="sm" bg={proposal?.reached ? 'red.0' : 'gray.0'} miw={230}>
          <Text size="xs" c="dimmed">Vorschlag MTPD</Text>
          <Text fw={700} size="lg">{proposal?.label ?? '–'}</Text>
          <Text size="xs" c="dimmed">{proposal ? (proposal.reached ? `ab hier Schaden «nicht tragbar» (≥ ${tol})` : 'Schwelle nie erreicht, längste Stufe') : 'noch keine Bewertung'}</Text>
        </Paper>
      </Group>
      <Group my="sm">
        <Select size="xs" w={260} label="Nicht tragbar ab Stufe" data={opts} value={String(tol)} readOnly={ro} allowDeselect={false} onChange={(x) => { setTol(Number(x)); setDirty(true); }} />
      </Group>
      <div style={{ overflowX: 'auto' }}>
        <Table withTableBorder withColumnBorders verticalSpacing={4} style={{ minWidth: 220 + times.length * 110 }}>
          <Table.Thead><Table.Tr><Table.Th w={200}>Auswirkung</Table.Th>{times.map((t: any) => <Table.Th key={t.id} ta="center"><Text size="xs" fw={700}>{t.label}</Text></Table.Th>)}</Table.Tr></Table.Thead>
          <Table.Tbody>
            {categories.map((c: any) => (
              <Table.Tr key={c.id}>
                <Table.Td><Text size="sm" fw={500}>{c.name}</Text></Table.Td>
                {times.map((t: any, ti: number) => {
                  const v = cells[key(c.id, t.id)];
                  const bg = color(v);
                  return (
                    <Table.Td key={t.id} p={2} style={{ background: bg ?? undefined, outline: v != null && v >= tol ? '2px solid #1a1b1e' : undefined, outlineOffset: -2 }}>
                      <Select size="xs" variant="unstyled" data={[{ value: '0', label: '–' }, ...opts]} value={v != null ? String(v) : '0'} readOnly={ro} allowDeselect={false}
                        aria-label={`${c.name} nach ${t.label}`} onChange={(x) => setCell(c.id, ti, !x || x === '0' ? null : Number(x))}
                        styles={{ input: { fontWeight: 600, textAlign: 'center', paddingLeft: 4, paddingRight: 4 } }} rightSection={<span />} rightSectionWidth={0} />
                    </Table.Td>
                  );
                })}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </div>
      <Textarea mt="md" label="Begründung und Annahmen" autosize minRows={2} value={note} readOnly={ro} onChange={(e) => { setNote(e.currentTarget.value); setDirty(true); }}
        description="z.B. Vertragsstrafen ab Tag 2, Meldepflicht nach 24 Stunden, Kundenabwanderung nach 1 Woche" />
      <SaveBar ro={ro} dirty={dirty} next={next} onSave={save} />
    </Paper>
  );
}

// 4 Wiederanlaufparameter
function StepParameters({ data, id, ro, reload, next }: StepProps) {
  const b = data.bia;
  const times = data.levels.filter((l: any) => l.kind === 'time').map((l: any) => ({ value: l.id, label: l.label }));
  const mbco = data.levels.filter((l: any) => l.kind === 'mbco').map((l: any) => ({ value: l.id, label: l.label }));
  const [v, setV] = useState<any>({});
  const [dirty, setDirty] = useState(false);
  useEffect(() => { setV({ mtpd_level_id: b.mtpd_level_id, mtpd_override_reason: b.mtpd_override_reason, rto_level_id: b.rto_level_id, rpo_level_id: b.rpo_level_id, mbco_level_id: b.mbco_level_id, parameter_note: b.parameter_note }); setDirty(false); }, [b]);
  const set = (k: string, x: unknown) => { setV((o: any) => ({ ...o, [k]: x })); setDirty(true); };
  const p = data.proposal;
  const deviates = p?.reached && v.mtpd_level_id && v.mtpd_level_id !== p.level.id;
  return (
    <Paper withBorder p="md">
      <Title order={4} mb="xs">Wiederanlaufparameter</Title>
      <Text size="sm" c="dimmed" mb="md">Die Werte gelten als Soll für den Prozess und werden beim Speichern in die BCM-Werte des Schutzobjekts übernommen. Von dort erben die abhängigen
        Applikationen und Systeme das Soll; ist deren Ist schlechter, entsteht eine Lücke.</Text>
      <Grid>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <Stack>
            <Select label="MTPD: maximal tolerierbare Ausfallzeit" data={times} value={v.mtpd_level_id ?? null} readOnly={ro} clearable onChange={(x) => set('mtpd_level_id', x)}
              description={p ? `Vorschlag aus der Schadensanalyse: ${p.level?.label}` : 'Zuerst die Schadensanalyse erfassen, dann gibt es einen Vorschlag'} />
            {p?.level && !ro && v.mtpd_level_id !== p.level.id && <Button size="xs" variant="light" w="fit-content" onClick={() => set('mtpd_level_id', p.level.id)}>Vorschlag {p.level.label} übernehmen</Button>}
            {deviates && <Textarea label="Begründung der Abweichung vom Vorschlag" required autosize value={v.mtpd_override_reason ?? ''} readOnly={ro} onChange={(e) => set('mtpd_override_reason', e.currentTarget.value)} />}
            <Select label="RTO: Wiederanlaufzeit (Ziel)" description="muss kürzer oder gleich der MTPD sein" data={times} value={v.rto_level_id ?? null} readOnly={ro} clearable onChange={(x) => set('rto_level_id', x)} />
            <Select label="RPO: maximal tolerierbarer Datenverlust" data={times} value={v.rpo_level_id ?? null} readOnly={ro} clearable onChange={(x) => set('rpo_level_id', x)} />
            <Select label="MBCO: Mindestniveau im Notbetrieb" data={mbco} value={v.mbco_level_id ?? null} readOnly={ro} clearable onChange={(x) => set('mbco_level_id', x)} />
            <Textarea label="Bemerkungen" autosize minRows={2} value={v.parameter_note ?? ''} readOnly={ro} onChange={(e) => set('parameter_note', e.currentTarget.value)} />
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          {data.warnings.map((w: string) => <Alert key={w} color="orange" icon={<IconAlertTriangle />} mb="xs">{w}</Alert>)}
          <Text fw={600} size="sm" mb={4}>Abhängige Schutzobjekte: Soll aus diesem Prozess und Ist</Text>
          <Table withTableBorder verticalSpacing={4}>
            <Table.Thead><Table.Tr><Table.Th>Schutzobjekt</Table.Th><Table.Th>Wert</Table.Th><Table.Th>Soll</Table.Th><Table.Th>Ist</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {data.dependents.flatMap((d: any) => d.values.map((x: any, i: number) => (
                <Table.Tr key={`${d.asset_id}${x.parameter}`} bg={x.gap ? 'red.0' : undefined}>
                  <Table.Td>{i === 0 && <><Text size="sm" fw={500}>{d.ref_code} {d.name}</Text><Text size="xs" c="dimmed">{d.group_name}</Text></>}</Table.Td>
                  <Table.Td><Text size="sm">{x.label}</Text></Table.Td>
                  <Table.Td><Text size="sm">{x.target ?? '–'}</Text></Table.Td>
                  <Table.Td><Group gap={4}><Text size="sm">{x.actual ?? '–'}</Text>{x.gap && <Badge color="red" size="xs">Lücke</Badge>}</Group></Table.Td>
                </Table.Tr>
              )))}
              {!data.dependents.length && <Table.Tr><Table.Td colSpan={4}><Text size="sm" c="dimmed">Keine abhängigen Schutzobjekte verknüpft (Schutzobjekte › Beziehungen).</Text></Table.Td></Table.Tr>}
            </Table.Tbody>
          </Table>
        </Grid.Col>
      </Grid>
      <SaveBar ro={ro} dirty={dirty} next={next} onSave={async () => { await put(`/api/bias/${id}`, { ...v, mtpd_override_reason: deviates ? v.mtpd_override_reason : null }); setDirty(false); reload(); }} />
    </Paper>
  );
}

// 5 Notfallstrategie und -ablauf
function StepEmergency({ data, id, ro, reload, personOpts, next }: StepProps) {
  const [strat, setStrat] = useState<any | null>(null);
  const [st, setSt] = useState<any | null>(null);
  const [note, setNote] = useState(data.bia.strategy_note ?? '');
  useEffect(() => setNote(data.bia.strategy_note ?? ''), [data]);
  const phases = O.bia_phase as { value: string; label: string }[];
  return (
    <Stack>
      <Paper withBorder p="md">
        <Group justify="space-between" mb="xs">
          <div><Title order={4}>Kontinuitätsstrategien</Title>
            <Text size="sm" c="dimmed">Wie wird der Prozess bei einem Ausfall weitergeführt? Was noch vorbereitet werden muss, wird als Massnahme (Quelle «BIA») verfolgt.</Text></div>
          {!ro && <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setStrat({ kind: 'workaround' })}>Strategie</Button>}
        </Group>
        <Table withTableBorder verticalSpacing={4}>
          <Table.Thead><Table.Tr><Table.Th w={190}>Art</Table.Th><Table.Th>Strategie</Table.Th><Table.Th>Voraussetzungen</Table.Th><Table.Th w={110}>vorbereitet</Table.Th><Table.Th w={220}>Massnahme</Table.Th><Table.Th w={70} /></Table.Tr></Table.Thead>
          <Table.Tbody>
            {data.strategies.map((s: any) => (
              <Table.Tr key={s.id}>
                <Table.Td><Text size="sm">{label('bia_strategy_kind', s.kind)}</Text></Table.Td>
                <Table.Td><Text size="sm">{s.description}</Text></Table.Td>
                <Table.Td><Text size="sm">{s.prerequisites ?? '–'}</Text></Table.Td>
                <Table.Td>{s.ready ? <Badge color="teal" variant="light">ja</Badge> : <Badge color="orange" variant="light">offen</Badge>}</Table.Td>
                <Table.Td>{s.measure_id ? <Text size="sm">{s.measure_ref} · {label('measure_status', s.measure_status)}{s.measure_due ? ` · ${formatDate(s.measure_due)}` : ''}</Text>
                  : !ro && !s.ready && <Button size="compact-xs" variant="light" onClick={() => run(() => post(`/api/bias/${id}/strategies/${s.id}/measure`, {}), reload, 'Massnahme angelegt')}>Massnahme anlegen</Button>}</Table.Td>
                <Table.Td>{!ro && <Group gap={2} wrap="nowrap">
                  <ActionIcon size="sm" variant="subtle" onClick={() => setStrat(s)}><IconPencil size={14} /></ActionIcon>
                  <ActionIcon size="sm" variant="subtle" color="red" onClick={() => run(() => del(`/api/bias/${id}/strategies/${s.id}`), reload)}><IconTrash size={14} /></ActionIcon></Group>}</Table.Td>
              </Table.Tr>
            ))}
            {!data.strategies.length && <Table.Tr><Table.Td colSpan={6}><Text size="sm" c="dimmed">Noch keine Strategie erfasst</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
        <Textarea mt="sm" label="Bemerkungen zur Strategie" autosize minRows={2} value={note} readOnly={ro} onChange={(e) => setNote(e.currentTarget.value)}
          onBlur={() => !ro && note !== (data.bia.strategy_note ?? '') && run(() => put(`/api/bias/${id}`, { strategy_note: note }), reload)} />
      </Paper>
      <Paper withBorder p="md">
        <Title order={4} mb="xs">Notfallablauf</Title>
        <Text size="sm" c="dimmed" mb="sm">Was ist im Ereignisfall zu tun, durch wen und bis wann? Dieser Ablauf erscheint im BIA-Bericht als Auszug für das Notfallhandbuch.</Text>
        <SimpleGrid cols={{ base: 1, md: 2, xl: 4 }}>
          {phases.map((ph) => (
            <Paper key={ph.value} withBorder p="sm" bg="var(--mantine-color-default-hover)">
              <Group justify="space-between" mb={6}><Text fw={600} size="sm">{ph.label}</Text>
                {!ro && <ActionIcon size="sm" variant="light" onClick={() => setSt({ phase: ph.value })} aria-label={`${ph.label} hinzufügen`}><IconPlus size={14} /></ActionIcon>}</Group>
              <Stack gap={6}>
                {data.steps.filter((s: any) => s.phase === ph.value).map((s: any, n: number) => (
                  <Paper key={s.id} p="xs" withBorder style={{ cursor: ro ? undefined : 'pointer' }} onClick={() => !ro && setSt(s)}>
                    <Text size="sm">{n + 1}. {s.description}</Text>
                    <Text size="xs" c="dimmed">{[s.responsible_name, s.timing].filter(Boolean).join(' · ') || '–'}</Text>
                  </Paper>
                ))}
              </Stack>
            </Paper>
          ))}
        </SimpleGrid>
      </Paper>
      <SaveBar ro next={next} onSave={async () => undefined} dirty={false} />
      <StrategyModal value={strat} onClose={() => setStrat(null)} id={id} reload={reload} />
      <StepModal value={st} onClose={() => setSt(null)} id={id} reload={reload} personOpts={personOpts} />
    </Stack>
  );
}

function StrategyModal({ value, onClose, id, reload }: { value: any; onClose: () => void; id: string; reload: () => void }) {
  const [v, setV] = useState<any>({});
  useEffect(() => { if (value) setV({ ...value }); }, [value]);
  if (!value) return null;
  const save = async () => {
    const body = { kind: v.kind, description: v.description, prerequisites: v.prerequisites, ready: !!v.ready };
    if (v.id) await put(`/api/bias/${id}/strategies/${v.id}`, body); else await post(`/api/bias/${id}/strategies`, body);
  };
  return (
    <Modal opened onClose={onClose} title="Kontinuitätsstrategie">
      <Stack>
        <Select label="Art" data={O.bia_strategy_kind} value={v.kind} allowDeselect={false} onChange={(x) => setV({ ...v, kind: x })} />
        <Textarea label="Strategie" required autosize minRows={2} value={v.description ?? ''} onChange={(e) => setV({ ...v, description: e.currentTarget.value })}
          description="z.B. Rechnungen manuell mit Vorlage erfassen und nach Wiederanlauf nachbuchen" />
        <Textarea label="Voraussetzungen" autosize value={v.prerequisites ?? ''} onChange={(e) => setV({ ...v, prerequisites: e.currentTarget.value })}
          description="z.B. Papiervorlagen, Notebook-Pool, Vertrag mit Ersatzlieferant" />
        <Switch label="vorbereitet und getestet" checked={!!v.ready} onChange={(e) => setV({ ...v, ready: e.currentTarget.checked })} />
        <Group justify="flex-end"><Button variant="default" onClick={onClose}>Abbrechen</Button>
          <Button disabled={!v.description?.trim()} onClick={() => run(save, () => { onClose(); reload(); }, 'Gespeichert')}>Speichern</Button></Group>
      </Stack>
    </Modal>
  );
}

function StepModal({ value, onClose, id, reload, personOpts }: { value: any; onClose: () => void; id: string; reload: () => void; personOpts: any[] }) {
  const [v, setV] = useState<any>({});
  useEffect(() => { if (value) setV({ ...value }); }, [value]);
  if (!value) return null;
  const save = async () => {
    const body = { phase: v.phase, description: v.description, responsible_person_id: v.responsible_person_id || null, timing: v.timing, resources: v.resources };
    if (v.id) await put(`/api/bias/${id}/steps/${v.id}`, body); else await post(`/api/bias/${id}/steps`, body);
  };
  return (
    <Modal opened onClose={onClose} title={`${label('bia_phase', v.phase)}: Schritt`}>
      <Stack>
        <Select label="Phase" data={O.bia_phase} value={v.phase} allowDeselect={false} onChange={(x) => setV({ ...v, phase: x })} />
        <Textarea label="Was ist zu tun?" required autosize minRows={2} value={v.description ?? ''} onChange={(e) => setV({ ...v, description: e.currentTarget.value })} />
        <Select label="Zuständig" searchable clearable data={personOpts} value={v.responsible_person_id ?? null} onChange={(x) => setV({ ...v, responsible_person_id: x })} />
        <TextInput label="Zeitpunkt" placeholder="z.B. innert 1 Stunde" value={v.timing ?? ''} onChange={(e) => setV({ ...v, timing: e.currentTarget.value })} />
        <TextInput label="Hilfsmittel" value={v.resources ?? ''} onChange={(e) => setV({ ...v, resources: e.currentTarget.value })} />
        <Group justify="space-between">
          {v.id ? <Button variant="subtle" color="red" leftSection={<IconTrash size={14} />} onClick={() => run(() => del(`/api/bias/${id}/steps/${v.id}`), () => { onClose(); reload(); })}>Löschen</Button> : <span />}
          <Group><Button variant="default" onClick={onClose}>Abbrechen</Button>
            <Button disabled={!v.description?.trim()} onClick={() => run(save, () => { onClose(); reload(); }, 'Gespeichert')}>Speichern</Button></Group>
        </Group>
      </Stack>
    </Modal>
  );
}

// 6 Pruefung und Freigabe
function StepApproval({ data, id, ro, reload, personOpts }: StepProps) {
  const { canWrite } = useApp();
  const b = data.bia;
  const [approver, setApprover] = useState<string | null>(b.owner_person_id ?? null);
  const [note, setNote] = useState('');
  const [nextReview, setNextReview] = useState<string>(b.next_review_at?.slice(0, 10) ?? '');
  const checks = [
    ['prozess', 'Prozess beschrieben (Zweck, Ziele)'], ['ressourcen', 'Ressourcen erfasst'], ['schaden', 'Schadensanalyse über die Zeit'],
    ['parameter', 'MTPD und RTO festgelegt'], ['notfall', 'Strategie und Notfallablauf'],
  ];
  return (
    <Paper withBorder p="md">
      <Title order={4} mb="xs">Prüfung und Genehmigung</Title>
      <Text size="sm" c="dimmed" mb="md">Die BIA wird mit dem Prozessverantwortlichen erarbeitet, in Begleitung des Beraters oder selbständig. Zum Schluss wird sie zur Prüfung eingereicht;
        die bzw. der BCM-Verantwortliche prüft Methodik und Vollständigkeit (Review), und die bzw. der Prozessverantwortliche genehmigt die Beurteilung. Die genehmigte Version ist eingefroren;
        die jährliche Überprüfung startet als neue Version.</Text>
      <Grid>
        <Grid.Col span={{ base: 12, md: 5 }}>
          <Stack gap={6}>
            {checks.map(([k, l]) => (
              <Group key={k} gap="xs">{data.done[k] ? <Badge color="teal" variant="filled" size="sm" circle><IconCheck size={10} /></Badge> : <Badge color="gray" variant="outline" size="sm" circle> </Badge>}
                <Text size="sm" c={data.done[k] ? undefined : 'dimmed'}>{l}</Text></Group>
            ))}
            {data.gaps.length > 0 && <Alert color="red" mt="xs" icon={<IconAlertTriangle />}>{data.gaps.length} BCM-Lücken bei abhängigen Schutzobjekten. Eine Genehmigung ist möglich; die Lücken bleiben in der Übersicht sichtbar.</Alert>}
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 7 }}>
          <Stack>
            <Group gap="xl">
              <div><Text size="xs" c="dimmed">Status</Text><BiaStatus status={b.status} /></div>
              {b.submitted_at && <div><Text size="xs" c="dimmed">eingereicht</Text><Text size="sm">{formatDate(b.submitted_at)}</Text></div>}
              {b.approved_at && <div><Text size="xs" c="dimmed">genehmigt</Text><Text size="sm">{formatDate(b.approved_at)} durch {b.approved_person_name ?? b.owner_name}</Text>
                <Text size="xs" c="dimmed">erfasst von {b.approved_by_name}</Text></div>}
              {b.next_review_at && <div><Text size="xs" c="dimmed">nächste Überprüfung</Text><Text size="sm">{formatDate(b.next_review_at)}</Text></div>}
            </Group>
            {b.review_note && <Alert color="gray" title="Hinweis der Prüfung">{b.review_note}</Alert>}
            {canWrite && b.status === 'draft' && (
              <Group>
                <TextInput type="date" label="Nächste Überprüfung (optional)" value={nextReview} onChange={(e) => setNextReview(e.currentTarget.value)}
                  onBlur={() => run(() => put(`/api/bias/${id}`, { next_review_at: nextReview || null }))} />
                <Button mt={24} leftSection={<IconSend size={16} />} onClick={() => run(() => post(`/api/bias/${id}/submit`), reload, 'Zur Prüfung eingereicht')}>Zur Prüfung einreichen</Button>
              </Group>
            )}
            {canWrite && b.status === 'in_review' && (
              <>
                <Textarea label="Hinweis der Prüfung" autosize minRows={2} value={note} onChange={(e) => setNote(e.currentTarget.value)} description="Pflicht beim Zurückweisen" />
                <Select label="Genehmigt durch (Prozessverantwortliche/r)" searchable data={personOpts} value={approver} onChange={setApprover} allowDeselect={false} w={360} />
                <Group>
                  <Button color="teal" leftSection={<IconCheck size={16} />} disabled={!approver}
                    onClick={() => run(() => post(`/api/bias/${id}/review`, { decision: 'approve', note, approved_person_id: approver }), reload, 'BIA genehmigt')}>Genehmigung erfassen</Button>
                  <Button variant="light" color="orange" leftSection={<IconArrowBackUp size={16} />} onClick={() => run(() => post(`/api/bias/${id}/review`, { decision: 'return', note }), reload, 'Zur Überarbeitung zurückgewiesen')}>Zurückweisen</Button>
                </Group>
              </>
            )}
            {ro && <Text size="sm" c="dimmed">Der BIA-Bericht mit Unterschriftsfeldern für BCM-Verantwortliche/n und Prozessverantwortliche/n lässt sich oben mit «Drucken / PDF» erstellen.</Text>}
          </Stack>
        </Grid.Col>
      </Grid>
    </Paper>
  );
}

