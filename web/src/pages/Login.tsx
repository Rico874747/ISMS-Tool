import { useState } from 'react';
import { Button, Center, Paper, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconShieldLock } from '@tabler/icons-react';
import { get, post, notifyError } from '../api';
import { useApp, type Me } from '../ctx';

export function Login() {
  const { setMe } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post('/api/auth/login', { email, password });
      setMe(await get<Me>('/api/auth/me'));
      window.history.replaceState(null, '', '/');
    } catch (err) { notifyError(err); } finally { setBusy(false); }
  };
  return (
    <Center h="100vh" bg="gray.1">
      <Paper withBorder shadow="sm" p="xl" w={380}>
        <form onSubmit={submit}>
          <Stack>
            <Center><IconShieldLock size={48} color="var(--mantine-color-indigo-6)" /></Center>
            <Title order={2} ta="center" c="indigo" style={{ letterSpacing: 2 }}>LUEG</Title>
            <Text size="sm" ta="center" fw={500}>Alles im Blick. Immer einen Schritt voraus.</Text>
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
