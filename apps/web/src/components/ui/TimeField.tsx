import clsx from 'clsx';
import { ChevronDown, Clock } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button.js';
import { useDismiss, useFloatingPosition } from './floating.js';

interface TimeFieldProps {
  label?: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  minuteStep?: number;
  presets?: string[];
  disabled?: boolean;
  className?: string;
}

const DEFAULT_PRESETS = ['08:00', '12:00', '18:00', '22:00', '23:00'];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function parseTime(value: string): { h: number; m: number } {
  const [hs, ms] = value.split(':');
  const h = Math.min(23, Math.max(0, Number(hs) || 0));
  const m = Math.min(59, Math.max(0, Number(ms) || 0));
  return { h, m };
}

export function TimeField({
  label,
  hint,
  value,
  onChange,
  minuteStep = 5,
  presets = DEFAULT_PRESETS,
  disabled,
  className,
}: TimeFieldProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minuteListRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const close = useCallback(() => setOpen(false), []);
  const pos = useFloatingPosition(triggerRef, open, { minWidth: 240, maxHeight: 360 });
  useDismiss(open, close, [triggerRef, panelRef]);

  const { h, m } = parseTime(value);
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const minuteSet = new Set<number>();
  for (let i = 0; i < 60; i += minuteStep) minuteSet.add(i);
  minuteSet.add(m);
  const minutes = Array.from(minuteSet).sort((a, b) => a - b);

  // Centraliza hora/minuto selecionados ao abrir
  useEffect(() => {
    if (!open || !pos) return;
    const raf = requestAnimationFrame(() => {
      for (const [list, v] of [
        [hourListRef.current, h],
        [minuteListRef.current, m],
      ] as const) {
        const btn = list?.querySelector<HTMLElement>(`[data-value="${v}"]`);
        if (list && btn) {
          list.scrollTop = btn.offsetTop - list.clientHeight / 2 + btn.offsetHeight / 2;
        }
      }
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pos !== null]);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (!disabled) setOpen(true);
    } else if (e.key === 'Escape' && open) {
      setOpen(false);
    }
  }

  return (
    <div className={clsx('space-y-1.5', className)}>
      {label && (
        <label
          className="block text-xs font-semibold text-zinc-300"
          onClick={() => triggerRef.current?.focus()}
        >
          {label}
        </label>
      )}

      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKeyDown}
        className={clsx(
          'flex w-full items-center justify-between gap-2 rounded-xl border border-zinc-700/80 bg-zinc-900 px-3 py-2 shadow-sm shadow-zinc-100/[0.03] text-left text-sm text-zinc-100 transition-colors hover:border-zinc-700 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:opacity-60',
          open && 'border-brand-500 ring-4 ring-brand-500/15',
        )}
      >
        <span className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-zinc-500" />
          <span className="tabular-nums">{`${pad(h)}:${pad(m)}`}</span>
        </span>
        <ChevronDown
          className={clsx(
            'h-4 w-4 shrink-0 text-zinc-500 transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            style={{
              position: 'fixed',
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxHeight,
            }}
            className="dropdown-enter z-[70] overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900 p-2 shadow-2xl shadow-zinc-100/15"
          >
            {presets.length > 0 && (
              <div className="flex flex-wrap gap-1 border-b border-zinc-800 pb-2">
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange(p);
                      setOpen(false);
                    }}
                    className={clsx(
                      'rounded-md border px-2 py-1 text-xs tabular-nums',
                      p === `${pad(h)}:${pad(m)}`
                        ? 'border-brand-500 bg-brand-600/20 text-brand-200'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200',
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-2">
              <div>
                <div className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  Hora
                </div>
                <div ref={hourListRef} className="relative max-h-48 space-y-0.5 overflow-y-auto pr-1">
                  {hours.map((hv) => (
                    <button
                      key={hv}
                      type="button"
                      data-value={hv}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => onChange(`${pad(hv)}:${pad(m)}`)}
                      className={clsx(
                        'w-full rounded-lg py-1.5 text-center text-sm tabular-nums',
                        hv === h
                          ? 'bg-brand-600 font-semibold text-white'
                          : 'text-zinc-300 hover:bg-zinc-800',
                      )}
                    >
                      {pad(hv)}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  Minuto
                </div>
                <div
                  ref={minuteListRef}
                  className="relative max-h-48 space-y-0.5 overflow-y-auto pr-1"
                >
                  {minutes.map((mv) => (
                    <button
                      key={mv}
                      type="button"
                      data-value={mv}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onChange(`${pad(h)}:${pad(mv)}`);
                        setOpen(false);
                      }}
                      className={clsx(
                        'w-full rounded-lg py-1.5 text-center text-sm tabular-nums',
                        mv === m
                          ? 'bg-brand-600 font-semibold text-white'
                          : 'text-zinc-300 hover:bg-zinc-800',
                      )}
                    >
                      {pad(mv)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between border-t border-zinc-800 pt-2">
              <span className="text-sm font-semibold tabular-nums text-brand-300">
                {`${pad(h)}:${pad(m)}`}
              </span>
              <Button size="sm" type="button" onClick={close}>
                Concluir
              </Button>
            </div>
          </div>,
          document.body,
        )}

      {hint && <p className="text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}
