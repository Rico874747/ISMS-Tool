import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Accordion, ActionIcon, Badge, Button, CloseButton, Grid, Group, Modal, MultiSelect, Paper, Progress, SegmentedControl, Select, Slider, Stack, Switch, Text, TextInput, Textarea, Title, Tooltip } from '@mantine/core';
import { IconPlayerSkipBack, IconPlayerTrackPrev, IconPlayerTrackNext, IconPlayerSkipForward, IconPlus, IconUserPlus, IconDeviceFloppy, IconListCheck, IconTrash } from '@tabler/icons-react';
import { get, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { useRef } from '../components/fields';
import { O, label } from '../defs';
import { PrintButton } from '../components/PrintButton';

type MeasureForm = { id?: string | null; description: string; responsible_person_id: string | null; due_date: string | null; priority: string };
type HazardForm = { hazard_id: string | null; free_text: string | null; origin: string; code?: string; name?: string };
interface Form { finding_text: string; fulfillment_pct: number | null; maturity: number | null; not_applicable: boolean; measures: MeasureForm[]; risk_ids: string[]; hazards: HazardForm[] }

const PRIO_FROM_NUM: Record<string, string> = { '1': 'hoch', '2': 'mittel', '3': 'tief' };
const emptyMeasure = (): MeasureForm => ({ description: '', responsible_person_id: null, due_date: null, priority: 'mittel' });
const isOpen = (it: any) => !it.answer_status || it.answer_status === 'open';

/** Interview-Maske mit Kassetten-Navigation (Anfang, zurueck, vor, Ende) */
export function InterviewMask() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const nav = useNavigate();
  const tiers = useApi<any>(`/api/interviews/${id}/maturity`);
  const { canWrite } = useApp();
  const full = useApi<any>(`/api/interviews/${id}/full`);
  const persons = useApi<any[]>('/api/e/person');
  const [cur, setCur] = useState<string | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [detail, setDetail] = useState<any>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newPerson, setNewPerson] = useState<number | null>(null);

  const iv = full.data?.interview;
  const items: any[] = full.data?.items ?? [];
  useEffect(() => {
    if (!iv || cur || !items.length) return;
    const wanted = search.get('item');
    setCur(wanted && items.some((i) => i.id === wanted) ? wanted : items.some((i) => i.id === iv.current_item_id) ? iv.current_item_id : items[0].id);
  }, [iv, items, cur, search]);
  const maturityScale = iv?.scale === 'maturity';

  // Punkt laden
  useEffect(() => {
    if (!cur || !id) return;
    let alive = true;
    get(`/api/interviews/${id}/items/${cur}`).then((d) => {
      if (!alive) return;
      setDetail(d);
      setForm({
        finding_text: d.answer?.finding_text ?? '',
        fulfillment_pct: d.answer?.fulfillment_pct ?? null,
        maturity: d.answer?.maturity ?? null,
        not_applicable: !!d.answer?.not_applicable,
        measures: d.measures.length ? d.measures.map((m: any) => ({ id: m.id, description: m.description ?? '', responsible_person_id: m.responsible_person_id, due_date: m.due_date?.slice(0, 10) ?? null, priority: PRIO_FROM_NUM[String(m.priority)] ?? 'mittel' })) : [emptyMeasure()],
        risk_ids: d.riskIds,
        hazards: d.hazards.map((h: any) => ({ hazard_id: h.hazard_id, free_text: h.free_text, origin: h.origin, code: h.code, name: h.name })),
      });
      setDirty(false);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [cur, id]);

  const upd = (patch: Partial<Form>) => { setForm((f) => (f ? { ...f, ...patch } : f)); setDirty(true); };
  const updMeasure = (i: number, patch: Partial<MeasureForm>) => form && upd({ measures: form.measures.map((m, j) => (j === i ? { ...m, ...patch } : m)) });

  const save = useCallback(async () => {
    if (!form || !cur || !canWrite) return true;
    setSaving(true);
    const ok = await run(() => put(`/api/interviews/${id}/items/${cur}`, form));
    setSaving(false);
    if (ok) { setDirty(false); full.reload(); }
    return ok;
  }, [form, cur, id, canWrite, full]);

  // Navigation: speichert vorher automatisch
  const visible = useMemo(() => (onlyOpen ? items.filter((i) => isOpen(i) || i.id === cur) : items), [items, onlyOpen, cur]);
  const pos = visible.findIndex((i) => i.id === cur);
  const go = useCallback(async (target: string | undefined) => {
    if (!target || target === cur) return;
    if (dirty && !(await save())) return;
    if (!dirty && canWrite) put(`/api/e/interview/${id}`, { current_item_id: target }).catch(() => undefined);
    setCur(target);
  }, [cur, dirty, save, id, canWrite]);
  const first = () => go(visible[0]?.id);
  const prev = () => go(visible[pos - 1]?.id);
  const next = () => go(visible[pos + 1]?.id);
  const last = () => go(visible[visible.length - 1]?.id);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const map: Record<string, () => void> = { ArrowLeft: prev, ArrowRight: next, Home: first, End: last, s: () => { save(); } };
      const fn = map[e.key];
      if (fn) { e.preventDefault(); fn(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!iv) return null;
  const answered = items.filter((i) => !isOpen(i)).length;
  const it = detail?.item;
  const req = detail?.requirement;
  const pct = form?.fulfillment_pct;
  const personOpts = (persons.data ?? []).map((p) => ({ value: p.id, label: p.function ? `${p.name} (${p.function})` : p.name }));

  return (
    <Stack gap="sm">
      <Group justify="space-between" align="start">
        <div>
          <Title order={3}>{iv.ref_code} {iv.title}</Title>
          <Text size="sm" c="dimmed">{iv.legal_entity_name}{iv.asset_name ? ` · Schutzobjekt ${iv.asset_ref ?? ''} ${iv.asset_name}` : ''}{full.data.participants.length ? ` · mit ${full.data.participants.map((p: any) => p.name).join(', ')}` : ''}</Text>
        </div>
        <Group>
          <Select size="xs" w={170} data={O.interview_status} value={iv.status} disabled={!canWrite} allowDeselect={false}
            onChange={(v) => v && run(() => put(`/api/e/interview/${id}`, { status: v }), full.reload)} />
          {maturityScale ? <Button size="xs" variant="default" onClick={async () => { if (!dirty || (await save())) nav(`/assessments/${id}`); }}>Zur Bewertungstabelle</Button>
            : <Button size="xs" variant="default" leftSection={<IconListCheck size={14} />} onClick={() => nav(`/checklisten/${iv.checklist_id}`)}>Checkliste bearbeiten</Button>}
          <PrintButton type={maturityScale ? 'maturity' : 'interview'} size="xs" params={() => ({ id })} />
        </Group>
      </Group>

      {/* Kassetten-Navigation */}
      <Paper withBorder p="xs">
        <Group justify="space-between" wrap="nowrap">
          <Group gap={4} wrap="nowrap">
            <Tooltip label="Anfang (Alt+Pos1)"><ActionIcon size="lg" variant="default" onClick={first} disabled={pos <= 0} aria-label="Anfang"><IconPlayerSkipBack size={18} /></ActionIcon></Tooltip>
            <Tooltip label="zurück (Alt+←)"><ActionIcon size="lg" variant="default" onClick={prev} disabled={pos <= 0} aria-label="zurück"><IconPlayerTrackPrev size={18} /></ActionIcon></Tooltip>
            <Text size="sm" w={80} ta="center">{pos + 1} / {visible.length}</Text>
            <Tooltip label="vorwärts (Alt+→)"><ActionIcon size="lg" variant="default" onClick={next} disabled={pos >= visible.length - 1} aria-label="vorwärts"><IconPlayerTrackNext size={18} /></ActionIcon></Tooltip>
            <Tooltip label="Ende (Alt+Ende)"><ActionIcon size="lg" variant="default" onClick={last} disabled={pos >= visible.length - 1} aria-label="Ende"><IconPlayerSkipForward size={18} /></ActionIcon></Tooltip>
          </Group>
          <Stack gap={2} style={{ flex: 1, maxWidth: 360 }}>
            <Progress value={items.length ? (100 * answered) / items.length : 0} />
            <Text size="xs" c="dimmed" ta="center">{answered} von {items.length} beantwortet</Text>
          </Stack>
          <Group gap="xs" wrap="nowrap">
            <Select size="xs" w={300} searchable placeholder="Sprung zu …" value={null} onChange={(v) => v && go(v)}
              data={items.map((i, n) => ({ value: i.id, label: `${n + 1}. ${i.requirement_code ?? i.control_ref ?? ''} ${i.title}${isOpen(i) ? '' : ' ✓'}` }))} />
            <Switch size="xs" label="nur offene" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.currentTarget.checked)} />
            {canWrite && <Button size="xs" leftSection={<IconDeviceFloppy size={14} />} loading={saving} disabled={!dirty} onClick={save}>Speichern</Button>}
          </Group>
        </Group>
      </Paper>

      {!items.length && <Paper withBorder p="md"><Text>Die Checkliste ist leer. <Button variant="subtle" onClick={() => nav(`/checklisten/${iv.checklist_id}`)}>Checkliste zusammenstellen</Button></Text></Paper>}

      {it && form && (
        <>
          {/* oben: das Control */}
          <Paper withBorder p="md">
            <Group justify="space-between" align="start" wrap="nowrap">
              <div>
                <Group gap="xs">
                  <Text fw={700} ff="monospace">{req?.code ?? detail.control?.ref_code ?? ''}</Text>
                  <Text fw={700}>{it.title}</Text>
                  <Badge size="sm" variant="light">{label('item_source', it.source_type)}</Badge>
                  {detail.control && <Badge size="sm" variant="outline">Control {detail.control.ref_code}</Badge>}
                </Group>
                <Text size="sm" mt={4} style={{ whiteSpace: 'pre-wrap' }}>{req?.text ?? req?.summary ?? it.question ?? detail.control?.description ?? ''}</Text>
              </div>
              {detail.entityStatus && <Badge variant="light" color="gray" style={{ flexShrink: 0 }}>bisher {detail.entityStatus.fulfillment_pct} %</Badge>}
            </Group>
            <Accordion multiple variant="separated" mt="xs" chevronPosition="left" styles={{ control: { paddingTop: 2, paddingBottom: 2 } }}>
              {req?.description && req.description !== (req.text ?? req.summary) && <Accordion.Item value="beschreibung"><Accordion.Control><Text size="sm">Beschreibung</Text></Accordion.Control><Accordion.Panel><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{req.description}</Text></Accordion.Panel></Accordion.Item>}
              {req?.purpose && <Accordion.Item value="zweck"><Accordion.Control><Text size="sm">Zweck</Text></Accordion.Control><Accordion.Panel><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{req.purpose}</Text></Accordion.Panel></Accordion.Item>}
              {(req?.guidance || it.guidance) && <Accordion.Item value="anleitung"><Accordion.Control><Text size="sm">Anleitung</Text></Accordion.Control><Accordion.Panel><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{req?.guidance ?? it.guidance}</Text></Accordion.Panel></Accordion.Item>}
              {req?.other_information && <Accordion.Item value="weitere"><Accordion.Control><Text size="sm">Weitere Informationen</Text></Accordion.Control><Accordion.Panel><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{req.other_information}</Text></Accordion.Panel></Accordion.Item>}
              {detail.criteria.length > 0 && <Accordion.Item value="kriterien"><Accordion.Control><Text size="sm">Akzeptanzkriterien ({detail.criteria.length})</Text></Accordion.Control>
                <Accordion.Panel>{detail.criteria.map((c: any, i: number) => <Text key={i} size="sm">• {c.text}{c.threshold ? ` (${c.threshold})` : ''}</Text>)}</Accordion.Panel></Accordion.Item>}
              {(detail.roles.length > 0 || Object.keys(req?.attributes ?? {}).length > 0) && <Accordion.Item value="rollen"><Accordion.Control><Text size="sm">Rollen und Attribute</Text></Accordion.Control>
                <Accordion.Panel>
                  <Group gap={4} mb={4}>{detail.roles.map((r: any) => <Badge key={r.code + r.letter} size="sm" variant={r.letter === 'R' ? 'filled' : 'light'}>{r.letter} · {r.name ?? r.code}</Badge>)}</Group>
                  {Object.entries(req?.attributes ?? {}).map(([k, v]) => <Text key={k} size="xs"><b>{k}:</b> {(v as string[]).join(', ')}</Text>)}
                </Accordion.Panel></Accordion.Item>}
            </Accordion>
          </Paper>

          {/* Mitte: Befund links, Massnahmen rechts */}
          <Grid>
            <Grid.Col span={{ base: 12, md: 6 }}>
              <Textarea label={maturityScale ? 'Befund / Kommentar' : 'Befund'} description={maturityScale ? 'Begründung der Einstufung (bei n/a Pflicht)' : 'Ist-Zustand in Prosa, wie im Gespräch geschildert'} autosize minRows={7} maxRows={20} readOnly={!canWrite}
                value={form.finding_text} onChange={(e) => upd({ finding_text: e.currentTarget.value })} />
            </Grid.Col>
            <Grid.Col span={{ base: 12, md: 6 }}>
              <Textarea label="Massnahmen zur Verbesserung" description={maturityScale ? 'Was ist zu tun, um den Soll-Reifegrad zu erreichen?' : pct != null && pct < 100 ? 'Erfüllungsgrad unter 100 %: bitte mindestens eine Massnahme erfassen' : 'Was ist zu tun, um das Control voll zu erfüllen?'}
                autosize minRows={7} maxRows={20} readOnly={!canWrite} value={form.measures[0]?.description ?? ''} onChange={(e) => updMeasure(0, { description: e.currentTarget.value })}
                styles={!maturityScale && pct != null && pct < 100 && !form.measures[0]?.description.trim() ? { input: { borderColor: 'var(--mantine-color-orange-6)', background: 'var(--mantine-color-orange-0)' } } : undefined} />
            </Grid.Col>
          </Grid>

          {/* unten: Erfuellungsgrad, Zustaendigkeit, Termin, Prioritaet; rechts Risiken und Gefaehrdungen */}
          <Grid>
            <Grid.Col span={{ base: 12, md: 7 }}>
              <Paper withBorder p="md">
                {maturityScale ? <>
                  <Group gap="xs"><Text size="sm" fw={500}>Reifegrad</Text>{req?.priority && <Badge size="sm" variant="light" color={['', 'red', 'orange', 'gray'][req.priority]}>Priorität {['', 'Hoch', 'Mittel', 'Tief'][req.priority]}</Badge>}</Group>
                  <SegmentedControl mt={6} fullWidth disabled={!canWrite} value={form.not_applicable ? 'na' : form.maturity == null ? '' : String(form.maturity)}
                    onChange={(v) => upd(v === 'na' ? { not_applicable: true, maturity: null } : { not_applicable: false, maturity: v === '' ? null : Number(v) })}
                    data={[{ value: '', label: 'offen' }, ...[0, 1, 2, 3, 4].map((v) => ({ value: String(v), label: `Tier ${v}` })), { value: 'na', label: 'n/a' }]} />
                  <Text size="xs" c={form.not_applicable && !form.finding_text.trim() ? 'red' : 'dimmed'} mt={4} mb="md">
                    {form.not_applicable ? 'Nicht applizierbar: Begründung im Befund notwendig' : form.maturity != null ? tiers.data?.tiers?.[form.maturity]?.text : 'Noch nicht bewertet'}</Text>
                </> : <>
                <Text size="sm" fw={500}>Erfüllungsgrad {pct != null ? `${pct} %` : '(nicht bewertet)'} <Text span size="xs" c="dimmed">für {iv.legal_entity_name}</Text></Text>
                <Slider mt={6} mb="lg" min={0} max={100} step={10} disabled={!canWrite} value={pct ?? 0} onChange={(v) => upd({ fulfillment_pct: v })}
                  marks={[0, 20, 40, 60, 80, 100].map((v) => ({ value: v, label: `${v} %` }))} color={pct == null ? 'gray' : pct >= 100 ? 'green' : pct >= 50 ? 'yellow' : 'red'} />
                </>}
                <MeasureFields m={form.measures[0]} personOpts={personOpts} canWrite={canWrite} onChange={(p) => updMeasure(0, p)} onNewPerson={() => setNewPerson(0)} />
                {form.measures.slice(1).map((m, j) => (
                  <Paper key={m.id ?? `n${j}`} withBorder p="sm" mt="sm" bg="var(--mantine-color-default-hover)">
                    <Group justify="space-between" mb={4}><Text size="sm" fw={500}>Massnahme {j + 2}</Text>
                      {canWrite && <ActionIcon size="sm" variant="subtle" color="red" aria-label="Massnahme entfernen" onClick={() => upd({ measures: form.measures.filter((_, k) => k !== j + 1) })}><IconTrash size={14} /></ActionIcon>}</Group>
                    <Textarea autosize minRows={2} readOnly={!canWrite} placeholder="Beschreibung" value={m.description} onChange={(e) => updMeasure(j + 1, { description: e.currentTarget.value })} />
                    <MeasureFields m={m} personOpts={personOpts} canWrite={canWrite} onChange={(p) => updMeasure(j + 1, p)} onNewPerson={() => setNewPerson(j + 1)} />
                  </Paper>
                ))}
                {canWrite && <Button mt="sm" size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => upd({ measures: [...form.measures, emptyMeasure()] })}>Massnahme</Button>}
                {detail.measures.length > 0 && <Text size="xs" c="dimmed" mt="xs">Gespeichert als {detail.measures.map((m: any) => m.ref_code).join(', ')} (Massnahmenliste)</Text>}
              </Paper>
            </Grid.Col>
            <Grid.Col span={{ base: 12, md: 5 }}>
              <RisksAndHazards iv={iv} form={form} suggested={detail.suggested} canWrite={canWrite} onChange={upd} />
            </Grid.Col>
          </Grid>
        </>
      )}
      {newPerson !== null && <NewPersonModal legalEntityId={iv.legal_entity_id} onClose={() => setNewPerson(null)}
        onCreated={(p) => { persons.reload(); updMeasure(newPerson, { responsible_person_id: p.id }); setNewPerson(null); }} />}
    </Stack>
  );
}

function MeasureFields({ m, personOpts, canWrite, onChange, onNewPerson }: { m: MeasureForm; personOpts: { value: string; label: string }[]; canWrite: boolean; onChange: (p: Partial<MeasureForm>) => void; onNewPerson: () => void }) {
  return (
    <Group mt="xs" align="end" gap="sm">
      <Group gap={4} align="end" style={{ flex: 1, minWidth: 220 }} wrap="nowrap">
        <Select style={{ flex: 1 }} size="xs" label="Zuständig" searchable clearable disabled={!canWrite} data={personOpts} value={m.responsible_person_id} onChange={(v) => onChange({ responsible_person_id: v })} nothingFoundMessage="Keine Person gefunden" />
        {canWrite && <Tooltip label="Neue Person (ohne Login) als Aufgabenträger erfassen"><ActionIcon variant="default" size="md" onClick={onNewPerson} aria-label="neue Person"><IconUserPlus size={16} /></ActionIcon></Tooltip>}
      </Group>
      <TextInput size="xs" label="Termin" type="date" w={150} disabled={!canWrite} value={m.due_date ?? ''} onChange={(e) => onChange({ due_date: e.currentTarget.value || null })} />
      <div><Text size="xs" fw={500} mb={2}>Priorität</Text>
        <SegmentedControl size="xs" disabled={!canWrite} data={[{ value: 'tief', label: 'tief' }, { value: 'mittel', label: 'mittel' }, { value: 'hoch', label: 'hoch' }]} value={m.priority} onChange={(v) => onChange({ priority: v })} /></div>
    </Group>
  );
}

function RisksAndHazards({ iv, form, suggested, canWrite, onChange }: { iv: any; form: Form; suggested: any[]; canWrite: boolean; onChange: (p: Partial<Form>) => void }) {
  const risks = useApi<any[]>(`/api/risks?le=${iv.legal_entity_id}`);
  const hazards = useRef('hazard');
  const catalogs = useRef('hazard_catalog');
  const [free, setFree] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const cats = catalogs.filter((c) => (iv.hazard_catalog_ids ?? []).includes(c.id));
  const activeCat = cat ?? cats[0]?.id ?? null;
  const chosen = new Set(form.hazards.filter((h) => h.hazard_id).map((h) => h.hazard_id));
  const addHazard = (h: any, origin: string) => !chosen.has(h.id) && onChange({ hazards: [...form.hazards, { hazard_id: h.id, free_text: null, origin, code: h.code, name: h.name }] });
  const openSuggestions = suggested.filter((s) => !chosen.has(s.id));
  return (
    <Paper withBorder p="md">
      <MultiSelect label="Zugehörige Risiken" searchable disabled={!canWrite} placeholder="Risiken zuordnen"
        data={(risks.data ?? []).map((r) => ({ value: r.id, label: `${r.ref_code ?? ''} ${r.title}`.trim() }))} value={form.risk_ids} onChange={(v) => onChange({ risk_ids: v })} />
      <Text size="sm" fw={500} mt="md">Gefährdungen</Text>
      {openSuggestions.length > 0 && <>
        <Text size="xs" c="dimmed">Vorschläge aus der Gefährdungsmatrix (anklicken zum Übernehmen)</Text>
        <Group gap={4} mt={2} mb="xs">
          {openSuggestions.map((s) => <Badge key={s.id} variant="outline" color={s.confirmed ? 'blue' : 'gray'} style={{ cursor: canWrite ? 'pointer' : undefined, textTransform: 'none' }}
            onClick={() => canWrite && addHazard(s, 'suggested')}>+ {s.code} {s.name}</Badge>)}
        </Group>
      </>}
      <Stack gap={4} my="xs">
        {form.hazards.map((h, i) => (
          <Group key={(h.hazard_id ?? h.free_text ?? '') + i} gap={4} wrap="nowrap" justify="space-between">
            <Text size="sm">{h.hazard_id ? <><Text span ff="monospace" size="sm">{h.code}</Text> {h.name}</> : <><Badge size="xs" color="grape" variant="light">frei</Badge> {h.free_text}</>}</Text>
            {canWrite && <CloseButton size="sm" aria-label="entfernen" onClick={() => onChange({ hazards: form.hazards.filter((_, k) => k !== i) })} />}
          </Group>
        ))}
        {!form.hazards.length && <Text size="xs" c="dimmed">Keine Gefährdungen zugeordnet</Text>}
      </Stack>
      {canWrite && <>
        <Group gap={4} align="end" wrap="nowrap">
          {cats.length > 1 && <Select size="xs" w={140} data={cats.map((c) => ({ value: c.id, label: c.code }))} value={activeCat} onChange={setCat} allowDeselect={false} />}
          <Select size="xs" style={{ flex: 1 }} searchable placeholder="Gefährdung aus Katalog" value={null}
            data={hazards.filter((h) => h.hazard_catalog_id === activeCat && !chosen.has(h.id)).map((h) => ({ value: h.id, label: `${h.code ?? ''} ${h.name}`.trim() }))}
            onChange={(v) => { const h = hazards.find((x) => x.id === v); if (h) addHazard(h, 'manual'); }} />
        </Group>
        <Group gap={4} mt={4} wrap="nowrap">
          <TextInput size="xs" style={{ flex: 1 }} placeholder="Gefährdung frei erfassen (bleibt ausserhalb der Kataloge)" value={free} onChange={(e) => setFree(e.currentTarget.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && free.trim()) { onChange({ hazards: [...form.hazards, { hazard_id: null, free_text: free.trim(), origin: 'manual' }] }); setFree(''); } }} />
          <Button size="xs" variant="light" disabled={!free.trim()} onClick={() => { onChange({ hazards: [...form.hazards, { hazard_id: null, free_text: free.trim(), origin: 'manual' }] }); setFree(''); }}>Hinzufügen</Button>
        </Group>
      </>}
    </Paper>
  );
}

function NewPersonModal({ legalEntityId, onClose, onCreated }: { legalEntityId: string; onClose: () => void; onCreated: (p: any) => void }) {
  const [v, setV] = useState({ name: '', function: '', email: '' });
  const save = () => run(async () => onCreated(await post('/api/e/person', { ...v, legal_entity_id: legalEntityId, is_task_owner: true })));
  return (
    <Modal opened onClose={onClose} title="Neue Person (Aufgabenträger ohne Login)">
      <Stack gap="sm">
        <TextInput label="Name" required value={v.name} onChange={(e) => { const x = e.currentTarget.value; setV((s) => ({ ...s, name: x })); }} />
        <TextInput label="Funktion" placeholder="z.B. Leiter Informatik" value={v.function} onChange={(e) => { const x = e.currentTarget.value; setV((s) => ({ ...s, function: x })); }} />
        <TextInput label="E-Mail (optional)" value={v.email} onChange={(e) => { const x = e.currentTarget.value; setV((s) => ({ ...s, email: x })); }} />
        <Group justify="flex-end"><Button disabled={!v.name.trim()} onClick={save}>Anlegen</Button></Group>
      </Stack>
    </Modal>
  );
}
