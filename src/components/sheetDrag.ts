/**
 * Attaches smooth pointer/touch drag-to-resize behavior to a mobile bottom sheet handle.
 * Supports minimal (peek), half, and full-screen detents, plus optional swipe-down to close.
 */
export interface SheetDragOptions {
  handle: HTMLElement;
  sheet: HTMLElement;
  onTap?: () => void;
  onClose?: () => void;
  onDetent?: (detent: 'peek' | 'half' | 'full') => void;
  minHeight?: number;
  peekHeight?: number;
}

export function attachSheetDrag(opts: SheetDragOptions): void {
  const { handle, sheet, onTap, onClose, onDetent } = opts;
  const peekH = opts.peekHeight ?? 186;
  const minH = opts.minHeight ?? 96;

  handle.style.touchAction = 'none';
  handle.style.cursor = 'grab';

  let dragging = false;
  let moved = false;
  let startY = 0;
  let startH = 0;
  let lastY = 0;
  let lastTime = 0;
  let velocity = 0;

  const getMaxH = () => Math.max(peekH + 120, Math.round(window.innerHeight * 0.96));
  const getHalfH = () => Math.max(peekH + 80, Math.round(window.innerHeight * 0.56));

  const clearInline = () => {
    sheet.style.height = '';
    sheet.style.maxHeight = '';
    sheet.style.transition = '';
    handle.style.cursor = 'grab';
  };

  handle.addEventListener('pointerdown', (e: PointerEvent) => {
    if (window.innerWidth > 599) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragging = true;
    moved = false;
    startY = e.clientY;
    lastY = e.clientY;
    lastTime = performance.now();
    velocity = 0;
    startH = sheet.getBoundingClientRect().height;
    sheet.style.transition = 'none';
    handle.style.cursor = 'grabbing';
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events
    }
  });

  handle.addEventListener('pointermove', (e: PointerEvent) => {
    if (!dragging) return;
    const dy = startY - e.clientY;
    if (Math.abs(dy) > 6) moved = true;
    if (!moved) return;

    const now = performance.now();
    const dt = Math.max(1, now - lastTime);
    velocity = (lastY - e.clientY) / dt; // positive = dragging up
    lastY = e.clientY;
    lastTime = now;

    const nextH = Math.max(minH, Math.min(getMaxH(), startH + dy));
    sheet.style.height = `${Math.round(nextH)}px`;
    sheet.style.maxHeight = `${Math.round(nextH)}px`;
  });

  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    try {
      handle.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (!moved) {
      clearInline();
      onTap?.();
      return;
    }

    const curH = sheet.getBoundingClientRect().height;
    const maxH = getMaxH();
    const halfH = getHalfH();

    clearInline();

    if (onClose && (curH < 120 || velocity < -0.75)) {
      onClose();
      return;
    }

    let target: 'peek' | 'half' | 'full' = 'half';
    if (velocity > 0.6) {
      target = curH > halfH - 40 ? 'full' : 'half';
    } else if (velocity < -0.6) {
      target = curH < halfH + 40 ? 'peek' : 'half';
    } else {
      const dPeek = Math.abs(curH - peekH);
      const dHalf = Math.abs(curH - halfH);
      const dFull = Math.abs(curH - maxH);
      if (dPeek <= dHalf && dPeek <= dFull) target = 'peek';
      else if (dFull <= dHalf) target = 'full';
      else target = 'half';
    }

    onDetent?.(target);
  };

  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', endDrag);
}
