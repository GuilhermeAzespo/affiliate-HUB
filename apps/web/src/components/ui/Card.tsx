import clsx from 'clsx';
import type { HTMLAttributes } from 'react';

export type CardAccent = 'violet' | 'green' | 'red' | 'amber' | 'blue';

const accentBar: Record<CardAccent, string> = {
  violet: 'before:from-brand-500 before:to-brand-300/40',
  green: 'before:from-emerald-500 before:to-emerald-500/30',
  red: 'before:from-rose-500 before:to-rose-500/30',
  amber: 'before:from-amber-500 before:to-amber-500/30',
  blue: 'before:from-sky-500 before:to-sky-500/30',
};

const accentGlow: Record<CardAccent, string> = {
  violet: 'after:bg-brand-500/[0.07]',
  green: 'after:bg-emerald-500/[0.08]',
  red: 'after:bg-rose-500/[0.07]',
  amber: 'after:bg-amber-500/[0.09]',
  blue: 'after:bg-sky-500/[0.08]',
};

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Barra colorida no topo + brilho suave no canto, como nos cards de status. */
  accent?: CardAccent;
  interactive?: boolean;
}

export function Card({ className, children, accent, interactive, ...props }: CardProps) {
  return (
    <div
      className={clsx(
        'relative rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-card',
        interactive && 'transition-all duration-200 hover:-translate-y-0.5 hover:shadow-card-hover',
        accent && [
          'overflow-hidden',
          "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-gradient-to-r before:content-['']",
          "after:pointer-events-none after:absolute after:-right-10 after:-top-10 after:h-32 after:w-32 after:rounded-full after:blur-2xl after:content-['']",
          accentBar[accent],
          accentGlow[accent],
        ],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
