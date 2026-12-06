import { useEffect, useMemo, useState } from 'react';
import { IconChartRadar, IconListCheck, IconStack2 } from '@tabler/icons-react';
import { PageTitle } from '../components/PageTitle';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ActionIcon, Alert, Autocomplete, Badge, Box, Button, FileButton, Group, Modal, MultiSelect, NumberInput, Paper, Progress, Select, SimpleGrid, Stack, Switch, Table, Tabs, Text, TextInput, Textarea, Title, Tooltip,
} from '@mantine/core';
import { IconCopy, IconFileSpreadsheet, IconPlus, IconListDetails, IconCheck, IconX } from '@tabler/icons-react';
import { api, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { formatDate, useRef } from '../components/fields';
import { O, label } from '../defs';
import { PrintButton } from '../components/PrintButton';
import { radarSvg } from '../components/radar';
import { Consolidations } from './AssessmentConsolidation';

const STATUS_COLOR: Record<string, string> = { planned: 'gray', in_progress: 'blue', in_review: 'orange', completed: 'green' };
export const PRIO: Record<string, { label: string; color: string }> = { '1': { label: 'Hoch', color: 'red' }, '2': { label: 'Mittel', color: 'orange' }, '3': { label: 'Tief', color: 'gray' } };
export const fmt = (v: number | null | undefined) => (v == null ? '–' : v.toFixed(2));
export const AREAS = ['IT', 'OT', 'IT/OT gesamt'];

/** Self-Assessments mit Reifegrad (z.B. IKT-Minimalstandard nach der Methode des Assessment-Tools BACS) */
export function Assessments() {
  const { tab } = useParams();
  const nav = useNavigate();
  return (
    <Stack>
      <PageTitle>Assessments</PageTitle>
      <Tabs value={tab ?? 'liste'} onChange={(v) => nav(v === 'liste' ? '/assessments' : `/assessments/t/${v}`)} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="liste" leftSection={<IconListDetails size={14} />}>Assessments</Tabs.Tab>
          <Tabs.Tab value="konsolidierung" leftSection={<IconStack2 size={14} />}>Konsolidierungen</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="liste" pt="md"><AssessmentList /></Tabs.Panel>
        <Tabs.Panel value="konsolidierung" pt="md"><Consolidations /></Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

function AssessmentList() {
  const { canWrite, leQuery } = useApp();
  const nav = useNavigate();
  const { data } = useApi<any[]>(`/api/interviews${leQuery ? `${leQuery}&` : '?'}scale=maturity`);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <Paper withBorder p="md">
        <Group justify="space-between" mb="sm">
          <Text size="sm" c="dimmed" maw={760}>Selbstbeurteilung mit Reifegrad (Tier 0–4 oder n/a mit Begründung), z.B. IKT-Minimalstandard. Auswertung je Kategorie, Funktion und gesamt mit Soll-Wert und Netzdiagrammen. Ein ausgefülltes Assessment-Tool (Excel) lässt sich übernehmen.</Text>
          {canWrite && <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setCreating(true)}>Neues Assessment</Button>}
        </Group>
        <Table striped highlightOnHover verticalSpacing={4}>
          <Table.Thead><Table.Tr>
            <Table.Th>Nr.</Table.Th><Table.Th>Assessment</Table.Th><Table.Th>Bereich</Table.Th><Table.Th>Gesellschaft</Table.Th><Table.Th>Datum</Table.Th>
            <Table.Th>Status</Table.Th><Table.Th w={180}>Fortschritt</Table.Th><Table.Th>Ø Reifegrad</Table.Th>
          </Table.Tr></Table.Thead>
          <Table.Tbody>
            {(data ?? []).map((r) => (
              <Table.Tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => nav(`/assessments/${r.id}`)}>
                <Table.Td><Text size="sm" ff="monospace">{r.ref_code}</Text></Table.Td>
                <Table.Td>{r.title}</Table.Td>
                <Table.Td>{r.area ? <Badge variant="outline">{r.area}</Badge> : ''}</Table.Td>
                <Table.Td>{r.legal_entity_name}</Table.Td>
                <Table.Td>{formatDate(r.interview_date)}</Table.Td>
                <Table.Td><Badge variant="light" color={STATUS_COLOR[r.status]}>{label('interview_status', r.status)}</Badge></Table.Td>
                <Table.Td><Group gap={6} wrap="nowrap"><Progress value={r.items ? (100 * r.answered) / r.items : 0} w={100} /><Text size="xs">{r.answered}/{r.items}</Text></Group></Table.Td>
                <Table.Td>{r.avg_maturity != null ? Number(r.avg_maturity).toFixed(2) : ''}</Table.Td>
              </Table.Tr>
            ))}
            {!data?.length && <Table.Tr><Table.Td colSpan={8}><Text c="dimmed" size="sm">Noch keine Assessments</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
      </Paper>
      <NewAssessment opened={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function NewAssessment({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { le } = useApp();
  const nav = useNavigate();
  const frameworks = useApi<any[]>(opened ? '/api/frameworks' : null);
  const entities = useRef('legal_entity');
  const persons = useRef('person');
  const [v, setV] = useState<Record<string, any>>({ maturity_target: 2.6 });
  const set = (k: string, x: any) => setV((s) => ({ ...s, [k]: x }));
  const leId = v.legal_entity_id ?? le ?? entities[0]?.id ?? null;
  const fwOpts = (frameworks.data ?? []).filter((f) => f.controls > 0).map((f) => ({ value: f.id, label: `${f.name} ${f.version} (${f.controls})` }));
  const ikt = (frameworks.data ?? []).find((f) => /ikt/i.test(`${f.code} ${f.name}`));
  const fw = v.framework_version_id ?? ikt?.id ?? null;
  const save = () => run(async () => {
    const iv = await post('/api/interviews', { ...v, legal_entity_id: leId, framework_version_id: fw, scale: 'maturity', hazard_catalog_ids: [] });
    onClose(); setV({ maturity_target: 2.6 });
    nav(`/assessments/${iv.id}`);
  });
  return (
    <Modal opened={opened} onClose={onClose} title="Neues Assessment" size="lg">
      <Stack gap="sm">
        <TextInput label="Titel" required placeholder="z.B. IKT-Minimalstandard 2026" value={v.title ?? ''} onChange={(e) => set('title', e.currentTarget.value)} />
        <Autocomplete label="Bereich (optional)" description="z.B. IT oder OT; je Bereich ein eigenes Assessment, später konsolidierbar" data={AREAS}
          value={v.area ?? ''} onChange={(x) => set('area', x)} />
        <Select label="Katalog" required description="Alle Anforderungen des Katalogs werden bewertet" data={fwOpts} value={fw} onChange={(x) => set('framework_version_id', x)} searchable />
        <Group grow>
          <Select label="Gesellschaft" required data={entities.map((e) => ({ value: e.id, label: e.name }))} value={leId} onChange={(x) => set('legal_entity_id', x)} allowDeselect={false} />
          <TextInput label="Datum" type="date" value={v.interview_date ?? ''} onChange={(e) => set('interview_date', e.currentTarget.value || null)} />
          <NumberInput label="Soll-Wert" description="je Kategorie, änderbar" min={0} max={4} step={0.1} decimalScale={2} value={v.maturity_target} onChange={(x) => set('maturity_target', Number(x))} />
        </Group>
        <MultiSelect label="Beteiligte" searchable data={persons.map((p) => ({ value: p.id, label: p.function ? `${p.name} (${p.function})` : p.name }))}
          value={v.participant_person_ids ?? []} onChange={(x) => set('participant_person_ids', x)} />
        <Textarea label="Notizen" autosize minRows={2} value={v.notes ?? ''} onChange={(e) => set('notes', e.currentTarget.value)} />
        <Group justify="flex-end"><Button variant="default" onClick={onClose}>Abbrechen</Button><Button disabled={!v.title?.trim() || !leId || !fw} onClick={save}>Anlegen</Button></Group>
      </Stack>
    </Modal>
  );
}

// ------------------------------------------------------------------ Detail
export function AssessmentDetail() {
  const { id, tab } = useParams();
  const nav = useNavigate();
  const { canWrite } = useApp();
  const full = useApi<any>(`/api/interviews/${id}/full`);
  const m = useApi<any>(`/api/interviews/${id}/maturity`);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<any>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [copying, setCopying] = useState(false);
  const iv = full.data?.interview;
  if (!iv || !m.data) return null;
  const r = m.data.result;
  const upload = async (file: File | null) => {
    if (!file) return;
    setImporting(true);
    const form = new FormData();
    form.append('overwrite', String(overwrite));
    form.append('file', file);
    await run(async () => { setImportResult(await api(`/api/interviews/${id}/maturity-import`, { method: 'POST', form })); }, () => { m.reload(); full.reload(); });
    setImporting(false);
  };
  return (
    <Stack gap="sm">
      <Group justify="space-between" align="start">
        <div>
          <Group gap="xs"><Title order={3}>{iv.ref_code} {iv.title}</Title>{iv.area && <Badge size="lg" variant="outline">{iv.area}</Badge>}</Group>
          <Text size="sm" c="dimmed">{iv.legal_entity_name}{iv.interview_date ? ` · ${formatDate(iv.interview_date)}` : ''}{full.data.participants.length ? ` · mit ${full.data.participants.map((p: any) => p.name).join(', ')}` : ''}</Text>
        </div>
        <Group>
          <Select size="xs" w={170} data={O.interview_status} value={iv.status} disabled={!canWrite} allowDeselect={false}
            onChange={(v) => v && run(() => put(`/api/e/interview/${id}`, { status: v }), full.reload)} />
          {canWrite && <Group gap={6}>
            <Switch size="xs" label="überschreiben" checked={overwrite} onChange={(e) => setOverwrite(e.currentTarget.checked)} />
            <FileButton onChange={upload} accept=".xlsx,.xlsm">
              {(props) => <Tooltip label="Ausgefülltes Assessment-Tool IKT-Minimalstandard (Excel) übernehmen: Bewertung und Kommentar je Aktivität"><Button size="xs" variant="default" loading={importing} leftSection={<IconFileSpreadsheet size={14} />} {...props}>Excel übernehmen</Button></Tooltip>}
            </FileButton>
          </Group>}
          {canWrite && <Button size="xs" variant="default" leftSection={<IconCopy size={14} />} onClick={() => setCopying(true)}>Als weiteren Bereich kopieren</Button>}
          <PrintButton type="maturity" size="xs" params={() => ({ id })} />
        </Group>
      </Group>
      {copying && <CopyArea iv={iv} onClose={() => setCopying(false)} />}

      {importResult && (
        <Alert color={importResult.imported ? 'teal' : 'orange'} withCloseButton onClose={() => setImportResult(null)} title={`${importResult.imported} von ${importResult.found} Aktivitäten übernommen`}>
          <Text size="sm">
            {importResult.na ? `${importResult.na} davon n/a mit Begründung. ` : ''}
            {importResult.skipped_na_without_reason ? `${importResult.skipped_na_without_reason} n/a ohne Begründung offen gelassen (Vorbelegung der leeren Vorlage). ` : ''}
            {importResult.skipped_existing ? `${importResult.skipped_existing} bereits bewertet und nicht überschrieben. ` : ''}
            {importResult.unrated ? `${importResult.unrated} ohne Bewertung. ` : ''}
            {importResult.unknown?.length ? `Nicht im Katalog: ${importResult.unknown.join(', ')}.` : ''}
          </Text>
        </Alert>
      )}

      <Paper withBorder p="xs">
        <Group gap="xl">
          <Text size="sm">Gesamtreife <b>{fmt(r.overall.ist)}</b> · Soll {fmt(r.overall.soll)}</Text>
          <FulfilledBadge v={r.overall.fulfilled} />
          <Group gap={6} style={{ flex: 1, maxWidth: 360 }} wrap="nowrap">
            <Progress style={{ flex: 1 }} value={r.overall.total ? (100 * (r.overall.rated + r.overall.na)) / r.overall.total : 0} />
            <Text size="xs" c="dimmed">{r.overall.rated + r.overall.na} / {r.overall.total} bewertet{r.overall.na ? ` (${r.overall.na} n/a)` : ''}</Text>
          </Group>
        </Group>
      </Paper>

      <Tabs value={tab ?? 'bewertung'} onChange={(v) => nav(v === 'bewertung' ? `/assessments/${id}` : `/assessments/${id}/${v}`, { replace: true })} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="bewertung" leftSection={<IconListCheck size={14} />}>Bewertung</Tabs.Tab>
          <Tabs.Tab value="resultate" leftSection={<IconChartRadar size={14} />}>Resultate</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="bewertung" pt="md"><RatingTable id={id!} data={m.data} canWrite={canWrite} onSaved={m.reload} /></Tabs.Panel>
        <Tabs.Panel value="resultate" pt="md"><Results id={id!} data={m.data} canWrite={canWrite} onSaved={m.setData} /></Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

function FulfilledBadge({ v }: { v: boolean | null }) {
  if (v == null) return <Badge variant="light" color="gray">noch nicht bewertet</Badge>;
  return v ? <Badge color="teal" leftSection={<IconCheck size={12} />}>erfüllt</Badge> : <Badge color="red" leftSection={<IconX size={12} />}>nicht erfüllt</Badge>;
}

const ratingValue = (it: any) => (it.not_applicable ? 'na' : it.maturity == null ? null : String(it.maturity));

function RatingTable({ id, data, canWrite, onSaved }: { id: string; data: any; canWrite: boolean; onSaved: () => void }) {
  const nav = useNavigate();
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [fn, setFn] = useState<string | null>(null);
  const tierOpts = useMemo(() => [...data.tiers.map((t: any) => ({ value: String(t.value), label: `${t.value} – ${t.text}` })), { value: 'na', label: `n/a – ${data.na}` }], [data]);
  const fns = data.result.functions;
  return (
    <Stack gap="sm">
      <Group>
        <Select size="xs" w={320} clearable placeholder="alle Funktionen" data={fns.map((f: any) => ({ value: f.code, label: `${f.code} ${f.title}` }))} value={fn} onChange={setFn} />
        <Switch size="xs" label="nur offene" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.currentTarget.checked)} />
        <Text size="xs" c="dimmed">Die Bewertung wird sofort gespeichert. n/a braucht eine Begründung im Kommentar.</Text>
      </Group>
      {fns.filter((f: any) => !fn || f.code === fn).map((f: any) => (
        <Paper key={f.code} withBorder p="sm">
          <Group justify="space-between" mb={6}>
            <Text fw={700}>{f.code} {f.title}</Text>
            <Text size="sm">Ist {fmt(f.ist)} · Soll {fmt(f.soll)} <FulfilledBadge v={f.fulfilled} /></Text>
          </Group>
          {f.categories.map((c: any) => {
            const items = c.items.filter((it: any) => !onlyOpen || (it.maturity == null && !it.not_applicable));
            if (!items.length) return null;
            return (
              <Box key={c.code} mb="sm">
                <Group justify="space-between" bg="var(--mantine-color-default-hover)" px={6} py={3}>
                  <Text size="sm" fw={600}>{c.code !== f.code ? `${c.code} ` : ''}{c.title}</Text>
                  <Text size="xs">Ist {fmt(c.ist)} · Soll {fmt(c.soll)} · {c.rated + c.na}/{c.total} bewertet</Text>
                </Group>
                <Table verticalSpacing={4} layout="fixed">
                  <Table.Thead><Table.Tr>
                    <Table.Th w={80}>Nr.</Table.Th><Table.Th>Aktivität</Table.Th><Table.Th w={80}>Priorität</Table.Th><Table.Th w={230}>Bewertung</Table.Th><Table.Th w="32%">Kommentar</Table.Th><Table.Th w={36} />
                  </Table.Tr></Table.Thead>
                  <Table.Tbody>
                    {items.map((it: any) => <RatingRow key={it.id} id={id} it={it} tierOpts={tierOpts} canWrite={canWrite} onSaved={onSaved}
                      onDetail={() => nav(`/assessments/${id}/punkt?item=${it.id}`)} />)}
                  </Table.Tbody>
                </Table>
              </Box>
            );
          })}
        </Paper>
      ))}
    </Stack>
  );
}

function RatingRow({ id, it, tierOpts, canWrite, onSaved, onDetail }: { id: string; it: any; tierOpts: any[]; canWrite: boolean; onSaved: () => void; onDetail: () => void }) {
  const [rating, setRating] = useState<string | null>(ratingValue(it));
  const [comment, setComment] = useState<string>(it.finding_text ?? '');
  const [saved, setSaved] = useState({ rating: ratingValue(it), comment: it.finding_text ?? '' });
  useEffect(() => { setRating(ratingValue(it)); setComment(it.finding_text ?? ''); setSaved({ rating: ratingValue(it), comment: it.finding_text ?? '' }); }, [it]);
  const naMissing = rating === 'na' && !comment.trim();
  const save = async (r: string | null, c: string) => {
    if (r === saved.rating && c === saved.comment) return;
    if (r === 'na' && !c.trim()) return; // wartet auf Begruendung
    const ok = await run(() => put(`/api/interviews/${id}/maturity/${it.id}`, { maturity: r == null || r === 'na' ? null : Number(r), not_applicable: r === 'na', finding_text: c.trim() || null }));
    if (ok) { setSaved({ rating: r, comment: c }); onSaved(); }
  };
  const prio = PRIO[String(it.priority)];
  return (
    <Table.Tr>
      <Table.Td style={{ verticalAlign: 'top' }}><Text size="sm" ff="monospace">{it.code}</Text></Table.Td>
      <Table.Td style={{ verticalAlign: 'top' }}><Text size="sm">{it.title}</Text></Table.Td>
      <Table.Td style={{ verticalAlign: 'top' }}>{prio ? <Badge size="sm" variant="light" color={prio.color}>{prio.label}</Badge> : ''}</Table.Td>
      <Table.Td style={{ verticalAlign: 'top' }}>
        <Select size="xs" data={tierOpts} value={rating} disabled={!canWrite} clearable placeholder="offen" comboboxProps={{ width: 420 }}
          onChange={(v) => { setRating(v); save(v, comment); }} error={naMissing ? 'Begründung nötig' : undefined} />
      </Table.Td>
      <Table.Td style={{ verticalAlign: 'top' }}>
        <Textarea size="xs" autosize minRows={1} maxRows={8} readOnly={!canWrite} value={comment} placeholder={rating === 'na' ? 'Begründung für n/a' : 'Begründung der Einstufung'}
          onChange={(e) => setComment(e.currentTarget.value)} onBlur={() => save(rating, comment)}
          styles={naMissing ? { input: { borderColor: 'var(--mantine-color-red-6)' } } : undefined} />
      </Table.Td>
      <Table.Td style={{ verticalAlign: 'top' }}>
        <Tooltip label="Details: Massnahmen, Zuständigkeit, Risiken"><ActionIcon variant="subtle" onClick={onDetail} aria-label="Details"><IconListDetails size={16} /></ActionIcon></Tooltip>
      </Table.Td>
    </Table.Tr>
  );
}

function Radar({ axes, size = 340 }: { axes: { label: string; ist: number | null; avg: number | null; soll: number }[]; size?: number }) {
  return (
    <Stack gap={2} align="center">
      <div className="lueg-chart" dangerouslySetInnerHTML={{ __html: radarSvg(axes, size) }} />
      <Group gap="md">
        <Text size="xs"><span style={{ color: '#1c7ed6' }}>■</span> Ist</Text>
        <Text size="xs"><span style={{ color: '#868e96' }}>┄</span> Ø</Text>
        <Text size="xs"><span style={{ color: '#e8590c' }}>┄</span> Soll</Text>
      </Group>
    </Stack>
  );
}

function ResultTable({ head, rows, onTarget, canWrite }: { head: string; rows: any[]; onTarget?: (code: string, v: number | null) => void; canWrite: boolean }) {
  return (
    <Table verticalSpacing={4} striped>
      <Table.Thead><Table.Tr><Table.Th>{head}</Table.Th><Table.Th ta="right">Ist</Table.Th><Table.Th ta="right">Ø</Table.Th><Table.Th ta="right" w={110}>Soll</Table.Th><Table.Th>erfüllt</Table.Th></Table.Tr></Table.Thead>
      <Table.Tbody>
        {rows.map((r) => (
          <Table.Tr key={r.code} fw={r.bold ? 700 : undefined}>
            <Table.Td>{r.code !== 'overall' && !r.bold ? `${r.code} ` : ''}{r.title}</Table.Td>
            <Table.Td ta="right">{fmt(r.ist)}</Table.Td>
            <Table.Td ta="right">{fmt(r.avg)}</Table.Td>
            <Table.Td ta="right">{onTarget && !r.bold ? <NumberInput key={`${r.code}-${r.soll}`} size="xs" min={0} max={4} step={0.1} decimalScale={2} disabled={!canWrite} defaultValue={r.soll}
              onBlur={(e) => { const v = e.currentTarget.value === '' ? null : Number(e.currentTarget.value.replace(',', '.')); if (v !== r.soll) onTarget(r.code, v); }} /> : fmt(r.soll)}</Table.Td>
            <Table.Td>{r.fulfilled == null ? '–' : r.fulfilled ? <Text c="teal" size="sm">ja</Text> : <Text c="red" size="sm">nein</Text>}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function Results({ id, data, canWrite, onSaved }: { id: string; data: any; canWrite: boolean; onSaved: (d: any) => void }) {
  const r = data.result;
  const setTarget = (code: string, v: number | null) => run(async () => onSaved(await put(`/api/interviews/${id}/maturity-targets`, { targets: { ...data.targets, [code]: v } })));
  const setDefault = (v: number) => run(async () => onSaved(await put(`/api/interviews/${id}/maturity-targets`, { target: v, targets: data.targets })));
  return (
    <Stack>
      <Group>
        <NumberInput size="xs" w={200} label="Soll-Vorgabe für alle Kategorien" min={0} max={4} step={0.1} decimalScale={2} disabled={!canWrite} defaultValue={data.target}
          onBlur={(e) => { const v = Number(e.currentTarget.value.replace(',', '.')); if (!Number.isNaN(v) && v !== data.target) setDefault(v); }} />
        <Text size="xs" c="dimmed" maw={640} mt="lg">Kategorie = Mittelwert der bewerteten Aktivitäten (n/a zählt nicht), Funktion = Mittelwert der Kategorien, Gesamt = Mittelwert der Funktionen. Erfüllt, wenn Ist ≥ Soll. Abweichende Soll-Werte je Kategorie in den Tabellen unten.</Text>
      </Group>
      <Paper withBorder p="md">
        <Title order={4} mb="sm">Gesamtreife der Cybersicherheit</Title>
        <SimpleGrid cols={{ base: 1, md: 2 }}>
          <ResultTable head="Funktion" canWrite={canWrite} rows={[...r.functions, { ...r.overall, title: 'Gesamt', bold: true }]} />
          <Radar axes={r.functions.map((f: any) => ({ label: `${f.code} ${f.title.replace(/\s*\(.*\)$/, '')}`, ist: f.ist, avg: f.avg, soll: f.soll }))} />
        </SimpleGrid>
      </Paper>
      {r.functions.map((f: any) => (
        <Paper key={f.code} withBorder p="md">
          <Title order={4} mb="sm">{f.code} {f.title}</Title>
          <SimpleGrid cols={{ base: 1, md: 2 }}>
            <ResultTable head="Kategorie" canWrite={canWrite} onTarget={setTarget} rows={[...f.categories, { ...f, title: `${f.code} gesamt`, bold: true }]} />
            <Radar axes={f.categories.map((c: any) => ({ label: c.title.replace(/\s*\(.*\)\s*$/, ''), ist: c.ist, avg: c.avg, soll: c.soll }))} size={320} />
          </SimpleGrid>
        </Paper>
      ))}
    </Stack>
  );
}

function CopyArea({ iv, onClose }: { iv: any; onClose: () => void }) {
  const nav = useNavigate();
  const [area, setArea] = useState(iv.area === 'IT' ? 'OT' : iv.area === 'OT' ? 'IT' : '');
  const [title, setTitle] = useState('');
  const base = iv.title.replace(/\s+[–-]\s+(IT|OT)$/i, '');
  const save = () => run(async () => {
    if (!iv.area) await put(`/api/e/interview/${iv.id}`, { area: area === 'OT' ? 'IT' : 'OT' });
    const n = await post(`/api/interviews/${iv.id}/copy-area`, { area, title: title.trim() || `${base} – ${area}` });
    onClose(); nav(`/assessments/${n.id}`);
  });
  return (
    <Modal opened onClose={onClose} title="Als weiteren Bereich kopieren">
      <Stack gap="sm">
        <Text size="sm" c="dimmed">Übernimmt Katalog, Soll-Werte, Gesellschaft und Beteiligte, aber keine Bewertungen. Jeder Bereich wird eigenständig bewertet und ausgewertet; unter «Konsolidierungen» lassen sich die Bereiche zusammenführen.</Text>
        {!iv.area && <Alert color="blue">Dieses Assessment hat noch keinen Bereich. Es erhält automatisch «{area === 'OT' ? 'IT' : 'OT'}».</Alert>}
        <Autocomplete label="Bereich" required data={AREAS} value={area} onChange={setArea} />
        <TextInput label="Titel" placeholder={`${base} – ${area || '…'}`} value={title} onChange={(e) => setTitle(e.currentTarget.value)} />
        <Group justify="flex-end"><Button variant="default" onClick={onClose}>Abbrechen</Button><Button disabled={!area.trim()} onClick={save}>Kopieren</Button></Group>
      </Stack>
    </Modal>
  );
}
