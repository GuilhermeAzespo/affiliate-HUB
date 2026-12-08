import clsx from 'clsx';
import type { ReactNode } from 'react';

export interface TabOption<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
}

interface TabsProps<T extends string> {
  tabs: TabOption<T>[];
  active: T;
  onChange: (id: T) => void;
}

export function Tabs<T extends string>({ tabs, active, onChange }: TabsProps<T>) {
  return (
    <div className="flex flex-wrap gap-1 rounded-2xl border border-zinc-800 bg-zinc-900 p-1.5 shadow-card">
      {tabs.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChange(tab.id)}
            className={clsx(
              'inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-all',
              isActive
                ? 'bg-gradient-to-br from-brand-600 to-brand-700 text-white shadow-sm shadow-brand-700/25'
                : 'text-zinc-400 hover:bg-zinc-950 hover:text-zinc-200',
            )}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== 0 && (
              <span
                className={clsx(
                  'rounded-full px-1.5 py-0.5 text-[11px] font-bold',
                  isActive ? 'bg-white/20 text-white' : 'bg-zinc-800 text-zinc-300',
                )}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
