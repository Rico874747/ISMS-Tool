import { Box, Group, Text, UnstyledButton } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import type { ReactNode } from 'react';

export interface ProcessStep { value: string; label: string; icon: ReactNode; done?: boolean; count?: number | null; optional?: boolean }

/** Prozessdarstellung: Symbole verbunden durch eine Linie, erledigte Schritte mit Haken, aktiver Schritt hervorgehoben */
export function ProcessSteps({ steps, value, onChange }: { steps: ProcessStep[]; value: string; onChange: (v: string) => void }) {
  return (
    <Group gap={0} wrap="nowrap" align="flex-start" style={{ overflowX: 'auto', paddingBottom: 4 }} role="tablist" aria-label="Ablauf der Risikoanalyse">
      {steps.map((s, idx) => {
        const active = s.value === value;
        const color = active ? 'var(--mantine-color-blue-6)' : s.done ? 'var(--mantine-color-teal-6)' : 'var(--mantine-color-gray-5)';
        return (
          <Group key={s.value} gap={0} wrap="nowrap" align="flex-start" style={{ flex: 1, minWidth: 104 }}>
            <UnstyledButton role="tab" aria-selected={active} aria-label={s.label} onClick={() => onChange(s.value)} style={{ width: 104, textAlign: 'center' }}>
              <Box mx="auto" style={{
                position: 'relative', width: 48, height: 48, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: active ? 'var(--mantine-color-blue-6)' : s.done ? 'var(--mantine-color-teal-0)' : 'var(--mantine-color-gray-0)',
                color: active ? 'white' : color, border: `2px ${s.optional && !s.done ? 'dashed' : 'solid'} ${color}`,
                boxShadow: active ? '0 0 0 4px var(--mantine-color-blue-1)' : undefined, transition: 'all 120ms',
              }}>
                {s.icon}
                {s.done && !active && (
                  <Box style={{ position: 'absolute', right: -4, bottom: -4, width: 18, height: 18, borderRadius: '50%', background: 'var(--mantine-color-teal-6)',
                    color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid white' }}><IconCheck size={11} stroke={3} /></Box>
                )}
                {!!s.count && (
                  <Box style={{ position: 'absolute', right: -6, top: -6, minWidth: 18, height: 18, borderRadius: 9, padding: '0 4px', background: 'var(--mantine-color-dark-6)',
                    color: 'white', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{s.count}</Box>
                )}
              </Box>
              <Text size="xs" mt={6} fw={active ? 700 : 500} c={active ? 'blue.7' : s.done ? 'teal.8' : 'dimmed'} lh={1.2}>
                {idx + 1}. {s.label}
              </Text>
            </UnstyledButton>
            {idx < steps.length - 1 && (
              <Box style={{ flex: 1, minWidth: 12, height: 2, marginTop: 24, background: s.done ? 'var(--mantine-color-teal-4)' : 'var(--mantine-color-gray-3)' }} />
            )}
          </Group>
        );
      })}
    </Group>
  );
}
