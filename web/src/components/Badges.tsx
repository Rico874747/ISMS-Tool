import { Badge, Tooltip } from '@mantine/core';

export function LevelBadge({ label, color, score, title }: { label?: string | null; color?: string | null; score?: number | null; title?: string }) {
  if (!label) return <Badge variant="outline" color="gray">offen</Badge>;
  const b = <Badge color={color ?? 'gray'} variant="filled" autoContrast style={{ flexShrink: 0, overflow: 'visible' }} maw="none">{label}{score ? ` (${score})` : ''}</Badge>;
  return title ? <Tooltip label={title}>{b}</Tooltip> : b;
}

const PROT_COLORS: Record<number, string> = { 1: '#2f9e44', 2: '#f59f00', 3: '#f76707', 4: '#e03131' };
export function ProtBadge({ value, inherited, label }: { value?: number | null; inherited?: boolean; label?: string }) {
  if (!value) return <Badge variant="outline" color="gray" size="sm">–</Badge>;
  return (
    <Tooltip label={inherited ? 'vererbt (Maximumprinzip)' : 'eigene Bewertung'}>
      <Badge size="sm" color={PROT_COLORS[value] ?? 'gray'} variant={inherited ? 'light' : 'filled'} autoContrast>
        {label ?? value}{inherited ? ' ↓' : ''}
      </Badge>
    </Tooltip>
  );
}

export const STATUS_COLORS: Record<string, string> = {
  umgesetzt: 'green', teilweise: 'yellow', geplant: 'blue', 'nicht anwendbar': 'gray',
  offen: 'blue', 'in Arbeit': 'yellow', erledigt: 'green', verworfen: 'gray',
};
export function StatusBadge({ status }: { status?: string | null }) {
  if (!status) return null;
  return <Badge variant="light" color={STATUS_COLORS[status] ?? 'gray'}>{status}</Badge>;
}
