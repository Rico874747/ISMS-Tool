import { useEffect, useMemo, useState } from 'react';
import { PageTitle } from '../components/PageTitle';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Group, Paper, ScrollArea, Select, Stack, Text, Title, Tooltip } from '@mantine/core';
import { useApi, post, run } from '../api';
import { useApp } from '../ctx';
import { useRef } from '../components/fields';
import { label } from '../defs';

/** Farbe nach Erfuellungsgrad (ohne Angabe aus dem Status abgeleitet) */
function cellColor(c: any) {
  if (c.status === 'not_applicable') return '#dee2e6';
  const pct = c.fulfillment_pct ?? (c.status === 'implemented' ? 100 : c.status === 'partial' ? 50 : 0);
  if (pct >= 80) return '#2f9e44';
  if (pct >= 50) return '#94d82d';
  if (pct >= 25) return '#fab005';
  return '#fa5252';
}
const pctOf = (c: any) => c.fulfillment_pct ?? (c.status === 'implemented' ? 100 : c.status === 'partial' ? 50 : 0);

export function Matrix() {
  const nav = useNavigate();
  const { canWrite, le } = useApp();
  const [params, setParams] = useSearchParams();
  const fws = useApi<any[]>('/api/frameworks').data ?? [];
  const groups = useRef('asset_group');
  const fw = params.get('fw') ?? '';
  const chapter = params.get('chapter') ?? '';
  const group = params.get('group') ?? '';
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); if (k === 'fw') p.delete('chapter'); setParams(p, { replace: true }); };
  useEffect(() => { if (!params.has('fw') && fws.length) set('fw', fws[0].id); }, [fws.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = new URLSearchParams({ ...(fw && { fw }), ...(chapter && { chapter }), ...(group && { group }), ...(le && { le }) });
  const { data, reload } = useApi<any>(`/api/implementation-matrix?${q}`);
  const cells = useMemo(() => new Map((data?.cells ?? []).map((c: any) => [`${c.control_id}|${c.asset_id}`, c])), [data]);
  const sugg = useMemo(() => new Set((data?.suggestions ?? []).map((s: any) => `${s.control_id}|${s.asset_id}`)), [data]);
  const assign = (controlId: string, assetId: string) => run(() => post(`/api/assets/${assetId}/controls`, { control_id: controlId }), reload);
  const assets: any[] = data?.assets ?? [];
  const controls: any[] = data?.controls ?? [];

  return (
    <Stack>
      <div><PageTitle>Erfüllungsmatrix</PageTitle>
        <Text size="sm" c="dimmed">Controls je Schutzobjekt mit Erfüllungsgrad. Klick auf ein Feld mit Punkt (Regel-Vorschlag) oder ein leeres Feld ordnet das Control zu, Klick auf ein farbiges Feld öffnet das Schutzobjekt.</Text></div>
      <Group>
        <Select w={260} label="Katalog" placeholder="alle Controls" clearable data={fws.map((f) => ({ value: f.id, label: `${f.name} (${f.version})` }))} value={fw || null} onChange={(v) => set('fw', v ?? '')} />
        <Select w={260} label="Kapitel" placeholder="alle" clearable disabled={!fw} data={(data?.chapters ?? []).map((c: any) => ({ value: c.code, label: `${c.code} ${c.title ?? ''}` }))} value={chapter || null} onChange={(v) => set('chapter', v)} />
        <Select w={260} label="Schutzobjekt-Gruppe" placeholder="alle" clearable data={groups.map((g) => ({ value: g.id, label: g.name }))} value={group || null} onChange={(v) => set('group', v)} />
      </Group>
      <Group gap="xs">
        {[['#2f9e44', 'ab 80 %'], ['#94d82d', '50–79 %'], ['#fab005', '25–49 %'], ['#fa5252', 'unter 25 %'], ['#dee2e6', 'nicht anwendbar']].map(([c, l]) =>
          <Badge key={l} variant="outline" color="gray" leftSection={<span style={{ display: 'inline-block', width: 10, height: 10, background: c, borderRadius: 2 }} />}>{l}</Badge>)}
        <Badge variant="outline" color="indigo" leftSection={<span style={{ color: '#4c6ef5' }}>●</span>}>Vorschlag aus Regel</Badge>
      </Group>
      <Paper withBorder p="xs">
        {!controls.length || !assets.length ? <Text size="sm" c="dimmed" p="md">{!controls.length ? 'Keine Controls für diese Auswahl. Übernehmen Sie zuerst Anforderungen als Controls (Kataloge und SoA).' : 'Keine Schutzobjekte für diese Auswahl.'}</Text> :
          <ScrollArea type="auto" h="calc(100vh - 300px)">
            <table style={{ borderCollapse: 'separate', borderSpacing: 2, fontSize: 12 }}>
              <thead>
                <tr>
                  <th style={{ position: 'sticky', left: 0, top: 0, background: 'white', zIndex: 3, minWidth: 320, textAlign: 'left' }}>Control</th>
                  <th style={{ position: 'sticky', top: 0, background: 'white', zIndex: 2 }}>Ø</th>
                  {assets.map((a) => <th key={a.id} style={{ position: 'sticky', top: 0, background: 'white', zIndex: 2, height: 150, verticalAlign: 'bottom', cursor: 'pointer' }} onClick={() => nav(`/schutzobjekte/${a.id}`)}>
                    <Tooltip label={`${a.name} (${a.group_name})`}><div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', whiteSpace: 'nowrap', maxHeight: 145, overflow: 'hidden', fontWeight: 500 }}>{a.ref_code} {a.name}</div></Tooltip>
                  </th>)}
                </tr>
              </thead>
              <tbody>
                {controls.map((c) => {
                  const row = assets.map((a) => cells.get(`${c.id}|${a.id}`)).filter((x: any) => x && x.status !== 'not_applicable');
                  const avg = row.length ? Math.round(row.reduce((s: number, x: any) => s + pctOf(x), 0) / row.length) : null;
                  return <tr key={c.id}>
                    <td style={{ position: 'sticky', left: 0, background: 'white', zIndex: 1, maxWidth: 320, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'pointer' }} onClick={() => nav(`/controls/${c.id}`)}>
                      <Text span size="xs" ff="monospace" mr={6}>{c.req_code ?? c.ref_code}</Text>{c.req_code ? c.name.replace(/^[\d.]+\s/, '') : c.name}</td>
                    <td style={{ textAlign: 'right', paddingRight: 6, color: '#868e96' }}>{avg !== null ? `${avg} %` : ''}</td>
                    {assets.map((a) => {
                      const k = `${c.id}|${a.id}`;
                      const cell: any = cells.get(k);
                      if (cell) return <td key={a.id}><Tooltip label={`${a.ref_code}: ${label('control_status', cell.status)}${cell.fulfillment_pct != null ? `, ${cell.fulfillment_pct} %` : ''} (${label('impl_origin', cell.origin)})`}>
                        <div onClick={() => nav(`/schutzobjekte/${a.id}`)} style={{ width: 22, height: 18, background: cellColor(cell), borderRadius: 3, cursor: 'pointer' }} /></Tooltip></td>;
                      const s = sugg.has(k);
                      return <td key={a.id}><Tooltip label={s ? 'Vorschlag aus Regel: Klick ordnet zu' : canWrite ? 'Klick ordnet zu' : 'nicht zugeordnet'}>
                        <div onClick={() => canWrite && assign(c.id, a.id)} style={{ width: 22, height: 18, border: '1px solid #e9ecef', borderRadius: 3, cursor: canWrite ? 'pointer' : 'default', color: '#4c6ef5', textAlign: 'center', lineHeight: '16px' }}>{s ? '●' : ''}</div>
                      </Tooltip></td>;
                    })}
                  </tr>;
                })}
              </tbody>
            </table>
          </ScrollArea>}
      </Paper>
    </Stack>
  );
}
