import clsx from 'clsx';
import type { HTMLAttributes } from 'react';

type BadgeTone = 'neutral' | 'violet' | 'green' | 'red' | 'amber' | 'blue';

const toneMap: Record<BadgeTone, string> = {
  neutral: 'bg-zinc-800 text-zinc-300 border-zinc-700',
  violet: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  green: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  red: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  blue: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
};

export function Badge({
  tone = 'neutral',
  className,
  children,
  ...props
}: { tone?: BadgeTone } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium [&>svg]:shrink-0',
        toneMap[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}
