import { useEffect, useMemo, useState } from 'react';
import {
  ActionIcon, Alert, Badge, Button, ColorInput, ColorSwatch, Grid, Group, Modal, NumberInput, Paper, SegmentedControl, Stack, Switch, Table, Text, TextInput,
  Textarea, Title, Tooltip, TagsInput, Chip,
} from '@mantine/core';
import { IconCopy, IconLock, IconPencil, IconPlus, IconTrash, IconCheck } from '@tabler/icons-react';
import { del, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { EntityModal, invalidateRefs } from '../components/fields';
import { MatrixGrid } from '../components/RiskMatrix';
import { F, label } from '../defs';

const SIZES = [{ value: '4x4', label: '4 × 4' }, { value: '5x5', label: '5 × 5' }, { value: '4x6', label: '4 × 6' }];
const SWATCHES = ['#2f9e44', '#74b816', '#94d82d', '#fab005', '#f59f00', '#f76707', '#e03131', '#c92a2a', '#862e9c', '#1971c2', '#868e96', '#ffffff'];
const statusColor: Record<string, string> = { active: 'green', draft: 'gray', superseded: 'orange' };

/** Stammdaten «Risikomodell»: Versionen, Groesse, Stufen, Farbe je Feld, Akzeptanzlinie */
export function RiskModels() {
  const { canWrite } = useApp();
  const { data: models, reload } = useApi<any[]>('/api/risk-models');
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const current = models?.find((m) => m.id === sel) ?? models?.find((m) => m.status === 'active') ?? models?.[0];
  const refresh = (id?: string) => { invalidateRefs('risk_model'); if (id) setSel(id); reload(); };
  if (!models) return null;
  return (
    <Stack>
      <Paper withBorder p="md">
        <Group justify="space-between" mb="xs">
          <div>
            <Title order={4}>Risikomodelle und Versionen</Title>
            <Text size="sm" c="dimmed">Jede Risikoanalyse beruht auf einem Modell. Ein Modell mit Bewertungen ist gesperrt; Änderungen erfolgen über eine neue Version.</Text>
          </div>
          {canWrite && <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>Neues Modell</Button>}
        </Group>
        <Table highlightOnHover>
          <Table.Thead><Table.Tr><Table.Th>Modell</Table.Th><Table.Th>Version</Table.Th><Table.Th>Matrix</Table.Th><Table.Th>Status</Table.Th>
            <Table.Th>Verwendet in</Table.Th><Table.Th>Bewertungen</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {models.map((m) => (
              <Table.Tr key={m.id} onClick={() => setSel(m.id)} style={{ cursor: 'pointer' }} bg={m.id === current?.id ? 'var(--mantine-color-blue-light)' : undefined}>
                <Table.Td><Text size="sm" fw={500}>{m.name}</Text>{m.description && <Text size="xs" c="dimmed">{m.description}</Text>}</Table.Td>
                <Table.Td>{m.version}</Table.Td>
                <Table.Td>{m.rows} × {m.cols}</Table.Td>
                <Table.Td><Badge color={statusColor[m.status]} variant="light">{label('model_status', m.status)}</Badge></Table.Td>
                <Table.Td><Text size="sm">{m.views.map((v: any) => v.name).join(', ') || '–'}</Text></Table.Td>
                <Table.Td><Group gap={4}>{m.assessments}{m.locked && <Tooltip label="gesperrt, Bewertungen beruhen darauf"><IconLock size={14} /></Tooltip>}</Group></Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Paper>
      {current && <ModelEditor key={current.id + current.updated_at} id={current.id} onChanged={refresh} />}
      <NewModel opened={creating} onClose={() => setCreating(false)} onCreated={refresh} />
    </Stack>
  );
}

function NewModel({ opened, onClose, onCreated }: { opened: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [size, setSize] = useState('5x5');
  const [description, setDescription] = useState('');
  const create = () => run(async () => { const r = await post('/api/risk-models', { name, size, description }); onCreated(r.id); onClose(); setName(''); }, undefined, 'Modell angelegt');
  return (
    <Modal opened={opened} onClose={onClose} title="Neues Risikomodell">
      <Stack>
        <TextInput label="Name" required value={name} onChange={(e) => setName(e.currentTarget.value)} placeholder="z.B. Projektrisiken" />
        <div>
          <Text size="sm" fw={500} mb={4}>Matrixgrösse (Wahrscheinlichkeit × Auswirkung)</Text>
          <SegmentedControl fullWidth data={SIZES} value={size} onChange={setSize} />
        </div>
        <Textarea label="Beschreibung" value={description} onChange={(e) => setDescription(e.currentTarget.value)} />
        <Text size="xs" c="dimmed">Das Modell startet als Entwurf mit Standardbezeichnungen und Standardfarben. Danach Felder, Farben und Akzeptanzlinie anpassen und aktivieren.</Text>
        <Group justify="flex-end"><Button onClick={create} disabled={!name.trim()}>Anlegen</Button></Group>
      </Stack>
    </Modal>
  );
}

type Tool = 'level' | 'color' | 'accept';

function ModelEditor({ id, onChanged }: { id: string; onChanged: (id?: string) => void }) {
  const { canWrite } = useApp();
  const { data: m } = useApi<any>(`/api/risk-models/${id}`);
  const [d, setD] = useState<any>(null);
  const [tool, setTool] = useState<Tool>('level');
  const [brushLevel, setBrushLevel] = useState<string | null>(null);
  const [brushColor, setBrushColor] = useState('#e03131');
  useEffect(() => {
    if (m) {
      setD({ name: m.name, description: m.description ?? '', matrix: { ...m.matrix }, level_defs: m.level_defs.map((x: any) => ({ ...x })), cell_colors: { ...m.cell_colors },
        acceptable_cells: m.acceptable_cells, appetite: m.appetite, authority: { ...m.authority }, likelihood: m.likelihood.map((x: any) => ({ ...x })),
        impact: m.impact.map((x: any) => ({ ...x })), categories: m.categories.map((x: any) => ({ ...x })) });
      setBrushLevel(m.level_defs[m.level_defs.length - 1]?.label ?? null);
    }
  }, [m]);
  // Vorschau mit den aktuellen (ungespeicherten) Werten
  const preview = useMemo(() => {
    if (!d || !m) return null;
    const colors: Record<string, string> = {};
    const acceptable: string[] = [];
    for (const l of d.likelihood) for (const i of d.impact) {
      const k = `${l.value},${i.value}`;
      colors[k] = d.cell_colors[k] ?? d.level_defs.find((x: any) => x.label === d.matrix[k])?.color ?? '#dee2e6';
      const ok = Array.isArray(d.acceptable_cells) ? d.acceptable_cells.includes(k) : d.appetite != null && l.value * i.value <= d.appetite;
      if (ok) acceptable.push(k);
    }
    return { ...m, likelihood: d.likelihood, impact: d.impact, matrix: d.matrix, levels: d.level_defs, colors, acceptable };
  }, [d, m]);
  if (!m || !d || !preview) return null;
  const locked = m.locked || !canWrite;
  const set = (patch: any) => setD((x: any) => ({ ...x, ...patch }));

  const paint = (l: number, i: number) => {
    if (locked) return;
    const k = `${l},${i}`;
    if (tool === 'level' && brushLevel) {
      const cc = { ...d.cell_colors }; delete cc[k];   // Stufe setzt die Farbe der Stufe
      set({ matrix: { ...d.matrix, [k]: brushLevel }, cell_colors: cc });
    } else if (tool === 'color') {
      set({ cell_colors: { ...d.cell_colors, [k]: brushColor } });
    } else if (tool === 'accept') {
      const cur = new Set<string>(preview.acceptable);
      if (cur.has(k)) cur.delete(k); else cur.add(k);
      set({ acceptable_cells: [...cur] });
    }
  };
  const save = () => run(() => put(`/api/risk-models/${id}`, locked ? { name: d.name, description: d.description } : {
    name: d.name, description: d.description, matrix: d.matrix, level_defs: d.level_defs, cell_colors: d.cell_colors, acceptable_cells: d.acceptable_cells,
    appetite_score: d.appetite, acceptance_authority: d.authority,
    likelihood: d.likelihood.map((x: any) => ({ id: x.id, label: x.label, description: x.description })),
    impact: d.impact.map((x: any) => ({ id: x.id, label: x.label, description: x.description })),
    categories: d.categories.map((c: any) => ({ id: c.id, code: c.code, name: c.name })),
  }), () => onChanged(id), 'Risikomodell gespeichert');
  const newVersion = () => run(async () => { const r = await post(`/api/risk-models/${id}/new-version`); onChanged(r.id); }, undefined, 'Neue Version als Entwurf angelegt');
  const activate = () => run(() => post(`/api/risk-models/${id}/activate`), () => onChanged(id), 'Modell aktiviert');
  const remove = () => run(() => del(`/api/risk-models/${id}`), () => onChanged(), 'Modell gelöscht');
  const scaleTable = (key: 'likelihood' | 'impact', title: string) => (
    <Paper withBorder p="md">
      <Title order={5} mb="xs">{title}</Title>
      <Table>
        <Table.Tbody>
          {[...d[key]].sort((a: any, b: any) => a.value - b.value).map((lv: any) => (
            <Table.Tr key={lv.id}>
              <Table.Td w={30}>{lv.value}</Table.Td>
              <Table.Td><TextInput size="xs" aria-label={`${title} ${lv.value}`} value={lv.label} disabled={locked}
                onChange={(e) => { const v = e.currentTarget.value; set({ [key]: d[key].map((x: any) => (x.id === lv.id ? { ...x, label: v } : x)) }); }} /></Table.Td>
              <Table.Td><TextInput size="xs" placeholder="Beschreibung" value={lv.description ?? ''} disabled={locked}
                onChange={(e) => { const v = e.currentTarget.value; set({ [key]: d[key].map((x: any) => (x.id === lv.id ? { ...x, description: v } : x)) }); }} /></Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Paper>
  );

  return (
    <Stack>
      <Paper withBorder p="md">
        <Group justify="space-between" align="flex-start" mb="sm">
          <div>
            <Group gap="xs"><Title order={4}>{m.name}</Title><Badge variant="outline">Version {m.version}</Badge>
              <Badge color={statusColor[m.status]} variant="light">{label('model_status', m.status)}</Badge>
              <Badge variant="light" color="gray">{m.likelihood.length} × {m.impact.length}</Badge></Group>
          </div>
          {canWrite && (
            <Group gap="xs">
              <Button variant="default" leftSection={<IconCopy size={16} />} onClick={newVersion}>Neue Version</Button>
              {m.status !== 'active' && <Button variant="light" color="green" leftSection={<IconCheck size={16} />} onClick={activate}>Aktivieren</Button>}
              {!m.locked && m.status !== 'active' && <ActionIcon variant="subtle" color="red" size="lg" aria-label="Modell löschen" onClick={remove}><IconTrash size={16} /></ActionIcon>}
            </Group>
          )}
        </Group>
        {m.locked && (
          <Alert color="yellow" icon={<IconLock size={16} />} mb="sm">
            Auf diesem Modell beruhen {m.assessments} Bewertungen. Damit frühere Risikoanalysen nachvollziehbar bleiben, ist es gesperrt. Für Änderungen bitte eine neue Version anlegen und der Risikoanalyse zuweisen.
          </Alert>
        )}
        <Grid>
          <Grid.Col span={{ base: 12, md: 5 }}><TextInput label="Name" value={d.name} disabled={!canWrite} onChange={(e) => set({ name: e.currentTarget.value })} /></Grid.Col>
          <Grid.Col span={{ base: 12, md: 7 }}><TextInput label="Beschreibung" value={d.description} disabled={!canWrite} onChange={(e) => set({ description: e.currentTarget.value })} /></Grid.Col>
        </Grid>
      </Paper>

      <Grid>
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Paper withBorder p="md">
            <Group justify="space-between" mb="xs">
              <Title order={5}>Matrix</Title>
              {!locked && <SegmentedControl size="xs" value={tool} onChange={(v) => setTool(v as Tool)}
                data={[{ value: 'level', label: 'Risikostufe setzen' }, { value: 'color', label: 'Feldfarbe setzen' }, { value: 'accept', label: 'Akzeptanzlinie' }]} />}
            </Group>
            {!locked && (
              <Group gap="xs" mb="sm" mih={36}>
                {tool === 'level' && <>
                  <Text size="sm">Stufe wählen, dann Felder anklicken:</Text>
                  {d.level_defs.map((lv: any) => (
                    <Button key={lv.label} size="xs" variant={brushLevel === lv.label ? 'filled' : 'outline'} color={lv.color} onClick={() => setBrushLevel(lv.label)}
                      style={brushLevel === lv.label ? undefined : { color: '#1a1b1e' }}>{lv.label}</Button>
                  ))}
                </>}
                {tool === 'color' && <>
                  <Text size="sm">Farbe wählen, dann Felder anklicken:</Text>
                  {SWATCHES.map((c) => <ColorSwatch key={c} color={c} size={22} component="button" aria-label={`Farbe ${c}`} onClick={() => setBrushColor(c)}
                    style={{ cursor: 'pointer', outline: brushColor === c ? '2px solid #228be6' : undefined, outlineOffset: 2 }} />)}
                  <ColorInput size="xs" w={120} value={brushColor} onChange={setBrushColor} aria-label="eigene Farbe" />
                  <Button size="xs" variant="subtle" onClick={() => set({ cell_colors: {} })}>Feldfarben zurücksetzen</Button>
                </>}
                {tool === 'accept' && <>
                  <Text size="sm">Felder anklicken, die ohne Eskalation akzeptabel sind. Die Linie trennt akzeptabel von nicht akzeptabel.</Text>
                  {Array.isArray(d.acceptable_cells) && <Button size="xs" variant="subtle" onClick={() => set({ acceptable_cells: null })}>Wieder nach Risikoappetit</Button>}
                </>}
              </Group>
            )}
            <MatrixGrid model={preview} height={52}
              cellStyle={() => ({ cursor: locked ? 'default' : 'pointer' })}
              cell={(l, i) => {
                const k = `${l},${i}`;
                return (
                  <div onClick={() => paint(l, i)} style={{ height: '100%', minHeight: 40 }} role={locked ? undefined : 'button'} aria-label={`Feld ${l}/${i}`}>
                    <Text size="xs" fw={600} c="#1a1b1e">{d.matrix[k]}</Text>
                    <Text size="xs" c="#1a1b1e" opacity={0.7}>{l * i}{preview.acceptable.includes(k) ? ' ✓' : ''}</Text>
                  </div>
                );
              }} />
            <Text size="xs" c="dimmed" mt={6}>
              Zeilen: Eintrittswahrscheinlichkeit, Spalten: Auswirkung. Zahl = Score, ✓ = akzeptabel.
              {Array.isArray(d.acceptable_cells) ? ' Akzeptanzlinie frei gesetzt.' : ` Akzeptanzlinie aus Risikoappetit (Score bis ${d.appetite ?? '–'}).`}
            </Text>
            <Group mt="sm" align="flex-end">
              <NumberInput label="Risikoappetit (Score)" w={200} value={d.appetite ?? ''} disabled={locked || Array.isArray(d.acceptable_cells)}
                onChange={(v) => set({ appetite: v === '' ? null : Number(v) })} />
            </Group>
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Paper withBorder p="md">
            <Title order={5} mb="xs">Risikostufen</Title>
            <Text size="xs" c="dimmed" mb="xs">Von tief nach hoch. Die Farbe gilt für alle Felder der Stufe, sofern das Feld keine eigene Farbe hat.</Text>
            <Stack gap={6}>
              {d.level_defs.map((lv: any, idx: number) => (
                <Group key={idx} gap={6} wrap="nowrap">
                  <TextInput size="xs" style={{ flex: 1 }} aria-label={`Stufe ${idx + 1}`} value={lv.label} disabled={locked}
                    onChange={(e) => {
                      const v = e.currentTarget.value; const old = lv.label;
                      const matrix = Object.fromEntries(Object.entries(d.matrix).map(([k, x]) => [k, x === old ? v : x]));
                      const authority = { ...d.authority }; if (old in authority) { authority[v] = authority[old]; delete authority[old]; }
                      set({ level_defs: d.level_defs.map((x: any, j: number) => (j === idx ? { ...x, label: v } : x)), matrix, authority });
                    }} />
                  <ColorInput size="xs" w={110} aria-label={`Farbe Stufe ${idx + 1}`} value={lv.color} disabled={locked} swatches={SWATCHES}
                    onChange={(v) => set({ level_defs: d.level_defs.map((x: any, j: number) => (j === idx ? { ...x, color: v } : x)) })} />
                  {!locked && d.level_defs.length > 2 && !Object.values(d.matrix).includes(lv.label) && (
                    <ActionIcon variant="subtle" color="red" aria-label="Stufe entfernen" onClick={() => set({ level_defs: d.level_defs.filter((_: any, j: number) => j !== idx) })}><IconTrash size={14} /></ActionIcon>
                  )}
                </Group>
              ))}
              {!locked && <Button size="xs" variant="subtle" leftSection={<IconPlus size={14} />}
                onClick={() => set({ level_defs: [...d.level_defs, { label: `Stufe ${d.level_defs.length + 1}`, color: '#862e9c' }] })}>Stufe hinzufügen</Button>}
            </Stack>
            <Title order={5} mt="md" mb="xs">Wer darf Restrisiken akzeptieren?</Title>
            {d.level_defs.map((lv: any) => (
              <Group key={lv.label} gap="xs" mt={4} wrap="nowrap">
                <Text size="sm" w={90}>{lv.label}</Text>
                <TextInput size="xs" style={{ flex: 1 }} value={d.authority[lv.label] ?? ''} disabled={locked}
                  onChange={(e) => { const v = e.currentTarget.value; set({ authority: { ...d.authority, [lv.label]: v } }); }} />
              </Group>
            ))}
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>{scaleTable('likelihood', 'Eintrittswahrscheinlichkeit')}</Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>{scaleTable('impact', 'Auswirkung')}</Grid.Col>
        <Grid.Col span={12}>
          <Paper withBorder p="md">
            <Title order={5} mb="xs">Auswirkungskategorien</Title>
            <Group gap="xs">
              {d.categories.map((c: any, idx: number) => (
                <Group key={c.id ?? idx} gap={2} wrap="nowrap">
                  <TextInput size="xs" w={190} value={c.name} disabled={locked} aria-label={`Kategorie ${idx + 1}`}
                    onChange={(e) => { const v = e.currentTarget.value; set({ categories: d.categories.map((x: any, j: number) => (j === idx ? { ...x, name: v } : x)) }); }} />
                  {!locked && <ActionIcon variant="subtle" color="red" aria-label="Kategorie entfernen" onClick={() => set({ categories: d.categories.filter((_: any, j: number) => j !== idx) })}><IconTrash size={14} /></ActionIcon>}
                </Group>
              ))}
              {!locked && <Button size="xs" variant="subtle" leftSection={<IconPlus size={14} />} onClick={() => set({ categories: [...d.categories, { code: '', name: '' }] })}>Kategorie</Button>}
            </Group>
          </Paper>
        </Grid.Col>
      </Grid>
      {canWrite && <Group justify="flex-end"><Button onClick={save}>{locked ? 'Name und Beschreibung speichern' : 'Modell speichern'}</Button></Group>}
    </Stack>
  );
}

/** Stammdaten «Risikoanalysen»: unternehmensweit oder fachspezifisch, genau eine ist die Standard-Risikoanalyse */
export function RiskViews() {
  const { canWrite } = useApp();
  const { data, reload } = useApi<any[]>('/api/risk-views');
  const [edit, setEdit] = useState<any | null>(null);
  const refresh = () => { invalidateRefs('risk_view'); reload(); };
  const setDefault = (id: string) => run(() => post(`/api/risk-views/${id}/default`), refresh, 'Standard-Risikoanalyse gesetzt');
  const remove = (id: string) => run(() => del(`/api/e/risk_view/${id}`), refresh, 'Risikoanalyse gelöscht');
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="xs">
        <div>
          <Title order={4}>Risikoanalysen</Title>
          <Text size="sm" c="dimmed">Eine unternehmensweite Analyse für die Berichterstattung an die Geschäftsleitung und beliebig viele fachspezifische (Produkt, Projekt, Applikation, Prozess).
            Die Standard-Risikoanalyse erscheint auf der Übersicht.</Text>
        </div>
        {canWrite && <Button leftSection={<IconPlus size={16} />} onClick={() => setEdit({ kind: 'project' })}>Neue Risikoanalyse</Button>}
      </Group>
      <Table>
        <Table.Thead><Table.Tr><Table.Th>Risikoanalyse</Table.Th><Table.Th>Art</Table.Th><Table.Th>Modell</Table.Th><Table.Th>Bewertungsperioden (zugrunde liegendes Modell)</Table.Th>
          <Table.Th>Risiken</Table.Th><Table.Th>Standard-Risikoanalyse</Table.Th><Table.Th /></Table.Tr></Table.Thead>
        <Table.Tbody>
          {(data ?? []).map((v) => (
            <Table.Tr key={v.id}>
              <Table.Td><Text size="sm" fw={500}>{v.name}</Text>
                <Text size="xs" c="dimmed">{[v.legal_entity_name ?? 'ganze Gruppe', v.asset_name, v.owner_name].filter(Boolean).join(' · ')}</Text></Table.Td>
              <Table.Td>{label('risk_view_kind', v.kind)}</Table.Td>
              <Table.Td><Text size="sm">{v.model_name}</Text><Text size="xs" c="dimmed">Version {v.model_version}</Text></Table.Td>
              <Table.Td>
                <Group gap={4}>
                  {v.periods.map((p: any) => (
                    <Tooltip key={p.id} label={`${p.legal_entity_name ?? ''}, ${p.frozen ? 'genehmigt und eingefroren' : 'in Arbeit'}`}>
                      <Badge variant="light" color={p.risk_model_id === v.risk_model_id ? 'blue' : 'orange'}>{p.name} · {p.model_name} v{p.model_version}</Badge>
                    </Tooltip>
                  ))}
                  {!v.periods.length && <Text size="xs" c="dimmed">noch keine</Text>}
                </Group>
              </Table.Td>
              <Table.Td>{v.risks}</Table.Td>
              <Table.Td><Switch aria-label={`Standard ${v.name}`} checked={v.is_default} color="teal" disabled={!canWrite} onChange={() => !v.is_default && setDefault(v.id)} /></Table.Td>
              <Table.Td>
                {canWrite && <Group gap={2} wrap="nowrap">
                  <ActionIcon variant="subtle" aria-label="Bearbeiten" onClick={() => setEdit(v)}><IconPencil size={16} /></ActionIcon>
                  {!v.is_default && !v.risks && <ActionIcon variant="subtle" color="red" aria-label="Löschen" onClick={() => remove(v.id)}><IconTrash size={16} /></ActionIcon>}
                </Group>}
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Text size="xs" c="dimmed" mt="xs">Orange markierte Perioden beruhen auf einem anderen Modell als dem aktuell zugewiesenen. Ein neues Modell gilt ab der nächsten Bewertungsperiode (oder sofort, wenn in der laufenden noch nichts bewertet ist).</Text>
      <EntityModal entity="risk_view" fields={F.riskView} opened={!!edit} onClose={() => setEdit(null)} initial={edit ?? undefined}
        title={edit?.id ? 'Risikoanalyse bearbeiten' : 'Neue Risikoanalyse'} onSaved={refresh} />
    </Paper>
  );
}

/** Stammdaten «Control-Attribute»: eigene Dimensionen, plattformweit fuer alle Mandanten gleich */
export function AttributeDimensions() {
  const { me } = useApp();
  const admin = me?.role === 'admin';
  const { data, reload } = useApi<any[]>('/api/attribute-dimensions');
  const [edit, setEdit] = useState<any | null>(null);
  const save = () => run(() => (edit.id ? put(`/api/attribute-dimensions/${edit.id}`, edit) : post('/api/attribute-dimensions', edit)), () => { setEdit(null); reload(); }, 'Attribut gespeichert');
  const remove = (id: string) => window.confirm('Attribut für alle Mandanten entfernen? Erfasste Werte werden ausgeblendet.')
    && run(() => del(`/api/attribute-dimensions/${id}`), reload, 'Attribut entfernt');
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="xs">
        <div>
          <Title order={4}>Eigene Attribute für Controls und Massnahmen</Title>
          <Text size="sm" c="dimmed">Zusätzliche Dimensionen zum Beschreiben und Filtern von Controls, z.B. Aufwand, Kosten oder Prüfintervall. Sie gelten für alle Mandanten gleich.
            Die Attribute aus dem Katalog (z.B. ISO 27002) bleiben schreibgeschützt.</Text>
        </div>
        {admin && <Button leftSection={<IconPlus size={16} />} onClick={() => setEdit({ name: '', options: [], multi: false, applies_to: ['control'], sort_order: (data?.length ?? 0) + 1 })}>Neues Attribut</Button>}
      </Group>
      <Table>
        <Table.Thead><Table.Tr><Table.Th>Attribut</Table.Th><Table.Th>Werte</Table.Th><Table.Th>Gilt für</Table.Th><Table.Th>Mehrfachauswahl</Table.Th><Table.Th /></Table.Tr></Table.Thead>
        <Table.Tbody>
          {(data ?? []).map((d) => (
            <Table.Tr key={d.id}>
              <Table.Td><Text size="sm" fw={500}>{d.name}</Text>{d.description && <Text size="xs" c="dimmed">{d.description}</Text>}</Table.Td>
              <Table.Td><Group gap={4}>{d.options.length ? d.options.map((o: string) => <Badge key={o} variant="light" size="sm">{o}</Badge>) : <Text size="xs" c="dimmed">freier Text</Text>}</Group></Table.Td>
              <Table.Td><Text size="sm">{(d.applies_to ?? []).map((x: string) => (x === 'control' ? 'Controls' : 'Massnahmen')).join(', ')}</Text></Table.Td>
              <Table.Td>{d.multi ? 'ja' : 'nein'}</Table.Td>
              <Table.Td>{admin && <Group gap={2} wrap="nowrap">
                <ActionIcon variant="subtle" aria-label={`${d.name} bearbeiten`} onClick={() => setEdit({ ...d })}><IconPencil size={16} /></ActionIcon>
                <ActionIcon variant="subtle" color="red" aria-label={`${d.name} entfernen`} onClick={() => remove(d.id)}><IconTrash size={16} /></ActionIcon>
              </Group>}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {!admin && <Text size="xs" c="dimmed" mt="xs">Ändern können nur Administratoren.</Text>}
      <Modal opened={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Attribut bearbeiten' : 'Neues Attribut'}>
        {edit && <Stack>
          <TextInput label="Name" required value={edit.name} onChange={(e) => { const v = e.currentTarget.value; setEdit((x: any) => ({ ...x, name: v })); }} />
          <TextInput label="Beschreibung" value={edit.description ?? ''} onChange={(e) => { const v = e.currentTarget.value; setEdit((x: any) => ({ ...x, description: v })); }} />
          <TagsInput label="Erlaubte Werte" description="Enter nach jedem Wert. Leer lassen für freien Text." value={edit.options} onChange={(v) => setEdit((x: any) => ({ ...x, options: v }))} />
          <Chip.Group multiple value={edit.applies_to ?? ['control']} onChange={(v) => setEdit((x: any) => ({ ...x, applies_to: v.length ? v : ['control'] }))}>
            <Group gap="xs"><Text size="sm" fw={500}>Gilt für</Text><Chip value="control" size="xs">Controls</Chip><Chip value="measure" size="xs">Massnahmen</Chip></Group>
          </Chip.Group>
          <Switch label="Mehrere Werte erlaubt" checked={edit.multi} onChange={(e) => { const v = e.currentTarget.checked; setEdit((x: any) => ({ ...x, multi: v })); }} />
          <Alert color="blue" p="xs">Gilt für alle Mandanten.</Alert>
          <Group justify="flex-end"><Button onClick={save} disabled={!edit.name.trim()}>Speichern</Button></Group>
        </Stack>}
      </Modal>
    </Paper>
  );
}
