import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppShell, Burger, Group, NavLink, Select, Text, Menu, Button, ScrollArea, Badge, Tooltip, Divider, Stack, Modal, TextInput, UnstyledButton, Kbd } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useLocation, useNavigate } from 'react-router-dom';
import { IconUser, IconLogout, IconUsers, IconBuilding, IconSparkles, IconSettings, IconSearch, IconStarFilled, IconPalette } from '@tabler/icons-react';
import { label } from '../defs';
import { useApp } from '../ctx';
import { post, run } from '../api';
import { useRef } from '../components/fields';
import { MODULES, SETTINGS_MODULE, type Module } from '../modules';
import { useUi } from '../ui';

/** sichtbare Funktionen in Benutzer-Reihenfolge: Favoriten zuerst; Mandanten-Vorgabe und eigene Auswahl ausgeblendet */
export function useVisibleModules() {
  const { ui, tenantHidden } = useUi();
  return useMemo(() => {
    const order = ui.nav.order;
    const sorted = [...MODULES].sort((a, b) => {
      const ia = order.indexOf(a.key), ib = order.indexOf(b.key);
      return (ia < 0 ? 1000 + MODULES.indexOf(a) : ia) - (ib < 0 ? 1000 + MODULES.indexOf(b) : ib);
    });
    const visible = sorted.filter((m) => !tenantHidden.includes(m.key) && !ui.nav.hidden.includes(m.key));
    return { favorites: visible.filter((m) => ui.nav.favorites.includes(m.key)), others: visible.filter((m) => !ui.nav.favorites.includes(m.key)), all: sorted };
  }, [ui.nav, tenantHidden]);
}

function Item({ m, narrow, fav, onGo }: { m: Module; narrow: boolean; fav?: boolean; onGo: () => void }) {
  const nav = useNavigate();
  const loc = useLocation();
  const active = m.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(m.to) || (m.key === 'einstellungen' && loc.pathname.startsWith('/verwaltung'));
  const link = <NavLink label={narrow ? undefined : m.label} leftSection={<m.icon size={20} />} active={active} aria-label={m.label}
    rightSection={fav && !narrow ? <IconStarFilled size={11} color="var(--mantine-color-yellow-6)" /> : undefined}
    onClick={() => { nav(m.to); onGo(); }} styles={narrow ? { root: { justifyContent: 'center', paddingInline: 8 }, section: { marginInlineEnd: 0 } } : undefined} />;
  return narrow ? <Tooltip label={m.label} position="right" withArrow>{link}</Tooltip> : link;
}

/** Schnellsuche: alle Funktionen (auch ausgeblendete) und Einstellungen */
function QuickSearch({ opened, onClose, tenantHidden }: { opened: boolean; onClose: () => void; tenantHidden: string[] }) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const extra: Module[] = [
    { ...SETTINGS_MODULE, key: 'darstellung', to: '/einstellungen', label: 'Darstellung (Thema, Dichte, Schrift)' },
    { ...SETTINGS_MODULE, key: 'menue', to: '/einstellungen/menue', label: 'Menü anpassen (Favoriten, Ein-/Ausblenden)' },
    { ...SETTINGS_MODULE, key: 'ki', to: '/verwaltung/ki', label: 'KI-Einstellungen', description: 'nur Administration' },
    { ...SETTINGS_MODULE, key: 'benutzer', to: '/verwaltung', label: 'Benutzer und Mandanten', description: 'Verwaltung' },
    { ...MODULES.find((m) => m.key === 'stammdaten')!, key: 'berichtsvorlagen', to: '/stammdaten/berichte', label: 'Berichtsvorlagen', description: 'Stammdaten › Berichte' },
  ];
  const list = [...MODULES.filter((m) => !tenantHidden.includes(m.key)), ...extra];
  const t = q.trim().toLowerCase();
  const hits = t ? list.filter((m) => `${m.label} ${m.description}`.toLowerCase().includes(t)) : list;
  const go = (m?: Module) => { if (!m) return; nav(m.to); setQ(''); setSel(0); onClose(); };
  return (
    <Modal opened={opened} onClose={() => { setQ(''); onClose(); }} withCloseButton={false} size="lg" padding="xs" yOffset="10vh">
      <TextInput autoFocus size="md" leftSection={<IconSearch size={16} />} placeholder="Funktion suchen …" value={q}
        onChange={(e) => { setQ(e.currentTarget.value); setSel(0); }}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); } else if (e.key === 'Enter') go(hits[sel]); }} />
      <Stack gap={2} mt="xs" mah={420} style={{ overflowY: 'auto' }}>
        {hits.map((m, i) => (
          <UnstyledButton key={m.key + m.to} onClick={() => go(m)} onMouseEnter={() => setSel(i)} p={8} style={{ borderRadius: 6, background: i === sel ? 'var(--mantine-color-default-hover)' : undefined }}>
            <Group gap="sm" wrap="nowrap"><m.icon size={18} /><div><Text size="sm" fw={500}>{m.label}</Text><Text size="xs" c="dimmed">{m.description}</Text></div></Group>
          </UnstyledButton>
        ))}
        {!hits.length && <Text size="sm" c="dimmed" p="sm">Nichts gefunden</Text>}
      </Stack>
    </Modal>
  );
}

const TENANT_GROUPS: [string, string][] = [['customer', 'Eigene Organisation'], ['consulting', 'Beratungsmandate'], ['template', 'Vorlagen'], ['demo', 'Demo']];
const TYPE_COLOR: Record<string, string> = { consulting: 'orange', template: 'grape', demo: 'gray' };

export function Layout({ children }: { children: ReactNode }) {
  const [opened, { toggle }] = useDisclosure();
  const { ui, tenantHidden } = useUi();
  const { favorites, others } = useVisibleModules();
  const [hover, setHover] = useState(false);
  const [search, setSearch] = useState(false);
  const narrow = ui.nav.mode === 'icons' || (ui.nav.mode === 'auto' && !hover);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const { me, le, setLe } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const entities = useRef('legal_entity');
  const tenant = me?.tenants.find((t) => t.id === me.tenantId);
  // gespeicherte Gesellschaft eines anderen Mandanten oder einer alten Datenbank verwerfen
  useEffect(() => { if (le && entities.length && !entities.some((e) => e.id === le)) setLe(null); }, [entities, le]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchTenant = (id: string) => run(() => post('/api/auth/tenant', { tenantId: id }), () => { setLe(null); window.location.href = '/'; });
  const logout = () => run(() => post('/api/auth/logout'), () => { window.location.href = '/login'; });

  return (
    <AppShell header={{ height: 56 }} navbar={{ width: narrow ? 64 : 230, breakpoint: 'sm', collapsed: { mobile: !opened } }} padding="md" transitionDuration={150}>
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between">
          <Group>
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
            <div style={{ lineHeight: 1.1 }}><Text fw={800} c="indigo" size="lg" style={{ letterSpacing: 1.5 }}>LUEG</Text>
              <Text size="10px" c="dimmed" visibleFrom="md">Alles im Blick. Immer einen Schritt voraus.</Text></div>
            {me && <Select size="xs" w={250} leftSection={<IconBuilding size={14} />} aria-label="Mandant" searchable={me.tenants.length > 6}
              data={TENANT_GROUPS.map(([type, groupLabel]) => ({ group: groupLabel, items: me.tenants.filter((t) => t.type === type).map((t) => ({ value: t.id, label: t.name })) })).filter((g) => g.items.length)}
              value={me.tenantId} onChange={(v) => v && v !== me.tenantId && switchTenant(v)} allowDeselect={false} />}
            {tenant && tenant.type !== 'customer' && <Badge variant="light" color={TYPE_COLOR[tenant.type] ?? 'gray'}>{label('tenant_type', tenant.type)}</Badge>}
          </Group>
          <Group>
            <Tooltip label="Schnellsuche (Ctrl+K)"><Button variant="default" size="xs" leftSection={<IconSearch size={14} />} rightSection={<Kbd size="xs">Ctrl K</Kbd>} onClick={() => setSearch(true)} visibleFrom="md">Suchen</Button></Tooltip>
            {tenant?.structure !== 'single' && <Select size="xs" w={260} placeholder="Alle Gesellschaften (konsolidiert)" clearable
              data={entities.map((e) => ({ value: e.id, label: e.name }))} value={le} onChange={setLe} />}
            <Menu>
              <Menu.Target><Button variant="subtle" size="xs" leftSection={<IconUser size={14} />}>{me?.user.display_name}</Button></Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>{me?.user.email} · {me?.role}</Menu.Label>
                <Menu.Item leftSection={<IconPalette size={14} />} onClick={() => nav('/einstellungen')}>Darstellung und Menü</Menu.Item>
                <Menu.Item leftSection={<IconUsers size={14} />} onClick={() => nav('/verwaltung')}>Benutzer und Mandanten</Menu.Item>
                {me?.role === 'admin' && <Menu.Item leftSection={<IconSparkles size={14} />} onClick={() => nav('/verwaltung/ki')}>KI-Einstellungen</Menu.Item>}
                <Menu.Item leftSection={<IconLogout size={14} />} onClick={logout}>Abmelden</Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="xs" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
        <AppShell.Section grow component={ScrollArea}>
          {favorites.length > 0 && !narrow && <Text size="xs" c="dimmed" fw={600} px="xs" pt={2} pb={2}>Favoriten</Text>}
          {favorites.map((m) => <Item key={m.key} m={m} narrow={narrow} fav onGo={() => { if (opened) toggle(); }} />)}
          {favorites.length > 0 && <Divider my={6} />}
          {others.map((m) => <Item key={m.key} m={m} narrow={narrow} onGo={() => { if (opened) toggle(); }} />)}
        </AppShell.Section>
        <AppShell.Section><Divider my={6} /><Item m={SETTINGS_MODULE} narrow={narrow} onGo={() => { if (opened) toggle(); }} /></AppShell.Section>
      </AppShell.Navbar>
      <AppShell.Main bg="var(--mantine-color-default-hover)">{children}</AppShell.Main>
      <QuickSearch opened={search} onClose={() => setSearch(false)} tenantHidden={tenantHidden} />
    </AppShell>
  );
}
