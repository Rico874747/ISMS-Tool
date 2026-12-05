import { useEffect, type ReactNode } from 'react';
import { AppShell, Burger, Group, NavLink, Select, Text, Menu, Button, ScrollArea, Badge } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useLocation, useNavigate } from 'react-router-dom';
import { IconDashboard, IconBox, IconAlertTriangle, IconHeartbeat, IconShieldCheck, IconBook, IconChecklist, IconSettings, IconUser, IconLogout, IconUsers, IconGridDots, IconBuilding, IconMessages, IconTable, IconSparkles, IconRadar } from '@tabler/icons-react';
import { label } from '../defs';
import { useApp } from '../ctx';
import { post, run } from '../api';
import { useRef } from '../components/fields';

const NAV = [
  { to: '/', label: 'Übersicht', icon: IconDashboard },
  { to: '/schutzobjekte', label: 'Schutzobjekte', icon: IconBox },
  { to: '/controls', label: 'Controls', icon: IconShieldCheck },
  { to: '/risiken', label: 'Risiken', icon: IconAlertTriangle },
  { to: '/bia', label: 'BIA', icon: IconHeartbeat },
  { to: '/interviews', label: 'Interviews', icon: IconMessages },
  { to: '/assessments', label: 'Assessments', icon: IconRadar },
  { to: '/massnahmen', label: 'Massnahmen', icon: IconChecklist },
  { to: '/kataloge', label: 'Kataloge und SoA', icon: IconBook },
  { to: '/erfuellungsmatrix', label: 'Erfüllungsmatrix', icon: IconGridDots },
  { to: '/gefaehrdungsmatrix', label: 'Gefährdungsmatrix', icon: IconTable },
  { to: '/stammdaten', label: 'Stammdaten', icon: IconSettings },
];

const TENANT_GROUPS: [string, string][] = [['customer', 'Eigene Organisation'], ['consulting', 'Beratungsmandate'], ['template', 'Vorlagen'], ['demo', 'Demo']];
const TYPE_COLOR: Record<string, string> = { consulting: 'orange', template: 'grape', demo: 'gray' };

export function Layout({ children }: { children: ReactNode }) {
  const [opened, { toggle }] = useDisclosure();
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
    <AppShell header={{ height: 56 }} navbar={{ width: 230, breakpoint: 'sm', collapsed: { mobile: !opened } }} padding="md">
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
            {tenant?.structure !== 'single' && <Select size="xs" w={260} placeholder="Alle Gesellschaften (konsolidiert)" clearable
              data={entities.map((e) => ({ value: e.id, label: e.name }))} value={le} onChange={setLe} />}
            <Menu>
              <Menu.Target><Button variant="subtle" size="xs" leftSection={<IconUser size={14} />}>{me?.user.display_name}</Button></Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>{me?.user.email} · {me?.role}</Menu.Label>
                <Menu.Item leftSection={<IconUsers size={14} />} onClick={() => nav('/verwaltung')}>Benutzer und Mandanten</Menu.Item>
                {me?.role === 'admin' && <Menu.Item leftSection={<IconSparkles size={14} />} onClick={() => nav('/verwaltung/ki')}>KI-Einstellungen</Menu.Item>}
                <Menu.Item leftSection={<IconLogout size={14} />} onClick={logout}>Abmelden</Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="xs">
        <ScrollArea>
          {NAV.map((n) => (
            <NavLink key={n.to} label={n.label} leftSection={<n.icon size={18} />}
              active={n.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(n.to)}
              onClick={() => { nav(n.to); if (opened) toggle(); }} />
          ))}
        </ScrollArea>
      </AppShell.Navbar>
      <AppShell.Main bg="gray.0">{children}</AppShell.Main>
    </AppShell>
  );
}
