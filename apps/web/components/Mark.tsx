import type { VerdictReason } from '@safegate/types.js';

const SHAPE: Record<VerdictReason['level'], React.ReactNode> = {
  high: <path d="M6.5 6.5l7 7m0-7l-7 7" />,
  caution: <path d="M10 5.5v5.5m0 3v.01" />,
  unknown: <path d="M7.75 7.75a2.25 2.25 0 1 1 3.4 1.95c-.7.4-1.15.9-1.15 1.7m0 2.6v.01" />,
  ok: <path d="M6 10.4l2.7 2.7L14 7.4" />,
};

const WORD: Record<VerdictReason['level'], string> = {
  high: 'High risk',
  caution: 'Careful',
  unknown: 'Not known',
  ok: 'Passed',
};

/** A shape for each kind of reason, so that colour is never the only cue. */
export function Mark({ level }: { level: VerdictReason['level'] }) {
  return (
    <svg className={`mark mark-${level}`} viewBox="0 0 20 20" role="img" aria-label={WORD[level]}>
      <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        {SHAPE[level]}
      </g>
    </svg>
  );
}
