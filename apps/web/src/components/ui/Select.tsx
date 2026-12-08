import clsx from 'clsx';
import { Check, ChevronDown } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useDismiss, useFloatingPosition } from './floating.js';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
  icon?: ReactNode;
}

interface SelectProps<T extends string> {
  label?: string;
  hint?: string;
  error?: string;
  value: T;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function Select<T extends string>({
  label,
  hint,
  error,
  value,
  onChange,
  options,
  placeholder = 'Selecione...',
  disabled,
  className,
}: SelectProps<T>) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const close = useCallback(() => setOpen(false), []);
  const pos = useFloatingPosition(triggerRef, open, { maxHeight: 288 });
  useDismiss(open, close, [triggerRef, panelRef]);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  function firstEnabled(): number {
    return options.findIndex((o) => !o.disabled);
  }

  function openPanel() {
    if (disabled) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : firstEnabled());
    setOpen(true);
  }

  function choose(opt: SelectOption<T>) {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function move(dir: 1 | -1) {
    if (options.length === 0) return;
    let i = activeIndex;
    for (let n = 0; n < options.length; n++) {
      i = (i + dir + options.length) % options.length;
      if (!options[i]?.disabled) {
        setActiveIndex(i);
        return;
      }
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (!open) openPanel();
        else move(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (!open) openPanel();
        else move(-1);
        break;
      case 'Home':
        if (open) {
          e.preventDefault();
          setActiveIndex(firstEnabled());
        }
        break;
      case 'End':
        if (open) {
          e.preventDefault();
          for (let i = options.length - 1; i >= 0; i--) {
            if (!options[i]?.disabled) {
              setActiveIndex(i);
              break;
            }
          }
        }
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (!open) openPanel();
        else {
          const opt = options[activeIndex];
          if (opt) choose(opt);
        }
        break;
      case 'Escape':
      case 'Tab':
        if (open) setOpen(false);
        break;
      default:
        break;
    }
  }

  // Mantém a opção ativa visível ao navegar pelo teclado
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const panel = panelRef.current;
    const el = panel?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    if (!panel || !el) return;
    if (el.offsetTop < panel.scrollTop) {
      panel.scrollTop = el.offsetTop - 4;
    } else if (el.offsetTop + el.offsetHeight > panel.scrollTop + panel.clientHeight) {
      panel.scrollTop = el.offsetTop + el.offsetHeight - panel.clientHeight + 4;
    }
  }, [open, activeIndex, pos]);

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
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => (open ? setOpen(false) : openPanel())}
        onKeyDown={onKeyDown}
        className={clsx(
          'flex w-full items-center justify-between gap-2 rounded-xl border border-zinc-700/80 bg-zinc-900 px-3 py-2 shadow-sm shadow-zinc-100/[0.03] text-left text-sm text-zinc-100 transition-colors hover:border-zinc-700 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:opacity-60',
          open && 'border-brand-500 ring-4 ring-brand-500/15',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected?.icon}
          <span className={clsx('truncate', !selected && 'text-zinc-500')}>
            {selected ? selected.label : placeholder}
          </span>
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
            id={listId}
            role="listbox"
            style={{
              position: 'fixed',
              top: pos.top,
              bottom: pos.bottom,
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxHeight,
            }}
            className="dropdown-enter z-[70] overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900 p-1 shadow-2xl shadow-zinc-100/15"
          >
            {options.length === 0 ? (
              <div className="px-2.5 py-2 text-sm text-zinc-500">Nenhuma opção</div>
            ) : (
              options.map((opt, i) => {
                const isSelected = opt.value === value;
                const isActive = i === activeIndex;
                return (
                  <div
                    key={opt.value}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled}
                    data-index={i}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(opt)}
                    onMouseEnter={() => !opt.disabled && setActiveIndex(i)}
                    className={clsx(
                      'flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm',
                      opt.disabled && 'cursor-not-allowed opacity-40',
                      isActive && !opt.disabled && 'bg-zinc-800 text-zinc-100',
                      isSelected ? 'font-medium text-brand-300' : !isActive && 'text-zinc-300',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {opt.icon}
                      <span className="min-w-0">
                        <span className="block truncate">{opt.label}</span>
                        {opt.description && (
                          <span className="block text-xs font-normal text-zinc-500">
                            {opt.description}
                          </span>
                        )}
                      </span>
                    </span>
                    {isSelected && <Check className="h-4 w-4 shrink-0 text-brand-400" />}
                  </div>
                );
              })
            )}
          </div>,
          document.body,
        )}

      {hint && !error && <p className="text-xs text-zinc-500">{hint}</p>}
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}
