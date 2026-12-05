import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ActionIcon, Alert, Anchor, Badge, Button, Card, Grid, Group, Paper, Select, SimpleGrid, Stack, Table, Tabs, Text, TextInput, Textarea, Title, Tooltip } from '@mantine/core';
import { IconArrowLeft, IconEdit, IconTrash, IconSparkles, IconCheck, IconX, IconAlertTriangle, IconLock, IconPlus, IconFileDescription, IconBox, IconGauge, IconShieldCheck, IconChartLine, IconCircleCheck, IconChecklist, IconArrowRight } from '@tabler/icons-react';
import { useApi, put, post, del, run } from '../api';
import { useApp } from '../ctx';
import { PrintButton } from '../components/PrintButton';
import { EntityModal, useRef, formatDate, invalidateRefs } from '../components/fields';
import { LevelBadge, StatusBadge } from '../components/Badges';
import { F, label } from '../defs';
import { ProcessSteps, type ProcessStep } from '../components/ProcessSteps';

const KIND_LABEL: Record<string, string> = { gross: 'Brutto (ohne Controls)', net: 'Netto (mit vorhandenen Controls)', target: 'Ziel (nach Massnahmen)' };

/** Risikostufe aus der Matrix des Risikomodells */
export function levelOf(model: any, l?: number | string | null, i?: number | string | null) {
  if (!l || !i) return null;
  const lbl = model.matrix?.[`${l},${i}`];
  return lbl ? { label: lbl, color: model.colors?.[`${l},${i}`] ?? model.levels?.find((x: any) => x.label === lbl)?.color ?? 'gray', score: Number(l) * Number(i),
    acceptable: (model.acceptable ?? []).includes(`${l},${i}`) } : null;
}

export function RiskDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { canWrite, me } = useApp();
  const { data, reload } = useApi<any>(`/api/risks/${id}/full`);
  const [editing, setEditing] = useState(false);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<any[]>([]);
  const [step, setStep] = useState('szenario');
  if (!data) return null;
  const r = data.risk;
  const cur = (k: string) => data.assessments.find((a: any) => a.kind === k && a.risk_analysis_id === data.analysis?.id);
  const prev = (k: string) => data.assessments.find((a: any) => a.kind === k && a.risk_analysis_id !== data.analysis?.id);
  const latest = (k: string) => cur(k) ?? prev(k);
  const link = (table: string, body: Record<string, unknown>) => put(`/api/link/${table}`, body);
  const unlink = (table: string, q: Record<string, string>) => del(`/api/link/${table}?${new URLSearchParams(q)}`);

  const askAi = async (kind: string) => {
    setAiBusy(kind);
    await run(() => post(`/api/risks/${id}/ai`, { kind }), reload, 'KI-Vorschläge erstellt. Bitte prüfen und übernehmen oder verwerfen.');
    setAiBusy(null);
  };
  const AiButton = ({ kind, label: text }: { kind: string; label: string }) => me?.aiEnabled && canWrite
    ? <Button size="xs" variant="light" color="grape" leftSection={<IconSparkles size={14} />} loading={aiBusy === kind} onClick={() => askAi(kind)}>{text}</Button>
    : me?.aiEnabled ? null : <Tooltip label={me?.aiReason ?? 'KI ist nicht eingerichtet (Verwaltung › KI-Einstellungen)'}><Badge variant="outline" color="gray">KI aus</Badge></Tooltip>;
  const steps: ProcessStep[] = [
    { value: 'szenario', label: 'Szenario', icon: <IconFileDescription size={22} />, done: !!r.scenario_text },
    { value: 'objekte', label: 'Schutzobjekte', icon: <IconBox size={22} />, done: data.assets.length > 0, count: data.assets.length },
    { value: 'gefaehrdungen', label: 'Gefährdungen', icon: <IconAlertTriangle size={22} />, done: data.hazards.length > 0, count: data.hazards.length },
    { value: 'brutto', label: 'Auswirkungen und Brutto', icon: <IconGauge size={22} />, done: !!cur('gross') },
    { value: 'controls', label: 'Controls', icon: <IconShieldCheck size={22} />, done: data.controls.length > 0, count: data.controls.length },
    { value: 'bewertung', label: 'Netto und Ziel', icon: <IconChartLine size={22} />, done: !!cur('net') },
    { value: 'akzeptanz', label: 'Akzeptanz', icon: <IconCircleCheck size={22} />, done: data.acceptances.length > 0, optional: true },
    { value: 'massnahmen', label: 'Massnahmen', icon: <IconChecklist size={22} />, done: data.measures.length > 0, count: data.measures.length, optional: true },
  ];
  const stepIdx = steps.findIndex((x) => x.value === step);
  const suggestions = (kind: string) => data.suggestions.filter((s: any) => s.kind === kind);

  return (
    <Stack>
      <Group justify="space-between">
        <Group>
          <ActionIcon variant="subtle" onClick={() => nav('/risiken')}><IconArrowLeft /></ActionIcon>
          <div>
            <Group gap="xs"><Text size="sm" c="dimmed" ff="monospace">{r.ref_code}</Text><StatusBadge status={r.status} />
              {r.treatment_option && <Badge variant="outline" size="sm">{label('treatment', r.treatment_option)}</Badge>}
              {data.view && <Tooltip label="Risikoanalyse, zu der dieses Risiko gehört"><Badge variant="light" size="sm">{data.view.name}</Badge></Tooltip>}
              {data.analysis && <Badge variant="dot" size="sm">{data.analysis.name}</Badge>}
              <Tooltip label="Risikomodell, auf dem die Bewertung beruht"><Badge variant="outline" color="gray" size="sm">{data.model.name} v{data.model.version} ({data.model.likelihood.length}×{data.model.impact.length})</Badge></Tooltip></Group>
            <Title order={2}>{r.title}</Title>
          </div>
        </Group>
        <Group>
          <LevelBadge label={latest('gross')?.level_label} color={latest('gross')?.level_color} score={latest('gross')?.score} title="Brutto" />
          <Text c="dimmed">→</Text>
          <LevelBadge label={latest('net')?.level_label} color={latest('net')?.level_color} score={latest('net')?.score} title="Netto" />
          <PrintButton type="risk_sheet" params={() => ({ id: r.id })} />
          {canWrite && <Button variant="default" leftSection={<IconEdit size={16} />} onClick={() => setEditing(true)}>Bearbeiten</Button>}
        </Group>
      </Group>

      <Paper withBorder p="md" radius="md"><ProcessSteps steps={steps} value={step} onChange={setStep} /></Paper>

      <Tabs value={step} onChange={(v) => v && setStep(v)} keepMounted={false}>
        <Tabs.Panel value="szenario" pt="md">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="sm"><Title order={4}>Risikoszenario in Prosa</Title><AiButton kind="description" label="Beschreibung vorschlagen" /></Group>
            <Text style={{ whiteSpace: 'pre-wrap' }}>{r.scenario_text || <Text span c="dimmed">Noch keine Beschreibung. Beschreiben Sie, wer oder was welche Schwachstelle ausnutzt und welche Folgen das für Ihr Unternehmen hat.</Text>}</Text>
            <Suggestions items={suggestions('description')} reload={reload} render={(c) => <><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{c.description}</Text>{c.assumptions && <Text size="xs" c="dimmed" mt={4}>Annahmen: {c.assumptions}</Text>}</>} />
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="objekte" pt="md">
          <Paper withBorder p="md">
            <Title order={4} mb="sm">Betroffene Schutzobjekte</Title>
            <Table>
              <Table.Tbody>
                {data.assets.map((x: any) => (
                  <Table.Tr key={x.asset_id}>
                    <Table.Td><Anchor size="sm" onClick={() => nav(`/schutzobjekte/${x.asset_id}`)}>{x.ref_code} {x.name}</Anchor> <Badge size="xs" variant="light">{x.group_name}</Badge></Table.Td>
                    <Table.Td w={40}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => unlink('risk_asset', { risk_id: id!, asset_id: x.asset_id }), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {canWrite && <AddRef entity="asset" exclude={data.assets.map((x: any) => x.asset_id)} label={(a) => `${a.ref_code ?? ''} ${a.name}`}
              onAdd={(aid) => run(() => link('risk_asset', { risk_id: id, asset_id: aid }), reload)} />}
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="gefaehrdungen" pt="md">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="sm"><Title order={4}>Relevante Gefährdungen</Title><AiButton kind="hazards" label="Gefährdungen vorschlagen" /></Group>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Gefährdung</Table.Th><Table.Th>Relevanz</Table.Th><Table.Th>Begründung</Table.Th><Table.Th>Herkunft</Table.Th><Table.Th /></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.hazards.map((h: any) => (
                  <Table.Tr key={h.hazard_id}>
                    <Table.Td><Text size="sm">{h.code} {h.name}</Text><Text size="xs" c="dimmed">{label('hazard_category', h.category)}</Text></Table.Td>
                    <Table.Td w={120}><Select size="xs" disabled={!canWrite} data={Object.entries({ high: 'hoch', medium: 'mittel', low: 'tief' }).map(([value, l]) => ({ value, label: l }))} value={h.relevance}
                      onChange={(v) => run(() => link('risk_hazard', { risk_id: id, hazard_id: h.hazard_id, relevance: v }), reload)} /></Table.Td>
                    <Table.Td><TextInput size="xs" variant="unstyled" disabled={!canWrite} placeholder="Begründung" defaultValue={h.rationale ?? ''}
                      onBlur={(e) => e.currentTarget.value !== (h.rationale ?? '') && run(() => link('risk_hazard', { risk_id: id, hazard_id: h.hazard_id, rationale: e.currentTarget.value }))} /></Table.Td>
                    <Table.Td w={110}><Text size="xs" c="dimmed">{label('origin', h.origin)}</Text></Table.Td>
                    <Table.Td w={40}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => unlink('risk_hazard', { risk_id: id!, hazard_id: h.hazard_id }), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {canWrite && <AddRef entity="hazard" exclude={data.hazards.map((h: any) => h.hazard_id)} label={(h) => `${h.code ?? ''} ${h.name}`}
              onAdd={(hid) => run(() => link('risk_hazard', { risk_id: id, hazard_id: hid, relevance: 'medium' }), reload)} />}
            <Suggestions items={suggestions('hazards')} reload={reload} render={(c) => <Text size="sm"><b>{c.code}</b> · Relevanz {label('relevance', c.relevance)} · {c.rationale}</Text>} />
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="brutto" pt="md">
          <GrossForm data={data} riskId={id!} reload={reload} canWrite={canWrite} drafts={drafts} clearDrafts={() => setDrafts([])}
            aiButton={<AiButton kind="impacts" label="Auswirkungen vorschlagen" />}
            suggestions={<Suggestions items={suggestions('impacts')} reload={reload} onDraft={(d) => setDrafts((x) => [...x, d])}
              render={(c) => <Text size="sm"><b>{data.impacts.find((i: any) => i.code === c.category)?.name ?? c.category}</b> · Stufe {c.level} · {c.description}</Text>} />} />
        </Tabs.Panel>

        <Tabs.Panel value="controls" pt="md">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="sm">
              <div><Title order={4}>Controls zur Steuerung des Risikos</Title>
                <Text size="xs" c="dimmed">Wirksame Reduktion = erwartete Reduktion × Ø Erfüllungsgrad an den betroffenen Schutzobjekten.</Text></div>
              <AiButton kind="controls" label="Controls vorschlagen" />
            </Group>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Control</Table.Th><Table.Th>Senkt</Table.Th><Table.Th>Stufen</Table.Th><Table.Th>Erfüllung</Table.Th><Table.Th>Wirksam</Table.Th><Table.Th>Herkunft</Table.Th><Table.Th /></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.controls.map((c: any) => (
                  <Table.Tr key={c.control_id}>
                    <Table.Td><Anchor size="sm" onClick={() => nav(`/controls/${c.control_id}`)}>{c.ref_code} {c.name}</Anchor></Table.Td>
                    <Table.Td w={170}><Select size="xs" disabled={!canWrite} data={[{ value: 'likelihood', label: 'Wahrscheinlichkeit' }, { value: 'impact', label: 'Auswirkung' }, { value: 'both', label: 'beides' }]} value={c.effect}
                      onChange={(v) => run(() => link('risk_control', { risk_id: id, control_id: c.control_id, effect: v }), reload)} /></Table.Td>
                    <Table.Td w={80}><Select size="xs" disabled={!canWrite} data={['0', '1', '2', '3']} value={String(c.reduction ?? 0)}
                      onChange={(v) => run(() => link('risk_control', { risk_id: id, control_id: c.control_id, expected_reduction: Number(v) }), reload)} /></Table.Td>
                    <Table.Td w={110}><Text size="sm">{c.factor} %</Text><Text size="xs" c="dimmed">{c.impl_count ? `${c.impl_count} Objekt(e)` : 'an keinem betroffenen Objekt umgesetzt'}</Text></Table.Td>
                    <Table.Td w={80}><Text size="sm">−{c.effective_reduction}</Text></Table.Td>
                    <Table.Td w={100}><Text size="xs" c="dimmed">{label('origin', c.origin)}</Text></Table.Td>
                    <Table.Td w={40}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => unlink('risk_control', { risk_id: id!, control_id: c.control_id }), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {canWrite && <AddRef entity="control" exclude={data.controls.map((c: any) => c.control_id)} label={(c) => `${c.ref_code} ${c.name}`}
              onAdd={(cid) => run(() => link('risk_control', { risk_id: id, control_id: cid, effect: 'likelihood', expected_reduction: 1 }), reload)} />}
            <Suggestions items={suggestions('controls')} reload={reload} render={(c) => <>
              <Text size="sm"><b>{c.existing_ref ? `${c.existing_ref} (vorhanden)` : 'Neu'}: {c.name}</b> · senkt {label('effect', c.effect)} um {c.reduction}</Text>
              <Text size="xs">{c.description}</Text>
              <Text size="xs" c="dimmed">{c.rationale}{c.requirement_codes?.length ? ` · Anforderungen: ${c.requirement_codes.join(', ')}` : ''}</Text></>} />
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="bewertung" pt="md">
          <SimpleGrid cols={{ base: 1, lg: 2 }}>
            {(['net', 'target'] as const).map((k) => (
              <AssessmentCard key={k} kind={k} model={data.model} current={cur(k)} previous={prev(k)} riskId={id!} reload={reload} canWrite={canWrite}
                proposal={k === 'net' ? data.netProposal : null} hasGross={!!cur('gross')} />
            ))}
          </SimpleGrid>
          <History data={data} reload={reload} canWrite={canWrite} />
        </Tabs.Panel>

        <Tabs.Panel value="akzeptanz" pt="md">
          <Acceptance data={data} riskId={id!} reload={reload} canWrite={canWrite} net={latest('net')} />
        </Tabs.Panel>

        <Tabs.Panel value="massnahmen" pt="md">
          <Measures data={data} riskId={id!} reload={reload} canWrite={canWrite} />
        </Tabs.Panel>
      </Tabs>
      <Group justify="space-between">
        {stepIdx > 0 ? <Button variant="subtle" leftSection={<IconArrowLeft size={16} />} onClick={() => setStep(steps[stepIdx - 1].value)}>{steps[stepIdx - 1].label}</Button> : <span />}
        {stepIdx < steps.length - 1 && <Button variant="light" rightSection={<IconArrowRight size={16} />} onClick={() => setStep(steps[stepIdx + 1].value)}>Weiter: {steps[stepIdx + 1].label}</Button>}
      </Group>
      <EntityModal entity="risk" fields={F.risk} opened={editing} initial={r} onClose={() => setEditing(false)} onSaved={reload} />
    </Stack>
  );
}

/** Schritt 4: Auswirkungen je Kategorie und Brutto-Bewertung, gemeinsam gespeichert */
function GrossForm({ data, riskId, reload, canWrite, drafts, clearDrafts, aiButton, suggestions }: any) {
  const model = data.model;
  const current = data.assessments.find((a: any) => a.kind === 'gross' && a.risk_analysis_id === data.analysis?.id);
  const previous = data.assessments.find((a: any) => a.kind === 'gross' && a.risk_analysis_id !== data.analysis?.id);
  const base = current ?? previous;
  const [imp, setImp] = useState<Record<string, { level_value: number | null; description: string; origin?: string }>>({});
  const [l, setL] = useState<string | null>(null);
  const [i, setI] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  useEffect(() => {
    setImp(Object.fromEntries(data.impacts.map((x: any) => [x.impact_category_id, { level_value: x.level_value, description: x.description ?? '', origin: x.origin }])));
    setL(base ? String(base.likelihood) : null);
    setI(base ? String(base.impact) : null);
    setWhy(current?.rationale ?? '');
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  // KI-Vorschlaege ohne bestehende Brutto-Bewertung landen im Formular
  useEffect(() => {
    if (!drafts.length) return;
    setImp((s) => { const n = { ...s }; for (const d of drafts) n[d.impact_category_id] = { level_value: d.level_value, description: d.description, origin: 'ai_suggestion' }; return n; });
    clearDrafts();
  }, [drafts]); // eslint-disable-line react-hooks/exhaustive-deps
  const maxImpact = Math.max(0, ...Object.values(imp).map((x) => x.level_value ?? 0)) || null;
  const lvl = levelOf(model, l, i);
  const save = () => run(() => post(`/api/risks/${riskId}/assessments`, {
    kind: 'gross', likelihood: Number(l), impact: Number(i), rationale: why,
    impacts: Object.entries(imp).filter(([, v]) => v.level_value).map(([k, v]) => ({ impact_category_id: k, ...v })),
  }), reload, 'Brutto-Bewertung gespeichert');
  return (
    <Grid>
      <Grid.Col span={{ base: 12, lg: 8 }}>
        <Paper withBorder p="md">
          <Group justify="space-between" mb="sm">
            <div><Title order={4}>Mögliche Auswirkungen (qualitativ, ohne Controls)</Title>
              <Text size="xs" c="dimmed">Finanzielle Bewertung erfolgt im übergeordneten ERM. Die höchste Stufe ist der Vorschlag für die Brutto-Auswirkung.</Text></div>
            {aiButton}
          </Group>
          {data.impactsFrom && !data.impactsFrom.current && <Alert color="yellow" variant="light" mb="sm" p="xs">Werte aus der {data.impactsFrom.analysis_name} übernommen. Bitte prüfen und für die laufende Analyse speichern.</Alert>}
          <Table>
            <Table.Thead><Table.Tr><Table.Th>Kategorie</Table.Th><Table.Th>Stufe</Table.Th><Table.Th>Beschreibung</Table.Th><Table.Th>Herkunft</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {data.impacts.map((c: any) => {
                const v = imp[c.impact_category_id] ?? { level_value: null, description: '' };
                const upd = (patch: any) => setImp((s) => ({ ...s, [c.impact_category_id]: { ...v, ...patch } }));
                return (
                  <Table.Tr key={c.impact_category_id}>
                    <Table.Td w={190}><Text size="sm">{c.name}</Text></Table.Td>
                    <Table.Td w={170}><Select size="xs" clearable disabled={!canWrite} placeholder="nicht relevant"
                      data={model.impact.map((x: any) => ({ value: String(x.value), label: `${x.value} ${x.label}` }))}
                      value={v.level_value ? String(v.level_value) : null} onChange={(x) => upd({ level_value: x ? Number(x) : null, origin: 'manual' })} /></Table.Td>
                    <Table.Td><TextInput size="xs" disabled={!canWrite || !v.level_value} value={v.description ?? ''} placeholder={v.level_value ? 'Beschreibung' : ''}
                      onChange={(e) => upd({ description: e.currentTarget.value })} /></Table.Td>
                    <Table.Td w={100}><Text size="xs" c="dimmed">{label('origin', v.origin)}</Text></Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
          {suggestions}
        </Paper>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 4 }}>
        <Card withBorder>
          <Title order={5}>{KIND_LABEL.gross}</Title>
          <Group my="xs">
            <Text size="sm" c="dimmed">{current ? 'Aktuell:' : previous ? `${previous.analysis_name}:` : ''}</Text>
            {base ? <LevelBadge label={base.level_label} color={base.level_color} score={base.score} /> : <Badge variant="outline" color="gray">nicht bewertet</Badge>}
          </Group>
          {canWrite && <Stack gap="xs">
            <Select size="xs" label="Eintrittswahrscheinlichkeit" data={model.likelihood.map((x: any) => ({ value: String(x.value), label: `${x.value} ${x.label} (${x.description ?? ''})` }))} value={l} onChange={setL} />
            <Select size="xs" label="Auswirkung" data={model.impact.map((x: any) => ({ value: String(x.value), label: `${x.value} ${x.label}` }))} value={i} onChange={setI}
              description={maxImpact ? <>Vorschlag aus den Kategorien (Maximum): Stufe {maxImpact} <Anchor size="xs" onClick={() => setI(String(maxImpact))}>übernehmen</Anchor></> : undefined} />
            <Textarea size="xs" label="Begründung" autosize minRows={2} value={why} onChange={(e) => setWhy(e.currentTarget.value)} />
            <Group justify="space-between">
              {lvl ? <LevelBadge label={lvl.label} color={lvl.color} score={lvl.score} /> : <span />}
              <Button size="xs" disabled={!l || !i || data.analysis?.frozen} onClick={save}>Brutto-Bewertung speichern</Button>
            </Group>
          </Stack>}
        </Card>
      </Grid.Col>
    </Grid>
  );
}

function AssessmentCard({ kind, model, current, previous, riskId, reload, canWrite, proposal, hasGross }: any) {
  const base = current ?? previous;
  const [l, setL] = useState<string | null>(base ? String(base.likelihood) : null);
  const [i, setI] = useState<string | null>(base ? String(base.impact) : null);
  const [why, setWhy] = useState(current?.rationale ?? '');
  const [override, setOverride] = useState(current?.override_reason ?? '');
  const lvl = levelOf(model, l, i);
  const deviates = kind === 'net' && proposal && lvl && lvl.score !== proposal.score;
  const save = () => run(() => post(`/api/risks/${riskId}/assessments`, { kind, likelihood: Number(l), impact: Number(i), rationale: why, override_reason: deviates ? override : null }),
    reload, 'Bewertung gespeichert');
  return (
    <Card withBorder>
      <Title order={5}>{KIND_LABEL[kind]}</Title>
      <Group my="xs">
        <Text size="sm" c="dimmed">{current ? 'Aktuell:' : previous ? `${previous.analysis_name}:` : ''}</Text>
        {base ? <><LevelBadge label={base.level_label} color={base.level_color} score={base.score} /><Text size="xs" c="dimmed">W{base.likelihood} × A{base.impact}, {formatDate(base.assessed_at)}</Text></> : <Badge variant="outline" color="gray">nicht bewertet</Badge>}
      </Group>
      {proposal && (
        <Alert color="indigo" variant="light" p="xs" mb="xs">
          <Text size="sm">Rechnerischer Vorschlag: W{proposal.likelihood} × A{proposal.impact} = {proposal.score} ({proposal.level_label})</Text>
          <Text size="xs" c="dimmed">Reduktion durch Controls: W −{proposal.reduction_likelihood}, A −{proposal.reduction_impact}. Der Risk Owner bestätigt oder übersteuert mit Begründung.</Text>
          {canWrite && <Button size="compact-xs" variant="light" mt={4} onClick={() => { setL(String(proposal.likelihood)); setI(String(proposal.impact)); }}>Vorschlag übernehmen</Button>}
        </Alert>
      )}
      {kind === 'net' && !hasGross && <Text size="xs" c="dimmed" mb="xs">Zuerst in Schritt 4 die Brutto-Bewertung der laufenden Analyse erfassen, dann erscheint hier ein Vorschlag.</Text>}
      {canWrite && <Stack gap="xs">
        <Select size="xs" label="Eintrittswahrscheinlichkeit" data={model.likelihood.map((x: any) => ({ value: String(x.value), label: `${x.value} ${x.label}` }))} value={l} onChange={setL} />
        <Select size="xs" label="Auswirkung" data={model.impact.map((x: any) => ({ value: String(x.value), label: `${x.value} ${x.label}` }))} value={i} onChange={setI} />
        {deviates && <Textarea size="xs" label="Begründung der Abweichung vom Vorschlag" required autosize minRows={2} value={override} onChange={(e) => setOverride(e.currentTarget.value)} />}
        <Textarea size="xs" label="Bemerkung" autosize minRows={1} value={why} onChange={(e) => setWhy(e.currentTarget.value)} />
        <Group justify="space-between">
          {lvl ? <LevelBadge label={lvl.label} color={lvl.color} score={lvl.score} /> : <span />}
          <Button size="xs" disabled={!l || !i || (kind === 'net' && !hasGross) || (deviates && !override.trim())} onClick={save}>Bewertung speichern</Button>
        </Group>
      </Stack>}
    </Card>
  );
}

/** Mehrjahresvergleich je Bewertungsperiode */
function History({ data, reload, canWrite }: any) {
  const analyses = data.analyses.filter((a: any) => data.assessments.some((x: any) => x.risk_analysis_id === a.id));
  const cell = (a: any, k: string) => data.assessments.find((x: any) => x.risk_analysis_id === a.id && x.kind === k);
  const approve = () => window.confirm(`${data.analysis.name} genehmigen und einfrieren? Das gilt für alle Risiken dieser Gesellschaft in dieser Risikoanalyse; danach beginnt eine neue Bewertungsperiode.`)
    && run(() => post(`/api/risk-analyses/${data.analysis.id}/approve`), reload, 'Bewertungsperiode genehmigt');
  return (
    <Paper withBorder p="md" mt="md">
      <Group justify="space-between" mb="sm">
        <Title order={4}>Mehrjahresvergleich</Title>
        {canWrite && data.analysis && <Button size="xs" variant="default" leftSection={<IconLock size={14} />} onClick={approve}>{data.analysis.name} genehmigen</Button>}
      </Group>
      <Table striped>
        <Table.Thead><Table.Tr><Table.Th>Periode</Table.Th><Table.Th>Status</Table.Th><Table.Th>Brutto</Table.Th><Table.Th>Netto</Table.Th><Table.Th>Ziel</Table.Th><Table.Th>Netto-Vorschlag / Abweichung</Table.Th></Table.Tr></Table.Thead>
        <Table.Tbody>
          {analyses.map((a: any) => {
            const n = cell(a, 'net');
            return (
              <Table.Tr key={a.id}>
                <Table.Td><Text size="sm" fw={500}>{a.name}</Text></Table.Td>
                <Table.Td><Text size="xs">{label('analysis_status', a.status)}{a.frozen ? ' (eingefroren)' : ''}</Text></Table.Td>
                {['gross', 'net', 'target'].map((k) => { const x = cell(a, k); return <Table.Td key={k}>{x ? <Tooltip label={`W${x.likelihood} × A${x.impact}, ${x.assessed_by ?? ''} ${formatDate(x.assessed_at)}`}><span><LevelBadge label={x.level_label} color={x.level_color} score={x.score} /></span></Tooltip> : <Text size="xs" c="dimmed">–</Text>}</Table.Td>; })}
                <Table.Td><Text size="xs" c="dimmed">{n?.suggested_score != null ? `Vorschlag ${n.suggested_score}${n.override_reason ? `, übersteuert: ${n.override_reason}` : ''}` : ''}</Text></Table.Td>
              </Table.Tr>
            );
          })}
          {!analyses.length && <Table.Tr><Table.Td colSpan={6}><Text size="sm" c="dimmed">Noch keine Bewertungen</Text></Table.Td></Table.Tr>}
        </Table.Tbody>
      </Table>
    </Paper>
  );
}

function Acceptance({ data, riskId, reload, canWrite, net }: any) {
  const [form, setForm] = useState<any>({});
  // Akzeptanzlinie des Modells, auf dem die Netto-Bewertung beruht
  const over = net && !(data.model.acceptable ?? []).includes(`${net.likelihood},${net.impact}`);
  const authority = net ? data.model.authority?.[net.level_label] : null;
  return (
    <Grid>
      <Grid.Col span={{ base: 12, lg: 6 }}>
        <Paper withBorder p="md">
          <Title order={4} mb="sm">Restrisiko akzeptieren</Title>
          {!net && <Text size="sm" c="dimmed">Zuerst eine Netto-Bewertung erfassen.</Text>}
          {net && <>
            <Group mb="sm"><Text size="sm">Netto-Risiko ({net.analysis_name}):</Text><LevelBadge label={net.level_label} color={net.level_color} score={net.score} /></Group>
            {over
              ? <Alert color="orange" icon={<IconAlertTriangle />} mb="sm">Das Netto-Risiko liegt über der Akzeptanzlinie des Risikomodells.{authority ? ` Akzeptanz durch: ${authority}.` : ''}</Alert>
              : <Alert color="green" mb="sm">Das Netto-Risiko liegt innerhalb der Akzeptanzlinie.{authority ? ` Akzeptanz durch: ${authority}.` : ''}</Alert>}
            {canWrite && <Stack gap="xs">
              <Text size="xs" c="dimmed">Die Akzeptanz wird auf Ihren Namen erfasst.</Text>
              <TextInput type="date" label="Gültig bis" required value={form.valid_until ?? ''} onChange={(e) => setForm({ ...form, valid_until: e.currentTarget.value })} />
              <Textarea label="Begründung" required autosize minRows={2} value={form.justification ?? ''} onChange={(e) => setForm({ ...form, justification: e.currentTarget.value })} />
              <Textarea label="Auflagen" autosize minRows={1} value={form.conditions ?? ''} onChange={(e) => setForm({ ...form, conditions: e.currentTarget.value })} />
              <Button disabled={!form.valid_until || !form.justification} onClick={() => run(() => post(`/api/risks/${riskId}/acceptance`, form), () => { setForm({}); reload(); }, 'Akzeptanz erfasst')}>Akzeptanz erfassen</Button>
            </Stack>}
          </>}
        </Paper>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 6 }}>
        <Paper withBorder p="md">
          <Title order={4} mb="sm">Bisherige Akzeptanzen</Title>
          {data.acceptances.map((a: any) => (
            <Card withBorder key={a.id} mb="xs" p="sm">
              <Group justify="space-between"><Text size="sm" fw={600}>{a.accepted_by_name} am {formatDate(a.accepted_at)}, gültig bis {formatDate(a.valid_until)}</Text>
                <LevelBadge label={a.level_label} color={a.level_color} score={a.score} /></Group>
              <Text size="sm">{a.justification}</Text>
              {a.conditions && <Text size="xs" c="dimmed">Auflagen: {a.conditions}</Text>}
              {!a.within_appetite && <Text size="xs" c="orange">ausserhalb Akzeptanzlinie{a.required_authority ? `, Instanz: ${a.required_authority}` : ''}</Text>}
            </Card>
          ))}
          {!data.acceptances.length && <Text size="sm" c="dimmed">Keine</Text>}
        </Paper>
      </Grid.Col>
    </Grid>
  );
}

function Measures({ data, riskId, reload, canWrite }: any) {
  const [creating, setCreating] = useState(false);
  const all = useRef('measure');
  const [pick, setPick] = useState<string | null>(null);
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <Title order={4}>Massnahmen zu diesem Risiko</Title>
        {canWrite && <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setCreating(true)}>Neue Massnahme</Button>}
      </Group>
      <Table>
        <Table.Thead><Table.Tr><Table.Th>Nr.</Table.Th><Table.Th>Massnahme</Table.Th><Table.Th>Verantwortlich</Table.Th><Table.Th>Termin</Table.Th><Table.Th>Status</Table.Th><Table.Th>Fortschritt</Table.Th><Table.Th /></Table.Tr></Table.Thead>
        <Table.Tbody>
          {data.measures.map((m: any) => (
            <Table.Tr key={m.id}>
              <Table.Td><Text size="sm" ff="monospace">{m.ref_code}</Text></Table.Td>
              <Table.Td><Text size="sm">{m.title}</Text></Table.Td>
              <Table.Td><Text size="sm">{m.responsible_name}</Text></Table.Td>
              <Table.Td><Text size="sm">{formatDate(m.due_date)}</Text></Table.Td>
              <Table.Td><StatusBadge status={m.status} /></Table.Td>
              <Table.Td><Text size="sm">{m.progress_pct ?? 0} %</Text></Table.Td>
              <Table.Td w={40}>{canWrite && <Tooltip label="Verknüpfung lösen"><ActionIcon variant="subtle" color="red" onClick={() => run(() => del(`/api/link/risk_measure?risk_id=${riskId}&measure_id=${m.id}`), reload)}><IconTrash size={14} /></ActionIcon></Tooltip>}</Table.Td>
            </Table.Tr>
          ))}
          {!data.measures.length && <Table.Tr><Table.Td colSpan={7}><Text size="sm" c="dimmed">Keine</Text></Table.Td></Table.Tr>}
        </Table.Tbody>
      </Table>
      {canWrite && <Group mt="sm">
        <Select size="xs" w={420} searchable placeholder="Bestehende Massnahme verknüpfen" value={pick} onChange={setPick}
          data={all.filter((m) => !data.measures.some((x: any) => x.id === m.id)).map((m) => ({ value: m.id, label: `${m.ref_code} ${m.title}` }))} />
        <Button size="xs" disabled={!pick} onClick={() => run(() => put('/api/link/risk_measure', { risk_id: riskId, measure_id: pick }), () => { setPick(null); reload(); })}>Verknüpfen</Button>
      </Group>}
      <EntityModal entity="measure" fields={F.measure} opened={creating} onClose={() => setCreating(false)} title="Neue Massnahme"
        initial={{ legal_entity_id: data.risk.legal_entity_id, status: 'open', priority: '2', type: 'improvement', source: 'risk' }}
        onSaved={(m) => run(() => put('/api/link/risk_measure', { risk_id: riskId, measure_id: m.id }), () => { invalidateRefs('measure'); reload(); }, 'Massnahme erfasst')} />
    </Paper>
  );
}

function Suggestions({ items, reload, render, onDraft }: { items: any[]; reload: () => void; render: (c: any) => React.ReactNode; onDraft?: (d: any) => void }) {
  if (!items.length) return null;
  const accept = (s: any) => run(async () => {
    const r = await post(`/api/ai-suggestions/${s.id}/accept`);
    if (r?.draft) onDraft?.(r.draft);
  }, reload);
  return (
    <Paper mt="md" p="sm" bg="grape.0" radius="md">
      <Group mb="xs"><IconSparkles size={16} /><Text size="sm" fw={600}>KI-Vorschläge – bitte prüfen</Text></Group>
      <Stack gap="xs">
        {items.map((s) => (
          <Group key={s.id} justify="space-between" align="flex-start" wrap="nowrap">
            <div style={{ flex: 1 }}>{render(s.content)}</div>
            <Group gap={4} wrap="nowrap">
              <Tooltip label="Übernehmen"><ActionIcon color="green" variant="light" onClick={() => accept(s)}><IconCheck size={16} /></ActionIcon></Tooltip>
              <Tooltip label="Verwerfen"><ActionIcon color="red" variant="light" onClick={() => run(() => post(`/api/ai-suggestions/${s.id}/reject`), reload)}><IconX size={16} /></ActionIcon></Tooltip>
            </Group>
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}

function AddRef({ entity, exclude, label: lbl, onAdd }: { entity: string; exclude: string[]; label: (r: any) => string; onAdd: (id: string) => void }) {
  const rows = useRef(entity);
  const [v, setV] = useState<string | null>(null);
  return (
    <Group mt="sm">
      <Select size="xs" w={420} searchable placeholder="Hinzufügen …" data={rows.filter((r) => !exclude.includes(r.id)).map((r) => ({ value: r.id, label: lbl(r) }))} value={v} onChange={setV} />
      <Button size="xs" disabled={!v} onClick={() => { if (v) { onAdd(v); setV(null); } }}>Hinzufügen</Button>
    </Group>
  );
}

