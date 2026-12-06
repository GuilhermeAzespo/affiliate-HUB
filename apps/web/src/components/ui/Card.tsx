import clsx from 'clsx';
import type { HTMLAttributes } from 'react';

export function Card({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={clsx(
        'rounded-xl border border-zinc-800/90 bg-zinc-900/70 p-5 shadow-sm',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
