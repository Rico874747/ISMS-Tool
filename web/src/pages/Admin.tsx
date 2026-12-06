import { useEffect, useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { ActionIcon, Alert, Badge, Button, Checkbox, Code, Grid, Group, Modal, NumberInput, Paper, PasswordInput, Radio, Select, SimpleGrid, Stack, Stepper, Table, Text, TextInput, Title, UnstyledButton } from '@mantine/core';
import { IconBuildingCommunity, IconBuildingStore, IconPlus, IconTemplate, IconTrash } from '@tabler/icons-react';
import { useSearchParams } from 'react-router-dom';
import { useApi, post, run } from '../api';
import { useApp } from '../ctx';
import { F, O, label } from '../defs';
import { CrudPage } from '../components/CrudPage';

const ROLES = [
  { value: 'admin', label: 'Administrator' }, { value: 'ciso', label: 'CISO' },
  { value: 'editor', label: 'Bearbeiter/in' }, { value: 'reader', label: 'Nur lesen' },
];

export function Admin() {
  const { me } = useApp();
  const isAdmin = me?.role === 'admin';
  const users = useApi<any[]>(isAdmin ? '/api/admin/users' : null);
  const [u, setU] = useState<any>({ role: 'editor' });
  const [params] = useSearchParams();
  const [wizard, setWizard] = useState<null | 'new' | 'template'>(params.get('neu') && me?.role === 'admin' ? 'new' : null);
  const [pw, setPw] = useState<any>({});
  return (
    <Stack>
      <PageTitle>Benutzer und Mandanten</PageTitle>
      <Grid>
        {isAdmin && <Grid.Col span={{ base: 12, lg: 7 }}>
          <Paper withBorder p="md">
            <Title order={4} mb="sm">Benutzer dieses Mandanten</Title>
            <Table>
              <Table.Tbody>
                {(users.data ?? []).map((x) => <Table.Tr key={x.id}><Table.Td>{x.display_name}</Table.Td><Table.Td>{x.email}</Table.Td>
                  <Table.Td>{x.can_login ? ROLES.find((r) => r.value === x.role)?.label : <Text size="xs" c="dimmed">ohne Login</Text>}</Table.Td></Table.Tr>)}
              </Table.Tbody>
            </Table>
            <Title order={5} mt="md">Benutzer hinzufügen</Title>
            <Text size="xs" c="dimmed">Ein Konto gilt für alle Mandanten. Hat die Person schon ein Konto, wird sie nur aufgenommen und behält ihr Passwort.</Text>
            <Group grow align="end">
              <TextInput label="Name" value={u.displayName ?? ''} onChange={(e) => setU({ ...u, displayName: e.currentTarget.value })} />
              <TextInput label="E-Mail" value={u.email ?? ''} onChange={(e) => setU({ ...u, email: e.currentTarget.value })} />
            </Group>
            <Group grow align="end" mt="xs">
              <PasswordInput label="Startpasswort (nur für neue Konten)" value={u.password ?? ''} onChange={(e) => setU({ ...u, password: e.currentTarget.value })} />
              <Select label="Rolle" data={ROLES} value={u.role} onChange={(v) => setU({ ...u, role: v })} />
              <Button onClick={() => run(() => post('/api/admin/users', u), () => { setU({ role: 'editor' }); users.reload(); }, 'Benutzer aufgenommen')}>Hinzufügen</Button>
            </Group>
          </Paper>
        </Grid.Col>}
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Stack>
            {isAdmin && <Paper withBorder p="md">
              <Title order={4}>Mandanten</Title>
              <Text size="sm" c="dimmed" mb="sm">Jeder Mandant hat getrennte Daten. Für Beratungskunden legen Sie ein eigenes Beratungsmandat an, statt im Konzernmandanten zu arbeiten.</Text>
              <Table mb="sm">
                <Table.Tbody>
                  {me!.tenants.map((t) => <Table.Tr key={t.id}><Table.Td>{t.name}{t.id === me!.tenantId && <Badge size="xs" ml={6}>aktiv</Badge>}</Table.Td>
                    <Table.Td>{label('tenant_type', t.type)}{t.structure === 'single' ? ' · Einzelfirma' : ''}</Table.Td><Table.Td>{ROLES.find((r) => r.value === t.role)?.label}</Table.Td></Table.Tr>)}
                </Table.Tbody>
              </Table>
              <Group>
                <Button leftSection={<IconPlus size={16} />} onClick={() => setWizard('new')}>Neuer Mandant</Button>
                <Button variant="default" leftSection={<IconTemplate size={16} />} onClick={() => setWizard('template')}>Als Vorlage speichern</Button>
              </Group>
            </Paper>}
            {me?.tenant?.type === 'consulting' && <CrudPage entity="engagement" fields={F.engagement} title="Beratungsmandat" canDelete={false}
              description="Auftrag und Zeitraum dieses Mandats. Der Beraterzugang endet nicht automatisch." />}
            <Paper withBorder p="md">
              <Title order={4} mb="sm">Eigenes Passwort ändern</Title>
              <Text size="xs" c="dimmed" mb="xs">Gilt für alle Mandanten.</Text>
              <Stack gap="xs">
                <PasswordInput label="Bisheriges Passwort" value={pw.oldPassword ?? ''} onChange={(e) => setPw({ ...pw, oldPassword: e.currentTarget.value })} />
                <PasswordInput label="Neues Passwort" value={pw.newPassword ?? ''} onChange={(e) => setPw({ ...pw, newPassword: e.currentTarget.value })} />
                <Button onClick={() => run(() => post('/api/auth/password', pw), () => setPw({}), 'Passwort geändert')}>Ändern</Button>
              </Stack>
            </Paper>
          </Stack>
        </Grid.Col>
      </Grid>
      {wizard && <TenantWizard mode={wizard} onClose={() => setWizard(null)} />}
    </Stack>
  );
}


/** Assistent «Neuer Mandant»: Grundtyp (Struktur und Verhaeltnis), Organisation, Mandat, Inhalte, Personen. */
function TenantWizard({ mode, onClose }: { mode: 'new' | 'template'; onClose: () => void }) {
  const { me } = useApp();
  const templates = useApi<any[]>('/api/admin/templates').data ?? [];
  const current = me!.tenants.find((t) => t.id === me!.tenantId);
  const isTemplate = mode === 'template';
  const [step, setStep] = useState(0);
  const [f, setF] = useState<any>(isTemplate
    ? { name: `Vorlage ${current?.name ?? ''}`.trim(), type: 'template', structure: 'group', templateTenantId: me!.tenantId, copyControls: true }
    : { name: '', type: 'consulting', structure: null, templateTenantId: null, copyControls: false });
  const [main, setMain] = useState<any>({ name: '', country: 'CH', industry: '', employee_class: null });
  const [subs, setSubs] = useState<any[]>([newSub()]);
  const [eng, setEng] = useState<any>({ title: '', start_date: '', end_date: '', contact: { name: '', function: '', email: '' } });
  const [catalogs, setCatalogs] = useState<string[]>([]);
  const [license, setLicense] = useState(false);
  const [licenseNote, setLicenseNote] = useState('');
  const [people, setPeople] = useState<Contact[]>([]);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const source = templates.find((t) => t.id === (f.templateTenantId ?? me!.tenantId));
  useEffect(() => { if (isTemplate && source) setCatalogs(source.catalogs.map((c: any) => c.id)); }, [isTemplate, source?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const needsLicense = catalogs.length > 0 || f.copyControls;
  const single = f.structure === 'single';
  const consulting = f.type === 'consulting';

  // Schritte je nach Grundtyp
  const steps: { key: string; label: string }[] = isTemplate
    ? [{ key: 'inhalte', label: 'Inhalte' }]
    : [{ key: 'typ', label: 'Grundtyp' }, { key: 'org', label: single ? 'Firma' : 'Gruppe' }, ...(consulting ? [{ key: 'mandat', label: 'Mandat' }] : []),
      { key: 'inhalte', label: 'Inhalte' }, { key: 'personen', label: 'Personen' }];
  const cur = steps[Math.min(step, steps.length - 1)].key;
  const tenantName = single ? main.name : f.name;
  const problems: Record<string, string | null> = {
    typ: !f.structure ? 'Bitte Konzerngruppe oder Einzelfirma wählen' : null,
    org: single
      ? (!main.name.trim() ? 'Firmenname fehlt' : !main.country?.trim() || !main.industry?.trim() ? 'Land und Branche angeben' : null)
      : (!f.name.trim() ? 'Name der Gruppe fehlt' : !main.name.trim() ? 'Name der Holding fehlt' : !main.country?.trim() || !main.industry?.trim() ? 'Land und Branche der Holding angeben'
        : !subs.some((s) => s.name.trim()) ? 'Mindestens eine Tochtergesellschaft erfassen' : null),
    mandat: !eng.title.trim() ? 'Auftrag fehlt' : eng.start_date && eng.end_date && eng.end_date < eng.start_date ? 'Ende liegt vor dem Beginn' : null,
    inhalte: isTemplate && !f.name.trim() ? 'Name fehlt' : needsLicense && !license ? 'Bitte die Lizenz bestätigen' : null,
    personen: people.some((p) => p.login && !/^\S+@\S+\.\S+$/.test(p.email)) ? 'Für ein Login braucht es eine gültige E-Mail' : null,
  };
  const blocking = steps.map((s) => problems[s.key]).find(Boolean);

  const create = async () => {
    setBusy(true);
    const body: any = isTemplate
      ? { ...f, catalogVersionIds: catalogs, licenseConfirmed: license, licenseNote, legalEntities: ['Vorlage'] }
      : {
        name: tenantName.trim(), type: f.type, structure: f.structure, industry: main.industry, templateTenantId: f.templateTenantId, copyControls: f.copyControls,
        catalogVersionIds: catalogs, licenseConfirmed: license, licenseNote,
        main: { name: main.name.trim(), country: main.country, industry: main.industry, employee_class: main.employee_class ? Number(main.employee_class) : null },
        subsidiaries: single ? [] : subs.filter((s) => s.name.trim()).map((s) => ({ ...s, parent: s.parent === 'h' ? null : Number(s.parent),
          ownership_pct: s.ownership_pct === '' ? null : s.ownership_pct, group_importance: Number(s.group_importance), employee_class: s.employee_class ? Number(s.employee_class) : null })),
        engagement: consulting ? { title: eng.title, start_date: eng.start_date || null, end_date: eng.end_date || null, contact: eng.contact.name.trim() ? eng.contact : null } : undefined,
        contacts: people.filter((p) => p.name.trim() && !p.login).map(({ name, function: fn, email }) => ({ name, function: fn, email })),
        invites: people.filter((p) => p.login).map((p) => ({ email: p.email, displayName: p.name || p.email, role: p.role })),
      };
    await run(async () => setResult(await post('/api/admin/tenants', body)), undefined, 'Mandant angelegt');
    setBusy(false);
  };
  const switchTo = (id: string) => run(() => post('/api/auth/tenant', { tenantId: id }), () => { localStorage.removeItem('isms_le'); window.location.href = '/'; });
  const setSub = (i: number, patch: any) => setSubs(subs.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const parentOpts = (i: number) => [{ value: 'h', label: main.name || 'Holding' }, ...subs.slice(0, i).map((s, k) => ({ value: String(k), label: s.name || `Tochter ${k + 1}` }))];

  return (
    <Modal opened onClose={onClose} size={cur === 'org' && !single ? 1000 : 'xl'} title={isTemplate ? 'Mandant als Vorlage speichern' : 'Neuer Mandant'}>
      {result ? <Stack>
        <Alert color="green" title="Mandant angelegt">
          <Text size="sm">Übernommen: {Object.entries(result.copied ?? {}).filter(([k, n]) => (n as number) > 0 && COPY_LABELS[k]).map(([k, n]) => `${COPY_LABELS[k] ?? k} ${n}`).join(', ') || 'Standard-Stammdaten'}.</Text>
        </Alert>
        {result.invited?.length > 0 && <Paper withBorder p="sm">
          <Text size="sm" fw={600} mb={4}>Eingeladene Personen</Text>
          {result.invited.map((i: any) => <Text key={i.email} size="sm">{i.email} ({ROLES.find((r) => r.value === i.role)?.label}){i.initialPassword ? <> · Startpasswort <Code>{i.initialPassword}</Code></> : ' · bestehendes Konto'}</Text>)}
          <Text size="xs" c="dimmed" mt={4}>Startpasswörter werden nur jetzt angezeigt. Bitte sicher weitergeben.</Text>
        </Paper>}
        <Group justify="flex-end"><Button variant="default" onClick={() => window.location.reload()}>Schliessen</Button><Button onClick={() => switchTo(result.id)}>Zum neuen Mandanten wechseln</Button></Group>
      </Stack> : <>
        {steps.length > 1 && <Stepper active={step} onStepClick={(i) => (i < step || !steps.slice(0, i).some((s) => problems[s.key])) && setStep(i)} size="sm" mb="md">
          {steps.map((s) => <Stepper.Step key={s.key} label={s.label} />)}
        </Stepper>}

        {cur === 'typ' && <Stack>
          <Text size="sm" fw={500}>Struktur</Text>
          <SimpleGrid cols={2}>
            {[{ v: 'group', t: 'Konzerngruppe', d: 'Holding mit Tochtergesellschaften. Gewichtung und konsolidierte Gruppensicht.', icon: IconBuildingCommunity },
              { v: 'single', t: 'Einzelfirma', d: 'Eine Firma ohne Gruppenstruktur, z.B. für eine Risikoanalyse oder ein Interview.', icon: IconBuildingStore }].map((o) => (
              <UnstyledButton key={o.v} onClick={() => setF({ ...f, structure: o.v })} aria-label={o.t}>
                <Paper withBorder p="md" style={{ borderWidth: 2, borderColor: f.structure === o.v ? 'var(--mantine-color-indigo-6)' : undefined, background: f.structure === o.v ? 'var(--mantine-color-indigo-0)' : undefined, height: '100%' }}>
                  <Group gap="sm" wrap="nowrap" align="start"><o.icon size={32} stroke={1.5} />
                    <div><Text fw={700}>{o.t}</Text><Text size="sm" c="dimmed">{o.d}</Text></div></Group>
                </Paper>
              </UnstyledButton>))}
          </SimpleGrid>
          <Text size="xs" c="dimmed">Die Struktur wird beim Anlegen festgelegt und später nicht umgewandelt.</Text>
          <Radio.Group label="Verhältnis" value={f.type} onChange={(v) => setF({ ...f, type: v })}>
            <Stack gap={6} mt={4}>
              <Radio value="consulting" label="Beratungsmandat: Sie beraten diesen Kunden (Interviews, Risikoanalysen)" />
              <Radio value="customer" label="Eigene Organisation: die Organisation betreibt LUEG selbst" />
              <Radio value="demo" label="Demo: leerer Mandant zum Ausprobieren" />
            </Stack>
          </Radio.Group>
        </Stack>}

        {cur === 'org' && single && <Stack gap="sm">
          <TextInput label="Firmenname" required description="Wird Name des Mandanten und einzige Gesellschaft" value={main.name} onChange={(e) => setMain({ ...main, name: e.currentTarget.value })} />
          <Group grow>
            <TextInput label="Land" required value={main.country} onChange={(e) => setMain({ ...main, country: e.currentTarget.value })} />
            <TextInput label="Branche" required placeholder="z.B. Gemeindeverwaltung, Maschinenbau, Energieversorgung" value={main.industry} onChange={(e) => setMain({ ...main, industry: e.currentTarget.value })} />
            <Select label="Grössenklasse Mitarbeitende" description="optional, nur zur Einordnung" clearable data={['1', '2', '3']} value={main.employee_class} onChange={(v) => setMain({ ...main, employee_class: v })} />
          </Group>
        </Stack>}

        {cur === 'org' && !single && <Stack gap="sm">
          <TextInput label="Name der Gruppe" required description="Wird Name des Mandanten, z.B. «Muster Gruppe»" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
          <Text size="sm" fw={500}>Holding (Gruppenobergesellschaft)</Text>
          <Group grow>
            <TextInput label="Name" required value={main.name} onChange={(e) => setMain({ ...main, name: e.currentTarget.value })} />
            <TextInput label="Land" required value={main.country} onChange={(e) => setMain({ ...main, country: e.currentTarget.value })} />
            <TextInput label="Branche" required value={main.industry} onChange={(e) => setMain({ ...main, industry: e.currentTarget.value })} />
          </Group>
          <Text size="sm" fw={500} mt="xs">Tochtergesellschaften</Text>
          <Table verticalSpacing={4} horizontalSpacing={4} withRowBorders={false} layout="fixed">
            <Table.Thead><Table.Tr><Table.Th miw={190}>Name</Table.Th><Table.Th w={60}>Land</Table.Th><Table.Th w={130}>übergeordnet</Table.Th><Table.Th w={80}>Beteiligung %</Table.Th>
              <Table.Th w={70}>Bedeutung B</Table.Th><Table.Th w={120}>Konsolidierung</Table.Th><Table.Th w={70}>Grösse</Table.Th><Table.Th w={30} /></Table.Tr></Table.Thead>
            <Table.Tbody>
              {subs.map((s, i) => <Table.Tr key={i}>
                <Table.Td><TextInput size="xs" aria-label="Name der Tochter" value={s.name} onChange={(e) => setSub(i, { name: e.currentTarget.value })} /></Table.Td>
                <Table.Td><TextInput size="xs" value={s.country} onChange={(e) => setSub(i, { country: e.currentTarget.value })} /></Table.Td>
                <Table.Td><Select size="xs" data={parentOpts(i)} value={s.parent} onChange={(v) => setSub(i, { parent: v ?? 'h' })} allowDeselect={false} /></Table.Td>
                <Table.Td><NumberInput size="xs" min={0} max={100} value={s.ownership_pct} onChange={(v) => setSub(i, { ownership_pct: v })} /></Table.Td>
                <Table.Td><Select size="xs" data={['1', '2', '3']} value={String(s.group_importance)} onChange={(v) => setSub(i, { group_importance: v ?? '2' })} allowDeselect={false} /></Table.Td>
                <Table.Td><Select size="xs" data={O.consolidation} value={s.consolidation} onChange={(v) => setSub(i, { consolidation: v ?? 'full' })} allowDeselect={false} /></Table.Td>
                <Table.Td><Select size="xs" clearable data={['1', '2', '3']} value={s.employee_class} onChange={(v) => setSub(i, { employee_class: v })} /></Table.Td>
                <Table.Td><ActionIcon variant="subtle" color="red" disabled={subs.length === 1} onClick={() => setSubs(subs.filter((_, k) => k !== i))} aria-label="Tochter entfernen"><IconTrash size={14} /></ActionIcon></Table.Td>
              </Table.Tr>)}
            </Table.Tbody>
          </Table>
          <Group><Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setSubs([...subs, newSub()])}>Gesellschaft</Button></Group>
          <Text size="xs" c="dimmed">Bedeutung B: 1 unterstützend, 2 wichtig, 3 geschäftskritisch. Sie gewichtet die konsolidierte Gruppensicht.</Text>
        </Stack>}

        {cur === 'mandat' && <Stack gap="sm">
          <TextInput label="Auftrag" required placeholder="z.B. Gap-Analyse ISO 27001 oder Risikoanalyse 2027" value={eng.title} onChange={(e) => setEng({ ...eng, title: e.currentTarget.value })} />
          <Group grow>
            <TextInput label="Beginn" type="date" value={eng.start_date} onChange={(e) => setEng({ ...eng, start_date: e.currentTarget.value })} />
            <TextInput label="Geplantes Ende" type="date" description="Der Beraterzugang endet dadurch nicht automatisch" value={eng.end_date} onChange={(e) => setEng({ ...eng, end_date: e.currentTarget.value })} />
          </Group>
          <Text size="sm" fw={500}>Ansprechperson beim Kunden <Text span size="xs" c="dimmed">(optional, wird als Person ohne Login erfasst)</Text></Text>
          <Group grow>
            <TextInput label="Name" value={eng.contact.name} onChange={(e) => setEng({ ...eng, contact: { ...eng.contact, name: e.currentTarget.value } })} />
            <TextInput label="Funktion" value={eng.contact.function} onChange={(e) => setEng({ ...eng, contact: { ...eng.contact, function: e.currentTarget.value } })} />
            <TextInput label="E-Mail" value={eng.contact.email} onChange={(e) => setEng({ ...eng, contact: { ...eng.contact, email: e.currentTarget.value } })} />
          </Group>
        </Stack>}

        {cur === 'inhalte' && <Stack>
          {isTemplate && <TextInput label="Name der Vorlage" required value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />}
          <Select label="Stammdaten" description="Skalen, Risikomodell, Schutzbedarf-Dimensionen, Gruppen und Klassen, Rollen, Gefährdungen, Szenarien"
            data={[{ value: '', label: 'Standard-Stammdaten des Tools' }, ...templates.map((t) => ({ value: t.id, label: `Kopie von ${t.name} (${label('tenant_type', t.type)})` }))]}
            value={f.templateTenantId ?? ''} onChange={(v) => { setF({ ...f, templateTenantId: v || null, copyControls: v ? f.copyControls : false }); setCatalogs([]); }} allowDeselect={false} />
          <div>
            <Text size="sm" fw={500}>Kataloge übernehmen{source ? ` (aus ${source.name})` : ''}</Text>
            {!source?.catalogs.length && <Text size="sm" c="dimmed">Keine Kataloge vorhanden.</Text>}
            {source?.catalogs.map((c: any) => <Checkbox key={c.id} mt={6} label={`${c.name} ${c.version} (${c.controls} Anforderungen)`} checked={catalogs.includes(c.id)}
              onChange={(e) => setCatalogs(e.currentTarget.checked ? [...catalogs, c.id] : catalogs.filter((x) => x !== c.id))} />)}
          </div>
          {f.templateTenantId && <Checkbox label={`Controls, Akzeptanzkriterien, Anwendbarkeitsregeln und Checklisten-Vorlagen übernehmen (${source?.controls ?? 0} Controls)`}
            checked={f.copyControls} onChange={(e) => setF({ ...f, copyControls: e.currentTarget.checked })} />}
          <Text size="sm" c="dimmed">Gefährdungskatalog: BSI elementare Gefährdungen G 0 (Standard, immer dabei).</Text>
          {needsLicense && <Alert color="yellow" title="Lizenz">
            <Checkbox label="Ich bestätige, dass unsere Lizenz die Nutzung dieser Normtexte für diesen Mandanten abdeckt." checked={license} onChange={(e) => setLicense(e.currentTarget.checked)} />
            <TextInput mt="xs" size="xs" label="Lizenzquelle" placeholder="z.B. Firmenlizenz ISO/IEC 27002:2022" value={licenseNote} onChange={(e) => setLicenseNote(e.currentTarget.value)} />
          </Alert>}
        </Stack>}

        {cur === 'personen' && <Stack gap="xs">
          <Text size="sm" c="dimmed">Kontakte beim Kunden als Interviewpartner oder Aufgabenträger erfassen. Mit «Login» erhält die Person ein Konto (Startpasswort). Sie selbst sind automatisch Administrator.</Text>
          {people.map((p, n) => <Group key={n} align="end" wrap="nowrap">
            <TextInput size="xs" label="Name" style={{ flex: 2 }} value={p.name} onChange={(e) => setPeople(people.map((x, k) => (k === n ? { ...x, name: e.currentTarget.value } : x)))} />
            <TextInput size="xs" label="Funktion" style={{ flex: 2 }} value={p.function} onChange={(e) => setPeople(people.map((x, k) => (k === n ? { ...x, function: e.currentTarget.value } : x)))} />
            <TextInput size="xs" label="E-Mail" style={{ flex: 2 }} value={p.email} onChange={(e) => setPeople(people.map((x, k) => (k === n ? { ...x, email: e.currentTarget.value } : x)))} />
            <Checkbox size="xs" mb={6} label="Login" checked={p.login} onChange={(e) => { const c = e.currentTarget.checked; setPeople(people.map((x, k) => (k === n ? { ...x, login: c } : x))); }} />
            {p.login && <Select size="xs" w={130} label="Rolle" data={ROLES} value={p.role} onChange={(v) => setPeople(people.map((x, k) => (k === n ? { ...x, role: v ?? 'editor' } : x)))} allowDeselect={false} />}
            <ActionIcon variant="subtle" color="red" mb={4} onClick={() => setPeople(people.filter((_, k) => k !== n))} aria-label="Person entfernen"><IconTrash size={14} /></ActionIcon>
          </Group>)}
          <Group><Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setPeople([...people, { name: '', function: '', email: '', login: false, role: 'editor' }])}>Person</Button></Group>
        </Stack>}

        <Group justify="space-between" mt="lg">
          <Button variant="default" disabled={step === 0} onClick={() => setStep(step - 1)}>Zurück</Button>
          <Group gap="xs">
            {problems[cur] && <Text size="xs" c="dimmed">{problems[cur]}</Text>}
            {step < steps.length - 1 ? <Button disabled={!!problems[cur]} onClick={() => setStep(step + 1)}>Weiter</Button>
              : <Button loading={busy} disabled={!!blocking} onClick={create}>{isTemplate ? 'Vorlage speichern' : 'Mandant anlegen'}</Button>}
          </Group>
        </Group>
      </>}
    </Modal>
  );
}

interface Contact { name: string; function: string; email: string; login: boolean; role: string }
const newSub = () => ({ name: '', country: 'CH', parent: 'h', ownership_pct: 100, group_importance: '2', consolidation: 'full', employee_class: null });

const COPY_LABELS: Record<string, string> = {
  scale: 'Skalen', risk_model: 'Risikomodell', classification_dimension: 'Schutzbedarf-Dimensionen', org_role: 'Rollen', asset_group: 'Gruppen', asset_class: 'Klassen',
  asset_field_definition: 'Zusatzfelder', hazard: 'Gefährdungen', scenario_template: 'Szenarien', framework_version: 'Kataloge', requirement: 'Anforderungen',
  control: 'Controls', acceptance_criterion: 'Akzeptanzkriterien', control_applicability_rule: 'Regeln',
};
