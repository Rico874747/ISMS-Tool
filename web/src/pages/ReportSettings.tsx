import { useEffect, useMemo, useRef, useState } from 'react';
import { IconBrush, IconLayoutBottombar, IconLayoutList, IconLayoutNavbar, IconPageBreak } from '@tabler/icons-react';
import {
  ActionIcon, Badge, Button, Checkbox, ColorInput, FileButton, Grid, Group, Image, Loader, Modal, NavLink, NumberInput, Paper, ScrollArea, SegmentedControl, Slider,
  Select, SimpleGrid, Stack, Switch, Table, Tabs, Text, TextInput, Textarea, Title, Tooltip,
} from '@mantine/core';
import { IconCopy, IconFileTypography, IconPhotoUp, IconPlus, IconRefresh, IconStar, IconStarFilled, IconTrash } from '@tabler/icons-react';
import { api, del, get, notifyError, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { formatDate } from '../components/fields';
import { CONFIDENTIALITY } from '../components/PrintButton';

const TYPE: Record<string, string> = {
  risk_report: 'Risikobericht', risk_sheet: 'Risiko-Detailblatt', soa: 'SoA', interview: 'Interview-Bericht', measures: 'Massnahmenliste',
  bia: 'BIA-Bericht', bia_overview: 'BIA-Übersicht', maturity: 'Assessment-Bericht', maturity_consolidated: 'Konsolidiertes Assessment',
};

const FOOTER_FIELDS = [
  { value: 'text_date', label: 'Fusszeilentext und Datum' }, { value: 'text', label: 'Fusszeilentext' }, { value: 'date', label: 'Datum (Stand)' },
  { value: 'confidentiality', label: 'Vertraulichkeit' }, { value: 'page', label: 'Seite x von y' }, { value: 'title', label: 'Berichtstitel' },
  { value: 'tenant', label: 'Firmenname' }, { value: 'custom', label: 'eigener Text' }, { value: 'none', label: 'leer' },
];
const HEADER_TEXT = [
  { value: 'tenant_title', label: 'Firmenname und Berichtstitel' }, { value: 'tenant', label: 'Firmenname' }, { value: 'title', label: 'Berichtstitel' },
  { value: 'custom', label: 'eigener Text' }, { value: 'none', label: 'kein Text' },
];

type Slot = 'logo_left' | 'logo_right' | 'font_regular' | 'font_bold';
const slotId = (s: any, slot: Slot) => (slot === 'logo_left' ? s.header.logo_left_id : slot === 'logo_right' ? s.header.logo_right_id
  : slot === 'font_regular' ? s.style.font_regular_id : s.style.font_bold_id);

/** Datei-Verweise aus der gespeicherten Fassung uebernehmen, ohne ungespeicherte Eingaben zu verlieren */
const withFiles = (form: any, saved: any) => ({
  ...form,
  header: { ...form.header, logo_left_id: saved.header.logo_left_id, logo_right_id: saved.header.logo_right_id },
  style: { ...form.style, font_regular_id: saved.style.font_regular_id, font_bold_id: saved.style.font_bold_id, font: saved.style.font_regular_id ? form.style.font : 'default' },
});

function FileSlot({ layoutId, slot, title, hint, meta, canWrite, onSaved, height, onHeight }: {
  layoutId: string; slot: Slot; title: string; hint?: string; meta: any; canWrite: boolean; onSaved: (settings: any) => void;
  height?: number; onHeight?: (v: number) => void;
}) {
  const font = slot.startsWith('font');
  const [pending, setPending] = useState<File | null>(null);
  const [license, setLicense] = useState(false);
  const send = async (file: File, lic: boolean) => {
    const form = new FormData();
    if (font) form.append('license_confirmed', String(lic));
    form.append('file', file);
    await run(async () => { const r = await api(`/api/report-layouts/${layoutId}/files/${slot}`, { method: 'POST', form }); onSaved(r.settings); },
      undefined, font ? 'Schrift gespeichert' : 'Logo gespeichert');
  };
  const pick = (file: File | null) => {
    if (!file) return;
    if (font) { setPending(file); setLicense(false); } else send(file, false);
  };
  return (
    <Paper withBorder p="sm">
      <Group justify="space-between" mb={hint ? 0 : 'xs'} wrap="nowrap">
        <Text fw={600} size="sm" style={{ whiteSpace: 'nowrap' }}>{title}</Text>
        {canWrite && (
          <Group gap={4} wrap="nowrap">
            <FileButton onChange={pick} accept={font ? '.ttf,.otf,font/ttf,font/otf' : 'image/png,image/jpeg,image/svg+xml'}>
              {(props) => <Button size="xs" variant="light" leftSection={font ? <IconFileTypography size={14} /> : <IconPhotoUp size={14} />} {...props}>{meta ? 'Ersetzen' : 'Hochladen'}</Button>}
            </FileButton>
            {meta && <Tooltip label="Entfernen"><ActionIcon variant="subtle" color="red" aria-label={`${title} entfernen`}
              onClick={() => run(async () => { const r = await del<any>(`/api/report-layouts/${layoutId}/files/${slot}`); onSaved(r.settings); })}><IconTrash size={16} /></ActionIcon></Tooltip>}
          </Group>
        )}
      </Group>
      {hint && <Text size="xs" c="dimmed" mb="xs">{hint}</Text>}
      {!font && (
        <Paper bg="var(--mantine-color-default-hover)" h={96} p="xs" style={{ display: 'flex', alignItems: 'center', justifyContent: slot === 'logo_left' ? 'flex-start' : 'flex-end' }}>
          {meta ? <Image src={`/api/report-layouts/${layoutId}/files/${slot}?v=${meta.id}`} h={Math.round((height ?? 38) * 1.0)} w="auto" maw="100%" fit="contain" alt={title} />
            : <Text size="sm" c="dimmed">kein Logo</Text>}
        </Paper>
      )}
      {!font && meta && onHeight && (
        <LogoSize label="Höhe" value={height ?? 38} min={16} max={80} disabled={!canWrite} onChange={onHeight} />
      )}
      {meta ? <Text size="xs" c="dimmed" mt={4}>{meta.filename} · {Math.max(1, Math.round(meta.size / 1024))} KB
        {font && meta.license_confirmed_at ? ` · Lizenz bestätigt ${formatDate(meta.license_confirmed_at)}${meta.license_confirmed_by ? `, ${meta.license_confirmed_by}` : ''}` : ''}</Text>
        : font && <Text size="xs" c="dimmed">keine Datei</Text>}
      <Modal opened={!!pending} onClose={() => setPending(null)} title="Schrift hochladen">
        <Stack>
          <Text size="sm">Datei: <b>{pending?.name}</b></Text>
          <Checkbox checked={license} onChange={(e) => setLicense(e.currentTarget.checked)}
            label="Ich bestätige, dass der Kunde diese Schrift lizenziert hat und sie in Berichten (PDF, eingebettet) verwendet werden darf." />
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setPending(null)}>Abbrechen</Button>
            <Button disabled={!license} onClick={async () => { const f = pending!; setPending(null); await send(f, true); }}>Hochladen</Button>
          </Group>
        </Stack>
      </Modal>
    </Paper>
  );
}

/** Schieberegler fuer die Logogroesse (Hoehe in Punkt; Breite folgt dem Seitenverhaeltnis) */
function LogoSize({ label, value, min, max, disabled, onChange }: { label: string; value: number; min: number; max: number; disabled?: boolean; onChange: (v: number) => void }) {
  return (
    <div style={{ marginTop: 8 }}>
      <Text size="xs" fw={500}>{label}: {value} pt (≈ {Math.round(value * 0.3528)} mm)</Text>
      <Group gap="xs" wrap="nowrap" mt={4}>
        <Text size="xs" c="dimmed">klein</Text>
        <Slider style={{ flex: 1 }} thumbLabel={label} min={min} max={max} step={1} value={value} disabled={disabled} onChange={onChange} label={(v) => `${v} pt`} />
        <Text size="xs" c="dimmed">gross</Text>
      </Group>
    </div>
  );
}

/** Live-Vorschau: PDF mit den aktuellen (auch ungespeicherten) Einstellungen */
function Preview({ layoutId, settings }: { layoutId: string; settings: any }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [landscape, setLandscape] = useState(false);
  const last = useRef<string | null>(null);
  const key = JSON.stringify(settings);
  const load = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/report-layouts/${layoutId}/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ settings, landscape }) });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Fehler ${res.status}`);
      const u = URL.createObjectURL(await res.blob());
      if (last.current) URL.revokeObjectURL(last.current);
      last.current = u;
      setUrl(u);
    } catch (e) { notifyError(e); } finally { setBusy(false); }
  };
  useEffect(() => { const t = setTimeout(load, 700); return () => clearTimeout(t); }, [layoutId, key, landscape]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (last.current) URL.revokeObjectURL(last.current); }, []);
  return (
    <Paper withBorder p="xs" h="100%">
      <Group justify="space-between" mb={6}>
        <Group gap="xs"><Text fw={600} size="sm">Vorschau</Text>{busy && <Loader size="xs" />}</Group>
        <Group gap="xs">
          <SegmentedControl size="xs" value={landscape ? 'l' : 'p'} onChange={(v) => setLandscape(v === 'l')} data={[{ value: 'p', label: 'Hochformat' }, { value: 'l', label: 'Querformat' }]} />
          <Tooltip label="Neu laden"><ActionIcon variant="subtle" onClick={load} aria-label="Vorschau neu laden"><IconRefresh size={16} /></ActionIcon></Tooltip>
        </Group>
      </Group>
      {url ? <iframe title="Vorschau der Berichtsvorlage" src={`${url}#view=FitH`} style={{ width: '100%', height: 760, border: '1px solid #e5e7eb', borderRadius: 4 }} />
        : <Text size="sm" c="dimmed">wird erstellt …</Text>}
      <Text size="xs" c="dimmed" mt={4}>Beispielinhalt mit Wasserzeichen «Entwurf». Änderungen erscheinen sofort, gespeichert wird erst mit «Speichern».</Text>
    </Paper>
  );
}

function LayoutEditor({ layout, assets, meta, canWrite, onSaved }: { layout: any; assets: Record<string, any>; meta: any; canWrite: boolean; onSaved: () => void }) {
  const [form, setForm] = useState<any>(layout.settings);
  const [name, setName] = useState(layout.name);
  const [description, setDescription] = useState(layout.description ?? '');
  useEffect(() => { setForm(layout.settings); setName(layout.name); setDescription(layout.description ?? ''); }, [layout.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(form) !== JSON.stringify(layout.settings) || name !== layout.name || description !== (layout.description ?? '');
  const set = (path: string, v: unknown) => setForm((f: any) => {
    const [a, b] = path.split('.');
    return { ...f, [a]: { ...f[a], [b]: v } };
  });
  const setSection = (type: string, key: string, v: boolean) => setForm((f: any) => ({
    ...f, content: { ...f.content, sections: { ...f.content.sections, [type]: { ...f.content.sections[type], [key]: v } } },
  }));
  const fileSaved = (saved: any) => { setForm((f: any) => withFiles(f, saved)); onSaved(); };
  const ro = !canWrite;
  const file = (slot: Slot) => { const id = slotId(form, slot); return id ? assets[id] ?? { id, filename: 'Datei', size: 0 } : null; };
  const slotProps = { layoutId: layout.id, canWrite, onSaved: fileSaved };

  return (
    <Grid>
      <Grid.Col span={{ base: 12, lg: 6 }}>
        <Stack gap="sm">
          <Group align="flex-end" grow>
            <TextInput label="Name der Vorlage" value={name} disabled={ro} onChange={(e) => setName(e.currentTarget.value)} />
            <TextInput label="Beschreibung" placeholder="z.B. für Verwaltungsrat, ohne Logo" value={description} disabled={ro} onChange={(e) => setDescription(e.currentTarget.value)} />
          </Group>
          <Tabs defaultValue="seite" keepMounted={false}>
            <Tabs.List>
              <Tabs.Tab value="seite" leftSection={<IconPageBreak size={14} />}>Seite & Deckblatt</Tabs.Tab>
              <Tabs.Tab value="kopf" leftSection={<IconLayoutNavbar size={14} />}>Kopfzeile</Tabs.Tab>
              <Tabs.Tab value="fuss" leftSection={<IconLayoutBottombar size={14} />}>Fusszeile</Tabs.Tab>
              <Tabs.Tab value="gestaltung" leftSection={<IconBrush size={14} />}>Gestaltung</Tabs.Tab>
              <Tabs.Tab value="inhalte" leftSection={<IconLayoutList size={14} />}>Inhalte</Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="seite" pt="sm">
              <Stack gap="sm">
                <SimpleGrid cols={2}>
                  <Select label="Papierformat" data={[{ value: 'A4', label: 'A4' }, { value: 'LETTER', label: 'Letter (US)' }]} value={form.page.size} allowDeselect={false} disabled={ro}
                    onChange={(v) => set('page.size', v)} />
                  <div>
                    <Text size="sm" fw={500} mb={4}>Seitenränder</Text>
                    <SegmentedControl fullWidth value={form.page.margins} disabled={ro} onChange={(v) => set('page.margins', v)}
                      data={[{ value: 'narrow', label: 'schmal' }, { value: 'normal', label: 'normal' }, { value: 'wide', label: 'breit' }]} />
                  </div>
                </SimpleGrid>
                <Paper withBorder p="sm">
                  <Switch label="Deckblatt" description="eigene erste Seite mit Logo, Titel, Kopfdaten und Verteiler" checked={form.cover.enabled} disabled={ro}
                    onChange={(e) => set('cover.enabled', e.currentTarget.checked)} />
                  {form.cover.enabled && (
                    <Stack gap="xs" mt="sm">
                      <Select label="Logo auf dem Deckblatt" allowDeselect={false} value={form.cover.logo} disabled={ro} onChange={(v) => set('cover.logo', v)}
                        data={[{ value: 'left', label: 'Logo links' }, { value: 'right', label: 'Logo rechts' }, { value: 'both', label: 'beide Logos' }, { value: 'none', label: 'kein Logo' }]} />
                      {form.cover.logo !== 'none' && <LogoSize label="Logohöhe auf dem Deckblatt" value={form.cover.logo_height} min={30} max={140} disabled={ro}
                        onChange={(v) => set('cover.logo_height', v)} />}
                      <Switch label="Kopfdaten auf dem Deckblatt" checked={form.cover.show_facts} disabled={ro} onChange={(e) => set('cover.show_facts', e.currentTarget.checked)} />
                      <TextInput label="Versionsangabe" placeholder="z.B. 1.0" value={form.cover.version_label ?? ''} disabled={ro} onChange={(e) => set('cover.version_label', e.currentTarget.value)} />
                      <Textarea label="Verteiler" autosize minRows={2} value={form.cover.distribution ?? ''} disabled={ro} onChange={(e) => set('cover.distribution', e.currentTarget.value)} />
                    </Stack>
                  )}
                </Paper>
                <Switch label="Kopfdaten auf Seite 1" description="Umfang, Erstellt, Herausgeber (ohne Deckblatt)" checked={form.content.facts} disabled={ro}
                  onChange={(e) => set('content.facts', e.currentTarget.checked)} />
                <Switch label="Wasserzeichen «Entwurf»" description="bei nicht genehmigter BIA bzw. SoA" checked={form.content.watermark_draft} disabled={ro}
                  onChange={(e) => set('content.watermark_draft', e.currentTarget.checked)} />
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="kopf" pt="sm">
              <Stack gap="sm">
                <Switch label="Kopfzeile anzeigen" checked={form.header.enabled} disabled={ro} onChange={(e) => set('header.enabled', e.currentTarget.checked)} />
                <SimpleGrid cols={2}>
                  <FileSlot {...slotProps} slot="logo_left" title="Logo links" hint="z.B. Logo des Kunden" meta={file('logo_left')}
                    height={form.header.logo_left_height} onHeight={(v) => set('header.logo_left_height', v)} />
                  <FileSlot {...slotProps} slot="logo_right" title="Logo rechts" hint="z.B. Logo der Beratungsfirma" meta={file('logo_right')}
                    height={form.header.logo_right_height} onHeight={(v) => set('header.logo_right_height', v)} />
                </SimpleGrid>
                <Text size="xs" c="dimmed">PNG, JPG oder SVG, höchstens 2 MB. Die Grösse stellen Sie mit dem Schieberegler ein; das Seitenverhältnis bleibt erhalten, sehr breite Logos werden auf einen Drittel der Seitenbreite begrenzt. Die Logos erscheinen auch auf dem Deckblatt.</Text>
                {form.header.enabled && (
                  <>
                    <Select label="Text in der Mitte" data={HEADER_TEXT} value={form.header.text} allowDeselect={false} disabled={ro} onChange={(v) => set('header.text', v)} />
                    {form.header.text === 'custom' && <TextInput label="Eigener Text" value={form.header.custom_text ?? ''} disabled={ro} onChange={(e) => set('header.custom_text', e.currentTarget.value)} />}
                    <Switch label="Linie unter der Kopfzeile" checked={form.header.line} disabled={ro} onChange={(e) => set('header.line', e.currentTarget.checked)} />
                    <Switch label="Kopfzeile auch auf der ersten Inhaltsseite" checked={form.header.first_page} disabled={ro} onChange={(e) => set('header.first_page', e.currentTarget.checked)} />
                  </>
                )}
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="fuss" pt="sm">
              <Stack gap="sm">
                <Switch label="Fusszeile anzeigen" checked={form.footer.enabled} disabled={ro} onChange={(e) => set('footer.enabled', e.currentTarget.checked)} />
                {form.footer.enabled && (
                  <>
                    <TextInput label="Fusszeilentext" description="z.B. Firmenname, Klassifizierungshinweis" value={form.footer.text ?? ''} disabled={ro}
                      onChange={(e) => set('footer.text', e.currentTarget.value)} />
                    <SimpleGrid cols={3}>
                      <Select label="links" data={FOOTER_FIELDS} value={form.footer.left} allowDeselect={false} disabled={ro} onChange={(v) => set('footer.left', v)} />
                      <Select label="Mitte" data={FOOTER_FIELDS} value={form.footer.center} allowDeselect={false} disabled={ro} onChange={(v) => set('footer.center', v)} />
                      <Select label="rechts" data={FOOTER_FIELDS} value={form.footer.right} allowDeselect={false} disabled={ro} onChange={(v) => set('footer.right', v)} />
                    </SimpleGrid>
                    {[form.footer.left, form.footer.center, form.footer.right].includes('custom') && (
                      <TextInput label="Eigener Text" value={form.footer.custom_text ?? ''} disabled={ro} onChange={(e) => set('footer.custom_text', e.currentTarget.value)} />
                    )}
                    <Switch label="Linie über der Fusszeile" checked={form.footer.line} disabled={ro} onChange={(e) => set('footer.line', e.currentTarget.checked)} />
                    <div>
                      <Text size="sm" fw={500}>Produktvermerk LUEG</Text>
                      <Text size="xs" c="dimmed" mb={4}>dezent, klein und grau unten rechts</Text>
                      <SegmentedControl fullWidth value={form.footer.product_note} disabled={ro} onChange={(v) => set('footer.product_note', v)}
                        data={[{ value: 'both', label: 'Logo und Slogan' }, { value: 'logo', label: 'nur Logo' }, { value: 'slogan', label: 'nur Slogan' }, { value: 'none', label: 'aus' }]} />
                    </div>
                  </>
                )}
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="gestaltung" pt="sm">
              <Stack gap="sm">
                <SimpleGrid cols={2}>
                  <ColorInput label="Hauptfarbe" description="Titel, Überschriften, Tabellenkopf" value={form.style.primary} disabled={ro} onChange={(v) => set('style.primary', v)} />
                  <ColorInput label="Akzentfarbe" description="Linie unter der Kopfzeile, Deckblatt" value={form.style.accent} disabled={ro} onChange={(v) => set('style.accent', v)} />
                  <NumberInput label="Schriftgrösse" suffix=" pt" min={7} max={12} step={0.5} decimalScale={1} value={form.style.font_size} disabled={ro}
                    onChange={(v) => set('style.font_size', Number(v) || 9)} />
                  <div>
                    <Text size="sm" fw={500} mb={4}>Tabellen</Text>
                    <SegmentedControl fullWidth value={form.style.table} disabled={ro} onChange={(v) => set('style.table', v)}
                      data={[{ value: 'zebra', label: 'gestreift' }, { value: 'lines', label: 'Linien' }, { value: 'grid', label: 'Gitter' }]} />
                  </div>
                </SimpleGrid>
                <Paper withBorder p="sm">
                  <Group justify="space-between" mb="xs">
                    <Text fw={600} size="sm">Schrift</Text>
                    <SegmentedControl size="xs" value={form.style.font} disabled={ro || !form.style.font_regular_id} onChange={(v) => set('style.font', v)}
                      data={[{ value: 'default', label: 'Standard (Roboto)' }, { value: 'custom', label: 'Kundenschrift' }]} />
                  </Group>
                  <SimpleGrid cols={2}>
                    <FileSlot {...slotProps} slot="font_regular" title="Normal" meta={file('font_regular')} />
                    <FileSlot {...slotProps} slot="font_bold" title="Fett (optional)" meta={file('font_bold')} />
                  </SimpleGrid>
                  <Text size="xs" c="dimmed" mt={4}>TTF oder OTF, höchstens 5 MB. Beim Hochladen wird bestätigt, dass der Kunde die Schrift lizenziert hat.</Text>
                </Paper>
                <TextInput label="Herausgeber" description="erscheint in den Kopfdaten, z.B. Ihre Beratungsfirma" value={form.issuer.name ?? ''} disabled={ro}
                  onChange={(e) => set('issuer.name', e.currentTarget.value)} />
                <Textarea label="Angaben zum Herausgeber" description="Adresse, Kontakt" autosize minRows={2} value={form.issuer.details ?? ''} disabled={ro}
                  onChange={(e) => set('issuer.details', e.currentTarget.value)} />
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="inhalte" pt="sm">
              <Text size="xs" c="dimmed" mb="xs">Abschnitte, die in Berichten mit dieser Vorlage erscheinen. Tabellen und Register bleiben immer enthalten.</Text>
              <SimpleGrid cols={2}>
                {Object.entries(meta.sections as Record<string, { key: string; label: string }[]>).map(([type, list]) => (
                  <Paper withBorder p="sm" key={type}>
                    <Text fw={600} size="sm" mb={6}>{TYPE[type] ?? type}</Text>
                    <Stack gap={4}>
                      {list.map((s) => (
                        <Checkbox key={s.key} size="xs" label={s.label} checked={form.content.sections[type]?.[s.key] !== false} disabled={ro}
                          onChange={(e) => setSection(type, s.key, e.currentTarget.checked)} />
                      ))}
                    </Stack>
                  </Paper>
                ))}
              </SimpleGrid>
            </Tabs.Panel>
          </Tabs>
          {canWrite && (
            <Group justify="flex-end">
              {dirty && <Button variant="default" onClick={() => { setForm(layout.settings); setName(layout.name); setDescription(layout.description ?? ''); }}>Verwerfen</Button>}
              <Button disabled={!dirty} onClick={() => run(() => put(`/api/report-layouts/${layout.id}`, { name, description, settings: form }), onSaved, 'Vorlage gespeichert')}>Speichern</Button>
            </Group>
          )}
        </Stack>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 6 }}>
        <Preview layoutId={layout.id} settings={form} />
      </Grid.Col>
    </Grid>
  );
}

/** Stammdaten › Berichte: Berichtsvorlagen, Zuordnung je Berichtsart, Vorgaben, Protokoll der Ausdrucke */
export function ReportSettings() {
  const { canWrite } = useApp();
  const { data, reload } = useApi<any>('/api/report-settings');
  const layouts = useApi<any>('/api/report-layouts');
  const meta = useApi<any>('/api/report-layouts/meta');
  const runs = useApi<any[]>('/api/reports');
  const [form, setForm] = useState<any | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [create, setCreate] = useState<{ mode: 'new' | 'copy'; copy_of?: string; name: string } | null>(null);
  useEffect(() => { if (data) setForm({ ...data.settings }); }, [data]);
  const list: any[] = layouts.data?.layouts ?? [];
  useEffect(() => { if (list.length && !list.some((l) => l.id === selected)) setSelected(list[0].id); }, [list, selected]);
  const current = useMemo(() => list.find((l) => l.id === selected), [list, selected]);
  if (!data || !form || !layouts.data || !meta.data) return null;
  const set = (k: string, v: unknown) => setForm((f: any) => ({ ...f, [k]: v }));
  const layoutOptions = list.map((l) => ({ value: l.id, label: l.name }));
  const def = list.find((l) => l.is_default);

  return (
    <Stack>
      <Paper withBorder p="md">
        <Group justify="space-between" mb="sm">
          <div>
            <Title order={5}>Berichtsvorlagen</Title>
            <Text size="sm" c="dimmed">Wie die Berichte dieses Mandanten aussehen: Deckblatt, Kopf- und Fusszeile mit Logos, Farben, Schrift und Inhalte.
              Die Standardvorlage gilt für alle Berichte, sofern unten keine andere zugeordnet ist.</Text>
          </div>
          {canWrite && <Button leftSection={<IconPlus size={16} />} onClick={() => setCreate({ mode: 'new', name: '' })}>Neue Vorlage</Button>}
        </Group>
        <Grid>
          <Grid.Col span={{ base: 12, md: 3 }}>
            <Stack gap={2}>
              {list.map((l) => (
                <NavLink key={l.id} active={l.id === selected} onClick={() => setSelected(l.id)} label={l.name} description={l.description}
                  leftSection={l.is_default ? <IconStarFilled size={14} color="#f59f00" /> : <IconStar size={14} color="#adb5bd" />}
                  rightSection={l.is_default ? <Badge size="xs" variant="light">Standard</Badge> : null} />
              ))}
            </Stack>
            {canWrite && current && (
              <Stack gap={4} mt="sm">
                <Button size="xs" variant="light" leftSection={<IconCopy size={14} />} onClick={() => setCreate({ mode: 'copy', copy_of: current.id, name: `${current.name} (Kopie)` })}>Kopieren</Button>
                {!current.is_default && <Button size="xs" variant="light" leftSection={<IconStarFilled size={14} />}
                  onClick={() => run(() => post(`/api/report-layouts/${current.id}/default`), layouts.reload, 'Als Standard festgelegt')}>Als Standard festlegen</Button>}
                {!current.is_default && <Button size="xs" variant="subtle" color="red" leftSection={<IconTrash size={14} />}
                  onClick={() => run(() => del(`/api/report-layouts/${current.id}`), () => { setSelected(null); layouts.reload(); }, 'Vorlage gelöscht')}>Löschen</Button>}
              </Stack>
            )}
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 9 }}>
            {current && <LayoutEditor key={current.id} layout={current} assets={layouts.data.assets} meta={meta.data} canWrite={canWrite}
              onSaved={() => { layouts.reload(); runs.reload(); }} />}
          </Grid.Col>
        </Grid>
      </Paper>

      <Grid>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <Paper withBorder p="md" h="100%">
            <Title order={5} mb={4}>Vorlage je Berichtsart</Title>
            <Text size="xs" c="dimmed" mb="sm">Beim Drucken lässt sich die Vorlage zusätzlich im Dialog wählen.</Text>
            <Table verticalSpacing={4}>
              <Table.Tbody>
                {(meta.data.reportTypes as { value: string; label: string }[]).map((t) => (
                  <Table.Tr key={t.value}>
                    <Table.Td><Text size="sm">{t.label}</Text></Table.Td>
                    <Table.Td>
                      <Select size="xs" aria-label={`Vorlage für ${t.label}`} disabled={!canWrite} clearable placeholder={`Standardvorlage (${def?.name ?? ''})`}
                        data={layoutOptions} value={layouts.data.assignments[t.value] ?? null}
                        onChange={(v) => run(() => put('/api/report-layouts/assignments', { [t.value]: v }), layouts.reload)} />
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          <Paper withBorder p="md" h="100%">
            <Title order={5} mb="sm">Vorgaben für alle Berichte</Title>
            <Stack>
              <Select label="Vertraulichkeit (Vorgabe)" description="im Druckdialog änderbar" data={CONFIDENTIALITY} value={form.default_confidentiality} disabled={!canWrite}
                allowDeselect={false} onChange={(v) => set('default_confidentiality', v)} />
              <TextInput label="Unterschriftsfeld Risiko-Detailblatt" value={form.signature_owner_label ?? ''} disabled={!canWrite}
                onChange={(e) => set('signature_owner_label', e.currentTarget.value)} />
              <TextInput label="Unterschriftsfeld Risikoakzeptanz" value={form.signature_accept_label ?? ''} disabled={!canWrite}
                onChange={(e) => set('signature_accept_label', e.currentTarget.value)} />
              {canWrite && <Group justify="flex-end"><Button onClick={() => run(() => put('/api/report-settings', form), reload, 'Gespeichert')}>Speichern</Button></Group>}
            </Stack>
          </Paper>
        </Grid.Col>
      </Grid>

      <Paper withBorder p="md">
        <Title order={5} mb="xs">Protokoll der Ausdrucke</Title>
        <ScrollArea.Autosize mah={420}>
          <Table striped verticalSpacing={4}>
            <Table.Thead><Table.Tr><Table.Th>Zeitpunkt</Table.Th><Table.Th>Bericht</Table.Th><Table.Th>Titel</Table.Th><Table.Th>Vorlage</Table.Th><Table.Th>Vertraulichkeit</Table.Th>
              <Table.Th>Seiten</Table.Th><Table.Th>durch</Table.Th></Table.Tr></Table.Thead>
            <Table.Tbody>
              {(runs.data ?? []).map((r) => (
                <Table.Tr key={r.id}>
                  <Table.Td style={{ whiteSpace: 'nowrap' }}><Text size="sm">{formatDate(r.generated_at)} {new Date(r.generated_at).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}</Text></Table.Td>
                  <Table.Td><Badge maw="none" variant="light" style={{ flexShrink: 0 }}>{TYPE[r.report_type] ?? r.report_type ?? 'Bericht'}</Badge></Table.Td>
                  <Table.Td><Text size="sm">{r.title}</Text></Table.Td>
                  <Table.Td><Text size="sm">{r.layout_name ?? '–'}</Text></Table.Td>
                  <Table.Td><Text size="sm">{CONFIDENTIALITY.find((c) => c.value === r.confidentiality)?.label ?? '–'}</Text></Table.Td>
                  <Table.Td><Text size="sm">{r.page_count ?? '–'}</Text></Table.Td>
                  <Table.Td><Text size="sm">{r.generated_by}</Text></Table.Td>
                </Table.Tr>
              ))}
              {!runs.data?.length && <Table.Tr><Table.Td colSpan={7}><Text size="sm" c="dimmed">Noch keine Ausdrucke</Text></Table.Td></Table.Tr>}
            </Table.Tbody>
          </Table>
        </ScrollArea.Autosize>
      </Paper>

      <Modal opened={!!create} onClose={() => setCreate(null)} title={create?.mode === 'copy' ? 'Vorlage kopieren' : 'Neue Vorlage'}>
        <Stack>
          <TextInput label="Name" data-autofocus value={create?.name ?? ''} onChange={(e) => { const v = e.currentTarget.value; setCreate((c) => c && { ...c, name: v }); }} />
          {create?.mode === 'new' && <Select label="Ausgangspunkt" data={[{ value: '', label: 'LUEG-Vorgabe' }, ...layoutOptions]} value={create?.copy_of ?? ''}
            onChange={(v) => setCreate((c) => c && { ...c, copy_of: v || undefined })} />}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setCreate(null)}>Abbrechen</Button>
            <Button disabled={!create?.name.trim()} onClick={() => run(async () => {
              const r = await post<any>('/api/report-layouts', { name: create!.name, copy_of: create!.copy_of });
              layouts.setData(await get<any>('/api/report-layouts'));
              setCreate(null); setSelected(r.id);
            }, undefined, 'Vorlage angelegt')}>Anlegen</Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
