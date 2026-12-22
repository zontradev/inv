/**
 * Attaches Photoshop-style draggable vertical resize dividers to desktop side panels.
 * Updates CSS custom properties (--drawer-w / --inspector-w) within safe limits.
 */
export function attachPanelResizers(onResize?: () => void): void {
  const workspace = document.querySelector<HTMLElement>('.eis-workspace');
  const drawer = document.querySelector<HTMLElement>('.eis-drawer');
  const inspector = document.querySelector<HTMLElement>('.eis-right-panel');
  if (!workspace) return;

  const makeHandle = (side: 'left' | 'right', target: HTMLElement) => {
    if (target.querySelector(`.eis-resizer-${side}`)) return;
    const handle = document.createElement('div');
    handle.className = `eis-panel-resizer eis-resizer-${side} no-print`;
    handle.title = 'Drag to resize panel (double-click to reset)';
    target.append(handle);

    let dragging = false;
    let startX = 0;
    let startW = 0;
    const cssVar = side === 'left' ? '--drawer-w' : '--insp-w';
    const minW = side === 'left' ? 236 : 248;
    const maxW = side === 'left' ? 540 : 480;
    const defaultW = side === 'left' ? 308 : 284;

    handle.addEventListener('dblclick', () => {
      document.documentElement.style.setProperty(cssVar, `${defaultW}px`);
      onResize?.();
    });

    handle.addEventListener('pointerdown', (e: PointerEvent) => {
      if (window.innerWidth < 768) return;
      e.preventDefault();
      dragging = true;
      startX = e.clientX;
      startW = target.getBoundingClientRect().width;
      handle.classList.add('active');
      document.body.classList.add('eis-resizing-panel');
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    });

    handle.addEventListener('pointermove', (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const next = side === 'left' ? startW + dx : startW - dx;
      const clamped = Math.max(minW, Math.min(maxW, Math.round(next)));
      document.documentElement.style.setProperty(cssVar, `${clamped}px`);
      onResize?.();
    });

    const end = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove('active');
      document.body.classList.remove('eis-resizing-panel');
      try {
        handle.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      onResize?.();
    };

    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  if (drawer) makeHandle('left', drawer);
  if (inspector) makeHandle('right', inspector);
}
