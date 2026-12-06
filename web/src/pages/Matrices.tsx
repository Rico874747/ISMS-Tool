import { useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { ActionIcon, Alert, Badge, Button, Chip, Group, Paper, Popover, ScrollArea, Select, Stack, Switch, Table, Text, Title, Tooltip } from '@mantine/core';
import { IconCheck, IconDownload, IconSparkles, IconX } from '@tabler/icons-react';
import { notifyOk, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';

const cellBase: React.CSSProperties = { width: 24, minWidth: 24, height: 24, padding: 0, textAlign: 'center', cursor: 'pointer', borderLeft: '1px solid var(--mantine-color-gray-2)' };
const sticky: React.CSSProperties = { position: 'sticky', left: 0, background: 'white', zIndex: 1 };

function useFramework() {
  const fws = useApi<any[]>('/api/frameworks');
  const [fw, setFw] = useState<string | null>(null);
  const cur = fw ?? fws.data?.find((f) => f.controls > 0)?.id ?? null;
  return { fws: fws.data ?? [], fw: cur, setFw };
}

/** Matrix Katalog-Anforderung x Gefaehrdung: Best-Practice-Vorschlag oder manuell; Vorschlaege zeilen-/spaltenweise bestaetigen */
export function HazardMatrix() {
  const { canWrite } = useApp();
  const { fws, fw, setFw } = useFramework();
  const catalogs = useApi<any[]>('/api/hazard-catalogs');
  const [catalog, setCatalog] = useState<string | null>(null);
  const [chapter, setChapter] = useState<string | null>(null);
  const cat = catalog ?? catalogs.data?.[0]?.id ?? null;
  const { data, reload } = useApi<any>(fw ? `/api/hazard-matrix?fw=${fw}${cat ? `&catalog=${cat}` : ''}${chapter ? `&chapter=${chapter}` : ''}` : null);
  const cells = new Map<string, any>((data?.cells ?? []).map((c: any) => [`${c.requirement_id}|${c.hazard_id}`, c]));
  const open = (data?.cells ?? []).filter((c: any) => !c.confirmed);
  const toggle = (r: string, h: string) => canWrite && run(() => put('/api/hazard-matrix/cell', { requirement_id: r, hazard_id: h, on: !cells.has(`${r}|${h}`) }), reload);
  const decide = (decision: 'confirm' | 'reject', scope: { requirement_ids?: string[]; hazard_ids?: string[] }) =>
    run(() => post('/api/hazard-matrix/decide', { fw, decision, ...scope }), reload, decision === 'confirm' ? 'Bestätigt' : 'Verworfen');
  const bestPractice = () => run(async () => {
    const r = await post('/api/hazard-matrix/best-practice', { fw });
    notifyOk(r.added ? `${r.added} Vorschläge geladen (${r.best_practice} Best Practice, Verknüpfung oder Referenz; ${r.keyword} aus Stichwörtern)` : 'Keine neuen Vorschläge');
  }, reload);
  const reqIds = (data?.requirements ?? []).map((r: any) => r.id);
  const DecideButtons = ({ scope, n }: { scope: { requirement_ids?: string[]; hazard_ids?: string[] }; n: number }) => (!canWrite || !n ? null : (
    <Group gap={0} wrap="nowrap" justify="center">
      <Tooltip label={`${n} Vorschläge bestätigen`}><ActionIcon size="xs" variant="subtle" color="green" onClick={() => decide('confirm', scope)} aria-label="bestätigen"><IconCheck size={12} /></ActionIcon></Tooltip>
      <Tooltip label={`${n} Vorschläge verwerfen`}><ActionIcon size="xs" variant="subtle" color="red" onClick={() => decide('reject', scope)} aria-label="verwerfen"><IconX size={12} /></ActionIcon></Tooltip>
    </Group>));
  return (
    <Stack>
      <PageTitle>Gefährdungsmatrix</PageTitle>
      <Text size="sm" c="dimmed">Welche Gefährdungen adressiert ein Control? Die Zuordnung liefert die Gefährdungs-Vorschläge in der Interview-Maske. Vorschläge gelten erst nach Bestätigung; die Kataloge selbst bleiben unverändert.</Text>
      <Paper withBorder p="sm">
        <Group justify="space-between">
          <Group>
            <Select size="xs" label="Katalog" data={fws.map((f) => ({ value: f.id, label: `${f.name} ${f.version}` }))} value={fw} onChange={setFw} />
            <Select size="xs" label="Kapitel" clearable placeholder="alle" data={(data?.chapters ?? []).map((c: any) => ({ value: c.code, label: `${c.code} ${c.title ?? ''}` }))} value={chapter} onChange={setChapter} />
            <Select size="xs" label="Gefährdungskatalog" data={(catalogs.data ?? []).map((c) => ({ value: c.id, label: c.name }))} value={cat} onChange={setCatalog} />
          </Group>
          <Group mt="lg">
            {canWrite && data?.bestPracticeAvailable && <Button size="xs" variant="light" leftSection={<IconSparkles size={14} />} onClick={bestPractice} title="ohne KI: ISO 27002, Verknüpfungen, Referenzen im Text, Stichwörter">Best-Practice-Vorschlag laden</Button>}
            {canWrite && open.length > 0 && <Button size="xs" variant="light" color="green" leftSection={<IconCheck size={14} />} onClick={() => decide('confirm', { requirement_ids: reqIds })}>Alle {open.length} Vorschläge bestätigen</Button>}
            {fw && <Button size="xs" variant="default" component="a" href={`/api/hazard-matrix.xlsx?fw=${fw}${cat ? `&catalog=${cat}` : ''}`} leftSection={<IconDownload size={14} />}>Excel</Button>}
          </Group>
        </Group>
        <Group gap="md" mt="xs">
          <Text size="xs"><Text span c="blue" fw={700}>●</Text> bestätigt</Text>
          <Text size="xs"><Text span c="gray" fw={700}>○</Text> Vorschlag (Best Practice, Verknüpfung, Referenz, KI), noch offen</Text>
          <Text size="xs"><Text span c="orange" fw={700}>◌</Text> Vorschlag aus Stichwörtern, bitte prüfen</Text>
          <Text size="xs" c="dimmed">Zelle anklicken = manuell setzen oder entfernen</Text>
        </Group>
      </Paper>
      {data && !data.requirements.length && <Alert color="gray">Keine Controls im gewählten Katalog.</Alert>}
      {data && data.requirements.length > 0 && (
        <Paper withBorder>
          <ScrollArea h="68vh">
            <Table withRowBorders style={{ borderCollapse: 'separate', borderSpacing: 0 }} stickyHeader>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th style={{ ...sticky, zIndex: 3, minWidth: 320 }}>Anforderung</Table.Th>
                  {data.hazards.map((h: any) => (
                    <Table.Th key={h.id} style={{ ...cellBase, cursor: 'default', height: 150, verticalAlign: 'bottom' }}>
                      <Tooltip label={`${h.code} ${h.name}`}><div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap', margin: '0 auto' }}>{h.code} {h.name.length > 22 ? `${h.name.slice(0, 22)}…` : h.name}</div></Tooltip>
                    </Table.Th>
                  ))}
                </Table.Tr>
                <Table.Tr>
                  <Table.Th style={{ ...sticky, zIndex: 3 }}><Text size="xs" c="dimmed">Vorschläge je Spalte</Text></Table.Th>
                  {data.hazards.map((h: any) => <Table.Th key={h.id} style={{ ...cellBase, cursor: 'default' }}><DecideButtons scope={{ hazard_ids: [h.id], requirement_ids: reqIds }} n={open.filter((c: any) => c.hazard_id === h.id).length} /></Table.Th>)}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {data.requirements.map((r: any) => (
                  <Table.Tr key={r.id}>
                    <Table.Td style={{ ...sticky, minWidth: 320 }}>
                      <Group gap={4} wrap="nowrap" justify="space-between">
                        <Text size="xs" truncate maw={280}><Text span ff="monospace" size="xs">{r.code}</Text> {r.title}</Text>
                        <DecideButtons scope={{ requirement_ids: [r.id] }} n={open.filter((c: any) => c.requirement_id === r.id).length} />
                      </Group>
                    </Table.Td>
                    {data.hazards.map((h: any) => {
                      const c = cells.get(`${r.id}|${h.id}`);
                      return (
                        <Table.Td key={h.id} style={cellBase} onClick={() => toggle(r.id, h.id)} title={`${r.code} × ${h.code}${c ? (c.confirmed ? ' (bestätigt)' : ' (Vorschlag)') : ''}${c?.basis ? `\nHerkunft: ${c.basis}` : ''}`}>
                          {c && <Text span size="sm" c={c.confirmed ? 'blue' : c.origin === 'keyword' ? 'orange' : 'gray'} fw={700}>{c.confirmed ? '●' : c.origin === 'keyword' ? '◌' : '○'}</Text>}
                        </Table.Td>
                      );
                    })}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea>
        </Paper>
      )}
    </Stack>
  );
}

/** Standard-RACI je Control: mindestens ein R, hoechstens ein A (F-I1) */
export function RaciMatrix() {
  const { canWrite } = useApp();
  const { fws, fw, setFw } = useFramework();
  const [chapter, setChapter] = useState<string | null>(null);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [allRoles, setAllRoles] = useState(false);
  const { data, reload } = useApi<any>(`/api/raci?${fw ? `fw=${fw}` : ''}${chapter ? `&chapter=${chapter}` : ''}`);
  const chapters = useApi<any>(fw ? `/api/hazard-matrix?fw=${fw}&chapter=__none` : null);
  if (!data) return null;
  const letters = new Map<string, string[]>();
  for (const c of data.cells) letters.set(`${c.control_id}|${c.org_role_id}`, [...(letters.get(`${c.control_id}|${c.org_role_id}`) ?? []), c.letter]);
  const usedRoles = new Set(data.cells.map((c: any) => c.org_role_id));
  const roles = data.roles.filter((r: any) => allRoles || usedRoles.has(r.id));
  const issues = new Map<string, any>(data.issues.map((i: any) => [i.control_id, i]));
  const rows = data.controls.filter((c: any) => !onlyIssues || issues.has(c.id));
  const setCell = (control_id: string, org_role_id: string, l: string[]) => run(() => put('/api/raci', { control_id, org_role_id, letters: l }), reload);
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="xs">
        <div>
          <Title order={4}>RACI-Matrix je Control</Title>
          <Text size="sm" c="dimmed">R Durchführung (Responsible), A Rechenschaft (höchstens eine Rolle), C Mitwirkung, I Information. Jedes Control braucht mindestens ein R.</Text>
        </div>
        <Group>
          <Select size="xs" data={fws.map((f) => ({ value: f.id, label: `${f.name} ${f.version}` }))} value={fw} onChange={(v) => { setFw(v); setChapter(null); }} />
          <Select size="xs" w={200} clearable placeholder="alle Kapitel" data={(chapters.data?.chapters ?? []).map((c: any) => ({ value: c.code, label: `${c.code} ${c.title ?? ''}` }))} value={chapter} onChange={setChapter} />
          <Switch size="xs" label="nur Probleme" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.currentTarget.checked)} />
          <Switch size="xs" label="alle Rollen" checked={allRoles} onChange={(e) => setAllRoles(e.currentTarget.checked)} />
        </Group>
      </Group>
      {data.issues.length > 0
        ? <Alert color="orange" mb="xs">{data.issues.filter((i: any) => i.noR).length} Controls ohne R, {data.issues.filter((i: any) => i.multiA).length} mit mehr als einem A</Alert>
        : <Alert color="green" mb="xs">Alle Controls haben mindestens ein R und höchstens ein A.</Alert>}
      {!data.controls.length && <Text size="sm" c="dimmed">Noch keine Controls. Übernehmen Sie Katalog-Controls unter «Kataloge und SoA».</Text>}
      <ScrollArea h="62vh">
        <Table withColumnBorders stickyHeader verticalSpacing={2}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th style={{ ...sticky, zIndex: 3, minWidth: 300 }}>Control</Table.Th>
              {roles.map((r: any) => <Table.Th key={r.id} style={{ minWidth: 44, height: 130, verticalAlign: 'bottom' }}>
                <Tooltip label={r.name}><div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', fontSize: 11, whiteSpace: 'nowrap', margin: '0 auto' }}>{r.name.length > 20 ? `${r.name.slice(0, 20)}…` : r.name}</div></Tooltip>
              </Table.Th>)}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((c: any) => {
              const iss = issues.get(c.id);
              return (
                <Table.Tr key={c.id} bg={iss ? (iss.noR ? 'red.0' : 'orange.0') : undefined}>
                  <Table.Td style={{ ...sticky, background: iss ? (iss.noR ? 'var(--mantine-color-red-0)' : 'var(--mantine-color-orange-0)') : 'white' }}>
                    <Group gap={4} wrap="nowrap">
                      <Text size="xs" truncate maw={260}><Text span ff="monospace" size="xs">{c.req_code ?? c.ref_code}</Text> {c.req_code && c.name.startsWith(c.req_code) ? c.name.slice(c.req_code.length).trim() : c.name}</Text>
                      {iss?.noR && <Badge size="xs" color="red">kein R</Badge>}{iss?.multiA && <Badge size="xs" color="orange">2× A</Badge>}
                    </Group>
                  </Table.Td>
                  {roles.map((r: any) => <RaciCell key={r.id} value={letters.get(`${c.id}|${r.id}`) ?? []} canWrite={canWrite} onChange={(l) => setCell(c.id, r.id, l)} />)}
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </ScrollArea>
    </Paper>
  );
}

function RaciCell({ value, canWrite, onChange }: { value: string[]; canWrite: boolean; onChange: (l: string[]) => void }) {
  const [opened, setOpened] = useState(false);
  const [v, setV] = useState<string[]>(value);
  const sorted = ['R', 'A', 'C', 'I'].filter((x) => value.includes(x));
  const cell = <Text size="xs" fw={value.includes('R') ? 700 : 400} c={value.includes('R') ? 'indigo' : undefined}>{sorted.join('')}</Text>;
  if (!canWrite) return <Table.Td ta="center">{cell}</Table.Td>;
  return (
    <Table.Td ta="center" p={0}>
      <Popover opened={opened} onChange={setOpened} withArrow onClose={() => { if (v.join() !== value.join()) onChange(v); }}>
        <Popover.Target><div style={{ minHeight: 22, cursor: 'pointer', paddingTop: 3 }} onClick={() => { setV(value); setOpened((o) => !o); }}>{cell}</div></Popover.Target>
        <Popover.Dropdown p="xs">
          <Chip.Group multiple value={v} onChange={setV}><Group gap={4}>{['R', 'A', 'C', 'I'].map((l) => <Chip key={l} size="xs" value={l}>{l}</Chip>)}</Group></Chip.Group>
        </Popover.Dropdown>
      </Popover>
    </Table.Td>
  );
}
