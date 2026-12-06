import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Accordion, ActionIcon, Alert, Badge, Button, Checkbox, Chip, Grid, Group, Modal, MultiSelect, NumberInput, Paper, ScrollArea, Select, SimpleGrid, Stack, Table, Text, TextInput, Textarea, Title } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconFilter, IconPlayerPlay, IconPlus, IconRefresh, IconTemplate, IconTrash, IconSearch } from '@tabler/icons-react';
import { del, post, run, useApi } from '../api';
import { useApp } from '../ctx';
import { useRef } from '../components/fields';
import { label } from '../defs';

/** Checklisten-Editor: links Quellen (Katalog nach Kapiteln, eigene Controls, Massnahmen), rechts die Liste */
export function ChecklistEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const { canWrite } = useApp();
  const { data, reload } = useApi<any>(`/api/checklists/${id}`);
  const fws = useApi<any[]>('/api/frameworks');
  const [fw, setFw] = useState<string | null>(null);
  const curFw = fw ?? fws.data?.find((f) => f.controls > 0)?.id ?? null;
  const sources = useApi<any>(`/api/checklist-sources${curFw ? `?fw=${curFw}` : ''}`);
  const [rule, setRule] = useState<any | null>(null);
  const [custom, setCustom] = useState(false);
  const [asTemplate, setAsTemplate] = useState(false);
  if (!data) return null;
  const { checklist, interview, items, rules } = data;
  const inList = new Set<string>(items.map((i: any) => i.requirement_id ?? i.control_id ?? i.measure_id));

  const move = (idx: number, dir: -1 | 1) => {
    const ids = items.map((i: any) => i.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    run(() => post(`/api/checklists/${id}/reorder`, { ids }), reload);
  };
  const remove = (itemId: string) => run(() => del(`/api/e/checklist_item/${itemId}`), reload);

  return (
    <Stack>
      <Group justify="space-between">
        <div>
          <Title order={2}>{interview ? `Checkliste ${interview.ref_code}: ${interview.title}` : `Checklisten-Vorlage: ${checklist.name}`}</Title>
          <Group gap="xs"><Badge variant="light">{label('build_mode', checklist.build_mode)}</Badge><Text size="sm" c="dimmed">{items.length} Punkte</Text></Group>
        </div>
        <Group>
          {canWrite && <Button variant="default" leftSection={<IconFilter size={16} />} onClick={() => setRule({ filter: { framework_version_id: curFw, letters: ['R'] } })}>Filterregel</Button>}
          {canWrite && <Button variant="default" leftSection={<IconPlus size={16} />} onClick={() => setCustom(true)}>Eigener Prüfpunkt</Button>}
          {canWrite && <Button variant="default" leftSection={<IconTemplate size={16} />} onClick={() => setAsTemplate(true)} disabled={!items.length}>Als Vorlage speichern</Button>}
          {interview && <Button leftSection={<IconPlayerPlay size={16} />} onClick={() => nav(`/interviews/${interview.id}`)} disabled={!items.length}>Zum Interview</Button>}
          {!interview && <Button variant="subtle" onClick={() => nav('/interviews/t/vorlagen')}>Zurück</Button>}
        </Group>
      </Group>
      {rules.length > 0 && (
        <Paper withBorder p="sm">
          <Text size="sm" fw={500} mb={4}>Filterregeln</Text>
          {rules.map((r: any) => (
            <Group key={r.id} gap="xs">
              <Text size="sm">{r.name || 'Regel'}: {describeFilter(r.filter)} · {r.hit_count} Treffer</Text>
              {canWrite && <Button size="compact-xs" variant="subtle" leftSection={<IconRefresh size={12} />} onClick={() => setRule({ rule_id: r.id, name: r.name, filter: r.filter })}>Regel neu anwenden</Button>}
            </Group>
          ))}
        </Paper>
      )}
      <Grid>
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Sources sources={sources.data} fws={fws.data ?? []} fw={curFw} setFw={setFw} inList={inList} canWrite={canWrite}
            onAdd={(b) => run(() => post(`/api/checklists/${id}/items`, b), reload, 'Hinzugefügt')} />
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="xs">Checkliste</Title>
            <ScrollArea.Autosize mah="70vh">
              <Table verticalSpacing={3} striped>
                <Table.Tbody>
                  {items.map((it: any, idx: number) => (
                    <Table.Tr key={it.id}>
                      <Table.Td w={40}><Text size="xs" c="dimmed">{idx + 1}</Text></Table.Td>
                      <Table.Td w={70}><Text size="sm" ff="monospace">{it.requirement_code ?? it.control_ref ?? ''}</Text></Table.Td>
                      <Table.Td>
                        <Text size="sm">{it.title}</Text>
                        <Group gap={4}>
                          <Badge size="xs" variant="light" color={it.source_type === 'requirement' ? 'blue' : it.source_type === 'custom' ? 'grape' : 'teal'}>{label('item_source', it.source_type)}</Badge>
                          {it.added_by_rule_id && <Badge size="xs" variant="outline">Regel</Badge>}
                          {it.group_label && <Text size="xs" c="dimmed">{it.group_label}</Text>}
                        </Group>
                      </Table.Td>
                      {canWrite && <Table.Td w={100}>
                        <Group gap={0} wrap="nowrap">
                          <ActionIcon size="sm" variant="subtle" onClick={() => move(idx, -1)} disabled={idx === 0} aria-label="nach oben"><IconArrowUp size={14} /></ActionIcon>
                          <ActionIcon size="sm" variant="subtle" onClick={() => move(idx, 1)} disabled={idx === items.length - 1} aria-label="nach unten"><IconArrowDown size={14} /></ActionIcon>
                          <ActionIcon size="sm" variant="subtle" color="red" onClick={() => remove(it.id)} aria-label="entfernen"><IconTrash size={14} /></ActionIcon>
                        </Group>
                      </Table.Td>}
                    </Table.Tr>
                  ))}
                  {!items.length && <Table.Tr><Table.Td><Text c="dimmed" size="sm">Noch leer. Links Punkte auswählen oder eine Filterregel anwenden.</Text></Table.Td></Table.Tr>}
                </Table.Tbody>
              </Table>
            </ScrollArea.Autosize>
          </Paper>
        </Grid.Col>
      </Grid>
      {rule && <RuleModal checklistId={id!} initial={rule} fws={fws.data ?? []} sources={sources.data} onClose={() => setRule(null)} onApplied={reload} />}
      <CustomItem opened={custom} onClose={() => setCustom(false)} onSave={(c) => run(() => post(`/api/checklists/${id}/items`, { custom: c }), () => { setCustom(false); reload(); })} />
      <SaveAsTemplate opened={asTemplate} initialName={checklist.name} onClose={() => setAsTemplate(false)}
        onSave={(name) => run(() => post(`/api/checklists/${id}/save-as-template`, { name }), () => setAsTemplate(false), 'Als Vorlage gespeichert')} />
    </Stack>
  );
}

function Sources({ sources, fws, fw, setFw, inList, canWrite, onAdd }: {
  sources: any; fws: any[]; fw: string | null; setFw: (v: string | null) => void; inList: Set<string>; canWrite: boolean;
  onAdd: (b: { requirement_ids?: string[]; control_ids?: string[]; measure_ids?: string[] }) => void;
}) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  useEffect(() => setSel(new Set()), [fw]);
  const reqs: any[] = sources?.requirements ?? [];
  const chapters = useMemo(() => reqs.filter((r) => r.level !== 'control'), [reqs]);
  const match = (s: string) => !q || s.toLowerCase().includes(q.toLowerCase());
  const toggle = (k: string) => setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const toggleAll = (keys: string[], on: boolean) => setSel((s) => { const n = new Set(s); keys.forEach((k) => (on ? n.add(k) : n.delete(k))); return n; });
  const add = () => {
    const ids = [...sel];
    onAdd({ requirement_ids: ids.filter((k) => reqs.some((r) => r.id === k)), control_ids: ids.filter((k) => sources.controls.some((c: any) => c.id === k)),
      measure_ids: ids.filter((k) => sources.measures.some((m: any) => m.id === k)) });
    setSel(new Set());
  };
  const row = (k: string, code: string, title: string) => (
    <Checkbox key={k} size="xs" mb={4} disabled={!canWrite || inList.has(k)} checked={inList.has(k) || sel.has(k)} onChange={() => toggle(k)}
      label={<Text size="sm"><Text span ff="monospace" size="sm">{code}</Text> {title}</Text>} />
  );
  const groups = [
    ...chapters.map((c) => ({ key: c.id, label: `${c.code} ${c.title ?? ''}`, rows: reqs.filter((r) => r.level === 'control' && (r.parent_id === c.id || (!r.parent_id && r.code.split('.')[0] === c.code))).map((r) => ({ k: r.id, code: r.code, title: r.title ?? '' })) })),
    { key: 'own', label: 'Eigene Controls', rows: (sources?.controls ?? []).map((c: any) => ({ k: c.id, code: c.ref_code, title: c.name })) },
    { key: 'msn', label: 'Offene Massnahmen', rows: (sources?.measures ?? []).map((m: any) => ({ k: m.id, code: m.ref_code, title: m.title })) },
  ].map((g) => ({ ...g, rows: g.rows.filter((r: any) => match(`${r.code} ${r.title}`)) })).filter((g) => g.rows.length);
  // «Alle auswählen» umfasst nur die Katalog-Kapitel (sichtbare Treffer), nicht eigene Controls und Massnahmen
  const catalogFree: string[] = groups.filter((g) => g.key !== 'own' && g.key !== 'msn').flatMap((g) => g.rows.filter((r: any) => !inList.has(r.k)).map((r: any) => r.k));
  const catalogAll = catalogFree.length > 0 && catalogFree.every((k) => sel.has(k));
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="xs">
        <Title order={4}>Quellen</Title>
        {canWrite && <Button size="xs" disabled={!sel.size} onClick={add} leftSection={<IconPlus size={14} />}>
          {sel.size ? `${sel.size} ${sel.size === 1 ? 'Punkt' : 'Punkte'} übernehmen` : 'Punkte übernehmen'}</Button>}
      </Group>
      <Group grow mb="xs">
        <Select size="xs" placeholder="Katalog" data={fws.map((f) => ({ value: f.id, label: `${f.name} ${f.version}` }))} value={fw} onChange={setFw} />
        <TextInput size="xs" placeholder="Suchen" leftSection={<IconSearch size={14} />} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
      </Group>
      {canWrite && catalogFree.length > 0 && (
        <Checkbox mb="xs" ml={14} label={<Text size="sm" fw={500}>{q ? 'Alle Treffer im Katalog auswählen' : 'Alle auswählen'} ({catalogFree.length})</Text>}
          checked={catalogAll} indeterminate={!catalogAll && catalogFree.some((k) => sel.has(k))} onChange={() => toggleAll(catalogFree, !catalogAll)} />
      )}
      <ScrollArea.Autosize mah="65vh">
        <Accordion multiple variant="contained" chevronPosition="left">
          {groups.map((g) => {
            const free = g.rows.filter((r: any) => !inList.has(r.k)).map((r: any) => r.k);
            const all = free.length > 0 && free.every((k: string) => sel.has(k));
            const some = free.some((k: string) => sel.has(k));
            return (
              <Accordion.Item key={g.key} value={g.key}>
                <Group wrap="nowrap" gap={0}>
                  {canWrite && <Checkbox size="xs" pl="sm" aria-label={`${g.label} auswählen`} disabled={!free.length} checked={free.length ? all : true}
                    indeterminate={!all && some} onChange={() => toggleAll(free, !all)} />}
                  <Accordion.Control style={{ flex: 1 }}><Group justify="space-between" wrap="nowrap" pr="xs"><Text size="sm" fw={500}>{g.label}</Text>
                    <Text size="xs" c="dimmed">{some ? `${free.filter((k: string) => sel.has(k)).length} gewählt · ` : ''}{g.rows.filter((r: any) => inList.has(r.k)).length}/{g.rows.length}</Text></Group></Accordion.Control>
                </Group>
                <Accordion.Panel>
                  {g.rows.map((r: any) => row(r.k, r.code, r.title))}
                </Accordion.Panel>
              </Accordion.Item>
            );
          })}
        </Accordion>
      </ScrollArea.Autosize>
    </Paper>
  );
}

export function describeFilter(f: any) {
  const p: string[] = [];
  if (f?.chapters?.length) p.push(`Kapitel ${f.chapters.join(', ')}`);
  if (f?.roles?.length) p.push(`Rollen ${f.roles.join(', ')} (${(f.letters?.length ? f.letters : ['R', 'A', 'C', 'I']).join('/')})`);
  for (const a of f?.attributes ?? []) p.push(`${a.dimension} = ${a.value}`);
  if (f?.key_control) p.push('Schlüsselcontrols');
  if (f?.max_fulfillment != null) p.push(`Erfüllung unter ${f.max_fulfillment} %`);
  if (f?.include_own_controls) p.push('mit eigenen Controls');
  return p.join(' · ') || 'alle Controls des Katalogs';
}

function RuleModal({ checklistId, initial, fws, sources, onClose, onApplied }: { checklistId: string; initial: any; fws: any[]; sources: any; onClose: () => void; onApplied: () => void }) {
  const roles = useRef('org_role');
  const groups = useRef('asset_group');
  const entities = useRef('legal_entity');
  const [f, setF] = useState<any>(initial.filter ?? {});
  const [name, setName] = useState<string>(initial.name ?? '');
  const [removeObsolete, setRemoveObsolete] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const set = (k: string, v: any) => setF((s: any) => ({ ...s, [k]: v }));
  const chapterOpts = (sources?.requirements ?? []).filter((r: any) => r.level !== 'control' && !r.code.includes('.')).map((r: any) => ({ value: r.code, label: `${r.code} ${r.title ?? ''}` }));
  const attrs: any[] = sources?.attributes ?? [];
  const attrOf = (dim: string) => (f.attributes ?? []).find((a: any) => a.dimension === dim)?.value ?? null;
  const setAttr = (dim: string, v: string | null) => set('attributes', [...(f.attributes ?? []).filter((a: any) => a.dimension !== dim), ...(v ? [{ dimension: dim, value: v }] : [])]);
  useEffect(() => {
    const t = setTimeout(() => { post('/api/checklist-filter/preview', { filter: f, checklist_id: checklistId }).then(setPreview).catch(() => setPreview(null)); }, 300);
    return () => clearTimeout(t);
  }, [f, checklistId]);
  const apply = () => run(async () => { setResult(await post(`/api/checklists/${checklistId}/apply-rule`, { filter: f, name: name || null, rule_id: initial.rule_id ?? null, remove_obsolete: removeObsolete })); onApplied(); });
  return (
    <Modal opened onClose={onClose} title={initial.rule_id ? 'Regel neu anwenden' : 'Checkliste per Filterregel'} size="xl">
      <Grid>
        <Grid.Col span={6}>
          <Stack gap="xs">
            <TextInput size="xs" label="Name der Regel" placeholder="z.B. Durchführung IT-Leitung" value={name} onChange={(e) => setName(e.currentTarget.value)} />
            <Select size="xs" label="Katalog" data={fws.map((x) => ({ value: x.id, label: `${x.name} ${x.version}` }))} value={f.framework_version_id ?? null} onChange={(v) => set('framework_version_id', v)} />
            <MultiSelect size="xs" label="Kapitel" data={chapterOpts} value={f.chapters ?? []} onChange={(v) => set('chapters', v)} clearable />
            <MultiSelect size="xs" label="Rollen im ISMS" searchable data={roles.map((r) => ({ value: r.code, label: `${r.code} ${r.name}` }))} value={f.roles ?? []} onChange={(v) => set('roles', v)} />
            <div><Text size="xs" fw={500} mb={2}>mit RACI-Buchstabe</Text>
              <Chip.Group multiple value={f.letters ?? []} onChange={(v) => set('letters', v)}>
                <Group gap={4}>{['R', 'A', 'C', 'I'].map((l) => <Chip key={l} size="xs" value={l}>{l}</Chip>)}</Group>
              </Chip.Group>
              <Text size="xs" c="dimmed">R = Durchführung (D in der Vorlage). Ohne Auswahl zählen alle Buchstaben.</Text></div>
            {attrs.length > 0 && <SimpleGrid cols={2} spacing="xs">{attrs.map((a) => <Select key={a.dimension} size="xs" clearable label={a.dimension} data={a.values} value={attrOf(a.dimension)} onChange={(v) => setAttr(a.dimension, v)} />)}</SimpleGrid>}
            <Select size="xs" clearable label="nur Controls mit Anwendbarkeitsregel für Schutzobjekt-Gruppe" data={groups.map((g) => ({ value: g.id, label: g.name }))} value={f.asset_group_id ?? null} onChange={(v) => set('asset_group_id', v)} />
            <Group grow>
              <NumberInput size="xs" label="Erfüllungsgrad unter (%)" description="inkl. nicht bewertete" min={10} max={100} step={10} value={f.max_fulfillment ?? ''} onChange={(v) => set('max_fulfillment', v === '' ? null : Number(v))} />
              <Select size="xs" clearable label="für Gesellschaft" data={entities.map((e) => ({ value: e.id, label: e.name }))} value={f.legal_entity_id ?? null} onChange={(v) => set('legal_entity_id', v)} />
            </Group>
            <Checkbox size="xs" label="nur Schlüsselcontrols" checked={!!f.key_control} onChange={(e) => set('key_control', e.currentTarget.checked)} />
            <Checkbox size="xs" label="eigene Controls ohne Katalogbezug einschliessen" checked={!!f.include_own_controls} onChange={(e) => set('include_own_controls', e.currentTarget.checked)} />
          </Stack>
        </Grid.Col>
        <Grid.Col span={6}>
          <Paper withBorder p="sm" bg="var(--mantine-color-default-hover)">
            <Text size="sm" fw={500}>Vorschau: {preview ? `${preview.count} Treffer, davon ${preview.new} neu` : '…'}</Text>
            <ScrollArea h={380} mt="xs">
              {(preview?.hits ?? []).map((h: any) => <Text key={h.requirement_id ?? h.control_id} size="xs"><Text span ff="monospace" size="xs">{h.code}</Text> {h.title}</Text>)}
            </ScrollArea>
          </Paper>
        </Grid.Col>
      </Grid>
      {result && (
        <Alert mt="md" color="green" title={`${result.added} Punkte hinzugefügt${result.removed ? `, ${result.removed} entfernt` : ''}`}>
          {result.obsolete?.length > 0 && <Text size="sm">Passen nicht mehr zur Regel (noch in der Liste): {result.obsolete.join('; ')}</Text>}
        </Alert>
      )}
      <Group justify="space-between" mt="md">
        {initial.rule_id ? <Checkbox size="xs" label="nicht mehr passende Punkte dieser Regel entfernen" checked={removeObsolete} onChange={(e) => setRemoveObsolete(e.currentTarget.checked)} /> : <span />}
        <Group><Button variant="default" onClick={onClose}>Schliessen</Button><Button onClick={apply} disabled={!preview}>Anwenden</Button></Group>
      </Group>
    </Modal>
  );
}

function CustomItem({ opened, onClose, onSave }: { opened: boolean; onClose: () => void; onSave: (c: any) => void }) {
  const [v, setV] = useState<any>({});
  return (
    <Modal opened={opened} onClose={onClose} title="Eigener Prüfpunkt">
      <Stack gap="sm">
        <TextInput label="Titel" required value={v.title ?? ''} onChange={(e) => { const x = e.currentTarget.value; setV((s: any) => ({ ...s, title: x })); }} />
        <Textarea label="Frage an den Interviewpartner" autosize minRows={2} value={v.question ?? ''} onChange={(e) => { const x = e.currentTarget.value; setV((s: any) => ({ ...s, question: x })); }} />
        <Textarea label="Hinweis / Prüfkriterium" autosize minRows={2} value={v.guidance ?? ''} onChange={(e) => { const x = e.currentTarget.value; setV((s: any) => ({ ...s, guidance: x })); }} />
        <Group justify="flex-end"><Button disabled={!v.title?.trim()} onClick={() => { onSave(v); setV({}); }}>Hinzufügen</Button></Group>
      </Stack>
    </Modal>
  );
}

function SaveAsTemplate({ opened, initialName, onClose, onSave }: { opened: boolean; initialName: string; onClose: () => void; onSave: (n: string) => void }) {
  const [name, setName] = useState('');
  useEffect(() => { if (opened) setName(`Vorlage ${initialName}`); }, [opened, initialName]);
  return (
    <Modal opened={opened} onClose={onClose} title="Als Vorlage speichern">
      <Stack gap="sm">
        <TextInput label="Name der Vorlage" value={name} onChange={(e) => setName(e.currentTarget.value)} />
        <Group justify="flex-end"><Button disabled={!name.trim()} onClick={() => onSave(name)}>Speichern</Button></Group>
      </Stack>
    </Modal>
  );
}
