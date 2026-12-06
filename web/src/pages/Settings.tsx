import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ActionIcon, Badge, Group, Paper, SegmentedControl, Select, SimpleGrid, Stack, Switch, Table, Tabs, Text, Tooltip, UnstyledButton, NumberInput } from '@mantine/core';
import {
  IconArrowDown, IconArrowUp, IconBuildingCommunity, IconDatabase, IconDeviceDesktop, IconFileDescription, IconGripVertical, IconLayoutSidebarLeftCollapse, IconLayoutList,
  IconMenu2, IconMoon, IconPalette, IconSparkles, IconStar, IconStarFilled, IconSun, IconSunrise, IconUsers,
} from '@tabler/icons-react';
import { run } from '../api';
import { useApp } from '../ctx';
import { MODULES } from '../modules';
import { PLACES, sunTimes } from '../sun';
import { useUi, type Theme } from '../ui';
import { PageTitle } from '../components/PageTitle';

const time = (d: Date | null) => (d ? d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' }) : '–');

/** Alle Einstellungen gebuendelt: Darstellung und Menue je Person, Organisation fuer die Administration */
export function Settings() {
  const { tab } = useParams();
  const nav = useNavigate();
  const { me } = useApp();
  return (
    <Stack>
      <PageTitle>Einstellungen</PageTitle>
      <Tabs value={tab ?? 'darstellung'} onChange={(v) => nav(v === 'darstellung' ? '/einstellungen' : `/einstellungen/${v}`)} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="darstellung" leftSection={<IconPalette size={14} />}>Darstellung</Tabs.Tab>
          <Tabs.Tab value="menue" leftSection={<IconMenu2 size={14} />}>Menü</Tabs.Tab>
          {me?.role === 'admin' && <Tabs.Tab value="organisation" leftSection={<IconBuildingCommunity size={14} />}>Organisation</Tabs.Tab>}
        </Tabs.List>
        <Tabs.Panel value="darstellung" pt="md"><Appearance /></Tabs.Panel>
        <Tabs.Panel value="menue" pt="md"><MenuSettings /></Tabs.Panel>
        {me?.role === 'admin' && <Tabs.Panel value="organisation" pt="md"><Organisation /></Tabs.Panel>}
      </Tabs>
    </Stack>
  );
}

function Choice({ active, icon: Icon, title, text, onClick }: { active: boolean; icon: any; title: string; text: string; onClick: () => void }) {
  return (
    <UnstyledButton onClick={onClick} p="sm" style={{ border: `2px solid var(--mantine-color-${active ? 'indigo-6' : 'default-border'})`, borderRadius: 10 }}>
      <Group gap="sm" wrap="nowrap" align="start"><Icon size={22} /><div><Text fw={600} size="sm">{title}</Text><Text size="xs" c="dimmed">{text}</Text></div></Group>
    </UnstyledButton>
  );
}

function Appearance() {
  const { ui, save } = useUi();
  const t = sunTimes(new Date(), ui.location.lat, ui.location.lon);
  const set = (patch: Parameters<typeof save>[0]) => run(() => save(patch));
  const themes: { v: Theme; icon: any; title: string; text: string }[] = [
    { v: 'light', icon: IconSun, title: 'Hell', text: 'Tagmodus' },
    { v: 'dark', icon: IconMoon, title: 'Dunkel', text: 'Nachtmodus' },
    { v: 'system', icon: IconDeviceDesktop, title: 'Wie System', text: 'folgt Windows bzw. macOS' },
    { v: 'sun', icon: IconSunrise, title: 'Nach Sonnenstand', text: 'hell ab Sonnenaufgang, dunkel ab Sonnenuntergang' },
  ];
  return (
    <Stack>
      <Paper withBorder p="md">
        <Text fw={600} mb="sm">Thema</Text>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }}>
          {themes.map((x) => <Choice key={x.v} active={ui.theme === x.v} icon={x.icon} title={x.title} text={x.text} onClick={() => set({ theme: x.v })} />)}
        </SimpleGrid>
        {ui.theme === 'sun' && (
          <Group mt="md" align="end">
            <Select label="Standort" w={240} searchable data={[...PLACES.map((p) => p.name), ...(PLACES.some((p) => p.name === ui.location.name) ? [] : [ui.location.name])]} value={ui.location.name}
              onChange={(v) => { const p = PLACES.find((x) => x.name === v); if (p) set({ location: p }); }} />
            <NumberInput label="Breitengrad" w={130} decimalScale={3} value={ui.location.lat} onBlur={(e) => set({ location: { name: 'eigene Koordinaten', lat: Number(e.currentTarget.value), lon: ui.location.lon } })} />
            <NumberInput label="Längengrad" w={130} decimalScale={3} value={ui.location.lon} onBlur={(e) => set({ location: { name: 'eigene Koordinaten', lat: ui.location.lat, lon: Number(e.currentTarget.value) } })} />
            <Text size="sm" c="dimmed">Heute: Sonnenaufgang {time(t.sunrise)}, Sonnenuntergang {time(t.sunset)} (lokal berechnet, ohne externen Dienst)</Text>
          </Group>
        )}
      </Paper>
      <Paper withBorder p="md">
        <Text fw={600} mb="sm">Darstellung</Text>
        <Group gap="xl">
          <div><Text size="sm" mb={4}>Dichte</Text>
            <SegmentedControl data={[{ value: 'normal', label: 'normal' }, { value: 'compact', label: 'kompakt' }]} value={ui.density} onChange={(v) => set({ density: v as any })} /></div>
          <div><Text size="sm" mb={4}>Schriftgrösse</Text>
            <SegmentedControl data={[{ value: '0.9', label: 'klein' }, { value: '1', label: 'normal' }, { value: '1.1', label: 'gross' }, { value: '1.2', label: 'sehr gross' }]}
              value={String(ui.fontScale)} onChange={(v) => set({ fontScale: Number(v) })} /></div>
        </Group>
      </Paper>
    </Stack>
  );
}

function MenuSettings() {
  const { ui, tenantHidden, save } = useUi();
  const [drag, setDrag] = useState<string | null>(null);
  const order = [...MODULES].sort((a, b) => {
    const ia = ui.nav.order.indexOf(a.key), ib = ui.nav.order.indexOf(b.key);
    return (ia < 0 ? 1000 + MODULES.indexOf(a) : ia) - (ib < 0 ? 1000 + MODULES.indexOf(b) : ib);
  }).map((m) => m.key);
  const set = (nav: Partial<typeof ui.nav>) => run(() => save({ nav: { ...ui.nav, ...nav } }));
  const move = (key: string, to: number) => { const o = order.filter((k) => k !== key); o.splice(Math.max(0, Math.min(to, o.length)), 0, key); set({ order: o }); };
  const toggle = (list: string[], key: string) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);
  return (
    <Stack>
      <Paper withBorder p="md">
        <Text fw={600} mb="sm">Menüleiste links</Text>
        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          <Choice active={ui.nav.mode === 'full'} icon={IconLayoutList} title="Icon und Name" text="volle Breite" onClick={() => set({ mode: 'full' })} />
          <Choice active={ui.nav.mode === 'icons'} icon={IconMenu2} title="Nur Icons" text="schmale Leiste, Name als Tooltip" onClick={() => set({ mode: 'icons' })} />
          <Choice active={ui.nav.mode === 'auto'} icon={IconLayoutSidebarLeftCollapse} title="Automatisch" text="schmal, öffnet sich beim Darüberfahren" onClick={() => set({ mode: 'auto' })} />
        </SimpleGrid>
      </Paper>
      <Paper withBorder p="md">
        <Group justify="space-between" mb="xs">
          <Text fw={600}>Funktionen</Text>
          <Text size="xs" c="dimmed">Stern = Favorit (oben im Menü) · Schalter = anzeigen · Reihenfolge ziehen oder mit Pfeilen · Ausgeblendetes bleibt über die Schnellsuche (Ctrl+K) erreichbar</Text>
        </Group>
        <Table verticalSpacing={4}>
          <Table.Tbody>
            {order.map((k, i) => {
              const m = MODULES.find((x) => x.key === k)!;
              const byAdmin = tenantHidden.includes(k);
              const shown = !byAdmin && !ui.nav.hidden.includes(k);
              const fav = ui.nav.favorites.includes(k);
              return (
                <Table.Tr key={k} draggable onDragStart={() => setDrag(k)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag && drag !== k) move(drag, i); setDrag(null); }}
                  style={{ opacity: shown ? 1 : 0.55, background: drag === k ? 'var(--mantine-color-default-hover)' : undefined }}>
                  <Table.Td w={28} style={{ cursor: 'grab' }}><IconGripVertical size={16} color="var(--mantine-color-dimmed)" /></Table.Td>
                  <Table.Td w={36}><m.icon size={20} /></Table.Td>
                  <Table.Td><Text size="sm" fw={500}>{m.label}</Text><Text size="xs" c="dimmed">{m.description}</Text></Table.Td>
                  <Table.Td w={170}>{byAdmin && <Badge variant="light" color="gray">von Administration ausgeblendet</Badge>}</Table.Td>
                  <Table.Td w={36}><Tooltip label={fav ? 'Favorit entfernen' : 'als Favorit oben anzeigen'}>
                    <ActionIcon variant="subtle" color="yellow" disabled={!shown} onClick={() => set({ favorites: toggle(ui.nav.favorites, k) })} aria-label="Favorit">{fav ? <IconStarFilled size={18} /> : <IconStar size={18} />}</ActionIcon></Tooltip></Table.Td>
                  <Table.Td w={60}><Switch checked={shown} disabled={byAdmin} onChange={() => set({ hidden: toggle(ui.nav.hidden, k) })} aria-label={`${m.label} anzeigen`} /></Table.Td>
                  <Table.Td w={70}><Group gap={2} wrap="nowrap">
                    <ActionIcon size="sm" variant="subtle" disabled={i === 0} onClick={() => move(k, i - 1)} aria-label="nach oben"><IconArrowUp size={14} /></ActionIcon>
                    <ActionIcon size="sm" variant="subtle" disabled={i === order.length - 1} onClick={() => move(k, i + 1)} aria-label="nach unten"><IconArrowDown size={14} /></ActionIcon>
                  </Group></Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
        <Text size="xs" c="dimmed" mt="xs">«Einstellungen» bleibt immer sichtbar. Ausblenden ändert nur die Ansicht, nicht die Berechtigungen.</Text>
      </Paper>
    </Stack>
  );
}

function Organisation() {
  const { tenantHidden, saveTenant } = useUi();
  const nav = useNavigate();
  const links = [
    { icon: IconDatabase, title: 'Stammdaten', text: 'Organisation, Rollen, Risikomodell, Klassen, BCM, Attribute', to: '/stammdaten' },
    { icon: IconFileDescription, title: 'Berichtsvorlagen', text: 'Logo, Kopf- und Fusszeile, Schrift, Inhalte', to: '/stammdaten/berichte' },
    { icon: IconSparkles, title: 'KI-Einstellungen', text: 'Verbindungen, API-Schlüssel, Test, je Mandant', to: '/verwaltung/ki' },
    { icon: IconUsers, title: 'Benutzer und Mandanten', text: 'Zugänge, Rollen, Beratungsmandate', to: '/verwaltung' },
  ];
  return (
    <Stack>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }}>
        {links.map((l) => <Choice key={l.to} active={false} icon={l.icon} title={l.title} text={l.text} onClick={() => nav(l.to)} />)}
      </SimpleGrid>
      <Paper withBorder p="md">
        <Text fw={600}>Funktionen für alle in diesem Mandanten</Text>
        <Text size="xs" c="dimmed" mb="sm">Ausgeschaltete Funktionen erscheinen bei niemandem im Menü (z.B. BIA bei einem Kunden ohne BCM). Jede Person kann darin zusätzlich für sich ausblenden.</Text>
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
          {MODULES.map((m) => (
            <Group key={m.key} justify="space-between" wrap="nowrap" p={6} style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 8 }}>
              <Group gap="sm" wrap="nowrap"><m.icon size={18} /><Text size="sm">{m.label}</Text></Group>
              <Switch checked={!tenantHidden.includes(m.key)} onChange={() => run(() => saveTenant(tenantHidden.includes(m.key) ? tenantHidden.filter((k) => k !== m.key) : [...tenantHidden, m.key]))} aria-label={`${m.label} für alle`} />
            </Group>
          ))}
        </SimpleGrid>
      </Paper>
    </Stack>
  );
}
