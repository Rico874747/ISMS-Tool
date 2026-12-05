import { useEffect, useState } from 'react';
import { Alert, Anchor, Badge, Button, FileInput, Group, Modal, Paper, Select, Stack, Switch, Table, Text, TextInput, Title, List } from '@mantine/core';
import { IconDownload, IconUpload, IconWand } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { api, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { invalidateRefs, useRef } from '../components/fields';
import { StatusBadge } from '../components/Badges';

export function Catalogs() {
  const { canWrite, le, leQuery } = useApp();
  const nav = useNavigate();
  const fws = useApi<any[]>('/api/frameworks');
  const les = useRef('legal_entity');
  const [detail, setDetail] = useState<any | null>(null);
  const [fw, setFw] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  useEffect(() => { if (!fw && fws.data?.length) setFw(fws.data[0].id); }, [fws.data, fw]);
  const soa = useApi<any>(fw ? `/api/frameworks/${fw}/soa${leQuery}` : null);
  const rows: any[] = soa.data?.rows ?? [];
  const leName = les.find((x) => x.id === soa.data?.legalEntityId)?.name;
  const controlsTotal = rows.filter((r) => r.is_control).length;
  const mapped = rows.filter((r) => r.is_control && r.controls.length).length;
  const generate = () => window.confirm('Für jede Anforderung ohne zugeordnetes Control ein eigenes Control anlegen?') &&
    run(async () => { const r = await post(`/api/frameworks/${fw}/generate-controls`); return r; }, () => { invalidateRefs('control'); soa.reload(); }, 'Controls angelegt');
  const setSoa = (r: any, patch: any) => run(() => put('/api/soa', { framework_version_id: fw, requirement_id: r.id, legal_entity_id: le ?? soa.data?.legalEntityId, applicable: r.applicable ?? true, justification: r.justification, ...patch }), soa.reload);
  return (
    <Stack>
      <Group justify="space-between">
        <div><Title order={2}>Kataloge und Anwendbarkeitserklärung (SoA)</Title>
          <Text size="sm" c="dimmed">Normen und Regelwerke sind Daten: Sie importieren Ihre lizenzierte Ausgabe (Excel-Vorlage, Ihre Massnahmen-Importvorlage oder JSON).</Text></div>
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
              <Select w={300} data={fws.data.map((f) => ({ value: f.id, label: `${f.name} (${f.version})` }))} value={fw} onChange={setFw} allowDeselect={false} />
              <Badge variant="light">{mapped} von {controlsTotal} Anforderungen mit Controls</Badge>
              {leName && <Badge variant="outline">SoA für {leName}{soa.data?.document ? `, Version ${soa.data.document.version_no} (${soa.data.document.status === 'approved' ? 'genehmigt' : 'Entwurf'})` : ''}</Badge>}
            </Group>
            <Group>
              {canWrite && <Button variant="light" leftSection={<IconWand size={16} />} onClick={generate}>Fehlende Controls anlegen</Button>}
              <Button variant="default" leftSection={<IconDownload size={16} />} component="a" href={`/api/frameworks/${fw}/soa.xlsx${leQuery}`}>SoA als Excel</Button>
            </Group>
          </Group>
          <Table striped>
            <Table.Thead><Table.Tr><Table.Th>Code</Table.Th><Table.Th>Anforderung</Table.Th><Table.Th>Anwendbar</Table.Th><Table.Th>Begründung</Table.Th><Table.Th>Umsetzende Controls</Table.Th><Table.Th>Stand</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {rows.map((r) => r.is_control ? (
                <Table.Tr key={r.id}>
                  <Table.Td><Text size="sm" ff="monospace">{r.code}</Text></Table.Td>
                  <Table.Td><Anchor size="sm" c="dark" onClick={() => setDetail(r)}>{r.title}</Anchor>{r.is_key_control && <Badge size="xs" ml={4} variant="light">Key Control</Badge>}</Table.Td>
                  <Table.Td><Switch disabled={!canWrite} checked={r.applicable !== false} onChange={(e) => setSoa(r, { applicable: e.currentTarget.checked })} /></Table.Td>
                  <Table.Td><TextInput size="xs" variant="unstyled" disabled={!canWrite} placeholder={r.applicable === false ? 'Begründung für Ausschluss nötig' : 'Begründung'}
                    defaultValue={r.justification ?? ''} onBlur={(e) => e.currentTarget.value !== (r.justification ?? '') && setSoa(r, { justification: e.currentTarget.value })}
                    error={r.applicable === false && !r.justification} /></Table.Td>
                  <Table.Td>{r.controls.map((c: any) => <Group key={c.id} gap={4}><Anchor size="xs" onClick={() => nav(`/controls/${c.id}`)}>{c.ref_code} {c.name}</Anchor><StatusBadge status={c.status} /></Group>)}</Table.Td>
                  <Table.Td w={140} style={{ whiteSpace: "nowrap" }}><StatusBadge status={r.derived_status} /></Table.Td>
                </Table.Tr>
              ) : (
                <Table.Tr key={r.id}><Table.Td colSpan={6} bg="gray.1"><Text size="sm" fw={700}>{r.code} {r.title}</Text></Table.Td></Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      )}
      <Modal opened={!!detail} onClose={() => setDetail(null)} size="xl" title={detail ? `${detail.code} ${detail.title}` : ''}>
        {detail && <Stack gap="xs">
          {detail.text && <><Text fw={600} size="sm">Massnahme</Text><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{detail.text}</Text></>}
          {detail.purpose && <><Text fw={600} size="sm">Zweck</Text><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{detail.purpose}</Text></>}
          {detail.guidance && <><Text fw={600} size="sm">Anleitung</Text><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{detail.guidance}</Text></>}
          {detail.other_information && <><Text fw={600} size="sm">Sonstige Informationen</Text><Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{detail.other_information}</Text></>}
          {Object.keys(detail.attributes ?? {}).length > 0 && <><Text fw={600} size="sm">Attribute</Text>
            {Object.entries(detail.attributes).map(([k, v]: any) => <Text key={k} size="sm">{k}: {v.map((x: string) => <Badge key={x} size="xs" variant="light" mr={4}>#{x}</Badge>)}</Text>)}</>}
          {detail.roles?.length > 0 && <><Text fw={600} size="sm">Rollen (RACI)</Text>
            <Text size="sm">{detail.roles.map((x: any) => `${x.name ?? x.code} (${x.raci})`).join(', ')}</Text></>}
          <Text size="xs" c="dimmed">Priorität {detail.priority ?? '–'} · Muss: {detail.mandatory ? 'ja' : 'nein'} · Key Control: {detail.is_key_control ? 'ja' : 'nein'}</Text>
        </Stack>}
      </Modal>
      <ImportModal opened={importing} onClose={() => setImporting(false)} frameworks={fws.data ?? []} onDone={(id) => { fws.reload(); setFw(id); soa.reload(); }} />
    </Stack>
  );
}

function ImportModal({ opened, onClose, frameworks, onDone }: { opened: boolean; onClose: () => void; frameworks: any[]; onDone: (id: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [target, setTarget] = useState<string>('neu');
  const [name, setName] = useState('');
  const [version, setVersion] = useState('');
  const [language, setLanguage] = useState('de');
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const send = async (dry: boolean) => {
    if (!file) return;
    const form = new FormData();
    form.append('dry_run', String(dry));
    form.append('language', language);
    if (target !== 'neu') form.append('framework_version_id', target); else { form.append('name', name); form.append('version', version); }
    form.append('file', file);
    setBusy(true);
    await run(async () => {
      const res = await api('/api/catalog/import', { form });
      if (dry) {
        setPreview(res);
        if (!name && res.suggestedName) setName(res.suggestedName);
        if (!version && res.suggestedVersion) setVersion(res.suggestedVersion);
      } else { onDone(res.frameworkVersionId); onClose(); setPreview(null); setFile(null); }
    }, undefined, dry ? undefined : 'Katalog importiert');
    setBusy(false);
  };
  return (
    <Modal opened={opened} onClose={onClose} title="Katalog importieren" size="lg">
      <Stack>
        <Text size="sm" c="dimmed">Unterstützt: die Excel-Vorlage dieses Tools, Ihre Massnahmen-Importvorlage (Blätter «Kapitel» und «Einträge», Rollen-Spalten R1 bis Rn) und JSON. Das Format wird automatisch erkannt.</Text>
        <Select label="Ziel" data={[{ value: 'neu', label: 'Neuer Katalog' }, ...frameworks.map((f) => ({ value: f.id, label: `Aktualisieren: ${f.name} (${f.version})` }))]} value={target} onChange={(v) => { setTarget(v ?? 'neu'); setPreview(null); }} />
        {target === 'neu' && <Group grow><TextInput label="Name" placeholder="z.B. ISO/IEC 27002" value={name} onChange={(e) => setName(e.currentTarget.value)} /><TextInput label="Version" placeholder="z.B. 2022" value={version} onChange={(e) => setVersion(e.currentTarget.value)} /></Group>}
        <Group grow>
          <FileInput label="Datei (.xlsx oder .json)" accept=".xlsx,.json" value={file} onChange={(f) => { setFile(f); setPreview(null); }} placeholder="Datei wählen" />
          <Select label="Sprache der Texte" data={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'Englisch' }]} value={language} onChange={(v) => { setLanguage(v ?? 'de'); setPreview(null); }} allowDeselect={false} />
        </Group>
        {preview && <Alert color="indigo" title={`Probelauf: ${preview.stats.format}`}>
          <Text size="sm">{preview.stats.total} Einträge erkannt: {preview.stats.new} neu, {preview.stats.updated} aktualisiert, davon {preview.stats.controls} Anforderungen{preview.stats.roles ? `, ${preview.stats.roles} Rollen` : ''}.</Text>
          {preview.preview?.[0] && <Text size="xs" mt={4} c="dimmed">Beispiel: {preview.preview[0].code} {preview.preview[0].title}</Text>}
          {preview.warnings.length > 0 && <List size="xs" mt="xs">{preview.warnings.slice(0, 8).map((w: string) => <List.Item key={w}>{w}</List.Item>)}</List>}
        </Alert>}
        <Group justify="flex-end">
          <Button variant="default" disabled={!file} loading={busy} onClick={() => send(true)}>Probelauf</Button>
          <Button disabled={!file || !preview || preview.stats.total === 0 || (target === 'neu' && !name)} loading={busy} onClick={() => send(false)}>Importieren</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
