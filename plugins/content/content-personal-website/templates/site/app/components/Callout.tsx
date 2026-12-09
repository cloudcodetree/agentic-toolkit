const TONES = {
  tip: 'Tip',
  warn: 'Warning',
  note: 'Note',
} as const;

export default function Callout({ tone = 'note', children }: { tone?: keyof typeof TONES; children: React.ReactNode }) {
  return (
    <aside className="not-prose my-6 rounded-card border border-line bg-surface px-5 py-4" role="note">
      <p className="mb-1 text-sm font-semibold text-accent">{TONES[tone]}</p>
      <div className="text-sm leading-relaxed [&_a]:text-accent [&_a]:underline">{children}</div>
    </aside>
  );
}
