import { Badge, Group, Select, Table, Text, Tooltip } from '@mantine/core';
import type { CSSProperties, ReactNode } from 'react';
import { useApi } from '../api';

export const LINE = '3px solid #1a1b1e';

/** Akzeptanzlinie: dicker Rand zwischen akzeptablen und nicht akzeptablen Feldern (Zeilen = W absteigend, Spalten = A aufsteigend) */
export function lineStyle(acceptable: Set<string>, l: number, i: number, maxL: number, maxI: number): CSSProperties {
  const ok = (a: number, b: number) => acceptable.has(`${a},${b}`);
  if (!ok(l, i)) return {};
  const st: CSSProperties = {};
  if (l < maxL && !ok(l + 1, i)) st.borderTop = LINE;
  if (i < maxI && !ok(l, i + 1)) st.borderRight = LINE;
  return st;
}

/** Farbe eines Feldes aus dem Modell (Feld-Farbe, sonst Farbe der Stufe) */
export function cellColor(model: any, l: number, i: number) {
  const k = `${l},${i}`;
  return model.colors?.[k] ?? (model.levels ?? []).find((x: any) => x.label === model.matrix?.[k])?.color ?? '#dee2e6';
}

/** Matrix W x A mit Feldfarben, Akzeptanzlinie und optionalem Inhalt je Feld */
export function MatrixGrid({ model, cell, cellStyle, height = 56 }: {
  model: any; height?: number;
  cell?: (l: number, i: number) => ReactNode; cellStyle?: (l: number, i: number) => CSSProperties;
}) {
  const L = [...model.likelihood].sort((a: any, b: any) => b.value - a.value);
  const I = [...model.impact].sort((a: any, b: any) => a.value - b.value);
  const acc = new Set<string>(model.acceptable ?? []);
  const maxL = Math.max(...L.map((x: any) => x.value));
  const maxI = Math.max(...I.map((x: any) => x.value));
  return (
    <Table withTableBorder withColumnBorders style={{ tableLayout: 'fixed', borderCollapse: 'collapse' }}>
      <Table.Tbody>
        {L.map((l: any) => (
          <Table.Tr key={l.value}>
            <Table.Td w={120}><Text size="xs" fw={600}>{l.value} {l.label}</Text></Table.Td>
            {I.map((i: any) => (
              <Table.Td key={i.value} data-cell={`${l.value},${i.value}`}
                style={{ background: cellColor(model, l.value, i.value), height, verticalAlign: 'top', ...lineStyle(acc, l.value, i.value, maxL, maxI), ...cellStyle?.(l.value, i.value) }}>
                {cell?.(l.value, i.value)}
              </Table.Td>
            ))}
          </Table.Tr>
        ))}
        <Table.Tr>
          <Table.Td><Text size="xs" c="dimmed">W ↑ / A →</Text></Table.Td>
          {I.map((i: any) => <Table.Td key={i.value}><Text size="xs" fw={600} ta="center">{i.value} {i.label}</Text></Table.Td>)}
        </Table.Tr>
      </Table.Tbody>
    </Table>
  );
}

export function Heatmap({ model, risks, onClick }: { model: any; risks: any[]; onClick?: (id: string) => void }) {
  const here = (l: number, i: number) => risks.filter((r) => r.likelihood === l && r.impact === i);
  return (
    <>
      <MatrixGrid model={model} cellStyle={(l, i) => ({ opacity: here(l, i).length ? 1 : 0.45 })}
        cell={(l, i) => (
          <Group gap={4}>
            {here(l, i).map((r) => (
              <Tooltip key={r.id} label={r.title}>
                <Badge size="sm" color="dark" variant="filled" style={{ cursor: 'pointer' }} onClick={() => onClick?.(r.id)}>{r.ref_code}</Badge>
              </Tooltip>
            ))}
          </Group>
        )} />
      <ModelNote model={model} />
    </>
  );
}

/** Hinweis, welches Modell zugrunde liegt, und Legende der Akzeptanzlinie */
export function ModelNote({ model }: { model: any }) {
  return (
    <Group gap="md" mt={6}>
      <Text size="xs" c="dimmed">Modell: {model.name}, Version {model.version} ({model.likelihood.length}×{model.impact.length})</Text>
      {!!model.acceptable?.length && <Group gap={4}><div style={{ width: 18, borderTop: LINE }} /><Text size="xs" c="dimmed">Akzeptanzlinie</Text></Group>}
      {(model.levels ?? []).map((lv: any) => (
        <Group key={lv.label} gap={4}><div style={{ width: 12, height: 12, borderRadius: 2, background: lv.color }} /><Text size="xs" c="dimmed">{lv.label}</Text></Group>
      ))}
    </Group>
  );
}

/** Auswahl der Risikoanalyse (Standard-Risikoanalyse zuerst) */
export function RiskViewSelect({ value, onChange, all }: { value: string | null; onChange: (v: string | null) => void; all?: boolean }) {
  const views = useApi<any[]>('/api/risk-views').data ?? [];
  const data = [...(all ? [{ value: '', label: 'Alle Risikoanalysen' }] : []),
    ...views.map((v) => ({ value: v.id, label: `${v.name}${v.is_default ? ' (Standard)' : ''}` }))];
  return <Select aria-label="Risikoanalyse" w={320} data={data} value={value ?? ''} allowDeselect={false}
    onChange={(v) => onChange(v || null)} placeholder="Risikoanalyse wählen" />;
}
