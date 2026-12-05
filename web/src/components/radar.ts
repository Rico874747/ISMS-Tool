/** Netzdiagramm (SVG) mit Ist, Ø und Soll; gleiche Darstellung wie im PDF-Bericht (server/src/maturity/evaluate.ts) */
export function radarSvg(axes: { label: string; ist: number | null; avg: number | null; soll: number }[], size = 320, colors = { ist: '#1c7ed6', avg: '#868e96', soll: '#e8590c' }): string {
  const n = axes.length;
  const pad = 84, r = (size - 2 * pad) / 2, cx = size / 2, cy = size / 2;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return [cx + (r * v / 4) * Math.cos(a), cy + (r * v / 4) * Math.sin(a)];
  };
  const parts: string[] = [];
  for (let lv = 1; lv <= 4; lv++) {
    const ring = axes.map((_, i) => pt(i, lv).map((x) => x.toFixed(1)).join(',')).join(' ');
    parts.push(n >= 3 ? `<polygon points="${ring}" fill="none" stroke="#dee2e6" stroke-width="0.8"/>` : `<circle cx="${cx}" cy="${cy}" r="${r * lv / 4}" fill="none" stroke="#dee2e6" stroke-width="0.8"/>`);
    const [lx, ly] = pt(0, lv);
    parts.push(`<text x="${lx + 3}" y="${ly + 3}" font-size="7" fill="#868e96">${lv}</text>`);
  }
  axes.forEach((a, i) => {
    const [x, y] = pt(i, 4);
    parts.push(`<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#dee2e6" stroke-width="0.8"/>`);
    const [tx, ty] = pt(i, 4.55);
    const anchor = Math.abs(tx - cx) < 8 ? 'middle' : tx > cx ? 'start' : 'end';
    const words = a.label.split(' ');
    const lines: string[] = [];
    for (const w of words) { if (lines.length && (lines[lines.length - 1] + ' ' + w).length <= 18) lines[lines.length - 1] += ' ' + w; else lines.push(w); }
    lines.slice(0, 3).forEach((l, k) => parts.push(`<text x="${tx.toFixed(1)}" y="${(ty + 3 + (k - (Math.min(lines.length, 3) - 1) / 2) * 9).toFixed(1)}" font-size="7.5" fill="#343a40" text-anchor="${anchor}">${esc(l)}</text>`));
  });
  const poly = (key: 'ist' | 'avg' | 'soll', color: string, dash: string, fill: boolean) => {
    const pts = axes.map((a, i) => pt(i, a[key] ?? 0).map((x) => x.toFixed(1)).join(',')).join(' ');
    parts.push(`<polygon points="${pts}" fill="${fill ? color : 'none'}" fill-opacity="${fill ? 0.18 : 0}" stroke="${color}" stroke-width="1.6"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
  };
  poly('soll', colors.soll, '4 3', false);
  poly('avg', colors.avg, '2 2', false);
  poly('ist', colors.ist, '', true);
  axes.forEach((a, i) => { if (a.ist != null) { const [x, y] = pt(i, a.ist); parts.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="${colors.ist}"/>`); } });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${parts.join('')}</svg>`;
}

export const AREA_COLORS = ['#1c7ed6', '#0ca678', '#7048e8', '#f08c00', '#e64980'];
export function radarMultiSvg(axes: string[], series: { label: string; color: string; values: (number | null)[]; dash?: string; fill?: boolean; width?: number }[], size = 320): string {
  const n = axes.length, pad = 84, r = (size - 2 * pad) / 2, cx = size / 2, cy = size / 2;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pt = (i: number, v: number) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; return [cx + (r * v / 4) * Math.cos(a), cy + (r * v / 4) * Math.sin(a)]; };
  const parts: string[] = [];
  for (let lv = 1; lv <= 4; lv++) {
    parts.push(`<polygon points="${axes.map((_, i) => pt(i, lv).map((x) => x.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="#dee2e6" stroke-width="0.8"/>`);
    const [lx, ly] = pt(0, lv);
    parts.push(`<text x="${lx + 3}" y="${ly + 3}" font-size="7" fill="#868e96">${lv}</text>`);
  }
  axes.forEach((label, i) => {
    const [x, y] = pt(i, 4);
    parts.push(`<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#dee2e6" stroke-width="0.8"/>`);
    const [tx, ty] = pt(i, 4.55);
    const anchor = Math.abs(tx - cx) < 8 ? 'middle' : tx > cx ? 'start' : 'end';
    const lines: string[] = [];
    for (const w of label.split(' ')) { if (lines.length && (lines[lines.length - 1] + ' ' + w).length <= 18) lines[lines.length - 1] += ' ' + w; else lines.push(w); }
    lines.slice(0, 3).forEach((l, k) => parts.push(`<text x="${tx.toFixed(1)}" y="${(ty + 3 + (k - (Math.min(lines.length, 3) - 1) / 2) * 9).toFixed(1)}" font-size="7.5" fill="#343a40" text-anchor="${anchor}">${esc(l)}</text>`));
  });
  for (const s of series) {
    const pts = axes.map((_, i) => pt(i, s.values[i] ?? 0).map((x) => x.toFixed(1)).join(',')).join(' ');
    parts.push(`<polygon points="${pts}" fill="${s.fill ? s.color : 'none'}" fill-opacity="${s.fill ? 0.15 : 0}" stroke="${s.color}" stroke-width="${s.width ?? 1.5}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${parts.join('')}</svg>`;
}
