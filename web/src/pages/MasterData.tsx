import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ActionIcon, Button, ColorInput, Grid, Group, NumberInput, Paper, Select, Stack, Table, Tabs, Text, TextInput, Title } from '@mantine/core';
import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useApi, put, run } from '../api';
import { useApp } from '../ctx';
import { CrudPage } from '../components/CrudPage';
import { FieldInput, invalidateRefs, useRef, type FieldDef } from '../components/fields';
import { F } from '../defs';

export function MasterData() {
  const { tab } = useParams();
  const nav = useNavigate();
  return (
    <Stack>
      <Title order={2}>Stammdaten</Title>
      <Tabs value={tab ?? 'organisation'} onChange={(v) => nav(`/stammdaten/${v}`)} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="organisation">Organisation</Tabs.Tab>
          <Tabs.Tab value="rollen">Rollen</Tabs.Tab>
          <Tabs.Tab value="profil">Unternehmensprofil</Tabs.Tab>
          <Tabs.Tab value="risikomodell">Risikomodell</Tabs.Tab>
          <Tabs.Tab value="klassifizierung">Klassifizierung</Tabs.Tab>
          <Tabs.Tab value="schutzobjekte">Schutzobjekt-Klassen</Tabs.Tab>
          <Tabs.Tab value="kataloge">Gefährdungen und Szenarien</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="organisation" pt="md">
          <Stack>
            <CrudPage entity="legal_entity" fields={F.legalEntity} title="Gesellschaften" description="Gruppe mit Gesellschaften; die Bedeutung (1 bis 3) gewichtet die konsolidierte Gruppensicht." />
            <CrudPage entity="person" fields={F.person} title="Personen" description="Verantwortliche, Owner und Ansprechpartner (mit oder ohne Login)" />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="rollen" pt="md">
          <Stack>
            <CrudPage entity="org_role" fields={F.orgRole} title="Rollen im ISMS" />
            <CrudPage entity="person_role" fields={F.personRole} title="Rollenzuweisungen" description="Wer hat welche Rolle, für welche Gesellschaft" />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="profil" pt="md"><CompanyProfile /></Tabs.Panel>
        <Tabs.Panel value="risikomodell" pt="md"><RiskModel /></Tabs.Panel>
        <Tabs.Panel value="klassifizierung" pt="md">
          <Stack>
            <CrudPage entity="classification_dimension" fields={F.dimension} title="Klassifizierungsdimensionen" description="Neben Vertraulichkeit, Integrität und Verfügbarkeit beliebig erweiterbar" />
            <Scales kind="classification" title="Schutzbedarfsskala" />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="schutzobjekte" pt="md">
          <Stack>
            <GroupFields />
            <CrudPage entity="asset_class" fields={F.assetClass} title="Klassen und Kategorien" />
            <CrudPage entity="asset_relation_type" fields={F.relationType} title="Beziehungstypen" description="Richtung: vom fachlichen Objekt zum tragenden Objekt (Prozess → Information → Applikation → System → Infrastruktur). Entlang dieser Richtung wird der Schutzbedarf vererbt." />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="kataloge" pt="md">
          <Stack>
            <CrudPage entity="scenario_template" fields={F.scenario} title="Szenario-Katalog" />
            <CrudPage entity="hazard" fields={F.hazard} title="Gefährdungskatalog" />
            <CrudPage entity="impact_category" fields={F.impactCategory} title="Auswirkungskategorien" />
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

function CompanyProfile() {
  const { canWrite } = useApp();
  const { data, reload } = useApi<any[]>('/api/e/company_profile');
  const [v, setV] = useState<Record<string, any>>({});
  useEffect(() => { if (data?.[0]) setV(data[0]); }, [data]);
  if (!data?.[0]) return null;
  return (
    <Paper withBorder p="md" maw={900}>
      <Title order={4}>Unternehmensprofil</Title>
      <Text size="sm" c="dimmed" mb="sm">Kontext für die KI-Vorschläge: je genauer, desto passender die Vorschläge.</Text>
      <Stack gap="sm">
        {F.companyProfile.map((f) => <FieldInput key={f.key} f={f} value={v[f.key]} values={v} onChange={(x) => setV((s) => ({ ...s, [f.key]: x }))} />)}
        {canWrite && <Group justify="flex-end"><Button onClick={() => run(() => put(`/api/e/company_profile/${data[0].id}`, v), reload, 'Gespeichert')}>Speichern</Button></Group>}
      </Stack>
    </Paper>
  );
}

function RiskModel() {
  const { canWrite } = useApp();
  const { data, reload } = useApi<any[]>('/api/e/risk_model');
  const m = data?.find((x) => x.active) ?? data?.[0];
  const [thr, setThr] = useState<any[]>([]);
  const [appetite, setAppetite] = useState<number | null>(null);
  useEffect(() => { if (m) { setThr(m.level_thresholds); setAppetite(m.appetite_score); } }, [m]);
  if (!m) return null;
  const save = () => run(() => put(`/api/e/risk_model/${m.id}`, { level_thresholds: thr, appetite_score: appetite }), reload, 'Risikomodell gespeichert');
  return (
    <Grid>
      <Grid.Col span={{ base: 12, lg: 6 }}>
        <Paper withBorder p="md">
          <Title order={4}>{m.name} (Version {m.version})</Title>
          <Text size="sm" c="dimmed" mb="sm">Score = Wahrscheinlichkeit × Auswirkung. Die Risikostufe richtet sich nach dem Mindestscore.</Text>
          <Table>
            <Table.Thead><Table.Tr><Table.Th>ab Score</Table.Th><Table.Th>Stufe</Table.Th><Table.Th>Farbe</Table.Th><Table.Th /></Table.Tr></Table.Thead>
            <Table.Tbody>
              {thr.map((t, i) => (
                <Table.Tr key={i}>
                  <Table.Td w={100}><NumberInput size="xs" min={1} value={t.min_score} onChange={(v) => setThr(thr.map((x, j) => j === i ? { ...x, min_score: Number(v) } : x))} /></Table.Td>
                  <Table.Td><TextInput size="xs" value={t.label} onChange={(e) => { const val = e.currentTarget.value; setThr(thr.map((x, j) => j === i ? { ...x, label: val } : x)); }} /></Table.Td>
                  <Table.Td w={140}><ColorInput size="xs" value={t.color} onChange={(v) => setThr(thr.map((x, j) => j === i ? { ...x, color: v } : x))} /></Table.Td>
                  <Table.Td w={40}><ActionIcon variant="subtle" color="red" onClick={() => setThr(thr.filter((_, j) => j !== i))}><IconTrash size={14} /></ActionIcon></Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          <Button size="xs" variant="light" mt="xs" leftSection={<IconPlus size={14} />} onClick={() => setThr([...thr, { min_score: 1, label: 'neu', color: '#868e96' }])}>Stufe</Button>
          <NumberInput mt="md" label="Risikoappetit (höchster akzeptierbarer Score ohne Geschäftsleitung)" value={appetite ?? ''} onChange={(v) => setAppetite(v === '' ? null : Number(v))} />
          {canWrite && <Group justify="flex-end" mt="md"><Button onClick={save}>Speichern</Button></Group>}
        </Paper>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 6 }}>
        <Stack>
          <Scales kind="likelihood" title="Eintrittswahrscheinlichkeit" />
          <Scales kind="impact" title="Auswirkung" />
        </Stack>
      </Grid.Col>
    </Grid>
  );
}

function Scales({ kind, title }: { kind: string; title: string }) {
  const scales = useRef('scale').filter((s) => s.kind === kind);
  const fields: FieldDef[] = [
    { key: 'value', label: 'Wert', type: 'number', required: true },
    { key: 'label', label: 'Bezeichnung', required: true },
    { key: 'description', label: 'Beschreibung' },
    { key: 'color', label: 'Farbe', type: 'color' },
  ];
  return <>{scales.map((s) => <CrudPage key={s.id} entity="scale_level" query={`?scale_id=${s.id}`} fixed={{ scale_id: s.id }} fields={fields} title={s.name === title ? title : `${title}: ${s.name}`} />)}</>;
}

/** Zusatzfelder je Schutzobjekt-Gruppe pflegen */
function GroupFields() {
  const { canWrite } = useApp();
  const { data, reload } = useApi<any[]>('/api/e/asset_group');
  const [gid, setGid] = useState<string | null>(null);
  const g = data?.find((x) => x.id === gid) ?? data?.[0];
  const [fields, setFields] = useState<any[]>([]);
  useEffect(() => { if (g) setFields(g.field_schema ?? []); }, [g]);
  if (!g) return null;
  const upd = (i: number, patch: any) => setFields(fields.map((f, j) => j === i ? { ...f, ...patch } : f));
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <div><Title order={4}>Schutzobjekt-Gruppen und Zusatzfelder</Title><Text size="sm" c="dimmed">Felder pro Gruppe frei definierbar</Text></div>
        <Select data={(data ?? []).map((x) => ({ value: x.id, label: x.name }))} value={g.id} onChange={setGid} allowDeselect={false} />
      </Group>
      <Table>
        <Table.Thead><Table.Tr><Table.Th>Schlüssel</Table.Th><Table.Th>Bezeichnung</Table.Th><Table.Th>Typ</Table.Th><Table.Th>Auswahlwerte (kommagetrennt)</Table.Th><Table.Th /></Table.Tr></Table.Thead>
        <Table.Tbody>
          {fields.map((f, i) => (
            <Table.Tr key={i}>
              <Table.Td><TextInput size="xs" value={f.key} onChange={(e) => upd(i, { key: e.currentTarget.value.replace(/[^a-z0-9_]/gi, '_').toLowerCase() })} /></Table.Td>
              <Table.Td><TextInput size="xs" value={f.label} onChange={(e) => upd(i, { label: e.currentTarget.value })} /></Table.Td>
              <Table.Td w={130}><Select size="xs" data={[{ value: 'text', label: 'Text' }, { value: 'textarea', label: 'Langtext' }, { value: 'number', label: 'Zahl' }, { value: 'date', label: 'Datum' }, { value: 'bool', label: 'Ja/Nein' }, { value: 'select', label: 'Auswahl' }]} value={f.type} onChange={(v) => upd(i, { type: v })} /></Table.Td>
              <Table.Td><TextInput size="xs" disabled={f.type !== 'select'} value={(f.options ?? []).join(', ')} onChange={(e) => upd(i, { options: e.currentTarget.value.split(',').map((s: string) => s.trim()).filter(Boolean) })} /></Table.Td>
              <Table.Td w={40}><ActionIcon variant="subtle" color="red" onClick={() => setFields(fields.filter((_, j) => j !== i))}><IconTrash size={14} /></ActionIcon></Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {canWrite && <Group mt="sm" justify="space-between">
        <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setFields([...fields, { key: `feld_${fields.length + 1}`, label: 'Neues Feld', type: 'text' }])}>Feld</Button>
        <Button size="xs" onClick={() => run(() => put(`/api/e/asset_group/${g.id}`, { field_schema: fields }), () => { invalidateRefs('asset_group'); reload(); }, 'Gespeichert')}>Felder speichern</Button>
      </Group>}
    </Paper>
  );
}
