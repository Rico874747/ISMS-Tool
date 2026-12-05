import { useState, type ReactNode } from 'react';
import { ActionIcon, Button, Group, Table, Text, TextInput, Title, Paper, Tooltip } from '@mantine/core';
import { IconEdit, IconPlus, IconTrash, IconSearch } from '@tabler/icons-react';
import { useApi, del, run } from '../api';
import { useApp } from '../ctx';
import { EntityModal, FieldValue, invalidateRefs, type FieldDef } from './fields';

/** Generische Liste mit Erfassen, Bearbeiten und Loeschen */
export function CrudPage({ entity, fields, title, description, query = '', fixed, onRowClick, rowFilter, compact, onChange, canCreate = true, canDelete = true, modalNote }: {
  entity: string; fields: FieldDef[]; title?: string; description?: string; query?: string; fixed?: Record<string, any>;
  onRowClick?: (row: any) => void; rowFilter?: (row: any) => boolean; compact?: boolean; onChange?: () => void;
  canCreate?: boolean; canDelete?: boolean; modalNote?: ReactNode;
}) {
  const { canWrite } = useApp();
  const { data, reload } = useApi<any[]>(`/api/e/${entity}${query}`);
  const [edit, setEdit] = useState<any | null>(null);
  const [search, setSearch] = useState('');
  const cols = fields.filter((f) => f.table !== false);
  const rows = (data ?? []).filter((r) => !rowFilter || rowFilter(r))
    .filter((r) => !search || JSON.stringify(r).toLowerCase().includes(search.toLowerCase()));
  const remove = (r: any) => {
    if (!window.confirm('Eintrag wirklich entfernen?')) return;
    run(() => del(`/api/e/${entity}/${r.id}`), () => { invalidateRefs(entity); reload(); onChange?.(); }, 'Entfernt');
  };
  return (
    <Paper p={compact ? 0 : 'md'} withBorder={!compact}>
      <Group justify="space-between" mb="sm">
        <div>
          {title && <Title order={compact ? 5 : 3}>{title}</Title>}
          {description && <Text size="sm" c="dimmed">{description}</Text>}
        </div>
        <Group>
          {!compact && <TextInput size="xs" placeholder="Suchen" leftSection={<IconSearch size={14} />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} />}
          {canWrite && canCreate && <Button size="xs" leftSection={<IconPlus size={14} />} onClick={() => setEdit({ ...fixed })}>Neu</Button>}
        </Group>
      </Group>
      <Table striped highlightOnHover verticalSpacing={4}>
        <Table.Thead>
          <Table.Tr>
            {rows[0]?.ref_code !== undefined && <Table.Th>Nr.</Table.Th>}
            {cols.map((f) => <Table.Th key={f.key}>{f.label}</Table.Th>)}
            {canWrite && <Table.Th w={70} />}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((r) => (
            <Table.Tr key={r.id} style={{ cursor: onRowClick ? 'pointer' : undefined }} onClick={() => onRowClick?.(r)}>
              {r.ref_code !== undefined && <Table.Td><Text size="sm" ff="monospace">{r.ref_code}</Text></Table.Td>}
              {cols.map((f) => <Table.Td key={f.key}><FieldValue f={f} value={r[f.key]} /></Table.Td>)}
              {canWrite && (
                <Table.Td onClick={(e) => e.stopPropagation()}>
                  <Group gap={4} wrap="nowrap">
                    <Tooltip label="Bearbeiten"><ActionIcon variant="subtle" onClick={() => setEdit(r)}><IconEdit size={16} /></ActionIcon></Tooltip>
                    {canDelete && <Tooltip label="Entfernen"><ActionIcon variant="subtle" color="red" onClick={() => remove(r)}><IconTrash size={16} /></ActionIcon></Tooltip>}
                  </Group>
                </Table.Td>
              )}
            </Table.Tr>
          ))}
          {!rows.length && <Table.Tr><Table.Td colSpan={cols.length + 2}><Text c="dimmed" size="sm">Keine Einträge</Text></Table.Td></Table.Tr>}
        </Table.Tbody>
      </Table>
      <EntityModal entity={entity} fields={fields} opened={!!edit} initial={edit} fixed={fixed} note={modalNote} onClose={() => setEdit(null)} onSaved={() => { reload(); onChange?.(); }} />
    </Paper>
  );
}
