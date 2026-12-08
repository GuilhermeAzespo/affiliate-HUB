import clsx from 'clsx';
import type { HTMLAttributes } from 'react';

type BadgeTone = 'neutral' | 'violet' | 'green' | 'red' | 'amber' | 'blue';

const toneMap: Record<BadgeTone, string> = {
  neutral: 'bg-zinc-800/80 text-zinc-300 border-zinc-700/70',
  violet: 'bg-brand-500/10 text-brand-300 border-brand-500/20',
  green: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
  red: 'bg-rose-500/10 text-rose-300 border-rose-500/20',
  amber: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  blue: 'bg-sky-500/10 text-sky-300 border-sky-500/20',
};

const dotMap: Record<BadgeTone, string> = {
  neutral: 'bg-zinc-500',
  violet: 'bg-brand-500',
  green: 'bg-emerald-500',
  red: 'bg-rose-500',
  amber: 'bg-amber-500',
  blue: 'bg-sky-500',
};

export function Badge({
  tone = 'neutral',
  dot,
  className,
  children,
  ...props
}: { tone?: BadgeTone; dot?: boolean } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold [&>svg]:shrink-0',
        toneMap[tone],
        className,
      )}
      {...props}
    >
      {dot && <span className={clsx('h-1.5 w-1.5 rounded-full', dotMap[tone])} />}
      {children}
    </span>
  );
}
