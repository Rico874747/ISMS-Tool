import { useState } from 'react';
import { Alert, Badge, Button, Group, Modal, Paper, Select, Stack, Table, Text, Textarea, Title, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconArrowDown } from '@tabler/icons-react';
import { put, run, useApi } from '../api';

export const PARAM_INFO: Record<string, { label: string; text: string }> = {
  mtpd: { label: 'MTPD', text: 'Maximal tolerierbare Ausfallzeit' },
  mbco: { label: 'MBCO', text: 'Minimales Notbetriebsniveau' },
  rto: { label: 'RTO', text: 'Wiederanlaufzeit' },
  rpo: { label: 'RPO', text: 'Maximal tolerierbarer Datenverlust' },
};

/** BCM-Werte am Schutzobjekt: passende Felder aktiv, unpassende ausgegraut */
export function BcmPanel({ assetId, canWrite }: { assetId: string; canWrite: boolean }) {
  const { data, reload } = useApi<any>(`/api/assets/${assetId}/bcm`);
  const [dev, setDev] = useState<any | null>(null);
  if (!data) return null;
  const opts = (p: string) => data.levels.filter((l: any) => l.kind === (p === 'mbco' ? 'mbco' : 'time')).map((l: any) => ({ value: l.id, label: l.label }));
  const save = (p: string, body: any) => run(() => put(`/api/assets/${assetId}/bcm/${p}`, body), reload);
  const where = (p: string) => data.applicableIn.filter((g: any) => g.parameter === p).map((g: any) => `${g.name} (${g.role === 'target' ? 'Soll' : 'Ist'})`).join(', ');
  const gaps = data.values.filter((v: any) => v.gap);
  return (
    <Paper withBorder p="md">
      <Title order={5} mb={4}>Kontinuität (BCM)</Title>
      <Text size="xs" c="dimmed" mb="xs">Prozesse geben das Soll vor, Applikationen und Plattformen liefern das Ist. Das strengste Soll wird über die Abhängigkeiten vererbt.</Text>
      {gaps.length > 0 && <Alert color="red" p="xs" mb="xs" icon={<IconAlertTriangle size={16} />}>
        Lücke: {gaps.map((g: any) => `${PARAM_INFO[g.parameter].label} Ist ${g.actual.label} statt Soll ${g.target.label}`).join('; ')}</Alert>}
      <Table>
        <Table.Thead><Table.Tr><Table.Th>Wert</Table.Th><Table.Th>Soll</Table.Th><Table.Th>Ist</Table.Th></Table.Tr></Table.Thead>
        <Table.Tbody>
          {data.values.map((v: any) => {
            const info = PARAM_INFO[v.parameter];
            const off = !v.applicable;
            const name = (
              <Tooltip label={off ? `Gilt nicht für diese Gruppe. Gilt für: ${where(v.parameter) || '–'}` : info.text}>
                <div><Text size="sm" fw={600} c={off ? 'dimmed' : undefined}>{info.label}</Text><Text size="xs" c="dimmed">{info.text}</Text></div>
              </Tooltip>
            );
            const select = (label: string) => (
              <Select size="xs" aria-label={`${info.label} ${label}`} data={opts(v.parameter)} value={v.own?.id ?? null} clearable disabled={off || !canWrite}
                placeholder={off ? 'nicht anwendbar' : 'wählen'} onChange={(x) => save(v.parameter, { level_id: x, target_override_level_id: v.override?.id ?? null, override_reason: v.override_reason })} />
            );
            const inherited = v.inherited && (
              <Tooltip label={`vererbt von ${v.inherited.ref_code} ${v.inherited.name}`}>
                <Badge size="sm" variant="light" leftSection={<IconArrowDown size={10} />}>{v.inherited.level.label}</Badge>
              </Tooltip>
            );
            return (
              <Table.Tr key={v.parameter} style={off ? { opacity: 0.45 } : undefined}>
                <Table.Td w={150}>{name}</Table.Td>
                <Table.Td>
                  {v.role === 'target' ? <Stack gap={2}>{select('Soll')}{inherited && <Group gap={4}><Text size="xs" c="dimmed">strenger vererbt:</Text>{inherited}</Group>}</Stack>
                    : v.role === 'actual' ? (
                      <Group gap={4}>
                        {v.override ? <Tooltip label={`Abweichung: ${v.override_reason}`}><Badge size="sm" color="orange" variant="light">{v.override.label} (Abweichung)</Badge></Tooltip>
                          : inherited || <Text size="xs" c="dimmed">kein Soll vererbt</Text>}
                        {canWrite && (v.inherited || v.override) && <Button size="compact-xs" variant="subtle" onClick={() => setDev({ ...v })}>{v.override ? 'ändern' : 'abweichen'}</Button>}
                      </Group>
                    ) : select('Soll')}
                </Table.Td>
                <Table.Td>
                  {v.role === 'actual' ? <Group gap={4} wrap="nowrap">{select('Ist')}{v.gap && <Badge color="red" size="sm" maw="none" style={{ flexShrink: 0 }}>Lücke</Badge>}</Group> : off ? select('Ist') : <Text size="xs" c="dimmed">–</Text>}
                  {v.warnings.map((w: string) => <Text key={w} size="xs" c="orange">{w}</Text>)}
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
      <Modal opened={!!dev} onClose={() => setDev(null)} title={dev ? `${PARAM_INFO[dev.parameter].label}: Abweichung vom vererbten Soll` : ''}>
        {dev && <Stack>
          <Text size="sm">Vererbtes Soll: {dev.inherited ? `${dev.inherited.level.label} von ${dev.inherited.ref_code} ${dev.inherited.name}` : '–'}</Text>
          <Select label="Abweichendes Soll" data={opts(dev.parameter)} value={dev.override?.id ?? null} clearable
            onChange={(x) => setDev((d: any) => ({ ...d, override: x ? { id: x } : null }))} />
          <Textarea label="Begründung" required value={dev.override_reason ?? ''} onChange={(e) => { const t = e.currentTarget.value; setDev((d: any) => ({ ...d, override_reason: t })); }} />
          <Group justify="flex-end">
            <Button onClick={async () => { if (await save(dev.parameter, { level_id: dev.own?.id ?? null, target_override_level_id: dev.override?.id ?? null, override_reason: dev.override_reason })) setDev(null); }}>Speichern</Button>
          </Group>
        </Stack>}
      </Modal>
    </Paper>
  );
}
