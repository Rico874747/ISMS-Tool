import { useState } from 'react';
import { Badge, Button, Center, Group, Paper, PasswordInput, ScrollArea, Stack, Text, TextInput, Title, UnstyledButton } from '@mantine/core';
import { IconArrowLeft, IconBuilding, IconBuildingCommunity, IconBuildingStore, IconSearch, IconShieldLock } from '@tabler/icons-react';
import { get, post, notifyError } from '../api';
import { useApp, type Me } from '../ctx';
import { label } from '../defs';

type Tenant = { id: string; name: string; type: string; structure?: string; role: string };
const GROUPS: [string, string][] = [['consulting', 'Beratungsmandate'], ['customer', 'Eigene Organisation'], ['demo', 'Demo'], ['template', 'Vorlagen']];
const TYPE_COLOR: Record<string, string> = { consulting: 'orange', customer: 'indigo', template: 'grape', demo: 'gray' };

/** Login in zwei Schritten: Anmeldung, dann Wahl des Mandanten (bei mehr als einem) */
export function Login() {
  const { setMe } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [tenants, setTenants] = useState<Tenant[] | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const [q, setQ] = useState('');

  const enter = async (tenantId?: string) => {
    setBusy(true);
    try {
      if (tenantId) { await post('/api/auth/tenant', { tenantId }); localStorage.removeItem('isms_le'); }
      setMe(await get<Me>('/api/auth/me'));
      window.history.replaceState(null, '', '/');
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await post<{ tenantId: string; tenants: Tenant[] }>('/api/auth/login', { email, password });
      if (r.tenants?.length > 1) { setTenants(r.tenants); setLast(r.tenantId); setBusy(false); return; }
      await enter();
    } catch (err) { notifyError(err); setBusy(false); }
  };

  const header = (
    <>
      <Center><IconShieldLock size={48} color="var(--mantine-color-indigo-6)" /></Center>
      <Title order={2} ta="center" c="indigo" style={{ letterSpacing: 2 }}>LUEG</Title>
      <Text size="sm" ta="center" fw={500}>Alles im Blick. Immer einen Schritt voraus.</Text>
    </>
  );

  if (tenants) {
    const match = (t: Tenant) => !q || t.name.toLowerCase().includes(q.toLowerCase());
    const lastT = tenants.find((t) => t.id === last);
    return (
      <Center h="100vh" bg="var(--mantine-color-default-hover)">
        <Paper withBorder shadow="sm" p="xl" w={480}>
          <Stack gap="sm">
            {header}
            <Text size="sm" ta="center" mt="xs">Mandant wählen</Text>
            {lastT && !q && <Button size="md" loading={busy} leftSection={<IconBuilding size={18} />} onClick={() => enter(lastT.id)}>Weiter mit {lastT.name}</Button>}
            {tenants.length > 6 && <TextInput placeholder="Mandant suchen" leftSection={<IconSearch size={14} />} value={q} onChange={(e) => setQ(e.currentTarget.value)} autoFocus />}
            <ScrollArea.Autosize mah="50vh">
              <Stack gap={4}>
                {GROUPS.map(([type, groupLabel]) => {
                  const list = tenants.filter((t) => t.type === type && match(t));
                  if (!list.length) return null;
                  return (
                    <div key={type}>
                      <Text size="xs" c="dimmed" fw={600} tt="uppercase" mt="xs" mb={2}>{groupLabel}</Text>
                      {list.map((t) => {
                        const Icon = t.structure === 'single' ? IconBuildingStore : IconBuildingCommunity;
                        return (
                          <UnstyledButton key={t.id} w="100%" onClick={() => enter(t.id)} disabled={busy} aria-label={t.name}>
                            <Paper withBorder p="xs" style={t.id === last ? { borderColor: 'var(--mantine-color-indigo-4)' } : undefined}>
                              <Group justify="space-between" wrap="nowrap">
                                <Group gap="xs" wrap="nowrap"><Icon size={18} stroke={1.5} /><Text size="sm" fw={500}>{t.name}</Text></Group>
                                <Group gap={4} wrap="nowrap">
                                  {t.id === last && <Badge size="xs" variant="outline">zuletzt</Badge>}
                                  <Badge size="xs" variant="light" color={TYPE_COLOR[t.type]}>{t.structure === 'single' ? 'Einzelfirma' : label('tenant_type', t.type)}</Badge>
                                </Group>
                              </Group>
                            </Paper>
                          </UnstyledButton>
                        );
                      })}
                    </div>
                  );
                })}
              </Stack>
            </ScrollArea.Autosize>
            <Button variant="subtle" size="xs" leftSection={<IconArrowLeft size={14} />} onClick={() => { setTenants(null); setPassword(''); post('/api/auth/logout').catch(() => undefined); }}>
              Andere Anmeldung
            </Button>
          </Stack>
        </Paper>
      </Center>
    );
  }

  return (
    <Center h="100vh" bg="var(--mantine-color-default-hover)">
      <Paper withBorder shadow="sm" p="xl" w={380}>
        <form onSubmit={submit}>
          <Stack>
            {header}
            <Text size="xs" c="dimmed" ta="center">Informationssicherheits-Managementsystem</Text>
            <TextInput label="E-Mail" value={email} onChange={(e) => setEmail(e.currentTarget.value)} autoFocus required />
            <PasswordInput label="Passwort" value={password} onChange={(e) => setPassword(e.currentTarget.value)} required />
            <Button type="submit" loading={busy}>Anmelden</Button>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
