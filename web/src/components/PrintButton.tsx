import { useState } from 'react';
import { Button, Group, Modal, SegmentedControl, Select, Stack, Switch, Text } from '@mantine/core';
import { IconPrinter } from '@tabler/icons-react';
import { get, notifyError } from '../api';

export const CONFIDENTIALITY = [
  { value: 'public', label: 'Öffentlich' }, { value: 'internal', label: 'Intern' },
  { value: 'confidential', label: 'Vertraulich' }, { value: 'secret', label: 'Streng vertraulich' },
];

export type ReportType = 'risk_report' | 'risk_sheet' | 'soa' | 'interview' | 'measures' | 'bia' | 'bia_overview' | 'maturity' | 'maturity_consolidated';

const INFO: Record<ReportType, { title: string; summary: string; detail?: string }> = {
  risk_report: { title: 'Risikobericht', summary: 'Kennzahlen, Heatmap, Top 10, Entwicklung, Akzeptanzen', detail: 'zusätzlich ganzes Risikoregister und je Risiko ein Detailblatt' },
  risk_sheet: { title: 'Risiko-Detailblatt', summary: 'Szenario, Bewertung, Controls, Massnahmen, Akzeptanz mit Unterschriftsfeldern', detail: 'zusätzlich Beschreibung der Massnahmen' },
  soa: { title: 'Erklärung zur Anwendbarkeit (SoA)', summary: 'je Control: anwendbar, Begründung, Umsetzung', detail: 'zusätzlich Massnahmentext aus dem Katalog' },
  interview: { title: 'Interview-Bericht', summary: 'Erfüllungsgrad je Prüfpunkt und Massnahmen', detail: 'zusätzlich Befunde und Verbesserungen' },
  bia: { title: 'BIA-Bericht', summary: 'Prozess, Ressourcen, Schadensanalyse, Wiederanlaufparameter, Notfallablauf, Unterschriften', detail: 'zusätzlich Begründungen und abhängige Schutzobjekte mit Soll/Ist' },
  bia_overview: { title: 'BIA-Übersicht', summary: 'alle Geschäftsprozesse mit MTPD, RTO, RPO, MBCO, Status und Lücken', detail: 'zusätzlich die Lücken je Schutzobjekt' },
  maturity: { title: 'Assessment-Bericht (Reifegrad)', summary: 'Gesamtreife, je Funktion Tabelle und Netzdiagramm, alle Aktivitäten mit Bewertung, Kommentar und Priorität', detail: 'zusätzlich Massnahmen je Aktivität' },
  maturity_consolidated: { title: 'Konsolidiertes Assessment', summary: 'Gesamtreife konsolidiert mit Vergleich der Bereiche, je Funktion Tabelle und Netzdiagramm, Hinweise auf Abweichungen', detail: 'zusätzlich alle Kategorien mit Abweichung oder Bereich unter Soll' },
  measures: { title: 'Massnahmenliste', summary: 'die angezeigten Massnahmen (aktiver Filter)', detail: 'zusätzlich Beschreibung je Massnahme' },
};

/** PDF erzeugen und im neuen Tab oeffnen (Fallback: herunterladen) */
export async function openReport(type: ReportType, body: unknown) {
  const tab = window.open('', '_blank');
  const res = await fetch(`/api/reports/${type}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
  if (!res.ok) {
    tab?.close();
    const t = await res.text();
    throw new Error((t && JSON.parse(t)?.error) || `Fehler ${res.status}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const cd = res.headers.get('Content-Disposition') ?? '';
  const name = decodeURIComponent(cd.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? `${type}.pdf`);
  if (tab) tab.location.href = url;
  else {
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Knopf «Drucken / PDF» mit Dialog fuer Umfang und Vertraulichkeit */
export function PrintButton({ type, params, disabled, variant = 'default', size = 'sm' }: {
  type: ReportType; params: () => Record<string, unknown>; disabled?: boolean; variant?: string; size?: string;
}) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState('summary');
  const [conf, setConf] = useState<string | null>(null);
  const [group, setGroup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [layouts, setLayouts] = useState<{ value: string; label: string }[] | null>(null);
  const [layoutId, setLayoutId] = useState<string | null>(null);
  const info = INFO[type];

  const show = async () => {
    setOpen(true);
    if (!conf) {
      try { setConf((await get<any>('/api/report-settings')).settings.default_confidentiality ?? 'internal'); } catch { setConf('internal'); }
    }
    if (!layouts) {
      try {
        const d = await get<any>('/api/report-layouts');
        setLayouts(d.layouts.map((l: any) => ({ value: l.id, label: l.is_default ? `${l.name} (Standard)` : l.name })));
        setLayoutId(d.assignments[type] ?? d.layouts.find((l: any) => l.is_default)?.id ?? null);
      } catch { setLayouts([]); }
    }
  };
  const go = async () => {
    setBusy(true);
    try {
      await openReport(type, { scope, confidentiality: conf, params: { ...params(), ...(type === 'measures' && group ? { group: 'responsible' } : {}), ...(layoutId ? { layout_id: layoutId } : {}) } });
      setOpen(false);
    } catch (e) { notifyError(e); } finally { setBusy(false); }
  };

  return (
    <>
      <Button variant={variant} size={size} leftSection={<IconPrinter size={16} />} onClick={show} disabled={disabled}>Drucken / PDF</Button>
      <Modal opened={open} onClose={() => setOpen(false)} title={`${info.title} drucken`}>
        <Stack>
          <div>
            <Text size="sm" fw={500} mb={4}>Umfang</Text>
            <SegmentedControl fullWidth value={scope} onChange={setScope}
              data={[{ value: 'summary', label: type === 'risk_sheet' ? 'Standard' : 'Zusammenfassung' }, { value: 'detail', label: 'Detail' }]} />
            <Text size="xs" c="dimmed" mt={4}>{scope === 'detail' && info.detail ? `${info.summary}, ${info.detail}` : info.summary}</Text>
          </div>
          <Select label="Vertraulichkeit" data={CONFIDENTIALITY} value={conf} onChange={setConf} allowDeselect={false} />
          {layouts && layouts.length > 1 && <Select label="Berichtsvorlage" data={layouts} value={layoutId} onChange={setLayoutId} allowDeselect={false} />}
          {type === 'measures' && <Switch label="nach Zuständigkeit gruppieren (für Pendenzensitzungen)" checked={group} onChange={(e) => setGroup(e.currentTarget.checked)} />}
          <Text size="xs" c="dimmed">Vorlagen mit Logos, Kopf- und Fusszeile stellst du unter Stammdaten › Berichte ein. Jeder Ausdruck wird protokolliert.</Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setOpen(false)}>Abbrechen</Button>
            <Button leftSection={<IconPrinter size={16} />} loading={busy} onClick={go}>PDF erstellen</Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
