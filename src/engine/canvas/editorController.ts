import type { AlignmentGuide, CanvasElement, ViewportState } from '../../types/canvas.ts';
import type { StudioStore } from '../../state/studioStore.ts';
import { MM_TO_CSS_PX, mmToUnit } from '../document/paperSizes.ts';
import { paginateDocument, type PagePlan } from './paginateDocument.ts';
import { getHandlePositions, renderPageToCanvas } from './renderer.ts';
import { assetCache } from '../storage/assetCache.ts';
import { fontManager } from '../fonts/fontManager.ts';
import { subscribeQrUpdates } from './qrCache.ts';
import { createId } from '../../utils/id.ts';

type DragMode =
  | { type: 'none' }
  | { type: 'move'; startMmX: number; startMmY: number; snapshots: Map<string, { x: number; y: number }> }
  | { type: 'resize'; id: string; handle: string; orig: { x: number; y: number; w: number; h: number }; startMmX: number; startMmY: number }
  | { type: 'rotate'; id: string; cx: number; cy: number }
  | { type: 'marquee'; startMmX: number; startMmY: number; curMmX: number; curMmY: number }
  | { type: 'pan'; startClientX: number; startClientY: number; origPanX: number; origPanY: number; origScrollL: number; origScrollT: number; pointerId: number };

export interface CanvasCallbacks {
  onPageChange: (active: number, total: number) => void;
  onZoomChange: (zoom: number) => void;
  onCursorMove: (mmX: number, mmY: number) => void;
  onNotify: (msg: string) => void;
  onEditElement?: (el: CanvasElement) => void;
}

export class EditorController {
  public viewport: ViewportState = { zoom: 0.78, fitMode: true, panX: 0, panY: 0, activePage: 0 };
  public pages: PagePlan[] = [];
  public pageViewMode: 'single' | 'infinity' = 'single';
  public infinityDir: 'row' | 'row-reverse' | 'column' | 'column-reverse' = 'row';
  public readonly pageGapMm = 16;

  setPageViewMode(mode: 'single' | 'infinity'): void {
    if (this.pageViewMode === mode) return;
    this.pageViewMode = mode;
    this.fitToViewport();
    this.requestRender();
  }

  setInfinityDir(dir: 'row' | 'row-reverse' | 'column' | 'column-reverse'): void {
    this.infinityDir = dir;
    if (this.pageViewMode === 'infinity') {
      this.fitToViewport();
      this.requestRender();
    }
  }

  getStageDimensionsMm(): { w: number; h: number } {
    const doc = this.store.state.document;
    const count = Math.max(1, this.pages.length);
    if (this.pageViewMode !== 'infinity' || count === 1) {
      return { w: doc.widthMm, h: doc.heightMm };
    }
    const isHoriz = this.infinityDir === 'row' || this.infinityDir === 'row-reverse';
    if (isHoriz) {
      return {
        w: count * doc.widthMm + (count - 1) * this.pageGapMm,
        h: doc.heightMm,
      };
    }
    return {
      w: doc.widthMm,
      h: count * doc.heightMm + (count - 1) * this.pageGapMm,
    };
  }

  getPageOffsetMm(pageIndex: number): { x: number; y: number } {
    const doc = this.store.state.document;
    const count = Math.max(1, this.pages.length);
    if (this.pageViewMode !== 'infinity' || count === 1) return { x: 0, y: 0 };
    const idx = Math.max(0, Math.min(count - 1, pageIndex));
    if (this.infinityDir === 'row') {
      return { x: idx * (doc.widthMm + this.pageGapMm), y: 0 };
    }
    if (this.infinityDir === 'row-reverse') {
      return { x: (count - 1 - idx) * (doc.widthMm + this.pageGapMm), y: 0 };
    }
    if (this.infinityDir === 'column') {
      return { x: 0, y: idx * (doc.heightMm + this.pageGapMm) };
    }
    return { x: 0, y: (count - 1 - idx) * (doc.heightMm + this.pageGapMm) };
  }

  pageAtCanvasMm(canvasX: number, canvasY: number): { pageIndex: number; localX: number; localY: number } {
    const doc = this.store.state.document;
    if (this.pageViewMode !== 'infinity' || this.pages.length <= 1) {
      return { pageIndex: this.viewport.activePage, localX: canvasX, localY: canvasY };
    }
    for (let i = 0; i < this.pages.length; i++) {
      const off = this.getPageOffsetMm(i);
      if (canvasX >= off.x && canvasX <= off.x + doc.widthMm && canvasY >= off.y && canvasY <= off.y + doc.heightMm) {
        return { pageIndex: i, localX: canvasX - off.x, localY: canvasY - off.y };
      }
    }
    // Nearest page fallback
    let best = this.viewport.activePage;
    let bestDist = Infinity;
    for (let i = 0; i < this.pages.length; i++) {
      const off = this.getPageOffsetMm(i);
      const d = Math.hypot(canvasX - (off.x + doc.widthMm / 2), canvasY - (off.y + doc.heightMm / 2));
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    const off = this.getPageOffsetMm(best);
    return { pageIndex: best, localX: canvasX - off.x, localY: canvasY - off.y };
  }

  private container: HTMLElement;
  private scrollWrap: HTMLElement;
  private stage: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rulerTop: HTMLCanvasElement;
  private rulerLeft: HTMLCanvasElement;
  private inlineEditor: HTMLTextAreaElement;
  private editingElementId: string | null = null;

  private drag: DragMode = { type: 'none' };
  private guides: AlignmentGuide[] = [];
  private spacePressed = false;
  private lastInsertionMm: { x: number; y: number } | null = null;
  private rafId = 0;
  private dirty = true;
  private clipboard: CanvasElement[] = [];
  private activeTouches = new Map<number, { x: number; y: number }>();
  private pinchState: { startDist: number; startZoom: number; startMidX: number; startMidY: number; startPanX: number; startPanY: number } | null = null;
  private resizeObs: ResizeObserver;
  private unsubs: (() => void)[] = [];

  constructor(
    parent: HTMLElement,
    private store: StudioStore,
    private cb: CanvasCallbacks,
  ) {
    this.container = document.createElement('div');
    this.container.className = 'editor-viewport-shell';

    const rulerCorner = document.createElement('div');
    rulerCorner.className = 'ruler-corner';
    this.rulerTop = document.createElement('canvas');
    this.rulerTop.className = 'ruler-top';
    this.rulerLeft = document.createElement('canvas');
    this.rulerLeft.className = 'ruler-left';

    this.scrollWrap = document.createElement('div');
    this.scrollWrap.className = 'editor-scroll';

    this.stage = document.createElement('div');
    this.stage.className = 'editor-stage';

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'editor-canvas';
    this.canvas.tabIndex = 0;
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Could not initialize 2D canvas.');
    this.ctx = ctx;

    this.inlineEditor = document.createElement('textarea');
    this.inlineEditor.className = 'inline-text-editor';
    this.inlineEditor.hidden = true;

    this.stage.append(this.canvas, this.inlineEditor);
    this.scrollWrap.append(this.stage);
    this.container.append(rulerCorner, this.rulerTop, this.rulerLeft, this.scrollWrap);
    parent.append(this.container);

    this.bindEvents();
    this.unsubs.push(
      this.store.subscribe((_state, scope) => {
        if (scope === 'data' || scope === 'document' || scope === 'calc') {
          this.recomputePages();
        }
        if (scope === 'document' && this.viewport.fitMode) {
          this.fitToViewport();
        }
        this.requestRender();
      }),
      assetCache.subscribe(() => this.requestRender()),
      fontManager.subscribe(() => this.requestRender()),
      subscribeQrUpdates(() => this.requestRender()),
    );

    this.resizeObs = new ResizeObserver(() => {
      if (this.viewport.fitMode) this.scheduleFitAndRender();
      else this.requestRender();
    });
    this.resizeObs.observe(this.scrollWrap);

    this.recomputePages();
    this.fitToViewport();
    this.renderFrame();
  }

  private fitRafId = 0;
  private scheduleFitAndRender(): void {
    if (this.fitRafId) return;
    this.fitRafId = requestAnimationFrame(() => {
      this.fitRafId = 0;
      this.fitToViewport();
      this.renderFrame();
    });
  }

  destroy(): void {
    this.resizeObs.disconnect();
    this.unsubs.forEach(u => u());
    cancelAnimationFrame(this.rafId);
    cancelAnimationFrame(this.fitRafId);
  }

  recomputePages(): void {
    const s = this.store.state;
    this.pages = paginateDocument(s.document, s.elements, s.invoice, s.table);
    this.viewport.activePage = Math.max(0, Math.min(this.pages.length - 1, this.viewport.activePage));
    this.cb.onPageChange(this.viewport.activePage, this.pages.length);
  }

  setPage(index: number): void {
    this.viewport.activePage = Math.max(0, Math.min(this.pages.length - 1, index));
    this.cb.onPageChange(this.viewport.activePage, this.pages.length);
    this.scrollWrap.scrollTop = 0;
    this.viewport.panY = 0;
    this.applyStageTransform();
    this.requestRender();
  }

  setZoom(zoom: number, fit = false): void {
    this.viewport.fitMode = fit;
    this.viewport.zoom = Math.max(0.15, Math.min(3.5, zoom));
    if (fit) {
      this.viewport.panX = 0;
      this.viewport.panY = 0;
      this.scrollWrap.scrollLeft = 0;
      this.scrollWrap.scrollTop = 0;
    }
    this.cb.onZoomChange(this.viewport.zoom);
    this.applyStageTransform();
    this.requestRender();
  }

  fitToViewport(): void {
    const cw = this.scrollWrap.clientWidth;
    const ch = this.scrollWrap.clientHeight;
    if (cw < 100 || ch < 120) return;
    const doc = this.store.state.document;
    const isCompact = cw < 700;
    const padX = isCompact ? 20 : 72;
    const padY = isCompact ? 68 : 104;
    const availW = Math.max(140, cw - padX);
    const availH = Math.max(160, ch - padY);
    const dims = this.getStageDimensionsMm();
    const pageCssW = dims.w * MM_TO_CSS_PX;
    const pageCssH = dims.h * MM_TO_CSS_PX;
    const fitZoom = Math.max(0.15, Math.min(1.6, availW / pageCssW, availH / pageCssH));
    this.viewport.fitMode = true;
    this.viewport.zoom = fitZoom;
    this.viewport.panX = 0;
    this.viewport.panY = 0;
    this.scrollWrap.scrollLeft = 0;
    this.scrollWrap.scrollTop = 0;
    this.cb.onZoomChange(fitZoom);
    this.applyStageTransform();
  }

  fitWidthToViewport(): void {
    const doc = this.store.state.document;
    const isCompact = this.scrollWrap.clientWidth < 700;
    const padX = isCompact ? 16 : 64;
    const availW = Math.max(140, this.scrollWrap.clientWidth - padX);
    const pageCssW = doc.widthMm * MM_TO_CSS_PX;
    const nextZoom = Math.max(0.15, Math.min(2.2, availW / pageCssW));
    this.viewport.fitMode = false;
    this.viewport.zoom = nextZoom;
    this.viewport.panX = 0;
    const vh = this.scrollWrap.clientHeight || 600;
    const cssH = doc.heightMm * this.pxPerMmCss;
    this.viewport.panY = cssH > vh ? Math.max(0, (cssH - vh) / 2 - 12) : 0;
    this.cb.onZoomChange(nextZoom);
    this.applyStageTransform();
    this.requestRender();
  }

  private applyStageTransform(): void {
    const dims = this.getStageDimensionsMm();
    const vw = this.scrollWrap.clientWidth || 800;
    const vh = this.scrollWrap.clientHeight || 600;
    const cssW = Math.max(80, Math.round(dims.w * this.pxPerMmCss));
    const cssH = Math.max(80, Math.round(dims.h * this.pxPerMmCss));
    // Snap to exact integer device pixels so text never lands on a 0.5px boundary (prevents zoom blur)
    const dpr = window.devicePixelRatio || 1;
    const rawX = (vw - cssW) / 2 + this.viewport.panX;
    // On compact mobile screens shift slightly up so the floating pill never overlaps the page bottom
    const vertOffset = vw < 600 && this.viewport.fitMode ? -14 : 0;
    const rawY = (vh - cssH) / 2 + vertOffset + this.viewport.panY;
    const snappedX = Math.round(rawX * dpr) / dpr;
    const snappedY = Math.round(rawY * dpr) / dpr;
    this.stage.style.transform = `translate3d(${snappedX}px, ${snappedY}px, 0)`;
  }

  private clampPan(px: number, py: number): { x: number; y: number } {
    const vw = Math.max(120, this.scrollWrap.clientWidth);
    const vh = Math.max(120, this.scrollWrap.clientHeight);
    const dims = this.getStageDimensionsMm();
    const sw = dims.w * this.pxPerMmCss;
    const sh = dims.h * this.pxPerMmCss;
    // Keep at least 64px of the page inside the viewport on every edge
    const maxX = Math.max(vw * 0.45, (vw + sw) / 2 - 64);
    const maxY = Math.max(vh * 0.45, (vh + sh) / 2 - 64);
    return {
      x: Math.max(-maxX, Math.min(maxX, px)),
      y: Math.max(-maxY, Math.min(maxY, py)),
    };
  }

  private get pxPerMmCss(): number {
    return MM_TO_CSS_PX * this.viewport.zoom;
  }

  getVisibleDocBoundsMm(): { x: number; y: number; w: number; h: number; fullDocVisible: boolean } {
    const doc = this.store.state.document;
    const vw = this.scrollWrap.clientWidth || 800;
    const vh = this.scrollWrap.clientHeight || 600;
    const cssW = Math.max(80, Math.round(doc.widthMm * this.pxPerMmCss));
    const cssH = Math.max(80, Math.round(doc.heightMm * this.pxPerMmCss));
    const leftPx = (vw - cssW) / 2 + this.viewport.panX;
    const topPx = (vh - cssH) / 2 + this.viewport.panY;
    const visX = -leftPx / this.pxPerMmCss;
    const visY = -topPx / this.pxPerMmCss;
    const visW = vw / this.pxPerMmCss;
    const visH = vh / this.pxPerMmCss;
    const fullDocVisible = leftPx >= -12 && topPx >= -12 && leftPx + cssW <= vw + 12 && topPx + cssH <= vh + 12;
    return { x: visX, y: visY, w: visW, h: visH, fullDocVisible };
  }

  /**
   * Smart viewport- & collision-aware insertion coordinate resolver (in mm).
   * Never moves the camera or changes zoom level.
   */
  getSmartInsertionPoint(wMm: number, hMm: number): { x: number; y: number } {
    const doc = this.store.state.document;
    const vis = this.getVisibleDocBoundsMm();
    const minX = doc.margins.left;
    const minY = doc.margins.top;
    const maxX = Math.max(minX, doc.widthMm - doc.margins.right - wMm);
    const maxY = Math.max(minY, doc.heightMm - doc.margins.bottom - hMm);
    const clampPt = (px: number, py: number) => ({
      x: Math.max(minX, Math.min(maxX, px)),
      y: Math.max(minY, Math.min(maxY, py)),
    });

    const inViewport = (px: number, py: number) =>
      px + wMm > vis.x && px < vis.x + vis.w && py + hMm > vis.y && py < vis.y + vis.h;

    let base: { x: number; y: number };
    // Condition C: Prefer previous insertion/edited position if still visible
    if (this.lastInsertionMm && inViewport(this.lastInsertionMm.x + 5, this.lastInsertionMm.y + 5)) {
      base = clampPt(this.lastInsertionMm.x + 5, this.lastInsertionMm.y + 5);
    } else if (!vis.fullDocVisible) {
      // Condition B: Zoomed-in -> center of current visible viewport
      base = clampPt(vis.x + vis.w / 2 - wMm / 2, vis.y + vis.h / 2 - hMm / 2);
    } else {
      // Condition A: Full document visible -> center of document
      base = clampPt(doc.widthMm / 2 - wMm / 2, doc.heightMm / 2 - hMm / 2);
    }

    // Light collision avoidance against existing visible non-background elements
    const obstacles = this.store.state.elements.filter(
      e => e.visible && !['rect', 'watermark'].includes(e.kind) && e.w < doc.widthMm * 0.92,
    );
    const overlapsAny = (px: number, py: number) => obstacles.some(o => {
      const ox = Math.min(px + wMm, o.x + o.w) - Math.max(px, o.x);
      const oy = Math.min(py + hMm, o.y + o.h) - Math.max(py, o.y);
      return ox > 4 && oy > 4;
    });

    let chosen = base;
    if (overlapsAny(base.x, base.y)) {
      const offsets: [number, number][] = [
        [0, 12], [0, -12], [14, 0], [-14, 0],
        [0, 26], [0, -26], [16, 16], [-16, 16],
        [16, -16], [-16, -16], [0, 42], [0, -42],
      ];
      for (const [dx, dy] of offsets) {
        const cand = clampPt(base.x + dx, base.y + dy);
        if (inViewport(cand.x, cand.y) && !overlapsAny(cand.x, cand.y)) {
          chosen = cand;
          break;
        }
      }
    }

    const finalPt = { x: Number(chosen.x.toFixed(2)), y: Number(chosen.y.toFixed(2)) };
    this.lastInsertionMm = finalPt;
    return finalPt;
  }

  private getRenderScale(): number {
    const dims = this.getStageDimensionsMm();
    const cssW = Math.max(80, Math.round(dims.w * this.pxPerMmCss));
    const cssH = Math.max(80, Math.round(dims.h * this.pxPerMmCss));
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    // Keep backing canvas safely inside browser GPU limits in infinity mode
    const maxW = 4800;
    const maxH = 4800;
    const safeCap = Math.min(1, maxW / Math.max(1, cssW), maxH / Math.max(1, cssH));
    if (dpr < 2 && cssW * 2 <= 3200 && cssH * 2 <= 4200) {
      return Math.min(2, safeCap * 2);
    }
    return Math.max(0.5, Math.min(dpr, safeCap));
  }

  private syncCanvasGeometry(): boolean {
    const doc = this.store.state.document;
    const dims = this.getStageDimensionsMm();
    const showRulers = doc.grid.showRulers;
    this.container.classList.toggle('no-rulers', !showRulers);

    const cssW = Math.max(80, Math.round(dims.w * this.pxPerMmCss));
    const cssH = Math.max(80, Math.round(dims.h * this.pxPerMmCss));
    const renderScale = this.getRenderScale();

    this.stage.style.width = `${cssW}px`;
    this.stage.style.height = `${cssH}px`;
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.applyStageTransform();

    const backingW = Math.round(cssW * renderScale);
    const backingH = Math.round(cssH * renderScale);
    if (this.canvas.width !== backingW || this.canvas.height !== backingH) {
      this.canvas.width = backingW;
      this.canvas.height = backingH;
      return true;
    }
    return false;
  }

  requestRender(): void {
    this.dirty = true;
    if (!this.rafId) {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = 0;
        if (this.dirty) {
          this.dirty = false;
          this.renderFrame();
        }
      });
    }
  }

  private renderFrame(): void {
    const s = this.store.state;
    const dims = this.getStageDimensionsMm();
    this.syncCanvasGeometry();
    const pxPerMm = this.canvas.width / Math.max(1, dims.w);

    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';

    const marqueeRect = this.drag.type === 'marquee'
      ? {
          x: Math.min(this.drag.startMmX, this.drag.curMmX),
          y: Math.min(this.drag.startMmY, this.drag.curMmY),
          w: Math.abs(this.drag.curMmX - this.drag.startMmX),
          h: Math.abs(this.drag.curMmY - this.drag.startMmY),
        }
      : null;

    if (this.pageViewMode === 'infinity' && this.pages.length > 1) {
      this.ctx.fillStyle = '#e5e9ef';
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      const doc = s.document;
      for (let i = 0; i < this.pages.length; i++) {
        const plan = this.pages[i]!;
        const off = this.getPageOffsetMm(i);
        const tx = Math.round(off.x * pxPerMm);
        const ty = Math.round(off.y * pxPerMm);
        const pw = Math.round(doc.widthMm * pxPerMm);
        const ph = Math.round(doc.heightMm * pxPerMm);

        // Paper shadow
        this.ctx.save();
        this.ctx.shadowColor = 'rgba(15, 23, 42, 0.14)';
        this.ctx.shadowBlur = Math.max(8, 12 * (pxPerMm / MM_TO_CSS_PX));
        this.ctx.shadowOffsetY = Math.max(2, 4 * (pxPerMm / MM_TO_CSS_PX));
        this.ctx.fillStyle = '#ffffff';
        this.ctx.fillRect(tx, ty, pw, ph);
        this.ctx.restore();

        this.ctx.save();
        this.ctx.translate(tx, ty);
        const isActive = i === this.viewport.activePage;
        renderPageToCanvas(this.ctx, doc, s.elements, s.invoice, s.table, this.store.calculation, s.brand, {
          pxPerMm,
          pagePlan: plan,
          showGuides: true,
          showSelection: isActive,
          selectedIds: isActive ? this.store.selectedIds : [],
          alignmentGuides: isActive ? this.guides : [],
          marqueeRect: isActive ? marqueeRect : null,
        });
        this.ctx.restore();

        // Active page subtle outline
        if (isActive) {
          this.ctx.save();
          this.ctx.strokeStyle = 'rgba(37, 99, 235, 0.72)';
          this.ctx.lineWidth = Math.max(2, pxPerMm * 0.6);
          this.ctx.strokeRect(tx, ty, pw, ph);
          this.ctx.restore();
        }
      }
    } else {
      const plan = this.pages[this.viewport.activePage] ?? this.pages[0]!;
      renderPageToCanvas(this.ctx, s.document, s.elements, s.invoice, s.table, this.store.calculation, s.brand, {
        pxPerMm,
        pagePlan: plan,
        showGuides: true,
        showSelection: true,
        selectedIds: this.store.selectedIds,
        alignmentGuides: this.guides,
        marqueeRect,
      });
    }
    this.ctx.restore();
    this.renderRulers();
  }

  private renderRulers(): void {
    const doc = this.store.state.document;
    if (!doc.grid.showRulers) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const unit = doc.unit;
    const stageRect = this.stage.getBoundingClientRect();
    const wrapRect = this.scrollWrap.getBoundingClientRect();

    // Horizontal ruler
    const tw = Math.max(100, this.rulerTop.clientWidth);
    const th = 22;
    const targetTW = Math.round(tw * dpr);
    const targetTH = Math.round(th * dpr);
    if (this.rulerTop.width !== targetTW || this.rulerTop.height !== targetTH) {
      this.rulerTop.width = targetTW;
      this.rulerTop.height = targetTH;
    }
    const tctx = this.rulerTop.getContext('2d');
    if (tctx) {
      tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      tctx.clearRect(0, 0, tw, th);
      tctx.fillStyle = '#f8fafc';
      tctx.fillRect(0, 0, tw, th);
      tctx.strokeStyle = '#cbd5e1';
      tctx.beginPath(); tctx.moveTo(0, th - 0.5); tctx.lineTo(tw, th - 0.5); tctx.stroke();

      const offsetPx = stageRect.left - wrapRect.left;
      const majorMm = unit === 'in' ? 12.7 : unit === 'cm' ? 20 : unit === 'px' ? 26.4583 : 20;
      tctx.fillStyle = '#64748b';
      tctx.font = '10px "Segoe UI", sans-serif';
      tctx.textBaseline = 'top';
      for (let mm = 0; mm <= doc.widthMm + 0.1; mm += majorMm / 2) {
        const px = offsetPx + mm * this.pxPerMmCss;
        if (px < -10 || px > tw + 10) continue;
        const isMajor = Math.abs(Math.round(mm / majorMm) * majorMm - mm) < 0.2;
        tctx.strokeStyle = isMajor ? '#64748b' : '#cbd5e1';
        tctx.beginPath();
        tctx.moveTo(px, isMajor ? 5 : 13);
        tctx.lineTo(px, th);
        tctx.stroke();
        if (isMajor) {
          const val = mmToUnit(mm, unit);
          tctx.fillText(unit === 'in' ? val.toFixed(1) : String(Math.round(val)), px + 3, 2);
        }
      }
    }

    // Vertical ruler
    const lw = 22;
    const lh = Math.max(100, this.rulerLeft.clientHeight);
    const targetLW = Math.round(lw * dpr);
    const targetLH = Math.round(lh * dpr);
    if (this.rulerLeft.width !== targetLW || this.rulerLeft.height !== targetLH) {
      this.rulerLeft.width = targetLW;
      this.rulerLeft.height = targetLH;
    }
    const lctx = this.rulerLeft.getContext('2d');
    if (lctx) {
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lctx.clearRect(0, 0, lw, lh);
      lctx.fillStyle = '#f8fafc';
      lctx.fillRect(0, 0, lw, lh);
      lctx.strokeStyle = '#cbd5e1';
      lctx.beginPath(); lctx.moveTo(lw - 0.5, 0); lctx.lineTo(lw - 0.5, lh); lctx.stroke();

      const offsetPx = stageRect.top - wrapRect.top;
      const majorMm = unit === 'in' ? 12.7 : unit === 'cm' ? 20 : unit === 'px' ? 26.4583 : 20;
      lctx.fillStyle = '#64748b';
      lctx.font = '10px "Segoe UI", sans-serif';
      for (let mm = 0; mm <= doc.heightMm + 0.1; mm += majorMm / 2) {
        const px = offsetPx + mm * this.pxPerMmCss;
        if (px < -10 || px > lh + 10) continue;
        const isMajor = Math.abs(Math.round(mm / majorMm) * majorMm - mm) < 0.2;
        lctx.strokeStyle = isMajor ? '#64748b' : '#cbd5e1';
        lctx.beginPath();
        lctx.moveTo(isMajor ? 5 : 13, px);
        lctx.lineTo(lw, px);
        lctx.stroke();
        if (isMajor) {
          lctx.save();
          lctx.translate(2, px + 3);
          lctx.rotate(Math.PI / 2);
          const val = mmToUnit(mm, unit);
          lctx.fillText(unit === 'in' ? val.toFixed(1) : String(Math.round(val)), 0, 0);
          lctx.restore();
        }
      }
    }
  }

  private pointerToMm(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / this.pxPerMmCss,
      y: (clientY - rect.top) / this.pxPerMmCss,
    };
  }

  private hitTestHandle(mmX: number, mmY: number, isTouch = false): { el: CanvasElement; handle: string } | null {
    const primary = this.store.getPrimarySelected();
    if (!primary || primary.locked || this.store.selectedIds.length !== 1) return null;
    const plan = this.pages[this.viewport.activePage];
    const shiftY = plan && primary.pageMode === 'last' ? plan.lastPageOffsetY : 0;
    const drawEl = shiftY ? { ...primary, y: primary.y + shiftY } : primary;
    const s = this.pxPerMmCss;
    const handles = getHandlePositions(drawEl, s);
    const px = mmX * s;
    const py = mmY * s;
    const radius = isTouch ? 18 : 9;
    for (const h of handles) {
      if (Math.hypot(px - h.x, py - h.y) <= radius) return { el: primary, handle: h.id };
    }
    return null;
  }

  private hitTestElement(mmX: number, mmY: number): CanvasElement | null {
    const plan = this.pages[this.viewport.activePage] ?? this.pages[0]!;
    const sorted = [...this.store.state.elements].sort((a, b) => b.zIndex - a.zIndex);
    for (const el of sorted) {
      if (!el.visible) continue;
      if (el.targetPage !== undefined) {
        if (el.targetPage !== plan.pageIndex) continue;
      } else {
        if (el.pageMode === 'first' && plan.pageIndex !== 0) continue;
        if (el.pageMode === 'last' && plan.pageIndex !== plan.totalPages - 1) continue;
      }
      if (el.kind === 'table' && !plan.tableSlice) continue;
      const shiftY = el.pageMode === 'last' ? plan.lastPageOffsetY : 0;
      const y = el.kind === 'table' && plan.tableSlice
        ? (plan.pageIndex === 0 ? el.y : plan.tableSlice.tableY)
        : el.y + shiftY;
      const h = el.kind === 'table' && plan.tableSlice ? Math.max(el.h, plan.tableSlice.usedH) : el.h;

      const cx = el.x + el.w / 2;
      const cy = y + h / 2;
      const rad = (-el.rotation * Math.PI) / 180;
      const lx = cx + (mmX - cx) * Math.cos(rad) - (mmY - cy) * Math.sin(rad);
      const ly = cy + (mmX - cx) * Math.sin(rad) + (mmY - cy) * Math.cos(rad);
      const pad = Math.min(2, el.h < 3 ? 2 : 0.4);
      if (lx >= el.x - pad && lx <= el.x + el.w + pad && ly >= y - pad && ly <= y + h + pad) {
        return el;
      }
    }
    return null;
  }

  private snapValue(val: number, step: number, enabled: boolean): number {
    if (!enabled || step <= 0) return val;
    return Math.round(val / step) * step;
  }

  private computeSmartGuides(movingId: string, x: number, y: number, w: number, h: number): { nx: number; ny: number; guides: AlignmentGuide[] } {
    const doc = this.store.state.document;
    const guides: AlignmentGuide[] = [];
    if (!doc.grid.showSmartGuides) return { nx: x, ny: y, guides };
    const thresh = 1.6;
    let nx = x;
    let ny = y;

    const xTargets: number[] = [0, doc.margins.left, doc.widthMm / 2, doc.widthMm - doc.margins.right, doc.widthMm];
    const yTargets: number[] = [0, doc.margins.top, doc.heightMm / 2, doc.heightMm - doc.margins.bottom, doc.heightMm];

    for (const el of this.store.state.elements) {
      if (el.id === movingId || !el.visible || this.store.selectedIds.includes(el.id)) continue;
      xTargets.push(el.x, el.x + el.w / 2, el.x + el.w);
      yTargets.push(el.y, el.y + el.h / 2, el.y + el.h);
    }

    const myXs = [
      { pos: x, delta: 0 },
      { pos: x + w / 2, delta: -w / 2 },
      { pos: x + w, delta: -w },
    ];
    for (const mx of myXs) {
      for (const tx of xTargets) {
        if (Math.abs(mx.pos - tx) <= thresh) {
          nx = tx + mx.delta;
          guides.push({ axis: 'x', positionMm: tx, startMm: 0, endMm: doc.heightMm });
          break;
        }
      }
      if (guides.length > 0) break;
    }

    const myYs = [
      { pos: y, delta: 0 },
      { pos: y + h / 2, delta: -h / 2 },
      { pos: y + h, delta: -h },
    ];
    for (const my of myYs) {
      for (const ty of yTargets) {
        if (Math.abs(my.pos - ty) <= thresh) {
          ny = ty + my.delta;
          guides.push({ axis: 'y', positionMm: ty, startMm: 0, endMm: doc.widthMm });
          break;
        }
      }
      if (guides.some(g => g.axis === 'y')) break;
    }

    return { nx, ny, guides };
  }

  private openInlineEditor(el: CanvasElement): void {
    if (!['text', 'heading', 'info-box', 'badge'].includes(el.kind) || el.locked) return;
    this.editingElementId = el.id;
    const plan = this.pages[this.viewport.activePage];
    const shiftY = plan && el.pageMode === 'last' ? plan.lastPageOffsetY : 0;
    const s = this.pxPerMmCss;
    this.inlineEditor.hidden = false;
    this.inlineEditor.value = el.text ?? '';
    this.inlineEditor.style.left = `${el.x * s}px`;
    this.inlineEditor.style.top = `${(el.y + shiftY) * s}px`;
    this.inlineEditor.style.width = `${Math.max(60, el.w * s)}px`;
    this.inlineEditor.style.height = `${Math.max(26, el.h * s)}px`;
    this.inlineEditor.style.fontSize = `${Math.max(10, el.style.text.fontSizePt * 0.352778 * s)}px`;
    this.inlineEditor.style.fontFamily = el.style.text.fontFamily;
    this.inlineEditor.style.textAlign = el.style.text.align;
    this.inlineEditor.focus();
    this.inlineEditor.select();
  }

  private commitInlineEditor(): void {
    if (!this.editingElementId) return;
    const id = this.editingElementId;
    const val = this.inlineEditor.value;
    this.editingElementId = null;
    this.inlineEditor.hidden = true;
    this.store.mutate(w => {
      const target = w.elements.find(e => e.id === id);
      if (target) {
        target.text = val;
        if (target.kind === 'heading' && target.name === 'Invoice Title') {
          w.invoice.title = val;
        }
      }
    }, { scope: 'visual' });
  }

  private bindEvents(): void {
    this.inlineEditor.addEventListener('blur', () => this.commitInlineEditor());
    this.inlineEditor.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        this.editingElementId = null;
        this.inlineEditor.hidden = true;
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        this.commitInlineEditor();
      }
    });

    this.scrollWrap.addEventListener('scroll', () => this.renderRulers(), { passive: true });
    this.scrollWrap.addEventListener('contextmenu', e => e.preventDefault());

    // Handle browser zoom / DPR changes smoothly without flickering
    let lastDpr = window.devicePixelRatio || 1;
    const handleWindowResize = () => {
      const nextDpr = window.devicePixelRatio || 1;
      const dprChanged = Math.abs(nextDpr - lastDpr) > 0.01;
      lastDpr = nextDpr;
      if (this.viewport.fitMode) {
        this.scheduleFitAndRender();
      } else if (dprChanged) {
        this.requestRender();
      } else {
        this.renderRulers();
      }
    };
    window.addEventListener('resize', handleWindowResize, { passive: true });

    const startPan = (e: PointerEvent) => {
      this.drag = {
        type: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: this.viewport.panX,
        origPanY: this.viewport.panY,
        origScrollL: this.scrollWrap.scrollLeft,
        origScrollT: this.scrollWrap.scrollTop,
        pointerId: e.pointerId,
      };
      this.scrollWrap.classList.add('panning');
      try { this.scrollWrap.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };

    const movePan = (e: PointerEvent) => {
      if (this.drag.type !== 'pan') return;
      const dx = e.clientX - this.drag.startClientX;
      const dy = e.clientY - this.drag.startClientY;
      const clamped = this.clampPan(this.drag.origPanX + dx, this.drag.origPanY + dy);
      this.viewport.panX = clamped.x;
      this.viewport.panY = clamped.y;
      this.applyStageTransform();
      this.renderRulers();
    };

    const startPinchIfReady = () => {
      if (this.activeTouches.size < 2) return;
      const pts = [...this.activeTouches.values()];
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
      this.pinchState = {
        startDist: dist,
        startZoom: this.viewport.zoom,
        startMidX: (a.x + b.x) / 2,
        startMidY: (a.y + b.y) / 2,
        startPanX: this.viewport.panX,
        startPanY: this.viewport.panY,
      };
      this.guides = [];
      this.drag = { type: 'none' };
    };

    const updatePinch = () => {
      if (!this.pinchState || this.activeTouches.size < 2) return;
      const pts = [...this.activeTouches.values()];
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.max(10, Math.hypot(b.x - a.x, b.y - a.y));
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const nextZoom = Math.max(0.15, Math.min(3.5, this.pinchState.startZoom * (dist / this.pinchState.startDist)));
      this.viewport.fitMode = false;
      this.viewport.zoom = nextZoom;
      const clamped = this.clampPan(
        this.pinchState.startPanX + (midX - this.pinchState.startMidX),
        this.pinchState.startPanY + (midY - this.pinchState.startMidY),
      );
      this.viewport.panX = clamped.x;
      this.viewport.panY = clamped.y;
      this.cb.onZoomChange(nextZoom);
      this.applyStageTransform();
      this.requestRender();
    };

    this.scrollWrap.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') {
        this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activeTouches.size >= 2) {
          e.preventDefault();
          startPinchIfReady();
          return;
        }
      }
      if (e.button === 2 || e.button === 1 || (e.button === 0 && this.spacePressed)) {
        e.preventDefault();
        if (this.editingElementId) this.commitInlineEditor();
        startPan(e);
      }
    });

    this.scrollWrap.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' && this.activeTouches.has(e.pointerId)) {
        this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pinchState && this.activeTouches.size >= 2) {
          e.preventDefault();
          updatePinch();
          return;
        }
      }
      if (this.drag.type === 'pan') {
        movePan(e);
      }
    });

    const finishPan = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        this.activeTouches.delete(e.pointerId);
        if (this.activeTouches.size < 2) this.pinchState = null;
      }
      if (this.drag.type !== 'pan') return;
      this.scrollWrap.classList.remove('panning');
      try { this.scrollWrap.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      this.drag = { type: 'none' };
    };
    this.scrollWrap.addEventListener('pointerup', finishPan);
    this.scrollWrap.addEventListener('pointercancel', finishPan);

    this.canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') {
        this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activeTouches.size >= 2) {
          e.preventDefault();
          startPinchIfReady();
          return;
        }
      }
      if (this.editingElementId) this.commitInlineEditor();
      this.canvas.focus();
      const rawMm = this.pointerToMm(e.clientX, e.clientY);

      if (e.button === 2 || e.button === 1 || this.spacePressed) {
        e.preventDefault();
        e.stopPropagation();
        startPan(e);
        return;
      }

      // Resolve active page under pointer in Infinity Mode
      const pageHit = this.pageAtCanvasMm(rawMm.x, rawMm.y);
      if (this.pageViewMode === 'infinity' && pageHit.pageIndex !== this.viewport.activePage) {
        this.viewport.activePage = pageHit.pageIndex;
        this.cb.onPageChange(pageHit.pageIndex, Math.max(1, this.pages.length));
      }
      const mm = { x: pageHit.localX, y: pageHit.localY };

      if (this.store.canvasLocked) {
        return;
      }

      const hHit = this.hitTestHandle(mm.x, mm.y, e.pointerType === 'touch');
      if (hHit) {
        this.store.snapshotForDrag();
        if (hHit.handle === 'rot') {
          this.drag = { type: 'rotate', id: hHit.el.id, cx: hHit.el.x + hHit.el.w / 2, cy: hHit.el.y + hHit.el.h / 2 };
        } else {
          this.drag = { type: 'resize', id: hHit.el.id, handle: hHit.handle, orig: { x: hHit.el.x, y: hHit.el.y, w: hHit.el.w, h: hHit.el.h }, startMmX: mm.x, startMmY: mm.y };
        }
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }

      const hit = this.hitTestElement(mm.x, mm.y);
      if (hit) {
        // Select group members together if grouped
        const groupIds = hit.groupId
          ? this.store.state.elements.filter(x => x.groupId === hit.groupId).map(x => x.id)
          : [hit.id];
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          const exists = this.store.selectedIds.includes(hit.id);
          const next = exists
            ? this.store.selectedIds.filter(id => !groupIds.includes(id))
            : [...new Set([...this.store.selectedIds, ...groupIds])];
          this.store.setSelection(next);
        } else if (!this.store.selectedIds.includes(hit.id)) {
          this.store.setSelection(groupIds);
        }

        const movable = this.store.getSelectedElements().filter(el => !el.locked);
        if (movable.length > 0) {
          this.store.snapshotForDrag();
          const snapshots = new Map<string, { x: number; y: number }>();
          movable.forEach(el => snapshots.set(el.id, { x: el.x, y: el.y }));
          this.drag = { type: 'move', startMmX: mm.x, startMmY: mm.y, snapshots };
          this.canvas.setPointerCapture(e.pointerId);
        }
      } else {
        if (!e.shiftKey) this.store.setSelection([]);
        this.drag = { type: 'marquee', startMmX: mm.x, startMmY: mm.y, curMmX: mm.x, curMmY: mm.y };
        this.canvas.setPointerCapture(e.pointerId);
      }
      this.requestRender();
    });

    this.canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' && this.activeTouches.has(e.pointerId)) {
        this.activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pinchState && this.activeTouches.size >= 2) {
          e.preventDefault();
          updatePinch();
          return;
        }
      }
      const rawMm = this.pointerToMm(e.clientX, e.clientY);
      const activeOff = this.getPageOffsetMm(this.viewport.activePage);
      const mm = { x: rawMm.x - activeOff.x, y: rawMm.y - activeOff.y };
      this.cb.onCursorMove(mm.x, mm.y);

      if (this.drag.type === 'none') {
        if (this.store.canvasLocked) {
          this.canvas.style.cursor = 'default';
          return;
        }
        const hHit = this.hitTestHandle(mm.x, mm.y);
        if (hHit) {
          const found = getHandlePositions(hHit.el, this.pxPerMmCss).find(h => h.id === hHit.handle);
          this.canvas.style.cursor = found?.cursor ?? 'default';
        } else if (this.spacePressed) {
          this.canvas.style.cursor = 'grab';
        } else {
          const hit = this.hitTestElement(mm.x, mm.y);
          this.canvas.style.cursor = hit ? (hit.locked ? 'not-allowed' : 'move') : 'default';
        }
        return;
      }

      if (this.drag.type === 'pan') {
        movePan(e);
        return;
      }

      if (this.drag.type === 'marquee') {
        this.drag.curMmX = mm.x;
        this.drag.curMmY = mm.y;
        this.requestRender();
        return;
      }

      const doc = this.store.state.document;
      if (this.drag.type === 'move') {
        const dx = mm.x - this.drag.startMmX;
        const dy = mm.y - this.drag.startMmY;
        const firstEntry = this.drag.snapshots.entries().next().value as [string, { x: number; y: number }] | undefined;
        let snapDx = dx;
        let snapDy = dy;
        this.guides = [];
        if (firstEntry && this.drag.snapshots.size === 1) {
          const [id, orig] = firstEntry;
          const el = this.store.state.elements.find(x => x.id === id);
          if (el) {
            const rawX = orig.x + dx;
            const rawY = orig.y + dy;
            const smart = this.computeSmartGuides(id, rawX, rawY, el.w, el.h);
            this.guides = smart.guides;
            const nx = smart.guides.some(g => g.axis === 'x')
              ? smart.nx
              : this.snapValue(rawX, doc.grid.gridSizeMm, doc.grid.snapToGrid && !e.altKey);
            const ny = smart.guides.some(g => g.axis === 'y')
              ? smart.ny
              : this.snapValue(rawY, doc.grid.gridSizeMm, doc.grid.snapToGrid && !e.altKey);
            snapDx = nx - orig.x;
            snapDy = ny - orig.y;
          }
        }
        this.store.mutate(w => {
          this.drag.type === 'move' && this.drag.snapshots.forEach((orig, id) => {
            const el = w.elements.find(x => x.id === id);
            if (el) {
              el.x = Number((orig.x + snapDx).toFixed(2));
              el.y = Number((orig.y + snapDy).toFixed(2));
            }
          });
        }, { scope: 'visual', recordUndo: false });
        return;
      }

      if (this.drag.type === 'resize') {
        const { id, handle, orig, startMmX, startMmY } = this.drag;
        const dx = mm.x - startMmX;
        const dy = mm.y - startMmY;
        const snap = doc.grid.snapToGrid && !e.altKey;
        const step = doc.grid.gridSizeMm;
        let nx = orig.x, ny = orig.y, nw = orig.w, nh = orig.h;
        if (handle.includes('e')) nw = Math.max(4, orig.w + dx);
        if (handle.includes('w')) { nw = Math.max(4, orig.w - dx); nx = orig.x + (orig.w - nw); }
        if (handle.includes('s')) nh = Math.max(0.8, orig.h + dy);
        if (handle.includes('n')) { nh = Math.max(0.8, orig.h - dy); ny = orig.y + (orig.h - nh); }
        if (e.shiftKey && orig.h > 0) {
          const ratio = orig.w / orig.h;
          if (handle === 'n' || handle === 's') nw = nh * ratio;
          else nh = nw / ratio;
        }
        if (snap) {
          nw = Math.max(4, this.snapValue(nw, step, true));
          nh = Math.max(0.8, this.snapValue(nh, step, true));
        }
        let resizedTable = false;
        this.store.mutate(w => {
          const el = w.elements.find(x => x.id === id);
          if (el) {
            el.x = Number(nx.toFixed(2));
            el.y = Number(ny.toFixed(2));
            el.w = Number(nw.toFixed(2));
            el.h = Number(nh.toFixed(2));
            if (el.kind === 'table') resizedTable = true;
          }
        }, { scope: 'visual', recordUndo: false });
        if (resizedTable) this.recomputePages();
        return;
      }

      if (this.drag.type === 'rotate') {
        const angle = (Math.atan2(mm.y - this.drag.cy, mm.x - this.drag.cx) * 180) / Math.PI + 90;
        const finalAngle = e.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle);
        const rid = this.drag.id;
        this.store.mutate(w => {
          const el = w.elements.find(x => x.id === rid);
          if (el) el.rotation = ((finalAngle % 360) + 360) % 360;
        }, { scope: 'visual', recordUndo: false });
      }
    });

    const endDrag = (e?: PointerEvent) => {
      if (e && e.pointerType === 'touch') {
        this.activeTouches.delete(e.pointerId);
        if (this.activeTouches.size < 2) this.pinchState = null;
      }
      if (this.drag.type === 'marquee') {
        const x1 = Math.min(this.drag.startMmX, this.drag.curMmX);
        const y1 = Math.min(this.drag.startMmY, this.drag.curMmY);
        const x2 = Math.max(this.drag.startMmX, this.drag.curMmX);
        const y2 = Math.max(this.drag.startMmY, this.drag.curMmY);
        if (x2 - x1 > 2 || y2 - y1 > 2) {
          const hits = this.store.state.elements
            .filter(el => el.visible && el.x < x2 && el.x + el.w > x1 && el.y < y2 && el.y + el.h > y1)
            .map(el => el.id);
          this.store.setSelection(hits);
        }
      }
      if (this.drag.type === 'move') {
        // Cross-page transfer in Infinity Mode when element center is dropped on another page
        if (this.pageViewMode === 'infinity' && this.pages.length > 1 && e) {
          const rawEnd = this.pointerToMm(e.clientX, e.clientY);
          const drop = this.pageAtCanvasMm(rawEnd.x, rawEnd.y);
          if (drop.pageIndex !== this.viewport.activePage) {
            const oldOff = this.getPageOffsetMm(this.viewport.activePage);
            const newOff = this.getPageOffsetMm(drop.pageIndex);
            const shiftX = oldOff.x - newOff.x;
            const shiftY = oldOff.y - newOff.y;
            const movedIds = [...this.drag.snapshots.keys()];
            this.store.mutate(w => {
              for (const id of movedIds) {
                const el = w.elements.find(x => x.id === id);
                if (!el) continue;
                el.targetPage = drop.pageIndex;
                el.pageMode = 'all';
                el.x = Number((el.x + shiftX).toFixed(2));
                el.y = Number((el.y + shiftY).toFixed(2));
              }
            }, { scope: 'document' });
            this.viewport.activePage = drop.pageIndex;
            this.cb.onPageChange(drop.pageIndex, Math.max(1, this.pages.length));
            this.cb.onNotify(`Transferred ${movedIds.length} block${movedIds.length > 1 ? 's' : ''} to Page ${drop.pageIndex + 1}`);
          }
        }
        const firstId = this.store.selectedIds[this.store.selectedIds.length - 1];
        const movedEl = firstId ? this.store.state.elements.find(x => x.id === firstId) : undefined;
        if (movedEl) this.lastInsertionMm = { x: movedEl.x, y: movedEl.y };
        if (this.store.getSelectedElements().some(x => x.kind === 'table')) {
          this.recomputePages();
        }
      }
      if (this.drag.type === 'resize') {
        this.recomputePages();
      }
      this.scrollWrap.classList.remove('panning');
      this.guides = [];
      this.drag = { type: 'none' };
      this.requestRender();
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener('dblclick', e => {
      if (this.store.canvasLocked) return;
      const rawMm = this.pointerToMm(e.clientX, e.clientY);
      const pageHit = this.pageAtCanvasMm(rawMm.x, rawMm.y);
      if (this.pageViewMode === 'infinity' && pageHit.pageIndex !== this.viewport.activePage) {
        this.viewport.activePage = pageHit.pageIndex;
        this.cb.onPageChange(pageHit.pageIndex, Math.max(1, this.pages.length));
      }
      const hit = this.hitTestElement(pageHit.localX, pageHit.localY);
      if (!hit) return;
      if (['text', 'heading', 'info-box', 'badge'].includes(hit.kind)) {
        this.openInlineEditor(hit);
      } else {
        this.store.setSelection([hit.id]);
        this.cb.onEditElement?.(hit);
      }
    });

    this.scrollWrap.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        this.setZoom(this.viewport.zoom * factor, false);
        return;
      }
      // Smooth camera pan via wheel / trackpad without scrollbar border conflicts
      const clamped = this.clampPan(this.viewport.panX - e.deltaX, this.viewport.panY - e.deltaY);
      this.viewport.panX = clamped.x;
      this.viewport.panY = clamped.y;
      this.applyStageTransform();
      this.renderRulers();
    }, { passive: false });

    window.addEventListener('keydown', e => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (e.code === 'Space' && !typing) this.spacePressed = true;
      if (typing || document.querySelector('dialog[open]')) return;

      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') {
        this.store.setSelection([]);
        return;
      }
      if (this.store.canvasLocked) return;
      const activeEl = document.activeElement as HTMLElement | null;
      const targetEl = e.target as HTMLElement | null;
      const isEditingField = (node: HTMLElement | null): boolean =>
        Boolean(node && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || node.isContentEditable));
      if (isEditingField(targetEl) || isEditingField(activeEl)) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.store.selectedIds.length > 0 && document.activeElement === this.canvas) {
        e.preventDefault();
        this.deleteSelected();
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) && this.store.selectedIds.length > 0) {
        e.preventDefault();
        const step = e.shiftKey ? 5 : 0.5;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        this.store.mutate(w => {
          w.elements.forEach(el => {
            if (this.store.selectedIds.includes(el.id) && !el.locked) {
              el.x = Number((el.x + dx).toFixed(2));
              el.y = Number((el.y + dy).toFixed(2));
            }
          });
        }, { scope: 'visual', coalesceKey: 'nudge' });
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        this.store.setSelection(this.store.state.elements.filter(el => el.visible && !el.locked).map(el => el.id));
      } else if (mod && e.key.toLowerCase() === 'c') {
        this.copySelected();
      } else if (mod && e.key.toLowerCase() === 'v') {
        this.pasteClipboard();
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        this.duplicateSelected();
      } else if (mod && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (e.shiftKey) this.ungroupSelected();
        else this.groupSelected();
      } else if (mod && e.key === ']') {
        e.preventDefault();
        this.shiftLayer(1);
      } else if (mod && e.key === '[') {
        e.preventDefault();
        this.shiftLayer(-1);
      }
    });
    window.addEventListener('keyup', e => {
      if (e.code === 'Space') this.spacePressed = false;
    });
  }

  deleteSelected(): void {
    const ids = new Set(this.store.selectedIds);
    if (ids.size === 0) return;
    this.store.mutate(w => {
      w.elements = w.elements.filter(el => !ids.has(el.id) || el.locked);
    }, { scope: 'document' });
    this.store.setSelection([]);
    this.cb.onNotify('Element removed');
  }

  copySelected(): void {
    const sel = this.store.getSelectedElements();
    if (sel.length === 0) return;
    this.clipboard = sel.map(el => structuredClone(el));
    this.cb.onNotify(`Copied ${sel.length} element${sel.length > 1 ? 's' : ''}`);
  }

  pasteClipboard(): void {
    if (this.clipboard.length === 0) return;
    const newIds: string[] = [];
    this.store.mutate(w => {
      let maxZ = w.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
      this.clipboard.forEach(src => {
        const clone = structuredClone(src);
        clone.id = createId('el');
        clone.x += 5;
        clone.y += 5;
        clone.zIndex = ++maxZ;
        clone.locked = false;
        w.elements.push(clone);
        newIds.push(clone.id);
      });
    }, { scope: 'document' });
    this.store.setSelection(newIds);
    this.cb.onNotify('Pasted element');
  }

  duplicateSelected(): void {
    const sel = this.store.getSelectedElements();
    if (sel.length === 0) return;
    const newIds: string[] = [];
    this.store.mutate(w => {
      let maxZ = w.elements.reduce((m, e) => Math.max(m, e.zIndex), 0);
      sel.forEach(src => {
        const clone = structuredClone(src);
        clone.id = createId('el');
        clone.x += 4;
        clone.y += 4;
        clone.zIndex = ++maxZ;
        clone.locked = false;
        w.elements.push(clone);
        newIds.push(clone.id);
      });
    }, { scope: 'document' });
    this.store.setSelection(newIds);
  }

  groupSelected(): void {
    if (this.store.selectedIds.length < 2) return;
    const gid = createId('grp');
    this.store.mutate(w => {
      w.elements.forEach(el => {
        if (this.store.selectedIds.includes(el.id)) el.groupId = gid;
      });
    }, { scope: 'visual' });
    this.cb.onNotify('Elements grouped');
  }

  ungroupSelected(): void {
    this.store.mutate(w => {
      w.elements.forEach(el => {
        if (this.store.selectedIds.includes(el.id)) el.groupId = null;
      });
    }, { scope: 'visual' });
    this.cb.onNotify('Elements ungrouped');
  }

  shiftLayer(delta: 1 | -1 | 'front' | 'back'): void {
    const ids = this.store.selectedIds;
    if (ids.length === 0) return;
    this.store.mutate(w => {
      const sorted = [...w.elements].sort((a, b) => a.zIndex - b.zIndex);
      if (delta === 'front') {
        const rest = sorted.filter(e => !ids.includes(e.id));
        const moved = sorted.filter(e => ids.includes(e.id));
        [...rest, ...moved].forEach((e, i) => { e.zIndex = i + 1; });
      } else if (delta === 'back') {
        const rest = sorted.filter(e => !ids.includes(e.id));
        const moved = sorted.filter(e => ids.includes(e.id));
        [...moved, ...rest].forEach((e, i) => { e.zIndex = i + 1; });
      } else {
        sorted.forEach((e, i) => { e.zIndex = (i + 1) * 2; });
        sorted.forEach(e => {
          if (ids.includes(e.id)) e.zIndex += delta * 3;
        });
        sorted.sort((a, b) => a.zIndex - b.zIndex).forEach((e, i) => { e.zIndex = i + 1; });
      }
    }, { scope: 'visual' });
  }

  alignSelected(mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'): void {
    const sel = this.store.getSelectedElements().filter(e => !e.locked);
    if (sel.length === 0) return;
    const doc = this.store.state.document;
    const ref = sel.length > 1
      ? {
          x: Math.min(...sel.map(e => e.x)),
          y: Math.min(...sel.map(e => e.y)),
          w: Math.max(...sel.map(e => e.x + e.w)) - Math.min(...sel.map(e => e.x)),
          h: Math.max(...sel.map(e => e.y + e.h)) - Math.min(...sel.map(e => e.y)),
        }
      : {
          x: doc.margins.left,
          y: doc.margins.top,
          w: doc.widthMm - doc.margins.left - doc.margins.right,
          h: doc.heightMm - doc.margins.top - doc.margins.bottom,
        };
    this.store.mutate(w => {
      w.elements.forEach(el => {
        if (!this.store.selectedIds.includes(el.id) || el.locked) return;
        if (mode === 'left') el.x = Number(ref.x.toFixed(2));
        if (mode === 'center') el.x = Number((ref.x + (ref.w - el.w) / 2).toFixed(2));
        if (mode === 'right') el.x = Number((ref.x + ref.w - el.w).toFixed(2));
        if (mode === 'top') el.y = Number(ref.y.toFixed(2));
        if (mode === 'middle') el.y = Number((ref.y + (ref.h - el.h) / 2).toFixed(2));
        if (mode === 'bottom') el.y = Number((ref.y + ref.h - el.h).toFixed(2));
      });
    }, { scope: 'visual' });
  }

  distributeSelected(axis: 'x' | 'y'): void {
    const sel = this.store.getSelectedElements().filter(e => !e.locked);
    if (sel.length < 3) return;
    const sorted = [...sel].sort((a, b) => axis === 'x' ? a.x - b.x : a.y - b.y);
    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    const spanStart = axis === 'x' ? first.x : first.y;
    const spanEnd = axis === 'x' ? last.x + last.w : last.y + last.h;
    const totalSize = sorted.reduce((acc, el) => acc + (axis === 'x' ? el.w : el.h), 0);
    const gap = (spanEnd - spanStart - totalSize) / (sorted.length - 1);
    let cursor = spanStart;
    this.store.mutate(w => {
      sorted.forEach(item => {
        const el = w.elements.find(x => x.id === item.id);
        if (!el) return;
        if (axis === 'x') {
          el.x = Number(cursor.toFixed(2));
          cursor += el.w + gap;
        } else {
          el.y = Number(cursor.toFixed(2));
          cursor += el.h + gap;
        }
      });
    }, { scope: 'visual' });
  }
}
