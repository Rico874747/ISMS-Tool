import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Anchor, Button, Grid, Group, NumberInput, Paper, Select, Stack, Table, Tabs, Text, TextInput, Title } from '@mantine/core';
import { useApi, put, run } from '../api';
import { useApp } from '../ctx';
import { CrudPage } from '../components/CrudPage';
import { FieldInput, useRef, type FieldDef } from '../components/fields';
import { F, O } from '../defs';
import { RaciMatrix } from './Matrices';

export function MasterData() {
  const { tab } = useParams();
  const nav = useNavigate();
  const { me } = useApp();
  const single = me?.tenant?.structure === 'single';
  return (
    <Stack>
      <Title order={2}>Stammdaten</Title>
      <Tabs value={tab ?? 'organisation'} onChange={(v) => nav(`/stammdaten/${v}`)} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="organisation">Organisation</Tabs.Tab>
          <Tabs.Tab value="rollen">Rollen</Tabs.Tab>
          <Tabs.Tab value="raci">RACI-Matrix</Tabs.Tab>
          <Tabs.Tab value="profil">Unternehmensprofil</Tabs.Tab>
          <Tabs.Tab value="risikomodell">Risikomodell</Tabs.Tab>
          <Tabs.Tab value="klassifizierung">Klassifizierung</Tabs.Tab>
          <Tabs.Tab value="schutzobjekte">Schutzobjekt-Klassen</Tabs.Tab>
          <Tabs.Tab value="kataloge">Gefährdungen und Szenarien</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="organisation" pt="md">
          <Stack>
            {single
              ? <CrudPage entity="legal_entity" fields={F.firm} title="Firma" canCreate={false} canDelete={false}
                  description="Einzelfirma ohne Gruppenstruktur. Branche und weitere Angaben im Reiter Unternehmensprofil. Für einen weiteren Kunden legen Sie einen neuen Mandanten an." />
              : <CrudPage entity="legal_entity" fields={F.legalEntity} title="Gesellschaften" description="Gesellschaften dieser Gruppe; die Bedeutung (1 bis 3) gewichtet die konsolidierte Gruppensicht."
                  modalNote={<Alert color="blue" p="xs">Nur für Gesellschaften dieser Gruppe. Neuer Kunde? <Anchor size="sm" onClick={() => nav('/verwaltung?neu=1')}>Neuen Mandanten anlegen</Anchor></Alert>} />}
            <CrudPage entity="person" fields={F.person} title="Personen" description="Interviewpartner und Zuständige für Massnahmen, auch ohne Login (Aufgabenträger). Benutzer mit Login erscheinen hier automatisch." />
            <CrudPage entity="app_user" fields={F.user} title="Benutzer" description="Owner und Verantwortliche mit Login. Ein Login vergeben Sie unter «Benutzer und Mandanten»." />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="rollen" pt="md">
          <Stack>
            <CrudPage entity="org_role" fields={F.orgRole} title="Rollen im ISMS" />
            <CrudPage entity="org_role_assignment" fields={F.roleAssignment} title="Rollenzuweisungen" description="Wer hat welche Rolle, für welche Gesellschaft" />
          </Stack>
        </Tabs.Panel>
        <Tabs.Panel value="raci" pt="md"><RaciMatrix /></Tabs.Panel>
        <Tabs.Panel value="profil" pt="md"><CompanyProfile /></Tabs.Panel>
        <Tabs.Panel value="risikomodell" pt="md"><RiskModel /></Tabs.Panel>
        <Tabs.Panel value="klassifizierung" pt="md">
          <Stack>
            <Dimensions />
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
            <HazardCatalogs />
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

function CompanyProfile() {
  const { canWrite, le } = useApp();
  const les = useRef('legal_entity');
  const [leId, setLeId] = useState<string | null>(le);
  const cur = leId ?? les.find((x) => x.is_group_holding)?.id ?? les[0]?.id ?? null;
  const { data, reload } = useApi<any>(cur ? `/api/company-profile/${cur}` : null);
  const [v, setV] = useState<Record<string, any>>({});
  useEffect(() => { if (data) setV(data); }, [data]);
  if (!cur) return null;
  return (
    <Paper withBorder p="md" maw={900}>
      <Group justify="space-between" align="start">
        <div>
          <Title order={4}>Unternehmensprofil</Title>
          <Text size="sm" c="dimmed" mb="sm">Kontext für die KI-Vorschläge, je Gesellschaft. Je genauer, desto passender die Vorschläge.</Text>
        </div>
        <Select data={les.map((x) => ({ value: x.id, label: x.name }))} value={cur} onChange={setLeId} allowDeselect={false} />
      </Group>
      <Stack gap="sm">
        {F.companyProfile.map((f) => <FieldInput key={f.key} f={f} value={v[f.key]} values={v} onChange={(x) => setV((s) => ({ ...s, [f.key]: x }))} />)}
        {canWrite && <Group justify="flex-end"><Button onClick={() => run(() => put(`/api/company-profile/${cur}`, v), reload, 'Gespeichert')}>Speichern</Button></Group>}
      </Stack>
    </Paper>
  );
}

const LEVEL_COLORS: Record<string, string> = { tief: '#2f9e44', mittel: '#f59f00', hoch: '#f76707', 'sehr hoch': '#e03131' };

/** Risikomodell: Matrix Wahrscheinlichkeit x Auswirkung -> Risikostufe, Risikoappetit, Akzeptanzinstanz je Stufe */
function RiskModel() {
  const { canWrite } = useApp();
  const { data, reload } = useApi<any[]>('/api/e/risk_model');
  const levels = useRef('scale_level');
  const m = data?.find((x) => x.status === 'active') ?? data?.[0];
  const [matrix, setMatrix] = useState<Record<string, string>>({});
  const [authority, setAuthority] = useState<Record<string, string>>({});
  const [appetite, setAppetite] = useState<number | null>(null);
  useEffect(() => { if (m) { setMatrix(m.matrix ?? {}); setAuthority(m.acceptance_authority ?? {}); setAppetite(m.appetite_score); } }, [m]);
  if (!m) return null;
  const L = levels.filter((x) => x.scale_id === m.likelihood_scale_id).sort((a, b) => b.value - a.value);
  const I = levels.filter((x) => x.scale_id === m.impact_scale_id).sort((a, b) => a.value - b.value);
  const labels = [...new Set([...Object.keys(LEVEL_COLORS), ...Object.values(matrix)])];
  const save = () => run(() => put(`/api/e/risk_model/${m.id}`, { matrix, acceptance_authority: authority, appetite_score: appetite }), reload, 'Risikomodell gespeichert');
  return (
    <Grid>
      <Grid.Col span={{ base: 12, lg: 7 }}>
        <Stack>
          <Paper withBorder p="md">
            <Title order={4}>{m.name} (Version {m.version})</Title>
            <Text size="sm" c="dimmed" mb="sm">Risikostufe je Kombination aus Eintrittswahrscheinlichkeit (Zeilen) und Auswirkung (Spalten).</Text>
            <Table withTableBorder withColumnBorders>
              <Table.Thead><Table.Tr><Table.Th>W \ A</Table.Th>{I.map((i) => <Table.Th key={i.id}>{i.value} {i.label}</Table.Th>)}</Table.Tr></Table.Thead>
              <Table.Tbody>
                {L.map((l) => (
                  <Table.Tr key={l.id}>
                    <Table.Th>{l.value} {l.label}</Table.Th>
                    {I.map((i) => {
                      const k = `${l.value},${i.value}`;
                      return (
                        <Table.Td key={k} p={4} style={{ background: LEVEL_COLORS[matrix[k]] ?? undefined }}>
                          <Select size="xs" data={labels} value={matrix[k] ?? null} disabled={!canWrite} onChange={(v) => setMatrix({ ...matrix, [k]: v ?? '' })} />
                        </Table.Td>
                      );
                    })}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            <Grid mt="md">
              <Grid.Col span={6}>
                <NumberInput label="Risikoappetit (höchster Score, der ohne Eskalation akzeptiert wird)" value={appetite ?? ''} onChange={(v) => setAppetite(v === '' ? null : Number(v))} />
              </Grid.Col>
              <Grid.Col span={6}>
                <Text size="sm" fw={500}>Wer darf Restrisiken akzeptieren?</Text>
                {labels.map((lb) => (
                  <Group key={lb} gap="xs" mt={4} wrap="nowrap">
                    <Text size="sm" w={80}>{lb}</Text>
                    <TextInput size="xs" style={{ flex: 1 }} value={authority[lb] ?? ''} onChange={(e) => { const val = e.currentTarget.value; setAuthority((a) => ({ ...a, [lb]: val })); }} />
                  </Group>
                ))}
              </Grid.Col>
            </Grid>
            {canWrite && <Group justify="flex-end" mt="md"><Button onClick={save}>Speichern</Button></Group>}
          </Paper>
          <CrudPage entity="impact_category" query={`?risk_model_id=${m.id}`} fixed={{ risk_model_id: m.id }} fields={F.impactCategory} title="Auswirkungskategorien" />
        </Stack>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 5 }}>
        <Stack>
          <Scales kind="likelihood" title="Eintrittswahrscheinlichkeit" />
          <Scales kind="impact" title="Auswirkung" />
        </Stack>
      </Grid.Col>
    </Grid>
  );
}

function Dimensions() {
  const schemes = useRef('classification_scheme');
  const s = schemes[0];
  if (!s) return null;
  return <CrudPage entity="classification_dimension" query={`?scheme_id=${s.id}`} fixed={{ scheme_id: s.id }} fields={F.dimension.filter((f) => f.key !== 'scheme_id')}
    title={`Klassifizierungsdimensionen (${s.name})`} description="Neben Vertraulichkeit, Integrität und Verfügbarkeit beliebig erweiterbar" />;
}

function Scales({ kind, title }: { kind: string; title: string }) {
  const scales = useRef('scale').filter((s) => s.type === kind);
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
  const groups = useRef('asset_group');
  const [gid, setGid] = useState<string | null>(null);
  const g = groups.find((x) => x.id === gid) ?? groups[0];
  if (!g) return null;
  const fields: FieldDef[] = [
    { key: 'label', label: 'Bezeichnung', required: true },
    { key: 'key', label: 'Schlüssel', required: true, description: 'technischer Name, z.B. rto_hours' },
    { key: 'data_type', label: 'Typ', type: 'select', options: O.data_type, required: true },
    { key: 'options', label: 'Auswahlwerte (kommagetrennt)', type: 'list' },
    { key: 'required', label: 'Pflichtfeld', type: 'bool' },
    { key: 'section', label: 'Abschnitt', table: false },
    { key: 'sort_order', label: 'Reihenfolge', type: 'number' },
  ];
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="sm">
        <div><Title order={4}>Schutzobjekt-Gruppen und Zusatzfelder</Title><Text size="sm" c="dimmed">Felder pro Gruppe frei definierbar; sie erscheinen beim Schutzobjekt unter «Weitere Angaben».</Text></div>
        <Select data={groups.map((x) => ({ value: x.id, label: x.name }))} value={g.id} onChange={setGid} allowDeselect={false} />
      </Group>
      <CrudPage key={g.id} compact entity="asset_field_definition" query={`?asset_group_id=${g.id}`} fixed={{ asset_group_id: g.id }} fields={fields} />
    </Paper>
  );
}

/** Gefaehrdungskataloge: BSI G 0 als Standard (schreibgeschuetzt), weitere einrichtbar */
function HazardCatalogs() {
  const { data, reload } = useApi<any[]>('/api/hazard-catalogs');
  const [cid, setCid] = useState<string | null>(null);
  const c = data?.find((x) => x.id === cid) ?? data?.[0];
  return (
    <Stack>
      <CrudPage entity="hazard_catalog" fields={F.hazardCatalog} title="Gefährdungskataloge" onChange={reload}
        description="BSI Elementare Gefährdungen (G 0) ist Standard und schreibgeschützt. Weitere Kataloge einrichten und im Interview auswählen." />
      {c && (
        <Paper withBorder p="md">
          <Group justify="space-between" mb="sm">
            <div><Title order={4}>Gefährdungen</Title>
              {c.read_only && <Text size="sm" c="dimmed">Dieser Katalog ist schreibgeschützt und bleibt in seiner Originalform. Eigene Gefährdungen erfassen Sie in einem eigenen Katalog oder frei im Interview.</Text>}</div>
            <Select data={(data ?? []).map((x) => ({ value: x.id, label: `${x.name} (${x.hazards})` }))} value={c.id} onChange={setCid} allowDeselect={false} />
          </Group>
          {c.read_only
            ? <ReadOnlyHazards catalogId={c.id} />
            : <CrudPage key={c.id} compact entity="hazard" query={`?hazard_catalog_id=${c.id}`} fixed={{ hazard_catalog_id: c.id }} fields={F.hazard.filter((f) => f.key !== 'hazard_catalog_id')} onChange={reload} />}
        </Paper>
      )}
    </Stack>
  );
}

function ReadOnlyHazards({ catalogId }: { catalogId: string }) {
  const { data } = useApi<any[]>(`/api/e/hazard?hazard_catalog_id=${catalogId}`);
  const rows = [...(data ?? [])].sort((a, b) => String(a.code).localeCompare(String(b.code), 'de', { numeric: true }));
  return (
    <Table striped verticalSpacing={3}>
      <Table.Tbody>{rows.map((h) => <Table.Tr key={h.id}><Table.Td w={90}><Text size="sm" ff="monospace">{h.code}</Text></Table.Td><Table.Td>{h.name}</Table.Td><Table.Td><Text size="xs" c="dimmed">{O.hazard_category.find((o) => o.value === h.category)?.label}</Text></Table.Td></Table.Tr>)}</Table.Tbody>
    </Table>
  );
}
