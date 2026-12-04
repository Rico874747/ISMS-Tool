import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ActionIcon, Alert, Anchor, Badge, Button, Card, Grid, Group, Paper, Select, SimpleGrid, Stack, Table, Tabs, Text, TextInput, Textarea, Title, Tooltip } from '@mantine/core';
import { IconArrowLeft, IconEdit, IconTrash, IconSparkles, IconCheck, IconX, IconAlertTriangle } from '@tabler/icons-react';
import { useApi, put, post, del, run } from '../api';
import { useApp } from '../ctx';
import { EntityModal, useRef, formatDate } from '../components/fields';
import { LevelBadge } from '../components/Badges';
import { CrudPage } from '../components/CrudPage';
import { F } from '../defs';

const KIND_LABEL: Record<string, string> = { gross: 'Brutto (ohne Controls)', net: 'Netto (mit vorhandenen Controls)', target: 'Ziel (nach Massnahmen)' };

export function RiskDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { canWrite, me } = useApp();
  const { data, reload } = useApi<any>(`/api/risks/${id}/full`);
  const [editing, setEditing] = useState(false);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  if (!data) return null;
  const r = data.risk;
  const latest = (k: string) => data.assessments.find((a: any) => a.kind === k);
  const net = latest('net');
  const overAppetite = net && data.model.appetite && net.score > data.model.appetite;

  const askAi = async (kind: string) => {
    setAiBusy(kind);
    await run(() => post(`/api/risks/${id}/ai`, { kind }), reload, 'KI-Vorschläge erstellt. Bitte prüfen und übernehmen oder verwerfen.');
    setAiBusy(null);
  };
  const AiButton = ({ kind, label }: { kind: string; label: string }) => me?.aiEnabled && canWrite
    ? <Button size="xs" variant="light" color="grape" leftSection={<IconSparkles size={14} />} loading={aiBusy === kind} onClick={() => askAi(kind)}>{label}</Button>
    : me?.aiEnabled ? null : <Tooltip label="KI ist nicht konfiguriert (siehe Anleitung, Abschnitt KI)"><Badge variant="outline" color="gray">KI aus</Badge></Tooltip>;
  const suggestions = (kind: string) => data.suggestions.filter((s: any) => s.kind === kind);

  return (
    <Stack>
      <Group justify="space-between">
        <Group>
          <ActionIcon variant="subtle" onClick={() => nav('/risiken')}><IconArrowLeft /></ActionIcon>
          <div>
            <Text size="sm" c="dimmed" ff="monospace">{r.ref_code} · {r.status}{r.treatment_option ? ` · ${r.treatment_option}` : ''}</Text>
            <Title order={2}>{r.title}</Title>
          </div>
        </Group>
        <Group>
          <LevelBadge label={latest('gross')?.level_label} color={latest('gross')?.level_color} score={latest('gross')?.score} title="Brutto" />
          <Text c="dimmed">→</Text>
          <LevelBadge label={net?.level_label} color={net?.level_color} score={net?.score} title="Netto" />
          {canWrite && <Button variant="default" leftSection={<IconEdit size={16} />} onClick={() => setEditing(true)}>Bearbeiten</Button>}
        </Group>
      </Group>

      <Tabs defaultValue="szenario" keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="szenario">1 Szenario</Tabs.Tab>
          <Tabs.Tab value="objekte">2 Schutzobjekte ({data.assets.length})</Tabs.Tab>
          <Tabs.Tab value="gefaehrdungen">3 Gefährdungen ({data.hazards.length})</Tabs.Tab>
          <Tabs.Tab value="auswirkungen">4 Auswirkungen</Tabs.Tab>
          <Tabs.Tab value="controls">5 Controls ({data.controls.length})</Tabs.Tab>
          <Tabs.Tab value="bewertung">6 Bewertung</Tabs.Tab>
          <Tabs.Tab value="akzeptanz">7 Akzeptanz</Tabs.Tab>
          <Tabs.Tab value="massnahmen">Massnahmen ({data.measures.length})</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="szenario" pt="md">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="sm"><Title order={4}>Risikoszenario in Prosa</Title><AiButton kind="description" label="Beschreibung vorschlagen" /></Group>
            <Text style={{ whiteSpace: 'pre-wrap' }}>{r.description || <Text span c="dimmed">Noch keine Beschreibung. Beschreiben Sie, wer oder was welche Schwachstelle ausnutzt und welche Folgen das für Ihr Unternehmen hat.</Text>}</Text>
            <Suggestions items={suggestions('description')} reload={reload} render={(c) => <><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{c.description}</Text>{c.assumptions && <Text size="xs" c="dimmed" mt={4}>Annahmen: {c.assumptions}</Text>}</>} />
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="objekte" pt="md">
          <LinkList title="Betroffene Schutzobjekte" rows={data.assets} reload={reload} entity="risk_asset" riskId={id!} refEntity="asset" refKey="asset_id"
            label={(x: any) => <><Anchor size="sm" onClick={() => nav(`/schutzobjekte/${x.asset_id}`)}>{x.ref_code} {x.name}</Anchor> <Badge size="xs" variant="light">{x.group_name}</Badge></>} />
        </Tabs.Panel>

        <Tabs.Panel value="gefaehrdungen" pt="md">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="sm"><Title order={4}>Relevante Gefährdungen</Title><AiButton kind="hazards" label="Gefährdungen vorschlagen" /></Group>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Gefährdung</Table.Th><Table.Th>Relevanz</Table.Th><Table.Th>Begründung</Table.Th><Table.Th>Herkunft</Table.Th><Table.Th /></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.hazards.map((h: any) => (
                  <Table.Tr key={h.id}>
                    <Table.Td><Text size="sm">{h.code} {h.name}</Text><Text size="xs" c="dimmed">{h.category}</Text></Table.Td>
                    <Table.Td w={120}><Select size="xs" disabled={!canWrite} data={['hoch', 'mittel', 'tief']} value={h.relevance} onChange={(v) => run(() => put(`/api/e/risk_hazard/${h.id}`, { relevance: v }), reload)} /></Table.Td>
                    <Table.Td><TextInput size="xs" variant="unstyled" disabled={!canWrite} placeholder="Begründung" defaultValue={h.rationale ?? ''} onBlur={(e) => run(() => put(`/api/e/risk_hazard/${h.id}`, { rationale: e.currentTarget.value }))} /></Table.Td>
                    <Table.Td w={110}><Text size="xs" c="dimmed">{h.origin}</Text></Table.Td>
                    <Table.Td w={40}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => del(`/api/e/risk_hazard/${h.id}`), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {canWrite && <AddRef entity="hazard" exclude={data.hazards.map((h: any) => h.hazard_id)} label={(h) => `${h.code ?? ''} ${h.name}`}
              onAdd={(hid) => run(() => post('/api/e/risk_hazard', { risk_id: id, hazard_id: hid }), reload)} />}
            <Suggestions items={suggestions('hazards')} reload={reload} render={(c) => <Text size="sm"><b>{c.code}</b> · Relevanz {c.relevance} · {c.rationale}</Text>} />
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="auswirkungen" pt="md">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="sm">
              <div><Title order={4}>Mögliche Auswirkungen (qualitativ, ohne Controls)</Title>
                <Text size="xs" c="dimmed">Die höchste Stufe dient als Vorschlag für die Brutto-Auswirkung. Finanzielle Bewertung erfolgt im übergeordneten ERM.</Text></div>
              <AiButton kind="impacts" label="Auswirkungen vorschlagen" />
            </Group>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Kategorie</Table.Th><Table.Th>Stufe</Table.Th><Table.Th>Beschreibung</Table.Th><Table.Th>Herkunft</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.impacts.map((i: any) => (
                  <Table.Tr key={i.impact_category_id}>
                    <Table.Td w={200}><Text size="sm">{i.name}</Text></Table.Td>
                    <Table.Td w={170}><Select size="xs" clearable disabled={!canWrite} placeholder="nicht relevant"
                      data={data.model.impact.map((l: any) => ({ value: String(l.value), label: `${l.value} ${l.label}` }))}
                      value={i.level_value ? String(i.level_value) : null}
                      onChange={(v) => run(() => put(`/api/risks/${id}/impacts`, { impact_category_id: i.impact_category_id, level_value: v ? Number(v) : null, description: i.description }), reload)} /></Table.Td>
                    <Table.Td><TextInput size="xs" variant="unstyled" placeholder={i.level_value ? 'Beschreibung' : ''} disabled={!canWrite || !i.level_value} defaultValue={i.description ?? ''}
                      onBlur={(e) => i.level_value && e.currentTarget.value !== (i.description ?? '') && run(() => put(`/api/risks/${id}/impacts`, { impact_category_id: i.impact_category_id, level_value: i.level_value, description: e.currentTarget.value, origin: i.origin }), reload)} /></Table.Td>
                    <Table.Td w={110}><Text size="xs" c="dimmed">{i.origin}</Text></Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            <Suggestions items={suggestions('impacts')} reload={reload} render={(c) => <Text size="sm"><b>{c.category}</b> · Stufe {c.level} · {c.description}</Text>} />
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="controls" pt="md">
          <Paper withBorder p="md">
            <Group justify="space-between" mb="sm">
              <div><Title order={4}>Controls zur Steuerung des Risikos</Title>
                <Text size="xs" c="dimmed">Wirksame Reduktion = geplante Reduktion × Erfüllungsgrad an den betroffenen Schutzobjekten (sonst nach Umsetzungsstatus).</Text></div>
              <AiButton kind="controls" label="Controls vorschlagen" />
            </Group>
            <Table>
              <Table.Thead><Table.Tr><Table.Th>Control</Table.Th><Table.Th>Senkt</Table.Th><Table.Th>Stufen</Table.Th><Table.Th>Erfüllung</Table.Th><Table.Th>Wirksam</Table.Th><Table.Th>Herkunft</Table.Th><Table.Th /></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.controls.map((c: any) => (
                  <Table.Tr key={c.id}>
                    <Table.Td><Anchor size="sm" onClick={() => nav(`/controls/${c.control_id}`)}>{c.ref_code} {c.name}</Anchor>{c.rationale && <Text size="xs" c="dimmed">{c.rationale}</Text>}</Table.Td>
                    <Table.Td w={170}><Select size="xs" disabled={!canWrite} data={[{ value: 'likelihood', label: 'Wahrscheinlichkeit' }, { value: 'impact', label: 'Auswirkung' }]} value={c.effect} onChange={(v) => run(() => put(`/api/e/risk_control/${c.id}`, { effect: v }), reload)} /></Table.Td>
                    <Table.Td w={80}><Select size="xs" disabled={!canWrite} data={['0', '1', '2', '3']} value={String(c.reduction)} onChange={(v) => run(() => put(`/api/e/risk_control/${c.id}`, { reduction: Number(v) }), reload)} /></Table.Td>
                    <Table.Td w={100}><Text size="sm">{c.factor} %</Text><Text size="xs" c="dimmed">{c.impl_count ? `${c.impl_count} Objekt(e)` : c.implementation_status}</Text></Table.Td>
                    <Table.Td w={80}><Text size="sm">−{c.effective_reduction}</Text></Table.Td>
                    <Table.Td w={100}><Text size="xs" c="dimmed">{c.origin}</Text></Table.Td>
                    <Table.Td w={40}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => del(`/api/e/risk_control/${c.id}`), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            {canWrite && <AddRef entity="control" exclude={data.controls.map((c: any) => c.control_id)} label={(c) => `${c.ref_code} ${c.name}`}
              onAdd={(cid) => run(() => post('/api/e/risk_control', { risk_id: id, control_id: cid, effect: 'likelihood', reduction: 1 }), reload)} />}
            <Suggestions items={suggestions('controls')} reload={reload} render={(c) => <>
              <Text size="sm"><b>{c.existing_ref ? `${c.existing_ref} (vorhanden)` : 'Neu'}: {c.name}</b> · senkt {c.effect === 'likelihood' ? 'Wahrscheinlichkeit' : 'Auswirkung'} um {c.reduction}</Text>
              <Text size="xs">{c.description}</Text>
              <Text size="xs" c="dimmed">{c.rationale}{c.requirement_codes?.length ? ` · Anforderungen: ${c.requirement_codes.join(', ')}` : ''}</Text></>} />
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="bewertung" pt="md">
          <SimpleGrid cols={{ base: 1, lg: 3 }}>
            {(['gross', 'net', 'target'] as const).map((k) => (
              <AssessmentCard key={k} kind={k} model={data.model} latest={latest(k)} riskId={id!} reload={reload} canWrite={canWrite}
                proposal={k === 'net' ? data.netProposal : k === 'gross' && data.grossImpactProposal ? { impact: data.grossImpactProposal } : null} />
            ))}
          </SimpleGrid>
          <Paper withBorder p="md" mt="md">
            <Title order={4} mb="sm">Verlauf und Mehrjahresvergleich</Title>
            <Table striped>
              <Table.Thead><Table.Tr><Table.Th>Datum</Table.Th><Table.Th>Art</Table.Th><Table.Th>W</Table.Th><Table.Th>A</Table.Th><Table.Th>Stufe</Table.Th><Table.Th>Vorschlag (netto)</Table.Th><Table.Th>Begründung</Table.Th><Table.Th>Durch</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.assessments.map((a: any) => (
                  <Table.Tr key={a.id}>
                    <Table.Td><Text size="sm">{formatDate(a.assessed_at)}</Text></Table.Td>
                    <Table.Td><Text size="sm">{{ gross: 'Brutto', net: 'Netto', target: 'Ziel' }[a.kind as string]}</Text></Table.Td>
                    <Table.Td>{a.likelihood}</Table.Td><Table.Td>{a.impact}</Table.Td>
                    <Table.Td><LevelBadge label={a.level_label} color={a.level_color} score={a.score} /></Table.Td>
                    <Table.Td><Text size="xs" c="dimmed">{a.proposed_likelihood ? `W${a.proposed_likelihood} × A${a.proposed_impact}${a.proposed_likelihood !== a.likelihood || a.proposed_impact !== a.impact ? ' (übersteuert)' : ''}` : ''}</Text></Table.Td>
                    <Table.Td><Text size="sm">{a.rationale}</Text></Table.Td>
                    <Table.Td><Text size="sm">{a.assessed_by}</Text></Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="akzeptanz" pt="md">
          <Acceptance data={data} riskId={id!} reload={reload} overAppetite={!!overAppetite} canWrite={canWrite} />
        </Tabs.Panel>

        <Tabs.Panel value="massnahmen" pt="md">
          <CrudPage entity="measure" query={`?risk_id=${id}`} fields={F.measure.filter((f) => f.key !== 'risk_id')} fixed={{ risk_id: id, legal_entity_id: r.legal_entity_id }} title="Massnahmen zu diesem Risiko" />
        </Tabs.Panel>
      </Tabs>
      <EntityModal entity="risk" fields={F.risk} opened={editing} initial={r} onClose={() => setEditing(false)} onSaved={reload} />
    </Stack>
  );
}

function AssessmentCard({ kind, model, latest, riskId, reload, canWrite, proposal }: any) {
  const [l, setL] = useState<string | null>(latest ? String(latest.likelihood) : null);
  const [i, setI] = useState<string | null>(latest ? String(latest.impact) : null);
  const [why, setWhy] = useState('');
  const score = l && i ? Number(l) * Number(i) : null;
  let lvl: any = null;
  if (score) for (const t of model.thresholds) if (score >= t.min_score) lvl = t;
  const save = () => run(() => post(`/api/risks/${riskId}/assessments`, { kind, likelihood: Number(l), impact: Number(i), rationale: why }), () => { setWhy(''); reload(); }, 'Bewertung gespeichert');
  return (
    <Card withBorder>
      <Title order={5}>{KIND_LABEL[kind]}</Title>
      <Group my="xs">
        <Text size="sm" c="dimmed">Aktuell:</Text>
        {latest ? <><LevelBadge label={latest.level_label} color={latest.level_color} score={latest.score} /><Text size="xs" c="dimmed">W{latest.likelihood} × A{latest.impact}, {formatDate(latest.assessed_at)}</Text></> : <Badge variant="outline" color="gray">nicht bewertet</Badge>}
      </Group>
      {proposal?.likelihood && (
        <Alert color="indigo" variant="light" p="xs" mb="xs">
          <Text size="sm">Rechnerischer Vorschlag: W{proposal.likelihood} × A{proposal.impact} = {proposal.score} ({proposal.level_label})</Text>
          <Text size="xs" c="dimmed">Reduktion durch Controls: W −{proposal.reduction_likelihood}, A −{proposal.reduction_impact}. Der Risk Owner bestätigt oder übersteuert.</Text>
          {canWrite && <Button size="compact-xs" variant="light" mt={4} onClick={() => { setL(String(proposal.likelihood)); setI(String(proposal.impact)); }}>Vorschlag übernehmen</Button>}
        </Alert>
      )}
      {proposal?.impact && !proposal.likelihood && <Text size="xs" c="dimmed" mb="xs">Vorschlag Auswirkung aus Schritt 4: Stufe {proposal.impact} <Anchor size="xs" onClick={() => setI(String(proposal.impact))}>übernehmen</Anchor></Text>}
      {kind === 'net' && !proposal && <Text size="xs" c="dimmed" mb="xs">Zuerst die Brutto-Bewertung erfassen, dann erscheint hier ein Vorschlag.</Text>}
      {canWrite && <Stack gap="xs">
        <Select size="xs" label="Eintrittswahrscheinlichkeit" data={model.likelihood.map((x: any) => ({ value: String(x.value), label: `${x.value} ${x.label} (${x.description ?? ''})` }))} value={l} onChange={setL} />
        <Select size="xs" label="Auswirkung" data={model.impact.map((x: any) => ({ value: String(x.value), label: `${x.value} ${x.label}` }))} value={i} onChange={setI} />
        <Textarea size="xs" label="Begründung" autosize minRows={2} value={why} onChange={(e) => setWhy(e.currentTarget.value)} />
        <Group justify="space-between">
          {lvl ? <LevelBadge label={lvl.label} color={lvl.color} score={score} /> : <span />}
          <Button size="xs" disabled={!l || !i} onClick={save}>Bewertung speichern</Button>
        </Group>
      </Stack>}
    </Card>
  );
}

function Acceptance({ data, riskId, reload, overAppetite, canWrite }: any) {
  const persons = useRef('person');
  const [form, setForm] = useState<any>({});
  const net = data.assessments.find((a: any) => a.kind === 'net');
  return (
    <Grid>
      <Grid.Col span={{ base: 12, lg: 6 }}>
        <Paper withBorder p="md">
          <Title order={4} mb="sm">Restrisiko akzeptieren</Title>
          {!net && <Text size="sm" c="dimmed">Zuerst eine Netto-Bewertung erfassen.</Text>}
          {net && <>
            <Group mb="sm"><Text size="sm">Aktuelles Netto-Risiko:</Text><LevelBadge label={net.level_label} color={net.level_color} score={net.score} /></Group>
            {overAppetite
              ? <Alert color="orange" icon={<IconAlertTriangle />} mb="sm">Das Netto-Risiko liegt über dem Risikoappetit (Score {data.model.appetite}). Eine Akzeptanz braucht die Freigabe der Geschäftsleitung.</Alert>
              : <Alert color="green" mb="sm">Das Netto-Risiko liegt innerhalb des Risikoappetits.</Alert>}
            {canWrite && <Stack gap="xs">
              <Select label="Akzeptiert durch" searchable data={persons.map((p) => ({ value: p.id, label: `${p.name}${p.job_title ? ` (${p.job_title})` : ''}` }))} value={form.accepted_by_id ?? null} onChange={(v) => setForm({ ...form, accepted_by_id: v })} />
              <TextInput type="date" label="Gültig bis" value={form.valid_until ?? ''} onChange={(e) => setForm({ ...form, valid_until: e.currentTarget.value })} />
              <Textarea label="Begründung" autosize minRows={2} value={form.justification ?? ''} onChange={(e) => setForm({ ...form, justification: e.currentTarget.value })} />
              <Textarea label="Auflagen" autosize minRows={1} value={form.conditions ?? ''} onChange={(e) => setForm({ ...form, conditions: e.currentTarget.value })} />
              <Button disabled={!form.accepted_by_id || !form.justification} onClick={() => run(async () => {
                await post('/api/e/risk_acceptance', { ...form, risk_id: riskId, assessment_id: net.id });
                await put(`/api/e/risk/${riskId}`, { status: 'Akzeptiert', treatment_option: 'akzeptieren' });
              }, () => { setForm({}); reload(); }, 'Akzeptanz erfasst')}>Akzeptanz erfassen</Button>
            </Stack>}
          </>}
        </Paper>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 6 }}>
        <Paper withBorder p="md">
          <Title order={4} mb="sm">Bisherige Akzeptanzen</Title>
          {data.acceptances.map((a: any) => (
            <Card withBorder key={a.id} mb="xs" p="sm">
              <Text size="sm" fw={600}>{a.accepted_by_name} am {formatDate(a.accepted_at)}{a.valid_until ? `, gültig bis ${formatDate(a.valid_until)}` : ''}</Text>
              <Text size="sm">{a.justification}</Text>
              {a.conditions && <Text size="xs" c="dimmed">Auflagen: {a.conditions}</Text>}
            </Card>
          ))}
          {!data.acceptances.length && <Text size="sm" c="dimmed">Keine</Text>}
        </Paper>
      </Grid.Col>
    </Grid>
  );
}

function Suggestions({ items, reload, render }: { items: any[]; reload: () => void; render: (c: any) => React.ReactNode }) {
  if (!items.length) return null;
  return (
    <Paper mt="md" p="sm" bg="grape.0" radius="md">
      <Group mb="xs"><IconSparkles size={16} /><Text size="sm" fw={600}>KI-Vorschläge – bitte prüfen</Text></Group>
      <Stack gap="xs">
        {items.map((s) => (
          <Group key={s.id} justify="space-between" align="flex-start" wrap="nowrap">
            <div style={{ flex: 1 }}>{render(s.content)}</div>
            <Group gap={4} wrap="nowrap">
              <Tooltip label="Übernehmen"><ActionIcon color="green" variant="light" onClick={() => run(() => post(`/api/ai-suggestions/${s.id}/accept`), reload)}><IconCheck size={16} /></ActionIcon></Tooltip>
              <Tooltip label="Verwerfen"><ActionIcon color="red" variant="light" onClick={() => run(() => post(`/api/ai-suggestions/${s.id}/reject`), reload)}><IconX size={16} /></ActionIcon></Tooltip>
            </Group>
          </Group>
        ))}
      </Stack>
    </Paper>
  );
}

function AddRef({ entity, exclude, label, onAdd }: { entity: string; exclude: string[]; label: (r: any) => string; onAdd: (id: string) => void }) {
  const rows = useRef(entity);
  const [v, setV] = useState<string | null>(null);
  return (
    <Group mt="sm">
      <Select size="xs" w={420} searchable placeholder="Hinzufügen …" data={rows.filter((r) => !exclude.includes(r.id)).map((r) => ({ value: r.id, label: label(r) }))} value={v} onChange={setV} />
      <Button size="xs" disabled={!v} onClick={() => { if (v) { onAdd(v); setV(null); } }}>Hinzufügen</Button>
    </Group>
  );
}

function LinkList({ title, rows, reload, entity, riskId, refEntity, refKey, label }: any) {
  const { canWrite } = useApp();
  return (
    <Paper withBorder p="md">
      <Title order={4} mb="sm">{title}</Title>
      <Table>
        <Table.Tbody>
          {rows.map((x: any) => (
            <Table.Tr key={x.id}>
              <Table.Td>{label(x)}</Table.Td>
              <Table.Td w={40}>{canWrite && <ActionIcon variant="subtle" color="red" onClick={() => run(() => del(`/api/e/${entity}/${x.id}`), reload)}><IconTrash size={14} /></ActionIcon>}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {canWrite && <AddRef entity={refEntity} exclude={rows.map((x: any) => x[refKey])} label={(a) => `${a.ref_code ?? ''} ${a.name}`}
        onAdd={(aid) => run(() => post(`/api/e/${entity}`, { risk_id: riskId, [refKey]: aid }), reload)} />}
    </Paper>
  );
}
