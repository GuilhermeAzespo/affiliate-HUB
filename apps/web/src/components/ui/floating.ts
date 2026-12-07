import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export interface FloatingPos {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'top' | 'bottom';
}

export function useFloatingPosition(
  triggerRef: RefObject<HTMLElement>,
  open: boolean,
  opts: { minWidth?: number; maxHeight?: number } = {},
): FloatingPos | null {
  const { minWidth = 0, maxHeight = 288 } = opts;
  const [pos, setPos] = useState<FloatingPos | null>(null);

  const update = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const spaceBelow = window.innerHeight - r.bottom - gap - margin;
    const spaceAbove = r.top - gap - margin;
    const placeTop = spaceBelow < Math.min(maxHeight, 200) && spaceAbove > spaceBelow;
    const width = Math.max(r.width, minWidth);
    const left = Math.min(Math.max(margin, r.left), window.innerWidth - width - margin);
    setPos(
      placeTop
        ? {
            bottom: window.innerHeight - r.top + gap,
            left,
            width,
            maxHeight: Math.min(maxHeight, spaceAbove),
            placement: 'top',
          }
        : {
            top: r.bottom + gap,
            left,
            width,
            maxHeight: Math.min(maxHeight, spaceBelow),
            placement: 'bottom',
          },
    );
  }, [triggerRef, minWidth, maxHeight]);

  useLayoutEffect(() => {
    if (open) update();
  }, [open, update]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, update]);

  return pos;
}

export function useDismiss(
  open: boolean,
  onClose: () => void,
  refs: Array<RefObject<HTMLElement>>,
): void {
  useEffect(() => {
    if (!open) return;

    function onMouseDown(e: MouseEvent) {
      const target = e.target as Node | null;
      if (target && refs.some((ref) => ref.current?.contains(target))) return;
      onClose();
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);
}
