import { useEffect, useState } from 'react';
import { Alert, Anchor, Badge, Button, FileInput, Group, Modal, Paper, Select, Stack, Switch, Table, Text, TextInput, Title, List } from '@mantine/core';
import { IconDownload, IconUpload, IconWand } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { api, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { invalidateRefs } from '../components/fields';
import { StatusBadge } from '../components/Badges';

export function Catalogs() {
  const { canWrite, le, leQuery } = useApp();
  const nav = useNavigate();
  const fws = useApi<any[]>('/api/e/framework');
  const [fw, setFw] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  useEffect(() => { if (!fw && fws.data?.length) setFw(fws.data[0].id); }, [fws.data, fw]);
  const soa = useApi<any[]>(fw ? `/api/frameworks/${fw}/soa${leQuery}` : null);
  const rows = soa.data ?? [];
  const controlsTotal = rows.filter((r) => r.is_control).length;
  const mapped = rows.filter((r) => r.is_control && r.controls.length).length;
  const generate = () => window.confirm('Für jede Anforderung ohne zugeordnetes Control ein eigenes Control anlegen?') &&
    run(async () => { const r = await post(`/api/frameworks/${fw}/generate-controls`); return r; }, () => { invalidateRefs('control'); soa.reload(); }, 'Controls angelegt');
  const setSoa = (r: any, patch: any) => run(() => put('/api/soa', { requirement_id: r.id, legal_entity_id: le, applicable: r.applicable ?? true, justification: r.justification, ...patch }), soa.reload);
  return (
    <Stack>
      <Group justify="space-between">
        <div><Title order={2}>Kataloge und Anwendbarkeitserklärung (SoA)</Title>
          <Text size="sm" c="dimmed">Normen und Regelwerke sind Daten: Sie importieren Ihre lizenzierte Ausgabe per Excel-Vorlage.</Text></div>
        <Group>
          <Button variant="default" leftSection={<IconDownload size={16} />} component="a" href="/api/catalog/template.xlsx">Excel-Vorlage</Button>
          {canWrite && <Button leftSection={<IconUpload size={16} />} onClick={() => setImporting(true)}>Katalog importieren</Button>}
        </Group>
      </Group>
      {!fws.data?.length && <Alert color="indigo">Noch kein Katalog importiert. Laden Sie die Excel-Vorlage herunter, ergänzen Sie Titel und Texte aus Ihrer ISO/IEC 27001/27002-Ausgabe und importieren Sie die Datei.</Alert>}
      {!!fws.data?.length && (
        <Paper withBorder p="md">
          <Group justify="space-between" mb="sm">
            <Group>
              <Select w={340} data={fws.data.map((f) => ({ value: f.id, label: `${f.name}${f.version ? ` (${f.version})` : ''}` }))} value={fw} onChange={setFw} allowDeselect={false} />
              <Badge variant="light">{mapped} von {controlsTotal} Anforderungen mit Controls</Badge>
              {le && <Badge variant="outline">SoA für gewählte Gesellschaft</Badge>}
            </Group>
            <Group>
              {canWrite && <Button variant="light" leftSection={<IconWand size={16} />} onClick={generate}>Fehlende Controls anlegen</Button>}
              <Button variant="default" leftSection={<IconDownload size={16} />} component="a" href={`/api/frameworks/${fw}/soa.xlsx${leQuery}`}>SoA als Excel</Button>
            </Group>
          </Group>
          <Table striped>
            <Table.Thead><Table.Tr><Table.Th>Code</Table.Th><Table.Th>Anforderung</Table.Th><Table.Th>Anwendbar</Table.Th><Table.Th>Begründung</Table.Th><Table.Th>Umsetzende Controls</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {rows.map((r) => r.is_control ? (
                <Table.Tr key={r.id}>
                  <Table.Td><Text size="sm" ff="monospace">{r.code}</Text></Table.Td>
                  <Table.Td><Text size="sm">{r.title}</Text></Table.Td>
                  <Table.Td><Switch disabled={!canWrite} checked={r.applicable !== false} onChange={(e) => setSoa(r, { applicable: e.currentTarget.checked })} /></Table.Td>
                  <Table.Td><TextInput size="xs" variant="unstyled" disabled={!canWrite} placeholder={r.applicable === false ? 'Begründung für Ausschluss nötig' : 'Begründung'}
                    defaultValue={r.justification ?? ''} onBlur={(e) => e.currentTarget.value !== (r.justification ?? '') && setSoa(r, { justification: e.currentTarget.value })}
                    error={r.applicable === false && !r.justification} /></Table.Td>
                  <Table.Td>{r.controls.map((c: any) => <Group key={c.id} gap={4}><Anchor size="xs" onClick={() => nav(`/controls/${c.id}`)}>{c.ref_code} {c.name}</Anchor><StatusBadge status={c.status} /></Group>)}</Table.Td>
                </Table.Tr>
              ) : (
                <Table.Tr key={r.id}><Table.Td colSpan={5} bg="gray.1"><Text size="sm" fw={700}>{r.code} {r.title}</Text></Table.Td></Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      )}
      <ImportModal opened={importing} onClose={() => setImporting(false)} frameworks={fws.data ?? []} onDone={(id) => { fws.reload(); setFw(id); soa.reload(); }} />
    </Stack>
  );
}

function ImportModal({ opened, onClose, frameworks, onDone }: { opened: boolean; onClose: () => void; frameworks: any[]; onDone: (id: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [target, setTarget] = useState<string>('neu');
  const [name, setName] = useState('ISO/IEC 27001:2022 Anhang A');
  const [version, setVersion] = useState('2022');
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const send = async (dry: boolean) => {
    if (!file) return;
    const form = new FormData();
    form.append('dry_run', String(dry));
    if (target !== 'neu') form.append('framework_id', target); else { form.append('name', name); form.append('version', version); }
    form.append('file', file);
    setBusy(true);
    await run(async () => {
      const res = await api('/api/catalog/import', { form });
      if (dry) setPreview(res);
      else { onDone(res.frameworkId); onClose(); setPreview(null); setFile(null); }
    }, undefined, dry ? undefined : 'Katalog importiert');
    setBusy(false);
  };
  return (
    <Modal opened={opened} onClose={onClose} title="Katalog aus Excel importieren" size="lg">
      <Stack>
        <Select label="Ziel" data={[{ value: 'neu', label: 'Neuer Katalog' }, ...frameworks.map((f) => ({ value: f.id, label: `Aktualisieren: ${f.name}` }))]} value={target} onChange={(v) => { setTarget(v ?? 'neu'); setPreview(null); }} />
        {target === 'neu' && <Group grow><TextInput label="Name" value={name} onChange={(e) => setName(e.currentTarget.value)} /><TextInput label="Version" value={version} onChange={(e) => setVersion(e.currentTarget.value)} /></Group>}
        <FileInput label="Excel-Datei (.xlsx)" accept=".xlsx" value={file} onChange={(f) => { setFile(f); setPreview(null); }} placeholder="Datei wählen" />
        {preview && <Alert color="indigo" title="Probelauf">
          <Text size="sm">{preview.stats.total} Einträge erkannt: {preview.stats.new} neu, {preview.stats.updated} aktualisiert, davon {preview.stats.controls} Anforderungen.</Text>
          {preview.warnings.length > 0 && <List size="xs" mt="xs">{preview.warnings.slice(0, 8).map((w: string) => <List.Item key={w}>{w}</List.Item>)}</List>}
        </Alert>}
        <Group justify="flex-end">
          <Button variant="default" disabled={!file} loading={busy} onClick={() => send(true)}>Probelauf</Button>
          <Button disabled={!file || !preview || preview.stats.total === 0} loading={busy} onClick={() => send(false)}>Importieren</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
