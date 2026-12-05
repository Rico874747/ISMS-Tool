// Katalogimport: OSCAL (JSON, XML, LUEG-OSCAL-Tabelle) wird direkt eingelesen.
// Andere Excel-Dateien werden mit einem Importprofil (Spaltenzuordnung) nach OSCAL umgewandelt,
// die OSCAL-Datei kann vor dem Import heruntergeladen und geprüft werden.
import { useMemo, useState } from 'react';
import { Alert, Badge, Button, Checkbox, FileInput, Group, List, Menu, Modal, MultiSelect, NumberInput, Paper, ScrollArea, Select, SimpleGrid, Stack, Stepper, Switch, Table, Text, TextInput, Tooltip } from '@mantine/core';
import { IconDownload, IconInfoCircle } from '@tabler/icons-react';
import { api, notifyError, run, useApi } from '../api';

type Src = { column: number; mode: 'whole' | 'first_line' | 'without_first_line' | 'section'; section?: string } | null;

const MODES = [
  { value: 'whole', label: 'ganze Zelle' },
  { value: 'first_line', label: 'nur erste Zeile' },
  { value: 'without_first_line', label: 'ohne erste Zeile' },
  { value: 'section', label: 'Abschnitt der Zelle' },
];
const SECTIONS = [
  { value: 'title', label: 'Titel' }, { value: 'text', label: 'Massnahme' }, { value: 'purpose', label: 'Zweck' },
  { value: 'guidance', label: 'Anleitung' }, { value: 'other', label: 'Weitere Informationen' },
];
const LEVEL: Record<string, string> = { chapter: 'Kapitel', section: 'Abschnitt', control: 'Anforderung' };
export const OSCAL_FORMATS = [
  { value: 'json', label: 'OSCAL JSON' }, { value: 'xml', label: 'OSCAL XML' },
  { value: 'xlsx', label: 'OSCAL-Tabelle (Excel)' }, { value: 'csv', label: 'OSCAL-Tabelle (CSV)' },
];

/** Datei vom Server holen und speichern */
export async function download(url: string, body?: unknown) {
  try {
    const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' } : { credentials: 'same-origin' });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Fehler ${res.status}`);
    const name = decodeURIComponent((res.headers.get('Content-Disposition') ?? '').match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? 'katalog');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob()); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) { notifyError(e); }
}

export function CatalogImportWizard({ opened, onClose, frameworks, onDone }: { opened: boolean; onClose: () => void; frameworks: any[]; onDone: (id: string) => void }) {
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [target, setTarget] = useState<string>('neu');
  const [name, setName] = useState('');
  const [version, setVersion] = useState('');
  const [publisher, setPublisher] = useState('');
  const [language, setLanguage] = useState('de');
  const [info, setInfo] = useState<any>(null);        // Antwort von /inspect
  const [mapping, setMapping] = useState<any>(null);
  const [preview, setPreview] = useState<any>(null);
  const [linkTo, setLinkTo] = useState<string | null>(null);
  const [saveProfile, setSaveProfile] = useState(true);
  const [profileName, setProfileName] = useState('');
  const [busy, setBusy] = useState(false);

  const oscal = info?.kind === 'oscal';
  const reset = () => { setStep(0); setInfo(null); setMapping(null); setPreview(null); setLinkTo(null); };
  const close = () => { reset(); setFile(null); onClose(); };
  const targetFields = () => (target !== 'neu' ? { framework_version_id: target } : { name, version, publisher });
  const body = (extra: object = {}) => ({ token: info.token, mapping: oscal ? undefined : mapping, language, ...targetFields(), name: name || undefined, version: version || undefined, ...extra });

  const loadPreview = async (inf = info, map = mapping) => {
    const res = await api('/api/catalog/preview', { body: { token: inf.token, mapping: inf.kind === 'oscal' ? undefined : map, language, framework_version_id: target !== 'neu' ? target : null, name, version } });
    setPreview(res); setLinkTo(res.suggestedLink ?? null); setStep(2);
    return res;
  };

  // Schritt 1: Datei pruefen; OSCAL geht direkt zur Vorschau, Excel zur Zuordnung
  const inspect = async () => {
    if (!file) return;
    setBusy(true);
    await run(async () => {
      const form = new FormData(); form.append('language', language); form.append('file', file);
      const res = await api('/api/catalog/inspect', { form });
      setInfo(res); setPreview(null);
      if (res.kind === 'oscal') {
        if (target === 'neu' && !name && res.meta?.title) setName(res.meta.title);
        if (target === 'neu' && !version && res.meta?.version) setVersion(res.meta.version);
        await loadPreview(res, null);
      } else {
        setMapping(res.mapping);
        setProfileName(res.profile?.name ?? (name ? `${name}${version ? ` ${version}` : ''}` : file.name.replace(/\.xlsx$/i, '')));
        setStep(1);
      }
    });
    setBusy(false);
  };

  const doPreview = async () => { setBusy(true); await run(() => loadPreview()); setBusy(false); };

  const doImport = async () => {
    setBusy(true);
    await run(async () => {
      const res = await api('/api/catalog/import', { body: body({ link_to: linkTo, save_profile: !oscal && saveProfile && profileName.trim() ? { name: profileName.trim() } : null }) });
      onDone(res.frameworkVersionId); close();
    }, undefined, 'Katalog importiert');
    setBusy(false);
  };

  return (
    <Modal opened={opened} onClose={close} title="Katalog importieren" size={step === 0 ? 'lg' : '90%'}>
      <Stepper active={step} onStepClick={(s) => s < step && !(oscal && s === 1) && setStep(s)} size="sm" mb="md">
        <Stepper.Step label="Datei und Ziel" />
        <Stepper.Step label="Zuordnung" description={oscal ? 'entfällt bei OSCAL' : 'nur bei Excel'} />
        <Stepper.Step label="Vorschau und Import" description={oscal ? undefined : 'über OSCAL'} />
      </Stepper>

      {step === 0 && <Stack>
        <Text size="sm" c="dimmed">Standardformat ist <b>OSCAL</b>: OSCAL-Kataloge (.json, .xml) und die LUEG-OSCAL-Tabelle (.xlsx, .csv, Vorlage über den Knopf «OSCAL-Vorlage») werden direkt eingelesen.
          Andere Excel-Dateien (z.B. Ihre Kundenvorlage mit den Blättern «Kapitel», «Unterkapitel» und «Einträge») werden im nächsten Schritt Spalte für Spalte zugeordnet und in OSCAL umgewandelt. Die Zuordnung lässt sich als Importprofil speichern und wird beim nächsten Import derselben Vorlage automatisch erkannt.</Text>
        <Select label="Ziel" data={[{ value: 'neu', label: 'Neuer Katalog' }, ...frameworks.map((f) => ({ value: f.id, label: `Aktualisieren: ${f.name} (${f.version})` }))]} value={target} onChange={(v) => setTarget(v ?? 'neu')} allowDeselect={false} />
        {target === 'neu' && <Group grow>
          <TextInput label="Name" placeholder="z.B. ISO/IEC 27001 (bei OSCAL aus der Datei)" value={name} onChange={(e) => setName(e.currentTarget.value)} />
          <TextInput label="Version" placeholder="z.B. 2022" value={version} onChange={(e) => setVersion(e.currentTarget.value)} />
          <TextInput label="Herausgeber" placeholder="z.B. ISO" value={publisher} onChange={(e) => setPublisher(e.currentTarget.value)} />
        </Group>}
        <Group grow>
          <FileInput label="Datei (.json, .xml, .xlsx oder .csv)" accept=".json,.xml,.xlsx,.csv" value={file} onChange={(f) => { setFile(f); reset(); }} placeholder="Datei wählen" />
          <Select label="Sprache der Texte" data={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'Englisch' }]} value={language} onChange={(v) => setLanguage(v ?? 'de')} allowDeselect={false} />
        </Group>
        <Group justify="flex-end"><Button disabled={!file} loading={busy} onClick={inspect}>Weiter</Button></Group>
      </Stack>}

      {step === 1 && !oscal && info && mapping && <MappingStep info={info} mapping={mapping} setMapping={setMapping} busy={busy} onBack={() => setStep(0)} onNext={doPreview} />}

      {step === 2 && preview && <Stack>
        <Alert color="indigo" title={oscal ? `Vorschau: ${preview.format}` : 'Vorschau: in OSCAL umgewandelt'}>
          {!oscal && <Text size="sm" mb={4}>Aus Ihrer Excel-Datei wurde mit der Zuordnung ein OSCAL-Katalog erzeugt. Diesen können Sie herunterladen und prüfen. Importiert wird genau dieser Katalog.</Text>}
          <Text size="sm">{preview.meta?.title ? `«${preview.meta.title}»${preview.meta.version ? ` (${preview.meta.version})` : ''}: ` : ''}{preview.stats.total} Einträge, {preview.stats.chapters} Kapitel, {preview.stats.sections} Abschnitte, {preview.stats.controls} Anforderungen ({preview.stats.withText} mit Text){preview.stats.roles ? `, ${preview.stats.roles} Rollen` : ''}{preview.links ? `, ${preview.links} Verknüpfungen` : ''}. {preview.stats.new} neu, {preview.stats.updated} aktualisiert.</Text>
          {preview.warnings?.length > 0 && <List size="xs" mt="xs">{preview.warnings.slice(0, 8).map((w: string) => <List.Item key={w}>{w}</List.Item>)}</List>}
        </Alert>
        <ScrollArea h={340}>
          <Table striped withTableBorder fz="xs" stickyHeader>
            <Table.Thead><Table.Tr><Table.Th w={80}>Nr.</Table.Th><Table.Th w={90}>Ebene</Table.Th><Table.Th>Titel</Table.Th><Table.Th>Kurzfassung</Table.Th><Table.Th>Anforderung / Massnahme</Table.Th><Table.Th>Weitere Texte</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>{preview.items.map((it: any) => (
              <Table.Tr key={it.code}>
                <Table.Td ff="monospace">{it.code}</Table.Td>
                <Table.Td>{LEVEL[it.level] ?? it.level}</Table.Td>
                <Table.Td fw={it.level === 'control' ? 400 : 700}>{it.title}</Table.Td>
                <Table.Td><Clip t={it.summary} /></Table.Td>
                <Table.Td><Clip t={it.text} /></Table.Td>
                <Table.Td>{[it.description && it.description !== it.summary && 'Beschreibung', it.purpose && 'Zweck', it.guidance && 'Anleitung', it.other && 'Weitere', it.roles > 0 && (it.roles === 1 ? '1 Rolle' : `${it.roles} Rollen`), it.attributes > 0 && 'Attribute', it.custom && 'Zusatzfelder'].filter(Boolean).join(', ')}</Table.Td>
              </Table.Tr>))}
            </Table.Tbody>
          </Table>
        </ScrollArea>
        <SimpleGrid cols={oscal ? 1 : 2}>
          <Select label="Mit anderem Katalog verknüpfen (optional)" description="Anhang-A-Nummern werden mit gleichen Nummern verknüpft, z.B. ISO 27001 A.5.1 mit ISO 27002 5.1" clearable
            data={frameworks.filter((f) => f.id !== target).map((f) => ({ value: f.id, label: `${f.name} (${f.version})` }))} value={linkTo} onChange={setLinkTo} placeholder="keine Verknüpfung" />
          {!oscal && <Stack gap={4}>
            <Checkbox checked={saveProfile} onChange={(e) => setSaveProfile(e.currentTarget.checked)} label="Zuordnung als Importprofil speichern" mt={4} />
            <TextInput disabled={!saveProfile} value={profileName} onChange={(e) => setProfileName(e.currentTarget.value)} placeholder="Name des Profils" description="Wird beim nächsten Import derselben Vorlage automatisch vorgeschlagen" />
          </Stack>}
        </SimpleGrid>
        <Group justify="space-between">
          <Group gap="xs">
            <Button variant="default" onClick={() => setStep(oscal ? 0 : 1)}>{oscal ? 'Zurück' : 'Zurück zur Zuordnung'}</Button>
            {!oscal && <Menu>
              <Menu.Target><Button variant="light" leftSection={<IconDownload size={16} />}>OSCAL herunterladen</Button></Menu.Target>
              <Menu.Dropdown>{OSCAL_FORMATS.map((f) => <Menu.Item key={f.value} onClick={() => download('/api/catalog/convert', body({ format: f.value }))}>{f.label}</Menu.Item>)}</Menu.Dropdown>
            </Menu>}
          </Group>
          <Button disabled={preview.stats.total === 0 || (target === 'neu' && !name)} loading={busy} onClick={doImport}>{preview.stats.total} Einträge importieren</Button>
        </Group>
        {target === 'neu' && !name && <Text size="xs" c="red" ta="right">Bitte im ersten Schritt einen Namen für den Katalog angeben.</Text>}
      </Stack>}
    </Modal>
  );
}

function Clip({ t }: { t?: string }) {
  if (!t) return <Text size="xs" c="dimmed">–</Text>;
  return <Tooltip label={<Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>{t.slice(0, 1200)}</Text>} multiline w={480} withinPortal>
    <Text size="xs" lineClamp={2}>{t}</Text></Tooltip>;
}

function MappingStep({ info, mapping, setMapping, busy, onBack, onNext }: { info: any; mapping: any; setMapping: (m: any) => void; busy: boolean; onBack: () => void; onNext: () => void }) {
  const profiles = useApi<any[]>('/api/import-profiles');
  const sheet = info.sheets.find((s: any) => s.name === mapping.sheet) ?? info.sheets[0];
  const colOptions = useMemo(() => sheet.columns.map((c: any) => ({ value: String(c.index), label: `${colLetter(c.index)} · ${c.header || `Spalte ${c.index}`}${c.sub ? ` (${c.sub.slice(0, 30)})` : ''}` })), [sheet]);
  const sample = (col?: number | null) => (col ? sheet.columns.find((c: any) => c.index === col)?.samples?.[0] ?? '' : '');
  const set = (patch: any) => setMapping({ ...mapping, ...patch });
  const setField = (k: string, v: Src) => set({ fields: { ...mapping.fields, [k]: v } });
  const colSel = (label: string, value: number | null | undefined, onChange: (v: number | null) => void, description?: string) => (
    <Select label={label} description={description} data={colOptions} value={value ? String(value) : null} onChange={(v) => onChange(v ? Number(v) : null)} clearable searchable placeholder="nicht importieren" />
  );
  return (
    <Stack>
      <Group align="flex-end" wrap="nowrap">
        {info.profile ? <Alert style={{ flex: 1 }} color="teal" icon={<IconInfoCircle />}>{info.profile.builtin ? 'Mitgeliefertes' : 'Gespeichertes'} Importprofil «{info.profile.name}» erkannt und angewendet. Sie können die Zuordnung anpassen.</Alert>
          : <Alert style={{ flex: 1 }} color="indigo" icon={<IconInfoCircle />}>Die Zuordnung wurde anhand der Spaltenköpfe vorgeschlagen. Prüfen Sie, welche Spalten in welche Felder übernommen werden. Leere Felder werden nicht importiert.</Alert>}
        <Select w={340} label="Anderes Importprofil anwenden" placeholder="Profil wählen" data={(profiles.data ?? []).map((p: any) => ({ value: p.id, label: `${p.name}${p.builtin ? ' (mitgeliefert)' : ''}` }))}
          value={null} onChange={(id) => { const p = profiles.data?.find((x: any) => x.id === id); if (p) setMapping({ ...p.mapping, language: mapping.language }); }} />
      </Group>
      <Paper withBorder p="sm">
        <Text fw={600} size="sm" mb={6}>Tabelle und Nummerierung</Text>
        <SimpleGrid cols={4}>
          <Select label="Blatt mit den Einträgen" data={info.sheets.map((s: any) => ({ value: s.name, label: `${s.name} (${s.rows} Zeilen)` }))} value={mapping.sheet} allowDeselect={false}
            onChange={(v) => { const s = info.sheets.find((x: any) => x.name === v); set({ sheet: v, headerRow: s.headerRow, dataStartRow: s.dataStartRow }); }} />
          <NumberInput label="Kopfzeile" min={1} value={mapping.headerRow} onChange={(v) => set({ headerRow: Number(v) || 1 })} />
          <NumberInput label="Daten ab Zeile" min={1} value={mapping.dataStartRow} onChange={(v) => set({ dataStartRow: Number(v) || 1 })} />
          {colSel('Spalte «Aktion»', mapping.actionColumn, (v) => set({ actionColumn: v }), 'Zeilen mit D werden übersprungen')}
        </SimpleGrid>
        <SimpleGrid cols={2} mt="xs">
          <MultiSelect label="Nummer aus Spalten (in dieser Reihenfolge)" description="z.B. Kapitel, Unterkapitel, Massnahme ergibt 6.1.2" data={colOptions}
            value={mapping.code.columns.map(String)} onChange={(v) => set({ code: { ...mapping.code, columns: v.map(Number) } })} />
          <Group align="flex-end" grow>
            <Switch mb={8} label="Endende «0» weglassen (4/1/0 wird 4.1)" checked={mapping.code.dropTrailingZero} onChange={(e) => set({ code: { ...mapping.code, dropTrailingZero: e.currentTarget.checked } })} />
            <Select label="Nummernteile mit Bindestrich (z.B. «1-ID»)" allowDeselect={false} value={mapping.code.dashPart ?? 'whole'} onChange={(v) => set({ code: { ...mapping.code, dashPart: v } })}
              data={[{ value: 'whole', label: 'ganz übernehmen (1-ID)' }, { value: 'before', label: 'nur Teil vor dem Strich (1)' }, { value: 'after', label: 'nur Teil nach dem Strich (ID)' }]} />
            <Select label="Zeichen vor der letzten Stelle" allowDeselect={false} value={mapping.code.lastSeparator ?? '.'} onChange={(v) => set({ code: { ...mapping.code, lastSeparator: v } })}
              data={[{ value: '.', label: 'Punkt (ID.AM.1)' }, { value: '-', label: 'Bindestrich (ID.AM-1)' }]} />
          </Group>
        </SimpleGrid>
      </Paper>

      <Paper withBorder p="sm">
        <Text fw={600} size="sm" mb={6}>Texte: was wird importiert?</Text>
        <Table fz="sm" verticalSpacing={4}>
          <Table.Thead><Table.Tr><Table.Th w={210}>Feld in LUEG</Table.Th><Table.Th w={300}>Spalte</Table.Th><Table.Th w={190}>Teil der Zelle</Table.Th><Table.Th>Beispiel</Table.Th></Table.Tr></Table.Thead>
          <Table.Tbody>{info.fields.map((f: any) => {
            const v: Src = mapping.fields[f.key] ?? null;
            return (
              <Table.Tr key={f.key}>
                <Table.Td>{f.label}</Table.Td>
                <Table.Td><Select size="xs" data={colOptions} value={v ? String(v.column) : null} clearable searchable placeholder="nicht importieren"
                  onChange={(c) => setField(f.key, c ? { column: Number(c), mode: v?.mode ?? 'whole', section: v?.section } : null)} /></Table.Td>
                <Table.Td>{v && <Group gap={4} wrap="nowrap">
                  <Select size="xs" data={MODES} value={v.mode} allowDeselect={false} onChange={(m) => setField(f.key, { ...v, mode: m as any, section: m === 'section' ? v.section ?? 'text' : undefined })} />
                  {v.mode === 'section' && <Select size="xs" w={110} data={SECTIONS} value={v.section ?? 'text'} allowDeselect={false} onChange={(s) => setField(f.key, { ...v, section: s ?? 'text' })} />}
                </Group>}</Table.Td>
                <Table.Td><Text size="xs" c="dimmed" lineClamp={2}>{v ? sample(v.column) : ''}</Text></Table.Td>
              </Table.Tr>);
          })}</Table.Tbody>
        </Table>
        <Group mt="xs">
          <Switch label="Überschriften am Textanfang entfernen (Kapitel- und Eintragstitel)" checked={mapping.stripRepeatedTitles} onChange={(e) => set({ stripRepeatedTitles: e.currentTarget.checked })} />
          {mapping.structure.length > 0 && <Switch label={`Titel aus den Blättern ${mapping.structure.map((s: any) => `«${s.sheet}»`).join(' und ')}`} checked={mapping.titleFromStructure} onChange={(e) => set({ titleFromStructure: e.currentTarget.checked })} />}
        </Group>
      </Paper>

      <Paper withBorder p="sm">
        <Text fw={600} size="sm" mb={6}>Rollen, Attribute und Kennzeichen</Text>
        <SimpleGrid cols={3}>
          <MultiSelect label="Rollen-Spalten (RACI)" description="Wert D gilt als R (Durchführung)" data={colOptions} value={mapping.roleColumns.map(String)} onChange={(v) => set({ roleColumns: v.map(Number) })} />
          {colSel('Attribute', mapping.attributesColumn, (v) => set({ attributesColumn: v }), 'Zeilen «Dimension: #Wert, #Wert»')}
          <MultiSelect label="Weitere Spalten als Zusatzfelder" description="werden unverändert mitgespeichert" data={colOptions} value={(mapping.extraColumns ?? []).map(String)} onChange={(v) => set({ extraColumns: v.map(Number) })} />
        </SimpleGrid>
        <SimpleGrid cols={4} mt="xs">
          {colSel('Key Control', mapping.flags.keyControl, (v) => set({ flags: { ...mapping.flags, keyControl: v } }))}
          {colSel('Priorität', mapping.flags.priority, (v) => set({ flags: { ...mapping.flags, priority: v } }))}
          {colSel('Muss', mapping.flags.mandatory, (v) => set({ flags: { ...mapping.flags, mandatory: v } }))}
          {colSel('Gewicht', mapping.flags.weight, (v) => set({ flags: { ...mapping.flags, weight: v } }))}
        </SimpleGrid>
        {mapping.structure.length > 0 && <Group gap={6} mt="xs"><Text size="xs" c="dimmed">Gliederung aus:</Text>{mapping.structure.map((s: any) => <Badge key={s.sheet} variant="light" size="sm">{s.sheet}</Badge>)}</Group>}
      </Paper>

      <Group justify="space-between">
        <Button variant="default" onClick={onBack}>Zurück</Button>
        <Button loading={busy} disabled={!mapping.code.columns.length} onClick={onNext}>Vorschau</Button>
      </Group>
    </Stack>
  );
}

function colLetter(n: number) {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
