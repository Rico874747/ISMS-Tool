import { Stack, Title } from '@mantine/core';
import { useApp } from '../ctx';
import { CrudPage } from '../components/CrudPage';
import { F } from '../defs';

export function Measures() {
  const { le, leQuery } = useApp();
  return (
    <Stack>
      <Title order={2}>Massnahmen</Title>
      <CrudPage key={leQuery} entity="measure" query={leQuery} fields={F.measure} fixed={{ legal_entity_id: le, status: 'offen', priority: 'mittel' }}
        description="Massnahmen aus Risiken, Controls, Audits und Interviews mit Verantwortlichen und Terminen" />
    </Stack>
  );
}
