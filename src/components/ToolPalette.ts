import {
  Brush,
  Eraser,
  GripVertical,
  Hand,
  Minus,
  MoreHorizontal,
  MousePointer2,
  PenTool,
  Pencil,
  Square,
  SquareDashedMousePointer,
  Table2,
  Type,
} from 'lucide';
import type { StudioStore } from '../state/studioStore.ts';
import type { EditorController } from '../engine/canvas/editorController.ts';
import { assetCache } from '../engine/storage/assetCache.ts';
import { createId } from '../utils/id.ts';
import { btn, el, lucideIcon } from './dom.ts';
import { openSignatureStudio } from './modals/SignatureModal.ts';

type DrawOverlayMode = 'pen-vector' | 'pen-line' | 'brush' | null;

const BRUSH_SWATCHES = ['#0f172a', '#1d4ed8', '#dc2626', '#059669', '#d97706', '#7c3aed', '#64748b'];

export class ToolPalette {
  public root: HTMLElement;
  private toolsWrap = el('div', 'eis-tool-list');
  private moreMenu = el('div', 'eis-tool-popover hidden');
  private activePop = el('div', 'eis-tool-popover hidden');
  private collapsed = false;
  private rotDeg = 0; // 0, 90, 180, 270
  private activeTool = 'pointer';
  private openPopKind: 'pen' | 'brush' | 'eraser' | 'table' | null = null;
  private posX = 42;
  private posY = 44;

  // Drawing tool options
  private brushSize = 6;
  private brushColor = '#0f172a';
  private brushOpacity = 1;
  private brushCursor: 'crosshair' | 'circle' | 'brush' = 'circle';
  private eraserSize = 18;
  private eraserShape: 'round' | 'square' = 'round';
  private penStrokeWidth = 2.5;
  private penColor = '#1d4ed8';
  private overlayCleanup: (() => void) | null = null;

  constructor(
    private stage: HTMLElement,
    private store: StudioStore,
    private editor: EditorController,
    private notify: (msg: string) => void,
    private onChanged: () => void,
  ) {
    this.root = el('div', 'eis-tool-palette no-print');
    this.root.setAttribute('aria-label', 'Primary canvas tools');

    const grip = el('button', 'eis-tool-grip');
    grip.type = 'button';
    grip.title = 'Click: hide/show tools · Hold & drag: move · Double-click: rotate 90°';
    grip.append(lucideIcon(GripVertical, 14));
    this.bindGrip(grip);

    this.root.append(grip, this.toolsWrap, this.moreMenu, this.activePop);
    stage.append(this.root);

    this.applyPosition();
    this.renderTools();

    window.addEventListener('resize', () => {
      this.clampToStage();
      this.renderTools();
    });
    document.addEventListener('pointerdown', e => {
      if (!this.root.contains(e.target as Node)) {
        this.moreMenu.classList.add('hidden');
        this.activePop.classList.add('hidden');
        this.openPopKind = null;
      }
    });
  }

  private closePopovers(): void {
    this.moreMenu.classList.add('hidden');
    this.activePop.classList.add('hidden');
    this.openPopKind = null;
  }

  private positionPopover(pop: HTMLElement): void {
    // Reset inline edges
    pop.style.left = '';
    pop.style.right = '';
    pop.style.top = '';
    pop.style.bottom = '';
    const sw = this.stage.clientWidth;
    const sh = this.stage.clientHeight;
    const pr = this.root.getBoundingClientRect();
    const sr = this.stage.getBoundingClientRect();
    const relX = pr.left - sr.left;
    const relY = pr.top - sr.top;
    const isHoriz = this.root.classList.contains('is-horizontal');
    const nearRight = relX > sw * 0.56;
    const nearBottom = relY > sh * 0.52;

    if (isHoriz) {
      if (nearRight) pop.style.right = '0';
      else pop.style.left = '0';
      if (nearBottom) pop.style.bottom = 'calc(100% + 8px)';
      else pop.style.top = 'calc(100% + 8px)';
    } else {
      if (nearRight) pop.style.right = 'calc(100% + 8px)';
      else pop.style.left = 'calc(100% + 8px)';
      if (nearBottom) pop.style.bottom = '0';
      else pop.style.top = '0';
    }
  }

  private togglePopover(kind: 'pen' | 'brush' | 'eraser' | 'table', renderFn: () => void): void {
    this.moreMenu.classList.add('hidden');
    if (this.openPopKind === kind && !this.activePop.classList.contains('hidden')) {
      this.activePop.classList.add('hidden');
      this.openPopKind = null;
      return;
    }
    this.openPopKind = kind;
    renderFn();
    this.positionPopover(this.activePop);
    this.activePop.classList.remove('hidden');
  }

  private bindGrip(grip: HTMLElement): void {
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origX = 0;
    let origY = 0;
    let clickTimer: ReturnType<typeof setTimeout> | undefined;

    grip.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      origX = this.posX;
      origY = this.posY;
      try {
        grip.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    });

    grip.addEventListener('pointermove', (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > 5) moved = true;
      if (!moved) return;
      this.posX = origX + dx;
      this.posY = origY + dy;
      this.clampToStage();
      this.applyPosition();
    });

    const end = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      try {
        grip.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      if (!moved) {
        if (clickTimer) {
          clearTimeout(clickTimer);
          clickTimer = undefined;
          this.rotDeg = (this.rotDeg + 90) % 360;
          this.root.dataset.rot = String(this.rotDeg);
          this.root.classList.toggle('is-horizontal', this.rotDeg === 90 || this.rotDeg === 270);
          requestAnimationFrame(() => {
            this.clampToStage();
            this.applyPosition();
          });
          this.notify(`Tool bar rotated to ${this.rotDeg}°`);
        } else {
          clickTimer = setTimeout(() => {
            clickTimer = undefined;
            this.collapsed = !this.collapsed;
            this.root.classList.toggle('is-collapsed', this.collapsed);
            this.closePopovers();
          }, 210);
        }
      }
    };

    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  }

  private clampToStage(): void {
    const sw = Math.max(200, this.stage.clientWidth);
    const sh = Math.max(200, this.stage.clientHeight);
    const rw = this.root.offsetWidth || 42;
    const rh = this.root.offsetHeight || 240;
    this.posX = Math.max(6, Math.min(sw - rw - 6, this.posX));
    this.posY = Math.max(6, Math.min(sh - rh - 6, this.posY));
  }

  private applyPosition(): void {
    this.root.style.left = `${Math.round(this.posX)}px`;
    this.root.style.top = `${Math.round(this.posY)}px`;
  }

  private makeBaseTextStyle(fontFamily: string, fontWeight = 400) {
    return {
      fontFamily,
      fontSizePt: 9,
      fontWeight,
      italic: false,
      underline: false,
      color: '#0f172a',
      align: 'left' as const,
      verticalAlign: 'top' as const,
      lineHeight: 1.35,
      letterSpacing: 0,
      uppercase: false,
    };
  }

  private makeNoShadow() {
    return { enabled: false, blurMm: 2, offsetXMm: 0, offsetYMm: 1, color: 'rgba(15,23,42,0.12)' };
  }

  private commitDataUrlAsElement(dataUrl: string, name: string, wMm: number, hMm: number): void {
    const assetId = createId('asset-draw');
    assetCache.put({
      id: assetId,
      name,
      kind: 'image',
      mimeType: 'image/png',
      dataUrl,
      width: 600,
      height: 400,
      createdAt: Date.now(),
    });
    const doc = this.store.state.document;
    const x = Math.round(doc.margins.left + Math.max(0, (doc.widthMm - doc.margins.left - doc.margins.right - wMm) / 2));
    const y = Math.round(doc.margins.top + 20);
    const id = createId('img-draw');
    this.store.mutate(w => {
      w.elements.push({
        id,
        kind: 'image',
        name,
        assetId,
        imageFit: 'contain',
        x,
        y,
        w: Math.max(18, Math.min(doc.widthMm - doc.margins.left - doc.margins.right, wMm)),
        h: Math.max(12, Math.min(doc.heightMm - doc.margins.top - doc.margins.bottom, hMm)),
        rotation: 0,
        visible: true,
        locked: false,
        groupId: null,
        zIndex: w.elements.length + 1,
        pageMode: 'all',
        style: {
          fill: 'transparent',
          stroke: 'transparent',
          strokeWidthMm: 0,
          strokeDash: 'solid',
          gradient: null,
          opacity: 1,
          radiusMm: 0,
          paddingMm: 0,
          shadow: this.makeNoShadow(),
          text: this.makeBaseTextStyle(w.brand.bodyFont),
        },
      });
    }, { scope: 'visual' });
    this.store.setSelection([id]);
    this.onChanged();
    this.notify(`${name} added to canvas`);
  }

  private startDrawOverlay(mode: DrawOverlayMode): void {
    this.overlayCleanup?.();
    this.overlayCleanup = null;
    if (!mode) return;
    if (this.store.canvasLocked) {
      this.notify('Canvas is locked');
      return;
    }

    const overlay = el('div', 'eis-draw-overlay no-print');
    const bar = el('div', 'eis-draw-bar');
    const modeLabel = mode === 'pen-vector'
      ? 'Vector Pen: click points to draw · Finish to insert'
      : mode === 'pen-line'
        ? 'Line Pen: drag to draw freehand line'
        : 'Brush: drag to paint on page';
    bar.append(el('span', '', modeLabel));

    const canvas = document.createElement('canvas');
    canvas.className = 'eis-draw-canvas';
    if (mode === 'brush') {
      canvas.style.cursor = this.brushCursor === 'circle' ? 'none' : this.brushCursor === 'brush' ? 'cell' : 'crosshair';
    }
    const brushRing = el('div', 'eis-brush-cursor hidden');
    const readout = el('div', 'eis-draw-readout hidden');

    const cleanup = () => {
      overlay.remove();
      window.removeEventListener('keydown', onKey);
      this.overlayCleanup = null;
      this.activeTool = 'pointer';
      this.renderTools();
    };
    this.overlayCleanup = cleanup;

    const resize = () => {
      const r = this.stage.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(r.width));
      canvas.height = Math.max(1, Math.round(r.height));
    };

    const points: { x: number; y: number }[] = [];
    let isDown = false;
    let hasInk = false;
    const ctx = canvas.getContext('2d');

    const renderVectorPreview = (cursor?: { x: number; y: number }) => {
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (points.length === 0) return;
      ctx.save();
      ctx.strokeStyle = this.penColor;
      ctx.lineWidth = this.penStrokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(points[0]!.x, points[0]!.y);
      for (let i = 1; i < points.length; i++) {
        const prev = points[i - 1]!;
        const cur = points[i]!;
        const mx = (prev.x + cur.x) / 2;
        const my = (prev.y + cur.y) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
      }
      const last = points[points.length - 1]!;
      ctx.lineTo(last.x, last.y);
      if (cursor) ctx.lineTo(cursor.x, cursor.y);
      ctx.stroke();

      for (const pt of points) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.8;
        ctx.fillRect(pt.x - 3.5, pt.y - 3.5, 7, 7);
        ctx.strokeRect(pt.x - 3.5, pt.y - 3.5, 7, 7);
      }
      ctx.restore();
    };

    const commitCanvas = (title: string) => {
      if (mode === 'pen-vector' && points.length >= 2) {
        renderVectorPreview();
        hasInk = true;
      }
      if (!hasInk || !ctx) {
        cleanup();
        return;
      }
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let minX = canvas.width;
      let minY = canvas.height;
      let maxX = 0;
      let maxY = 0;
      for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
          const a = imgData.data[(y * canvas.width + x) * 4 + 3] ?? 0;
          if (a > 8) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX <= minX || maxY <= minY) {
        cleanup();
        return;
      }
      const pad = 8;
      minX = Math.max(0, minX - pad);
      minY = Math.max(0, minY - pad);
      maxX = Math.min(canvas.width, maxX + pad);
      maxY = Math.min(canvas.height, maxY + pad);
      const cropW = maxX - minX;
      const cropH = maxY - minY;
      const out = document.createElement('canvas');
      out.width = cropW;
      out.height = cropH;
      const octx = out.getContext('2d');
      octx?.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
      const pxPerMm = 3.78 * Math.max(0.25, this.editor.viewport.zoom);
      this.commitDataUrlAsElement(out.toDataURL('image/png'), title, cropW / pxPerMm, cropH / pxPerMm);
      cleanup();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cleanup();
      else if (e.key === 'Enter') commitCanvas(mode === 'brush' ? 'Brush Artwork' : 'Pen Vector');
    };
    window.addEventListener('keydown', onKey);

    bar.append(
      btn('Clear', () => {
        points.length = 0;
        hasInk = false;
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
        readout.classList.add('hidden');
      }, { className: 'eis-btn-xs' }),
      btn('Finish & Insert', () => commitCanvas(mode === 'brush' ? 'Brush Artwork' : 'Pen Vector'), { className: 'eis-btn-primary eis-btn-xs' }),
      btn('Cancel', cleanup, { className: 'eis-btn-xs' }),
    );

    overlay.append(bar, canvas, brushRing, readout);
    this.stage.append(overlay);
    resize();

    canvas.addEventListener('pointerleave', () => brushRing.classList.add('hidden'));

    canvas.addEventListener('pointerdown', (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (mode === 'pen-vector') {
        points.push({ x, y });
        hasInk = points.length >= 2;
        renderVectorPreview({ x, y });
      } else {
        isDown = true;
        hasInk = true;
        if (!ctx) return;
        ctx.save();
        ctx.globalAlpha = mode === 'brush' ? this.brushOpacity : 1;
        ctx.strokeStyle = mode === 'brush' ? this.brushColor : this.penColor;
        ctx.lineWidth = mode === 'brush' ? this.brushSize : this.penStrokeWidth;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
      }
    });

    canvas.addEventListener('pointermove', (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (mode === 'pen-vector' && points.length > 0) {
        const last = points[points.length - 1]!;
        const dx = x - last.x;
        const dy = y - last.y;
        const dist = Math.hypot(dx, dy);
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        renderVectorPreview({ x, y });
        readout.classList.remove('hidden');
        readout.style.left = `${Math.round(x + 14)}px`;
        readout.style.top = `${Math.round(y + 14)}px`;
        readout.textContent = `D: ${dist.toFixed(1)} pt | Angle: ${angle.toFixed(1)}° | dX: ${dx.toFixed(0)} dY: ${dy.toFixed(0)}`;
      } else {
        if (mode === 'brush' && this.brushCursor === 'circle') {
          brushRing.classList.remove('hidden');
          const d = Math.max(4, this.brushSize);
          brushRing.style.width = `${d}px`;
          brushRing.style.height = `${d}px`;
          brushRing.style.left = `${Math.round(x - d / 2)}px`;
          brushRing.style.top = `${Math.round(y - d / 2)}px`;
          brushRing.style.borderColor = this.brushColor;
        }
        if (isDown && ctx) {
          ctx.lineTo(x, y);
          ctx.stroke();
        }
      }
    });

    const endStroke = () => {
      if (!isDown || !ctx) return;
      isDown = false;
      ctx.restore();
    };
    canvas.addEventListener('pointerup', endStroke);
    canvas.addEventListener('pointercancel', endStroke);
  }

  private insertElement(kind: 'text' | 'rect' | 'divider'): void {
    if (this.store.canvasLocked) {
      this.notify('Canvas is locked');
      return;
    }
    const doc = this.store.state.document;
    const x = Math.round(doc.margins.left + 10);
    const y = Math.round(doc.margins.top + 18);
    const id = createId(kind);
    this.store.mutate(w => {
      if (kind === 'divider') {
        w.elements.push({
          id,
          kind: 'divider',
          name: 'Divider Line',
          x: doc.margins.left,
          y,
          w: Math.max(40, doc.widthMm - doc.margins.left - doc.margins.right),
          h: 1,
          rotation: 0,
          visible: true,
          locked: false,
          groupId: null,
          zIndex: w.elements.length + 1,
          pageMode: 'all',
          style: {
            fill: '#cbd5e1',
            stroke: 'transparent',
            strokeWidthMm: 0,
            strokeDash: 'solid',
            gradient: null,
            opacity: 1,
            radiusMm: 0,
            paddingMm: 0,
            shadow: this.makeNoShadow(),
            text: this.makeBaseTextStyle(w.brand.bodyFont),
          },
        });
      } else if (kind === 'rect') {
        w.elements.push({
          id,
          kind: 'rect',
          name: 'Shape Block',
          x,
          y,
          w: 44,
          h: 24,
          rotation: 0,
          visible: true,
          locked: false,
          groupId: null,
          zIndex: w.elements.length + 1,
          pageMode: 'all',
          style: {
            fill: '#f1f5f9',
            stroke: '#cbd5e1',
            strokeWidthMm: 0.35,
            strokeDash: 'solid',
            gradient: null,
            opacity: 1,
            radiusMm: 2,
            paddingMm: 2,
            shadow: this.makeNoShadow(),
            text: this.makeBaseTextStyle(w.brand.bodyFont),
          },
        });
      } else {
        w.elements.push({
          id,
          kind: 'text',
          name: 'Text Block',
          text: 'Double-click to edit text',
          x,
          y,
          w: 62,
          h: 14,
          rotation: 0,
          visible: true,
          locked: false,
          groupId: null,
          zIndex: w.elements.length + 1,
          pageMode: 'all',
          style: {
            fill: 'transparent',
            stroke: 'transparent',
            strokeWidthMm: 0,
            strokeDash: 'solid',
            gradient: null,
            opacity: 1,
            radiusMm: 1.5,
            paddingMm: 1.5,
            shadow: this.makeNoShadow(),
            text: this.makeBaseTextStyle(w.brand.bodyFont, 500),
          },
        });
      }
    }, { scope: 'visual' });
    this.store.setSelection([id]);
    this.onChanged();
    this.notify(kind === 'divider' ? 'Inserted line divider' : kind === 'rect' ? 'Inserted shape' : 'Inserted text block');
  }

  private renderPenPopover(): void {
    this.activePop.replaceChildren();
    this.activePop.append(
      el('div', 'eis-field-label', 'Pen Design Tools'),
      btn('Vector / Curvature Pen', () => {
        this.activeTool = 'pen';
        this.closePopovers();
        this.startDrawOverlay('pen-vector');
      }, { icon: PenTool, className: 'eis-btn-xs eis-tool-more-item' }),
      btn('Freehand Line Pen', () => {
        this.activeTool = 'pen';
        this.closePopovers();
        this.startDrawOverlay('pen-line');
      }, { icon: Minus, className: 'eis-btn-xs eis-tool-more-item' }),
    );
    const colorRow = el('div', 'eis-inline-row mt-1');
    const cInp = el('input', 'eis-color-block');
    cInp.type = 'color';
    cInp.value = this.penColor;
    cInp.addEventListener('input', () => { this.penColor = cInp.value; });
    const szInp = el('input', 'eis-range');
    szInp.type = 'range';
    szInp.min = '1';
    szInp.max = '12';
    szInp.value = String(this.penStrokeWidth);
    szInp.addEventListener('input', () => { this.penStrokeWidth = Number(szInp.value); });
    colorRow.append(cInp, szInp);
    this.activePop.append(el('div', 'eis-muted mt-1', 'Stroke Color & Thickness'), colorRow);
  }

  private renderBrushPopover(): void {
    this.activePop.replaceChildren();
    this.activePop.append(el('div', 'eis-field-label', `Brush (${this.brushSize}px)`));

    const sz = el('input', 'eis-range');
    sz.type = 'range';
    sz.min = '2';
    sz.max = '36';
    sz.value = String(this.brushSize);
    sz.addEventListener('input', () => { this.brushSize = Number(sz.value); this.renderBrushPopover(); });
    this.activePop.append(sz);

    const swatches = el('div', 'eis-swatch-row mt-1');
    BRUSH_SWATCHES.forEach(c => {
      const sw = el('button', 'eis-color-dot' + (this.brushColor === c ? ' active' : ''));
      sw.type = 'button';
      sw.style.background = c;
      sw.addEventListener('click', () => { this.brushColor = c; this.renderBrushPopover(); });
      swatches.append(sw);
    });
    const custom = el('input', 'eis-color-block');
    custom.type = 'color';
    custom.value = this.brushColor;
    custom.addEventListener('input', () => { this.brushColor = custom.value; });
    swatches.append(custom);
    this.activePop.append(swatches);

    const op = el('input', 'eis-range mt-1');
    op.type = 'range';
    op.min = '15';
    op.max = '100';
    op.value = String(Math.round(this.brushOpacity * 100));
    op.addEventListener('input', () => { this.brushOpacity = Number(op.value) / 100; });
    const cursorRow = el('div', 'eis-inline-row mt-1');
    cursorRow.append(
      btn('+', () => { this.brushCursor = 'crosshair'; this.renderBrushPopover(); }, { className: 'eis-btn-xs' + (this.brushCursor === 'crosshair' ? ' active' : '') }),
      btn('O Ring', () => { this.brushCursor = 'circle'; this.renderBrushPopover(); }, { className: 'eis-btn-xs' + (this.brushCursor === 'circle' ? ' active' : '') }),
      btn('Brush', () => { this.brushCursor = 'brush'; this.renderBrushPopover(); }, { className: 'eis-btn-xs' + (this.brushCursor === 'brush' ? ' active' : '') }),
    );
    this.activePop.append(
      el('div', 'eis-muted mt-1', 'Cursor Style & Opacity'),
      cursorRow,
      op,
      btn('Start Painting', () => {
        this.activeTool = 'brush';
        this.closePopovers();
        this.startDrawOverlay('brush');
      }, { icon: Brush, className: 'eis-btn-primary eis-btn-xs mt-2' }),
    );
  }

  private renderEraserPopover(): void {
    this.activePop.replaceChildren();
    this.activePop.append(
      el('div', 'eis-field-label', `Eraser (${this.eraserSize}px · ${this.eraserShape})`),
      btn('Erase Selected Block', () => {
        if (!this.store.canvasLocked && this.store.selectedIds.length > 0) {
          this.editor.deleteSelected();
          this.onChanged();
          this.closePopovers();
        } else {
          this.notify('Select a block first to erase');
        }
      }, { icon: Eraser, className: 'eis-btn-xs eis-tool-more-item' }),
    );
    const sz = el('input', 'eis-range mt-1');
    sz.type = 'range';
    sz.min = '6';
    sz.max = '48';
    sz.value = String(this.eraserSize);
    sz.addEventListener('input', () => { this.eraserSize = Number(sz.value); this.renderEraserPopover(); });
    const shapeRow = el('div', 'eis-inline-row mt-1');
    shapeRow.append(
      btn('Round', () => { this.eraserShape = 'round'; this.renderEraserPopover(); }, { className: 'eis-btn-xs' + (this.eraserShape === 'round' ? ' active' : '') }),
      btn('Square', () => { this.eraserShape = 'square'; this.renderEraserPopover(); }, { className: 'eis-btn-xs' + (this.eraserShape === 'square' ? ' active' : '') }),
    );
    this.activePop.append(el('div', 'eis-muted mt-1', 'Eraser Size & Shape'), sz, shapeRow);
  }

  private renderTablePopover(): void {
    this.activePop.replaceChildren();
    const tbl = this.store.state.table;
    const rowsCount = this.store.state.invoice.items.length;
    const colsVisible = tbl.columns.filter(c => c.visible).length;

    this.activePop.append(
      el('div', 'eis-field-label', `Table Controls (${rowsCount} rows · ${colsVisible} cols)`),
    );
    const rowBtns = el('div', 'eis-inline-row mt-1');
    rowBtns.append(
      btn('+ Row', () => {
        this.store.mutate(w => {
          w.invoice.items.push({
            id: createId('item'),
            description: 'New item',
            sku: '', barcode: '', unit: 'pcs', quantity: 1, price: 0, discount: 0, discountType: 'amount', tax: null, customValues: {},
          });
        }, { scope: 'data', recalc: true });
        this.renderTablePopover();
        this.onChanged();
      }, { className: 'eis-btn-xs' }),
      btn('Horizontal Lines', () => {
        this.store.mutate(w => { w.table.style.showHorizontalLines = !(w.table.style.showHorizontalLines ?? true); }, { scope: 'document' });
        this.renderTablePopover();
      }, { className: 'eis-btn-xs' + ((tbl.style.showHorizontalLines ?? true) ? ' active' : '') }),
      btn('Vertical Lines', () => {
        this.store.mutate(w => { w.table.style.showVerticalLines = !w.table.style.showVerticalLines; }, { scope: 'document' });
        this.renderTablePopover();
      }, { className: 'eis-btn-xs' + (tbl.style.showVerticalLines ? ' active' : '') }),
    );
    this.activePop.append(rowBtns);

    // Header color & alternating row striping quick controls
    const colorGrid = el('div', 'eis-inline-row mt-2');
    const hColor = el('input', 'eis-color-block');
    hColor.type = 'color';
    hColor.title = 'Header background color';
    hColor.value = tbl.style.headerBg.startsWith('#') ? tbl.style.headerBg : '#0f172a';
    hColor.addEventListener('input', () => {
      this.store.mutate(w => { w.table.style.headerBg = hColor.value; }, { scope: 'visual' });
    });
    const stripeToggle = btn('Zebra Stripe', () => {
      this.store.mutate(w => { w.table.style.useAltRows = !w.table.style.useAltRows; }, { scope: 'visual' });
      this.renderTablePopover();
    }, { className: 'eis-btn-xs' + (tbl.style.useAltRows ? ' active' : '') });
    const sColor = el('input', 'eis-color-block');
    sColor.type = 'color';
    sColor.title = 'Alternating row stripe color';
    sColor.value = tbl.style.altRowBg.startsWith('#') ? tbl.style.altRowBg : '#f8fafc';
    sColor.addEventListener('input', () => {
      this.store.mutate(w => {
        w.table.style.useAltRows = true;
        w.table.style.altRowBg = sColor.value;
      }, { scope: 'visual' });
    });
    colorGrid.append(el('span', 'eis-muted', 'Hdr'), hColor, stripeToggle, sColor);
    this.activePop.append(colorGrid);

    const presets = el('div', 'eis-inline-row mt-2');
    presets.append(
      btn('3 Col', () => {
        this.store.mutate(w => {
          w.table.columns.forEach(c => { c.visible = ['description', 'quantity', 'total'].includes(c.key); });
        }, { scope: 'document' });
        this.renderTablePopover();
      }, { className: 'eis-btn-xs' }),
      btn('5 Col', () => {
        this.store.mutate(w => {
          w.table.columns.forEach(c => { c.visible = ['description', 'quantity', 'price', 'tax', 'total'].includes(c.key); });
        }, { scope: 'document' });
        this.renderTablePopover();
      }, { className: 'eis-btn-xs' }),
      btn('7 Col', () => {
        this.store.mutate(w => {
          w.table.columns.forEach(c => { c.visible = ['sku', 'description', 'unit', 'quantity', 'discount', 'price', 'total'].includes(c.key); });
        }, { scope: 'document' });
        this.renderTablePopover();
      }, { className: 'eis-btn-xs' }),
    );
    this.activePop.append(el('div', 'eis-muted mt-1', 'Custom Table Presets'), presets);

    const tableEl = this.store.state.elements.find(e => e.kind === 'table');
    if (tableEl) {
      this.activePop.append(
        btn('Select Table Inspector', () => {
          this.store.setSelection([tableEl.id]);
          this.closePopovers();
          this.onChanged();
        }, { className: 'eis-btn-xs mt-2' }),
      );
    }
  }

  private renderTools(): void {
    const compact = window.innerWidth <= 900 || this.stage.clientHeight < 460;
    const defs = [
      { id: 'pointer', label: 'Pointer (Select)', icon: MousePointer2, run: () => { this.activeTool = 'pointer'; this.overlayCleanup?.(); this.closePopovers(); this.notify('Pointer tool active'); } },
      {
        id: 'selector',
        label: 'Select / Unselect All',
        icon: SquareDashedMousePointer,
        run: () => {
          this.closePopovers();
          const selectable = this.store.state.elements.filter(e => e.visible && !e.locked).map(e => e.id);
          const allSelected = selectable.length > 0 && selectable.every(id => this.store.selectedIds.includes(id));
          if (allSelected) {
            this.store.setSelection([]);
            this.notify('Unselected all blocks');
          } else {
            this.store.setSelection(selectable);
            this.notify(`Selected all ${selectable.length} blocks`);
          }
          this.onChanged();
        },
      },
      { id: 'hand', label: 'Hand (Hold right-click or drag to pan)', icon: Hand, run: () => { this.closePopovers(); this.activeTool = this.activeTool === 'hand' ? 'pointer' : 'hand'; this.notify(this.activeTool === 'hand' ? 'Hold right-click or middle-click to pan' : 'Pointer tool active'); } },
      { id: 'pen', label: 'Pen Design Tool (Vector / Line)', icon: PenTool, run: () => this.togglePopover('pen', () => this.renderPenPopover()) },
      { id: 'brush', label: 'Brush Tool (Paint on Page)', icon: Brush, run: () => this.togglePopover('brush', () => this.renderBrushPopover()) },
      { id: 'draw', label: 'Draw Signature', icon: Pencil, run: () => { this.closePopovers(); openSignatureStudio(this.store, this.notify, { initialTab: 'draw' }); } },
      { id: 'eraser', label: 'Eraser (Delete / Options)', icon: Eraser, run: () => this.togglePopover('eraser', () => this.renderEraserPopover()) },
      { id: 'curve', label: 'Line / Divider', icon: Minus, run: () => { this.closePopovers(); this.insertElement('divider'); } },
      { id: 'text', label: 'Text Block', icon: Type, run: () => { this.closePopovers(); this.insertElement('text'); } },
      { id: 'shape', label: 'Shape Box', icon: Square, run: () => { this.closePopovers(); this.insertElement('rect'); } },
      { id: 'table', label: 'Table Controls & Presets', icon: Table2, run: () => this.togglePopover('table', () => this.renderTablePopover()) },
    ];

    const visibleDefs = compact ? defs.slice(0, 6) : defs;
    const overflowDefs = compact ? defs.slice(6) : [];

    this.toolsWrap.replaceChildren();
    visibleDefs.forEach(d => {
      const b = el('button', 'eis-tool-btn' + (this.activeTool === d.id || this.openPopKind === d.id ? ' active' : ''));
      b.type = 'button';
      b.title = d.label;
      b.append(lucideIcon(d.icon, 15));
      b.addEventListener('click', () => {
        d.run();
        this.renderTools();
      });
      this.toolsWrap.append(b);
    });

    if (overflowDefs.length > 0) {
      const moreBtn = el('button', 'eis-tool-btn');
      moreBtn.type = 'button';
      moreBtn.title = 'More tools';
      moreBtn.append(lucideIcon(MoreHorizontal, 15));
      moreBtn.addEventListener('click', () => {
        this.activePop.classList.add('hidden');
        this.openPopKind = null;
        this.positionPopover(this.moreMenu);
        this.moreMenu.classList.toggle('hidden');
      });
      this.toolsWrap.append(moreBtn);

      this.moreMenu.replaceChildren();
      overflowDefs.forEach(d => {
        this.moreMenu.append(
          btn(d.label.split(' (')[0]!, () => {
            this.moreMenu.classList.add('hidden');
            d.run();
            this.renderTools();
          }, { icon: d.icon, className: 'eis-btn-xs eis-tool-more-item', size: 13 }),
        );
      });
    }
  }
}
