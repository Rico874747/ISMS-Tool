import { Button, Group, NumberInput, Paper, SegmentedControl, Select, Stack, Table, Text, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { del, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { CrudPage } from '../components/CrudPage';
import { useRef, type FieldDef } from '../components/fields';
import { PARAM_INFO } from '../components/BcmPanel';

const LEVEL_FIELDS: FieldDef[] = [
  { key: 'kind', label: 'Art', type: 'select', required: true, options: [{ value: 'time', label: 'Zeit (MTPD, RTO, RPO), Wert in Stunden' }, { value: 'mbco', label: 'Notbetriebsniveau (MBCO), Wert in Prozent' }] },
  { key: 'label', label: 'Bezeichnung', required: true, description: 'z.B. «24 Stunden» oder «50 % (eingeschränkt)»' },
  { key: 'value', label: 'Wert (Stunden bzw. Prozent)', type: 'number', required: true, description: 'Für den Vergleich Soll/Ist' },
  { key: 'description', label: 'Beschreibung' },
];

/** Stammdaten BCM: Stufen und Zuordnung der Werte zu den Schutzobjekt-Gruppen */
export function BcmMasterData() {
  return (
    <Stack>
      <BcmApplicability />
      <BiaSettings />
      <CrudPage entity="bcm_level" fields={LEVEL_FIELDS} title="BCM-Stufen"
        description="Frei definierbare Stufen. Zeitstufen gelten für MTPD, RTO und RPO (kleiner = strenger), Prozentstufen für MBCO (grösser = strenger)." />
    </Stack>
  );
}

function BcmApplicability() {
  const { canWrite } = useApp();
  const groups = useRef('asset_group');
  const { data, reload } = useApi<any[]>('/api/e/bcm_applicability');
  const rows = data ?? [];
  const set = (groupId: string, parameter: string, role: string) => {
    const cur = rows.find((r) => r.asset_group_id === groupId && r.parameter === parameter);
    if (role === 'none') return cur && run(() => del(`/api/e/bcm_applicability/${cur.id}`), reload);
    return run(() => (cur ? put(`/api/e/bcm_applicability/${cur.id}`, { role }) : post('/api/e/bcm_applicability', { asset_group_id: groupId, parameter, role })), reload);
  };
  return (
    <Paper withBorder p="md">
      <Title order={4}>Welche BCM-Werte gelten wo?</Title>
      <Text size="sm" c="dimmed" mb="sm">Soll = Anforderung (wird nach unten vererbt), Ist = tatsächliche Fähigkeit (wird mit dem vererbten Soll verglichen). Nicht zugeordnete Werte sind am Schutzobjekt ausgegraut.</Text>
      <Table>
        <Table.Thead><Table.Tr><Table.Th>Schutzobjekt-Gruppe</Table.Th>{Object.entries(PARAM_INFO).map(([k, v]) => <Table.Th key={k}>{v.label}<Text size="xs" c="dimmed" fw={400}>{v.text}</Text></Table.Th>)}</Table.Tr></Table.Thead>
        <Table.Tbody>
          {[...groups].sort((a, b) => a.sort_order - b.sort_order).map((g) => (
            <Table.Tr key={g.id}>
              <Table.Td><Text size="sm" fw={500}>{g.name}</Text></Table.Td>
              {Object.keys(PARAM_INFO).map((p) => {
                const cur = rows.find((r) => r.asset_group_id === g.id && r.parameter === p);
                return (
                  <Table.Td key={p}>
                    <SegmentedControl size="xs" disabled={!canWrite} aria-label={`${g.name} ${PARAM_INFO[p].label}`} value={cur?.role ?? 'none'} onChange={(v) => set(g.id, p, v)}
                      data={[{ value: 'none', label: '–' }, { value: 'target', label: 'Soll' }, { value: 'actual', label: 'Ist' }]} />
                  </Table.Td>
                );
              })}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Paper>
  );
}

/** Vorgaben fuer die Business Impact Analyse */
function BiaSettings() {
  const { canWrite } = useApp();
  const { data, reload } = useApi<any>('/api/bcm-settings');
  const model = useApi<any>('/api/risk-model').data;
  const [v, setV] = useState<any>(null);
  useEffect(() => { if (data) setV({ ...data }); }, [data]);
  if (!v) return null;
  return (
    <Paper withBorder p="md">
      <Title order={4}>Business Impact Analyse</Title>
      <Text size="sm" c="dimmed" mb="sm">Vorgaben für neue BIAs. Die Schwelle bestimmt den MTPD-Vorschlag: erster Zeitpunkt, ab dem eine Auswirkung diese Stufe erreicht.</Text>
      <Group align="flex-end">
        <Select w={260} label="Schaden nicht tragbar ab Stufe" disabled={!canWrite} allowDeselect={false} value={String(v.bia_tolerance_level)}
          data={(model?.impact ?? []).map((l: any) => ({ value: String(l.value), label: `${l.value} ${l.label}` }))} onChange={(x) => setV({ ...v, bia_tolerance_level: Number(x) })} />
        <NumberInput w={220} label="Überprüfung alle (Monate)" min={1} max={60} disabled={!canWrite} value={v.review_interval_months} onChange={(x) => setV({ ...v, review_interval_months: Number(x) })} />
        {canWrite && <Button onClick={() => run(() => put('/api/bcm-settings', v), reload, 'Gespeichert')}>Speichern</Button>}
      </Group>
    </Paper>
  );
}
