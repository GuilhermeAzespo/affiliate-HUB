import clsx from 'clsx';
import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react';

interface FieldBaseProps {
  label?: string;
  hint?: string;
  error?: string;
}

export function Input({
  label,
  hint,
  error,
  className,
  ...props
}: FieldBaseProps & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="space-y-1.5">
      {label && <label className="block text-xs font-semibold text-zinc-300">{label}</label>}
      <input
        className={clsx(
          'w-full rounded-xl border border-zinc-700/80 bg-zinc-900 px-3 py-2 shadow-sm shadow-zinc-100/[0.03] text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 disabled:opacity-60',
          className,
        )}
        {...props}
      />
      {hint && !error && <p className="text-xs text-zinc-500">{hint}</p>}
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}

export function Textarea({
  label,
  hint,
  error,
  className,
  ...props
}: FieldBaseProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <div className="space-y-1.5">
      {label && <label className="block text-xs font-semibold text-zinc-300">{label}</label>}
      <textarea
        className={clsx(
          'w-full rounded-xl border border-zinc-700/80 bg-zinc-900 px-3 py-2 shadow-sm shadow-zinc-100/[0.03] text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 disabled:opacity-60',
          className,
        )}
        {...props}
      />
      {hint && !error && <p className="text-xs text-zinc-500">{hint}</p>}
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}

export { Select } from './Select.js';
export type { SelectOption } from './Select.js';
