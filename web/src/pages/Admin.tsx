import { useState } from 'react';
import { Button, Grid, Group, Paper, PasswordInput, Select, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { useApi, post, run } from '../api';
import { useApp } from '../ctx';

const ROLES = [
  { value: 'admin', label: 'Administrator' }, { value: 'ciso', label: 'CISO' },
  { value: 'editor', label: 'Bearbeiter/in' }, { value: 'reader', label: 'Nur lesen' },
];

export function Admin() {
  const { me } = useApp();
  const isAdmin = me?.role === 'admin';
  const users = useApi<any[]>(isAdmin ? '/api/admin/users' : null);
  const [u, setU] = useState<any>({ role: 'editor' });
  const [tenant, setTenant] = useState('');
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
                {(users.data ?? []).map((x) => <Table.Tr key={x.id}><Table.Td>{x.display_name}</Table.Td><Table.Td>{x.email}</Table.Td><Table.Td>{ROLES.find((r) => r.value === x.role)?.label}</Table.Td></Table.Tr>)}
              </Table.Tbody>
            </Table>
            <Title order={5} mt="md">Benutzer hinzufügen</Title>
            <Group grow align="end">
              <TextInput label="Name" value={u.displayName ?? ''} onChange={(e) => setU({ ...u, displayName: e.currentTarget.value })} />
              <TextInput label="E-Mail" value={u.email ?? ''} onChange={(e) => setU({ ...u, email: e.currentTarget.value })} />
            </Group>
            <Group grow align="end" mt="xs">
              <PasswordInput label="Startpasswort (mind. 8 Zeichen)" value={u.password ?? ''} onChange={(e) => setU({ ...u, password: e.currentTarget.value })} />
              <Select label="Rolle" data={ROLES} value={u.role} onChange={(v) => setU({ ...u, role: v })} />
              <Button onClick={() => run(() => post('/api/admin/users', u), () => { setU({ role: 'editor' }); users.reload(); }, 'Benutzer angelegt')}>Hinzufügen</Button>
            </Group>
          </Paper>
        </Grid.Col>}
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Stack>
            {isAdmin && <Paper withBorder p="md">
              <Title order={4}>Neuer Mandant (Kunde)</Title>
              <Text size="sm" c="dimmed" mb="sm">Jeder Mandant hat getrennte Daten und eigene Stammdaten.</Text>
              <Group align="end"><TextInput label="Name" value={tenant} onChange={(e) => setTenant(e.currentTarget.value)} style={{ flex: 1 }} />
                <Button disabled={!tenant} onClick={() => run(() => post('/api/admin/tenants', { name: tenant }), () => { window.location.reload(); }, 'Mandant angelegt')}>Anlegen</Button></Group>
            </Paper>}
            <Paper withBorder p="md">
              <Title order={4} mb="sm">Eigenes Passwort ändern</Title>
              <Stack gap="xs">
                <PasswordInput label="Bisheriges Passwort" value={pw.oldPassword ?? ''} onChange={(e) => setPw({ ...pw, oldPassword: e.currentTarget.value })} />
                <PasswordInput label="Neues Passwort" value={pw.newPassword ?? ''} onChange={(e) => setPw({ ...pw, newPassword: e.currentTarget.value })} />
                <Button onClick={() => run(() => post('/api/auth/password', pw), () => setPw({}), 'Passwort geändert')}>Ändern</Button>
              </Stack>
            </Paper>
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
