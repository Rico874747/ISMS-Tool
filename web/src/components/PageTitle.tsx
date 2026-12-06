import type { ReactNode } from 'react';
import { Group, ThemeIcon, Title } from '@mantine/core';
import { useLocation } from 'react-router-dom';
import { moduleForPath } from '../modules';

/** Seitentitel mit dem Icon der Funktion aus der Menueleiste */
export function PageTitle({ children }: { children: ReactNode }) {
  const m = moduleForPath(useLocation().pathname);
  return (
    <Group gap="sm" wrap="nowrap">
      {m && <ThemeIcon variant="light" size={36} radius="md"><m.icon size={22} /></ThemeIcon>}
      <Title order={2}>{children}</Title>
    </Group>
  );
}
