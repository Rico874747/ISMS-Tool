// Bildmarke LUEG «Wächter-Auge»: Schild mit wachem Auge. Quelldateien in docs/branding/.
export const LUEG_NAVY = '#0F2A44';
export const LUEG_TEAL = '#14B8A6';

export function LuegMark({ size = 32, inverse = false }: { size?: number; inverse?: boolean }) {
  const fg = inverse ? '#fff' : LUEG_NAVY;
  const eye = inverse ? LUEG_NAVY : '#fff';
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="LUEG" style={{ display: 'block', flexShrink: 0 }}>
      <path d="M50 5 L88 19 V47 C88 72 72 88 50 96 C28 88 12 72 12 47 V19 Z" fill={fg} />
      <path d="M22 51 Q50 24 78 51 Q50 78 22 51 Z" fill={eye} />
      <circle cx="50" cy="51" r="12" fill={LUEG_TEAL} />
      <circle cx="50" cy="51" r="5" fill={LUEG_NAVY} />
      <circle cx="54" cy="46.5" r="2.4" fill="#fff" />
    </svg>
  );
}
