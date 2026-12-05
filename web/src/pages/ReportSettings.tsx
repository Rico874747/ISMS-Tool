import { useEffect, useState } from 'react';
import { Badge, Button, FileButton, Grid, Group, Image, Paper, Select, Stack, Switch, Table, Text, TextInput, Textarea, Title } from '@mantine/core';
import { IconPhotoUp, IconTrash } from '@tabler/icons-react';
import { api, del, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { formatDate } from '../components/fields';
import { CONFIDENTIALITY } from '../components/PrintButton';

const TYPE: Record<string, string> = {
  risk_report: 'Risikobericht', risk_sheet: 'Risiko-Detailblatt', soa: 'SoA', interview: 'Interview-Bericht', measures: 'Massnahmenliste',
};

function LogoSlot({ slot, title, hint, meta, canWrite, onChange, version }: {
  slot: 'left' | 'right'; title: string; hint: string; meta: any; canWrite: boolean; onChange: () => void; version: number;
}) {
  const upload = (file: File | null) => {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    run(() => api(`/api/report-settings/logo/${slot}`, { method: 'POST', form }), onChange, 'Logo gespeichert');
  };
  return (
    <Paper withBorder p="md">
      <Group justify="space-between" mb="xs">
        <div><Text fw={600}>{title}</Text><Text size="xs" c="dimmed">{hint}</Text></div>
        {canWrite && (
          <Group gap="xs">
            <FileButton onChange={upload} accept="image/png,image/jpeg,image/svg+xml">
              {(props) => <Button size="xs" variant="light" leftSection={<IconPhotoUp size={14} />} {...props}>{meta ? 'Ersetzen' : 'Hochladen'}</Button>}
            </FileButton>
            {meta && <Button size="xs" variant="subtle" color="red" leftSection={<IconTrash size={14} />}
              onClick={() => run(() => del(`/api/report-settings/logo/${slot}`), onChange, 'Logo entfernt')}>Entfernen</Button>}
          </Group>
        )}
      </Group>
      <Paper bg="gray.0" h={90} p="sm" style={{ display: 'flex', alignItems: 'center', justifyContent: slot === 'left' ? 'flex-start' : 'flex-end' }}>
        {meta ? <Image src={`/api/report-settings/logo/${slot}?v=${meta.id}-${version}`} mah={60} maw={220} fit="contain" alt={title} />
          : <Text size="sm" c="dimmed">kein Logo</Text>}
      </Paper>
      {meta && <Text size="xs" c="dimmed" mt={4}>{meta.filename} · {Math.max(1, Math.round(meta.size / 1024))} KB</Text>}
    </Paper>
  );
}

/** Stammdaten › Berichte: Logos, Herausgeber, Fusszeile, Vertraulichkeit, Unterschriften; Protokoll der Ausdrucke */
export function ReportSettings() {
  const { canWrite } = useApp();
  const { data, reload } = useApi<any>('/api/report-settings');
  const runs = useApi<any[]>('/api/reports');
  const [form, setForm] = useState<any | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => { if (data) setForm({ ...data.settings }); }, [data]);
  if (!data || !form) return null;
  const set = (k: string, v: unknown) => setForm((f: any) => ({ ...f, [k]: v }));
  const changed = () => { reload(); setVersion((v) => v + 1); };

  return (
    <Stack>
      <Text size="sm" c="dimmed">Diese Angaben erscheinen auf jedem Ausdruck (PDF) dieses Mandanten: Logos in der Kopfzeile, Herausgeber auf der ersten Seite,
        Fusszeile mit Vertraulichkeit und Seitenzahl.</Text>
      <Grid>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <LogoSlot slot="left" title="Logo links" hint="z.B. Logo des Kunden" meta={data.logoLeft} canWrite={canWrite} onChange={changed} version={version} />
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <LogoSlot slot="right" title="Logo rechts" hint="z.B. Logo der Beratungsfirma" meta={data.logoRight} canWrite={canWrite} onChange={changed} version={version} />
        </Grid.Col>
      </Grid>
      <Text size="xs" c="dimmed">PNG, JPG oder SVG, höchstens 2 MB. Beide Logos sind frei wählbar; ein leeres Feld bleibt im Bericht leer.</Text>
      <Paper withBorder p="md">
        <Grid>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <Stack>
              <TextInput label="Herausgeber" description="erscheint auf Seite 1, z.B. Ihre Beratungsfirma" value={form.issuer_name ?? ''} disabled={!canWrite}
                onChange={(e) => set('issuer_name', e.currentTarget.value)} />
              <Textarea label="Angaben zum Herausgeber" description="Adresse, Kontakt" autosize minRows={2} value={form.issuer_details ?? ''} disabled={!canWrite}
                onChange={(e) => set('issuer_details', e.currentTarget.value)} />
              <TextInput label="Fusszeile" description="z.B. Firmenname, Klassifizierungshinweis" value={form.footer_text ?? ''} disabled={!canWrite}
                onChange={(e) => set('footer_text', e.currentTarget.value)} />
            </Stack>
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 6 }}>
            <Stack>
              <Select label="Vertraulichkeit (Vorgabe)" description="im Druckdialog änderbar" data={CONFIDENTIALITY} value={form.default_confidentiality} disabled={!canWrite}
                allowDeselect={false} onChange={(v) => set('default_confidentiality', v)} />
              <TextInput label="Unterschriftsfeld Risiko-Detailblatt" value={form.signature_owner_label ?? ''} disabled={!canWrite}
                onChange={(e) => set('signature_owner_label', e.currentTarget.value)} />
              <TextInput label="Unterschriftsfeld Risikoakzeptanz" value={form.signature_accept_label ?? ''} disabled={!canWrite}
                onChange={(e) => set('signature_accept_label', e.currentTarget.value)} />
              <Switch label="Hinweis «erstellt mit LUEG» in der Fusszeile" checked={!!form.show_lueg_logo} disabled={!canWrite}
                onChange={(e) => set('show_lueg_logo', e.currentTarget.checked)} />
            </Stack>
          </Grid.Col>
        </Grid>
        {canWrite && <Group justify="flex-end" mt="md"><Button onClick={() => run(() => put('/api/report-settings', form), reload, 'Gespeichert')}>Speichern</Button></Group>}
      </Paper>
      <Paper withBorder p="md">
        <Title order={5} mb="xs">Protokoll der Ausdrucke</Title>
        <Table striped verticalSpacing={4}>
          <Table.Thead><Table.Tr><Table.Th>Zeitpunkt</Table.Th><Table.Th>Bericht</Table.Th><Table.Th>Titel</Table.Th><Table.Th>Vertraulichkeit</Table.Th>
            <Table.Th>Seiten</Table.Th><Table.Th>durch</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>
            {(runs.data ?? []).map((r) => (
              <Table.Tr key={r.id}>
                <Table.Td style={{ whiteSpace: "nowrap" }}><Text size="sm">{formatDate(r.generated_at)} {new Date(r.generated_at).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}</Text></Table.Td>
                <Table.Td><Badge maw="none" variant="light" style={{ flexShrink: 0 }}>{TYPE[r.report_type] ?? r.report_type ?? 'Bericht'}</Badge></Table.Td>
                <Table.Td><Text size="sm">{r.title}</Text></Table.Td>
                <Table.Td><Text size="sm">{CONFIDENTIALITY.find((c) => c.value === r.confidentiality)?.label ?? '–'}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.page_count ?? '–'}</Text></Table.Td>
                <Table.Td><Text size="sm">{r.generated_by}</Text></Table.Td>
              </Table.Tr>
            ))}
            {!runs.data?.length && <Table.Tr><Table.Td colSpan={6}><Text size="sm" c="dimmed">Noch keine Ausdrucke</Text></Table.Td></Table.Tr>}
          </Table.Tbody>
        </Table>
      </Paper>
    </Stack>
  );
}
