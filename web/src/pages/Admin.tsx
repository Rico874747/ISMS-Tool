import { useEffect, useState } from 'react';
import { ActionIcon, Alert, Badge, Button, Checkbox, Code, Grid, Group, Modal, Paper, PasswordInput, Radio, Select, Stack, Stepper, Table, TagsInput, Text, TextInput, Title } from '@mantine/core';
import { IconPlus, IconTemplate, IconTrash } from '@tabler/icons-react';
import { useApi, post, run } from '../api';
import { useApp } from '../ctx';
import { label } from '../defs';

const ROLES = [
  { value: 'admin', label: 'Administrator' }, { value: 'ciso', label: 'CISO' },
  { value: 'editor', label: 'Bearbeiter/in' }, { value: 'reader', label: 'Nur lesen' },
];

export function Admin() {
  const { me } = useApp();
  const isAdmin = me?.role === 'admin';
  const users = useApi<any[]>(isAdmin ? '/api/admin/users' : null);
  const [u, setU] = useState<any>({ role: 'editor' });
  const [wizard, setWizard] = useState<null | 'new' | 'template'>(null);
  const [pw, setPw] = useState<any>({});
  return (
    <Stack>
      <Title order={2}>Benutzer und Mandanten</Title>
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
                    <Table.Td>{label('tenant_type', t.type)}</Table.Td><Table.Td>{ROLES.find((r) => r.value === t.role)?.label}</Table.Td></Table.Tr>)}
                </Table.Tbody>
              </Table>
              <Group>
                <Button leftSection={<IconPlus size={16} />} onClick={() => setWizard('new')}>Neuer Mandant</Button>
                <Button variant="default" leftSection={<IconTemplate size={16} />} onClick={() => setWizard('template')}>Als Vorlage speichern</Button>
              </Group>
            </Paper>}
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

interface Invite { email: string; displayName: string; role: string }

/** Assistent «Neuer Mandant»: Typ, Vorlage und Kataloge (mit Lizenzbestätigung), Gesellschaften, Einladungen. */
function TenantWizard({ mode, onClose }: { mode: 'new' | 'template'; onClose: () => void }) {
  const { me } = useApp();
  const templates = useApi<any[]>('/api/admin/templates').data ?? [];
  const current = me!.tenants.find((t) => t.id === me!.tenantId);
  const [step, setStep] = useState(0);
  const [f, setF] = useState<any>(mode === 'template'
    ? { name: `Vorlage ${current?.name ?? ''}`.trim(), type: 'template', templateTenantId: me!.tenantId, copyControls: true, legalEntities: ['Vorlage'] }
    : { name: '', type: 'consulting', templateTenantId: null, copyControls: false, legalEntities: [] });
  const [catalogs, setCatalogs] = useState<string[]>([]);
  const [license, setLicense] = useState(false);
  const [licenseNote, setLicenseNote] = useState('');
  const [invites, setInvites] = useState<Invite[]>([]);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  // Kataloge stammen aus der Vorlage, ohne Vorlage aus dem aktuellen Mandanten
  const source = templates.find((t) => t.id === (f.templateTenantId ?? me!.tenantId));
  useEffect(() => { if (mode === 'template' && source) setCatalogs(source.catalogs.map((c: any) => c.id)); }, [mode, source?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const needsLicense = catalogs.length > 0 || f.copyControls;
  const create = async () => {
    setBusy(true);
    await run(async () => setResult(await post('/api/admin/tenants', {
      ...f, catalogVersionIds: catalogs, licenseConfirmed: license, licenseNote, invites: invites.filter((i) => i.email.trim()),
      legalEntities: f.legalEntities.length ? f.legalEntities : [f.name],
    })), undefined, 'Mandant angelegt');
    setBusy(false);
  };
  const switchTo = (id: string) => run(() => post('/api/auth/tenant', { tenantId: id }), () => { localStorage.removeItem('isms_le'); window.location.href = '/'; });

  return (
    <Modal opened onClose={onClose} size="xl" title={mode === 'template' ? 'Mandant als Vorlage speichern' : 'Neuer Mandant'}>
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
        <Stepper active={step} onStepClick={setStep} size="sm" mb="md">
          <Stepper.Step label="Mandant" />
          <Stepper.Step label="Vorlage und Kataloge" />
          <Stepper.Step label="Gesellschaften" />
          <Stepper.Step label="Einladungen" />
        </Stepper>
        {step === 0 && <Stack>
          <TextInput label="Name" required placeholder="z.B. Muster Gemeinde" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
          <Radio.Group label="Typ" value={f.type} onChange={(v) => setF({ ...f, type: v })}>
            <Stack gap={6} mt={4}>
              <Radio value="consulting" label="Beratungsmandat: Sie arbeiten als Beraterin oder Berater für einen Kunden (Interviews, Risikoanalysen)" />
              <Radio value="customer" label="Kunde: Organisation, die das Tool selbst betreibt" />
              <Radio value="template" label="Vorlage: Stammdaten, Kataloge und Controls zum Wiederverwenden" />
            </Stack>
          </Radio.Group>
        </Stack>}
        {step === 1 && <Stack>
          <Select label="Stammdaten" description="Skalen, Risikomodell, Schutzbedarf-Dimensionen, Gruppen und Klassen, Rollen, Gefährdungen, Szenarien"
            data={[{ value: '', label: 'Standard-Stammdaten des Tools' }, ...templates.map((t) => ({ value: t.id, label: `Kopie von ${t.name} (${label('tenant_type', t.type)})` }))]}
            value={f.templateTenantId ?? ''} onChange={(v) => { setF({ ...f, templateTenantId: v || null, copyControls: v ? f.copyControls : false }); setCatalogs([]); }} allowDeselect={false} />
          <div>
            <Text size="sm" fw={500}>Kataloge übernehmen{source ? ` (aus ${source.name})` : ''}</Text>
            {!source?.catalogs.length && <Text size="sm" c="dimmed">Keine Kataloge vorhanden.</Text>}
            {source?.catalogs.map((c: any) => <Checkbox key={c.id} mt={6} label={`${c.name} ${c.version} (${c.controls} Anforderungen)`} checked={catalogs.includes(c.id)}
              onChange={(e) => setCatalogs(e.currentTarget.checked ? [...catalogs, c.id] : catalogs.filter((x) => x !== c.id))} />)}
          </div>
          {f.templateTenantId && <Checkbox label={`Controls, Akzeptanzkriterien und Anwendbarkeitsregeln übernehmen (${source?.controls ?? 0} Controls)`}
            checked={f.copyControls} onChange={(e) => setF({ ...f, copyControls: e.currentTarget.checked })} />}
          {needsLicense && <Alert color="yellow" title="Lizenz">
            <Checkbox label="Ich bestätige, dass unsere Lizenz die Nutzung dieser Normtexte für diesen Mandanten abdeckt." checked={license} onChange={(e) => setLicense(e.currentTarget.checked)} />
            <TextInput mt="xs" size="xs" label="Lizenzquelle" placeholder="z.B. Firmenlizenz ISO/IEC 27002:2022, SNV-Bestellnummer" value={licenseNote} onChange={(e) => setLicenseNote(e.currentTarget.value)} />
          </Alert>}
        </Stack>}
        {step === 2 && <Stack>
          <TagsInput label="Gesellschaften" description="Die erste ist die Holding bzw. die einzige Gesellschaft. Enter nach jedem Namen."
            placeholder={f.name || 'Name eingeben'} value={f.legalEntities} onChange={(v) => setF({ ...f, legalEntities: v })} />
          {!f.legalEntities.length && <Text size="sm" c="dimmed">Ohne Angabe wird eine Gesellschaft mit dem Mandantennamen angelegt.</Text>}
        </Stack>}
        {step === 3 && <Stack gap="xs">
          <Text size="sm" c="dimmed">Ansprechpersonen beim Kunden einladen (optional). Neue Konten erhalten ein Startpasswort. Sie selbst sind automatisch Administrator.</Text>
          {invites.map((i, n) => <Group key={n} align="end" grow>
            <TextInput size="xs" label="E-Mail" value={i.email} onChange={(e) => setInvites(invites.map((x, k) => k === n ? { ...x, email: e.currentTarget.value } : x))} />
            <TextInput size="xs" label="Name" value={i.displayName} onChange={(e) => setInvites(invites.map((x, k) => k === n ? { ...x, displayName: e.currentTarget.value } : x))} />
            <Select size="xs" label="Rolle" data={ROLES} value={i.role} onChange={(v) => setInvites(invites.map((x, k) => k === n ? { ...x, role: v ?? 'editor' } : x))} allowDeselect={false} />
            <ActionIcon variant="subtle" color="red" maw={30} onClick={() => setInvites(invites.filter((_, k) => k !== n))}><IconTrash size={14} /></ActionIcon>
          </Group>)}
          <Group><Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={() => setInvites([...invites, { email: '', displayName: '', role: 'editor' }])}>Person einladen</Button></Group>
        </Stack>}
        <Group justify="space-between" mt="lg">
          <Button variant="default" disabled={step === 0} onClick={() => setStep(step - 1)}>Zurück</Button>
          {step < 3 ? <Button disabled={!f.name.trim()} onClick={() => setStep(step + 1)}>Weiter</Button>
            : <Button loading={busy} disabled={!f.name.trim() || (needsLicense && !license)} onClick={create}>Mandant anlegen</Button>}
        </Group>
        {step === 3 && needsLicense && !license && <Text size="xs" c="red" ta="right" mt={4}>Bitte im Schritt «Vorlage und Kataloge» die Lizenz bestätigen.</Text>}
      </>}
    </Modal>
  );
}

const COPY_LABELS: Record<string, string> = {
  scale: 'Skalen', risk_model: 'Risikomodell', classification_dimension: 'Schutzbedarf-Dimensionen', org_role: 'Rollen', asset_group: 'Gruppen', asset_class: 'Klassen',
  asset_field_definition: 'Zusatzfelder', hazard: 'Gefährdungen', scenario_template: 'Szenarien', framework_version: 'Kataloge', requirement: 'Anforderungen',
  control: 'Controls', acceptance_criterion: 'Akzeptanzkriterien', control_applicability_rule: 'Regeln',
};
