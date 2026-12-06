import { useEffect, useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import {
  ActionIcon, Alert, Autocomplete, Badge, Button, Code, Grid, Group, Modal, Paper, PasswordInput, Radio, SegmentedControl, Select, Stack, Switch, Table, Text,
  TextInput, Textarea, Title, Tooltip,
} from '@mantine/core';
import { IconCircleCheck, IconCircleX, IconPencil, IconPlugConnected, IconPlus, IconStar, IconStarFilled, IconTrash } from '@tabler/icons-react';
import { del, get, notifyError, post, put, run, useApi } from '../api';
import { useApp } from '../ctx';
import { formatDate } from '../components/fields';

const CLAUDE_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'];
const ADAPTER: Record<string, string> = { anthropic: 'Anthropic Claude', openai_compatible: 'OpenAI-kompatibel (Ollama, vLLM, Azure OpenAI …)' };
const USE_CASE: Record<string, string> = { risk_description: 'Risikobeschreibung', hazard_suggestion: 'Gefährdungen', impact_suggestion: 'Auswirkungen', control_suggestion: 'Controls' };
const time = (d: string) => `${formatDate(d)} ${new Date(d).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}`;

const EMPTY = { name: '', adapter_type: 'anthropic', base_url: '', model: 'claude-opus-5-5', api_key: '', hosting: 'external', enabled: true };

function ConnectionModal({ conn, onClose, onSaved }: { conn: any | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState<any>(conn ? { ...conn, base_url: conn.base_url ?? '', api_key: '' } : EMPTY);
  const [clearKey, setClearKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const set = (k: string, v: unknown) => setF((x: any) => ({ ...x, [k]: v }));
  const anthropic = f.adapter_type === 'anthropic';
  useEffect(() => {
    if (conn?.id) get<any>(`/api/ai/connections/${conn.id}/models`).then((r) => setModels(r.models)).catch(() => setModels([]));
  }, [conn?.id]);
  const save = async (test: boolean) => {
    try {
      const body = { ...f, clear_key: clearKey };
      const r = conn ? await put<any>(`/api/ai/connections/${conn.id}`, body) : await post<any>('/api/ai/connections', body);
      if (test) { const t = await post<any>(`/api/ai/connections/${r.id}/test`); if (!t.ok) notifyError(new Error(t.message)); }
      onSaved(r.id);
    } catch (e) { notifyError(e); }
  };
  return (
    <Modal opened onClose={onClose} size="lg" title={conn ? `Verbindung «${conn.name}» bearbeiten` : 'Neue KI-Verbindung'}>
      <Stack gap="sm">
        <TextInput label="Name" placeholder="z.B. Claude (Anthropic) oder Ollama lokal" required value={f.name} onChange={(e) => set('name', e.currentTarget.value)} data-autofocus />
        <Radio.Group label="Anbieter" value={f.adapter_type} onChange={(v) => setF((x: any) => ({ ...x, adapter_type: v,
          hosting: v === 'anthropic' ? 'external' : x.hosting === 'external' && !conn ? 'local' : x.hosting,
          model: v === 'anthropic' ? (CLAUDE_MODELS.includes(x.model) ? x.model : 'claude-opus-5-5') : (CLAUDE_MODELS.includes(x.model) ? 'llama3.1' : x.model),
          base_url: v === 'anthropic' ? '' : x.base_url || 'http://host.docker.internal:11434/v1' }))}>
          <Stack gap={6} mt={4}>{Object.entries(ADAPTER).map(([v, l]) => <Radio key={v} value={v} label={l} />)}</Stack>
        </Radio.Group>
        {!anthropic && <TextInput label="Adresse (Base URL)" required description="Ollama auf demselben Rechner: http://host.docker.internal:11434/v1"
          value={f.base_url} onChange={(e) => set('base_url', e.currentTarget.value)} />}
        <Autocomplete label="Modell" required data={anthropic ? [...new Set([...CLAUDE_MODELS, ...models])] : models} value={f.model} onChange={(v) => set('model', v)}
          description={models.length ? `${models.length} Modelle beim Anbieter verfügbar` : anthropic ? 'Vorgabe: claude-opus-5-5 (stärkstes Modell)' : 'z.B. llama3.1, mistral-small'} />
        <div>
          <PasswordInput label={anthropic ? 'API-Schlüssel' : 'API-Schlüssel (falls nötig)'} autoComplete="new-password"
            placeholder={conn?.has_key ? `gespeichert (${conn.api_key_hint ?? '…'}), leer lassen = unverändert` : anthropic ? 'sk-ant-…' : 'leer lassen, wenn nicht nötig'}
            value={f.api_key} onChange={(e) => set('api_key', e.currentTarget.value)} disabled={clearKey} />
          {anthropic && <Text size="xs" c="dimmed" mt={4}>Schlüssel unter console.anthropic.com › API Keys. Die API wird nach Verbrauch abgerechnet, getrennt vom Claude-Abo.</Text>}
          {conn?.has_key && !anthropic && <Switch mt={6} size="xs" label="gespeicherten Schlüssel entfernen" checked={clearKey} onChange={(e) => setClearKey(e.currentTarget.checked)} />}
          <Text size="xs" c="dimmed" mt={4}>Der Schlüssel wird verschlüsselt gespeichert und nie wieder angezeigt.</Text>
        </div>
        <div>
          <Text size="sm" fw={500} mb={4}>Betrieb</Text>
          <SegmentedControl fullWidth value={f.hosting} onChange={(v) => set('hosting', v)} disabled={anthropic}
            data={[{ value: 'external', label: 'externer Dienst (Daten verlassen das Haus)' }, { value: 'local', label: 'lokal / eigene Infrastruktur' }]} />
          <Text size="xs" c="dimmed" mt={4}>Mandanten mit der Einstellung «nur lokale Modelle» verwenden nur lokale Verbindungen.</Text>
        </div>
        <Switch label="Verbindung aktiv" checked={f.enabled} onChange={(e) => set('enabled', e.currentTarget.checked)} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>Abbrechen</Button>
          <Button variant="light" onClick={() => save(false)}>Speichern</Button>
          <Button leftSection={<IconPlugConnected size={16} />} onClick={() => save(true)}>Speichern und testen</Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Verwaltung › KI: Verbindungen und Einstellung des aktiven Mandanten */
export function AiSettings() {
  const { me, setMe } = useApp();
  const { data, reload } = useApi<any>(me?.role === 'admin' ? '/api/ai/settings' : null);
  const [edit, setEdit] = useState<any | null | undefined>(undefined);
  const [testing, setTesting] = useState<string | null>(null);
  const [setting, setSetting] = useState<any | null>(null);
  useEffect(() => { if (data) setSetting({ ...data.setting }); }, [data]);
  const refresh = async () => { reload(); try { setMe(await get('/api/auth/me')); } catch { /* egal */ } };
  if (me?.role !== 'admin') return <Alert color="gray">Die KI-Einstellungen sind nur für Administratoren zugänglich.</Alert>;
  if (!data || !setting) return null;
  const conns: any[] = data.connections;
  const test = async (id: string) => {
    setTesting(id);
    try { const r = await post<any>(`/api/ai/connections/${id}/test`); if (!r.ok) notifyError(new Error(r.message)); } catch (e) { notifyError(e); }
    setTesting(null); refresh();
  };
  const eff = data.effective;

  return (
    <Stack>
      <PageTitle>KI-Einstellungen</PageTitle>
      <Alert color={eff.enabled ? 'teal' : 'gray'} icon={eff.enabled ? <IconCircleCheck /> : <IconCircleX />}
        title={eff.enabled ? `KI aktiv für ${me.tenant?.name ?? 'diesen Mandanten'}` : `KI aus für ${me.tenant?.name ?? 'diesen Mandanten'}`}>
        {eff.enabled ? <>Vorschläge kommen von <b>{eff.name}</b>{eff.model ? <> mit Modell <Code>{eff.model}</Code></> : null}. Eine Person entscheidet immer über die Übernahme.</>
          : eff.reason ?? 'Keine KI eingerichtet.'} Ohne KI funktioniert alles manuell.
      </Alert>

      <Paper withBorder p="md">
        <Group justify="space-between" mb="xs">
          <div>
            <Title order={4}>Verbindungen</Title>
            <Text size="sm" c="dimmed">Gelten für alle Mandanten dieser Installation. Die Standardverbindung nutzen alle Mandanten, die unten nichts anderes festlegen.</Text>
          </div>
          <Button leftSection={<IconPlus size={16} />} onClick={() => setEdit(null)}>Neue Verbindung</Button>
        </Group>
        {conns.length ? (
          <Table verticalSpacing="xs">
            <Table.Thead><Table.Tr><Table.Th /><Table.Th>Name</Table.Th><Table.Th>Anbieter und Modell</Table.Th><Table.Th>Betrieb</Table.Th><Table.Th>Schlüssel</Table.Th><Table.Th>Letzter Test</Table.Th><Table.Th /></Table.Tr></Table.Thead>
            <Table.Tbody>
              {conns.map((c) => (
                <Table.Tr key={c.id} style={{ opacity: c.enabled ? 1 : 0.55 }}>
                  <Table.Td w={30}>
                    {c.is_default ? <Tooltip label="Standardverbindung"><IconStarFilled size={16} color="#f59f00" /></Tooltip>
                      : <Tooltip label="Als Standard festlegen"><ActionIcon variant="subtle" color="gray" aria-label={`${c.name} als Standard`}
                        onClick={() => run(() => post(`/api/ai/connections/${c.id}/default`), refresh, 'Standardverbindung festgelegt')}><IconStar size={16} /></ActionIcon></Tooltip>}
                  </Table.Td>
                  <Table.Td><Text fw={500} size="sm">{c.name}</Text>{!c.enabled && <Badge size="xs" color="gray">deaktiviert</Badge>}</Table.Td>
                  <Table.Td><Text size="sm">{c.adapter_type === 'anthropic' ? 'Anthropic' : 'OpenAI-kompatibel'} · <Code>{c.model}</Code></Text>
                    {c.base_url && <Text size="xs" c="dimmed">{c.base_url}</Text>}</Table.Td>
                  <Table.Td><Badge variant="light" color={c.hosting === 'local' ? 'teal' : 'blue'}>{c.hosting === 'local' ? 'lokal' : 'extern'}</Badge></Table.Td>
                  <Table.Td><Text size="sm">{c.has_key ? `gespeichert ${c.api_key_hint ?? ''}` : '–'}</Text></Table.Td>
                  <Table.Td maw={320}>
                    {c.last_test_at ? <Group gap={6} wrap="nowrap" align="flex-start">
                      {c.last_test_ok ? <IconCircleCheck size={18} color="#2f9e44" style={{ flexShrink: 0 }} /> : <IconCircleX size={18} color="#e03131" style={{ flexShrink: 0 }} />}
                      <div><Text size="xs">{time(c.last_test_at)}</Text><Text size="xs" c="dimmed" lineClamp={2}>{c.last_test_message}</Text></div>
                    </Group> : <Text size="xs" c="dimmed">noch nicht getestet</Text>}
                  </Table.Td>
                  <Table.Td>
                    <Group gap={4} wrap="nowrap" justify="flex-end">
                      <Button size="xs" variant="light" leftSection={<IconPlugConnected size={14} />} loading={testing === c.id} onClick={() => test(c.id)}>Testen</Button>
                      <Tooltip label="Bearbeiten"><ActionIcon variant="subtle" aria-label={`${c.name} bearbeiten`} onClick={() => setEdit(c)}><IconPencil size={16} /></ActionIcon></Tooltip>
                      <Tooltip label="Löschen"><ActionIcon variant="subtle" color="red" aria-label={`${c.name} löschen`}
                        onClick={() => run(() => del(`/api/ai/connections/${c.id}`), refresh, 'Verbindung gelöscht')}><IconTrash size={16} /></ActionIcon></Tooltip>
                    </Group>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        ) : (
          <Alert color="blue" variant="light">
            Noch keine Verbindung erfasst.{' '}
            {data.env.provider !== 'none'
              ? <>Zurzeit gilt die Einstellung aus der Datei <Code>.env</Code> ({data.env.provider}, Modell <Code>{data.env.model}</Code>). Sobald hier eine Verbindung erfasst ist, gilt diese.</>
              : <>Legen Sie eine Verbindung an, z.B. Anthropic Claude mit API-Schlüssel oder ein lokales Modell über Ollama.</>}
          </Alert>
        )}
      </Paper>

      <Grid>
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Paper withBorder p="md" h="100%">
            <Title order={4}>Dieser Mandant: {me.tenant?.name}</Title>
            <Text size="sm" c="dimmed" mb="sm">Datenrichtlinie des Mandanten, z.B. für Kunden, deren Daten das Haus nicht verlassen dürfen.</Text>
            <Stack gap="sm">
              <Radio.Group value={setting.mode} onChange={(v) => setSetting({ ...setting, mode: v })}>
                <Stack gap={6}>
                  <Radio value="default" label={`Standardverbindung verwenden${conns.find((c) => c.is_default) ? ` (${conns.find((c) => c.is_default).name})` : ''}`} />
                  <Radio value="connection" label="bestimmte Verbindung" />
                  <Radio value="off" label="KI für diesen Mandanten ausschalten" />
                </Stack>
              </Radio.Group>
              {setting.mode === 'connection' && <Select label="Verbindung" data={conns.map((c) => ({ value: c.id, label: `${c.name} (${c.hosting === 'local' ? 'lokal' : 'extern'})` }))}
                value={setting.connection_id} onChange={(v) => setSetting({ ...setting, connection_id: v })} allowDeselect={false} />}
              {setting.mode !== 'off' && <Switch label="nur lokale Modelle erlauben" description="externe Dienste werden für diesen Mandanten gesperrt" checked={!!setting.local_only}
                onChange={(e) => setSetting({ ...setting, local_only: e.currentTarget.checked })} />}
              <Textarea label="Bemerkung" placeholder="z.B. Vorgabe des Kunden gemäss Vertrag vom …" autosize minRows={2} value={setting.note ?? ''}
                onChange={(e) => setSetting({ ...setting, note: e.currentTarget.value })} />
              <Group justify="flex-end">
                <Button onClick={() => run(() => put('/api/ai/tenant-setting', setting), refresh, 'Einstellung gespeichert')}>Speichern</Button>
              </Group>
            </Stack>
          </Paper>
        </Grid.Col>
        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Paper withBorder p="md" h="100%">
            <Title order={4} mb="xs">Letzte KI-Anfragen dieses Mandanten</Title>
            <Table verticalSpacing={4} striped>
              <Table.Thead><Table.Tr><Table.Th>Zeitpunkt</Table.Th><Table.Th>Vorschlag</Table.Th><Table.Th>Modell</Table.Th><Table.Th>Tokens</Table.Th><Table.Th>Ergebnis</Table.Th></Table.Tr></Table.Thead>
              <Table.Tbody>
                {data.recent.map((r: any, i: number) => (
                  <Table.Tr key={i}>
                    <Table.Td style={{ whiteSpace: 'nowrap' }}><Text size="xs">{time(r.created_at)}</Text><Text size="xs" c="dimmed">{r.user_name}</Text></Table.Td>
                    <Table.Td><Text size="xs">{USE_CASE[r.use_case_code] ?? r.use_case_code}</Text></Table.Td>
                    <Table.Td><Text size="xs">{r.model_name ?? '–'}</Text></Table.Td>
                    <Table.Td><Text size="xs">{r.input_tokens != null ? `${r.input_tokens} / ${r.output_tokens}` : '–'}</Text></Table.Td>
                    <Table.Td>{r.status === 'ok' ? <Badge size="xs" color="teal">ok</Badge> : <Tooltip label={r.error ?? r.status} multiline w={320}><Badge size="xs" color="red">Fehler</Badge></Tooltip>}</Table.Td>
                  </Table.Tr>
                ))}
                {!data.recent.length && <Table.Tr><Table.Td colSpan={5}><Text size="sm" c="dimmed">Noch keine Anfragen</Text></Table.Td></Table.Tr>}
              </Table.Tbody>
            </Table>
          </Paper>
        </Grid.Col>
      </Grid>
      {edit !== undefined && <ConnectionModal conn={edit} onClose={() => setEdit(undefined)} onSaved={() => { setEdit(undefined); refresh(); }} />}
    </Stack>
  );
}
