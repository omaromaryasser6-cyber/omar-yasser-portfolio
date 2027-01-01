/**
 * Lightweight software skill marks.
 * Brand-recognisable monogram tiles (official product colours) instead of heavy
 * third-party SVG packs. Decorative only — the product name is rendered as text.
 */

export function AfterEffectsIcon({ size = 30 }) {
  return (
    <span
      className="sw-icon sw-icon--ae"
      style={{ '--sw-size': `${size}px` }}
      aria-hidden="true"
    >
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none">
        <path d="M4 17.5 8.4 6h2.5l4.4 11.5h-2.5l-.95-2.7H7.4L6.45 17.5H4Zm4.05-4.7h2.9L9.5 8.6l-1.45 4.2Z" fill="#E6E6FF" />
        <path d="M14.2 17.5V6h2.1v1.35c.55-.95 1.5-1.55 2.75-1.55 1.95 0 3.2 1.5 3.2 3.9 0 2.45-1.35 4-3.4 4-1.1 0-1.95-.4-2.5-1.15V17.5h-2.1Zm2.15-5.85c0 1.4.7 2.25 1.85 2.25 1.15 0 1.85-.85 1.85-2.25 0-1.4-.7-2.2-1.85-2.2-1.15 0-1.85.8-1.85 2.2Z" fill="#9999FF" />
      </svg>
    </span>
  );
}

export function PremiereIcon({ size = 30 }) {
  return (
    <span
      className="sw-icon sw-icon--pr"
      style={{ '--sw-size': `${size}px` }}
      aria-hidden="true"
    >
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none">
        <path d="M4 17.5V6h4.6c2.5 0 4.1 1.35 4.1 3.55 0 2.25-1.65 3.6-4.2 3.6H6.2v4.35H4Zm2.2-6.15h2.2c1.35 0 2.1-.65 2.1-1.8 0-1.1-.75-1.7-2.1-1.7H6.2v3.5Z" fill="#E6E6FF" />
        <path d="M14.4 17.5V9.1h2.05v1.5c.55-1.05 1.5-1.7 2.85-1.7.4 0 .75.05 1.05.15v2.1c-.35-.1-.7-.15-1.05-.15-1.7 0-2.8 1.05-2.8 2.85v3.65h-2.1Z" fill="#9999FF" />
      </svg>
    </span>
  );
}

export function CapCutIcon({ size = 30 }) {
  return (
    <span
      className="sw-icon sw-icon--cc"
      style={{ '--sw-size': `${size}px` }}
      aria-hidden="true"
    >
      <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none">
        <path
          d="M3.5 7.2h6.1l1.5 2.1 1.5-2.1h7.9l-4.6 5.4 4.9 6.2h-6.3l-3.4-4.4-3.3 4.4H2.9l5-6.3L3.5 7.2Z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

export const SOFTWARE = [
  { id: 'ae', name: 'Adobe After Effects', Icon: AfterEffectsIcon, note: 'Motion graphics & VFX' },
  { id: 'pr', name: 'Adobe Premiere Pro', Icon: PremiereIcon, note: 'Editing & storytelling' },
  { id: 'cc', name: 'CapCut', Icon: CapCutIcon, note: 'Fast social cuts' },
];
