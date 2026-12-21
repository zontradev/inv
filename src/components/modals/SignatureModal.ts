import { Eraser, PenTool, RotateCcw, Stamp, Trash2, Type, Upload, X } from 'lucide';
import type { StudioStore } from '../../state/studioStore.ts';
import type { AuthorizedSignature } from '../../types/invoice.ts';
import { assetCache, readFileAsSafeAsset } from '../../engine/storage/assetCache.ts';
import { saveAsset } from '../../engine/storage/indexedDb.ts';
import { createId } from '../../utils/id.ts';
import { localDateISO } from '../../utils/formatters.ts';
import { btn, el, fieldWrap, lucideIcon, numInput, selectInput, textInput } from '../dom.ts';

const INK_COLORS = ['#0f172a', '#1e3a8a', '#1d4ed8', '#065f46', '#7f1d1d', '#334155'];
const SIGNATURE_FONTS = [
  { value: '"Brush Script MT", "Segoe Script", cursive', label: 'Executive Script' },
  { value: '"Segoe Script", "Comic Sans MS", cursive', label: 'Modern Hand' },
  { value: 'Georgia, "Times New Roman", serif', label: 'Formal Serif' },
  { value: '"Palatino Linotype", Georgia, serif', label: 'Editorial Italic' },
  { value: '"Segoe UI", system-ui, sans-serif', label: 'Clean Minimal' },
];

export function openSignatureStudio(
  store: StudioStore,
  notify: (msg: string) => void,
  options: { targetSignatureId?: string; initialTab?: 'draw' | 'upload' | 'type' | 'stamp' } = {},
): void {
  const dialog = el('dialog', 'eis-modal eis-modal-lg');
  const shell = el('div', 'eis-modal-shell');

  const header = el('div', 'eis-modal-header');
  const titleWrap = el('div');
  titleWrap.append(
    el('h2', '', 'Signature & Authorization Studio'),
    el('p', 'eis-muted', 'Draw, upload, or type authorized signatures and generate official company stamps.'),
  );
  header.append(titleWrap, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }));

  let mode: 'draw' | 'upload' | 'type' | 'stamp' = options.initialTab ?? 'draw';
  const existing = options.targetSignatureId
    ? store.state.invoice.signatures.find(s => s.id === options.targetSignatureId)
    : store.state.invoice.signatures[0];

  let personName = existing?.personName ?? '';
  let personTitle = existing?.title ?? 'Authorized Signatory';
  let sigLabel = existing?.label ?? 'Authorized Signature';
  let sigDate = existing?.date ?? localDateISO();
  let inkColor = existing?.color ?? '#0f172a';
  let opacity = existing?.opacity ?? 1;
  let strokeWidth = 2.6;
  let eraser = false;
  let typedText = existing?.typedText ?? personName;
  let typedFont = existing?.typedFont ?? SIGNATURE_FONTS[0]!.value;
  let uploadedAssetId: string | null = existing?.assetId ?? null;
  let removeWhiteBg = true;
  let stampTitle = 'APPROVED';
  let stampSubtitle = store.state.invoice.business.name.slice(0, 18) || 'AUTHORIZED';
  let stampShape: 'circle' | 'rect' = 'circle';

  const tabBar = el('div', 'eis-seg-bar');
  const body = el('div', 'eis-modal-body');

  // Shared drawing canvas
  const drawCanvas = el('canvas', 'sig-draw-canvas');
  drawCanvas.width = 680;
  drawCanvas.height = 220;
  const dctx = drawCanvas.getContext('2d')!;
  const strokeHistory: ImageData[] = [];
  let drawing = false;
  let lastX = 0;
  let lastY = 0;
  let hasInk = false;

  const pushStrokeSnapshot = () => {
    strokeHistory.push(dctx.getImageData(0, 0, drawCanvas.width, drawCanvas.height));
    if (strokeHistory.length > 30) strokeHistory.shift();
  };
  const canvasCoords = (e: PointerEvent) => {
    const r = drawCanvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * drawCanvas.width,
      y: ((e.clientY - r.top) / r.height) * drawCanvas.height,
    };
  };
  drawCanvas.addEventListener('pointerdown', e => {
    pushStrokeSnapshot();
    drawing = true;
    const p = canvasCoords(e);
    lastX = p.x; lastY = p.y;
    drawCanvas.setPointerCapture(e.pointerId);
    dctx.save();
    dctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    dctx.fillStyle = inkColor;
    dctx.beginPath();
    dctx.arc(p.x, p.y, Math.max(1, strokeWidth * (eraser ? 3 : 0.6)), 0, Math.PI * 2);
    dctx.fill();
    dctx.restore();
    hasInk = true;
  });
  drawCanvas.addEventListener('pointermove', e => {
    if (!drawing) return;
    const p = canvasCoords(e);
    const pressure = e.pressure > 0 ? Math.max(0.4, Math.min(1.6, e.pressure * 1.3)) : 1;
    dctx.save();
    dctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    dctx.strokeStyle = inkColor;
    dctx.lineWidth = strokeWidth * (eraser ? 7 : pressure * 1.4);
    dctx.lineCap = 'round';
    dctx.lineJoin = 'round';
    dctx.beginPath();
    dctx.moveTo(lastX, lastY);
    dctx.quadraticCurveTo(lastX, lastY, (lastX + p.x) / 2, (lastY + p.y) / 2);
    dctx.lineTo(p.x, p.y);
    dctx.stroke();
    dctx.restore();
    lastX = p.x; lastY = p.y;
  });
  drawCanvas.addEventListener('pointerup', () => { drawing = false; });
  drawCanvas.addEventListener('pointercancel', () => { drawing = false; });

  const stripWhiteBackground = (dataUrl: string): Promise<string> => {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext('2d');
        if (!ctx) { resolve(dataUrl); return; }
        ctx.drawImage(img, 0, 0);
        const im = ctx.getImageData(0, 0, c.width, c.height);
        const d = im.data;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i]!, g = d[i + 1]!, b = d[i + 2]!;
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum > 225) d[i + 3] = 0;
          else if (lum > 185) d[i + 3] = Math.round(((225 - lum) / 40) * 255);
        }
        ctx.putImageData(im, 0, 0);
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  };

  const renderColorRow = (onChange: () => void) => {
    const row = el('div', 'eis-inline-row');
    INK_COLORS.forEach(c => {
      const sw = el('button', 'eis-swatch' + (inkColor === c ? ' active' : ''));
      sw.type = 'button';
      sw.style.background = c;
      sw.title = c;
      sw.addEventListener('click', () => { inkColor = c; eraser = false; onChange(); renderBody(); });
      row.append(sw);
    });
    const custom = el('input', 'eis-color-input');
    custom.type = 'color';
    custom.value = inkColor;
    custom.addEventListener('input', () => { inkColor = custom.value; onChange(); });
    row.append(custom);
    return row;
  };

  const renderTabs = () => {
    tabBar.replaceChildren();
    const defs: [typeof mode, string, typeof PenTool][] = [
      ['draw', 'Draw Signature', PenTool],
      ['upload', 'Upload File', Upload],
      ['type', 'Typed Signature', Type],
      ['stamp', 'Company Stamp', Stamp],
    ];
    defs.forEach(([m, label, ic]) => {
      const b = btn(label, () => { mode = m; renderTabs(); renderBody(); }, {
        icon: ic,
        className: 'eis-seg-btn' + (mode === m ? ' active' : ''),
      });
      tabBar.append(b);
    });
  };

  const renderBody = () => {
    body.replaceChildren();

    if (mode !== 'stamp') {
      const metaGrid = el('div', 'eis-grid-2');
      metaGrid.append(
        fieldWrap('Authorized person', textInput(personName, v => { personName = v; if (!typedText) typedText = v; }, 'e.g. Claire Sterling')),
        fieldWrap('Title / Role', textInput(personTitle, v => { personTitle = v; }, 'Director of Finance')),
        fieldWrap('Label', textInput(sigLabel, v => { sigLabel = v; }, 'Authorized Signature')),
        fieldWrap('Date', textInput(sigDate, v => { sigDate = v; }, '', 'date')),
      );
      body.append(metaGrid);
    }

    if (mode === 'draw') {
      const tools = el('div', 'eis-toolbar-row');
      tools.append(
        renderColorRow(() => {}),
        fieldWrap('Stroke', numInput(strokeWidth, v => { strokeWidth = Math.max(0.8, Math.min(12, v)); }, { min: 0.8, max: 12, step: 0.2 }), 'eis-compact-field'),
        fieldWrap('Opacity', numInput(Math.round(opacity * 100), v => { opacity = Math.max(0.1, Math.min(1, v / 100)); }, { min: 10, max: 100, step: 5 }), 'eis-compact-field'),
        btn('Eraser', () => { eraser = !eraser; renderBody(); }, { icon: Eraser, className: 'eis-btn-sm' + (eraser ? ' active' : '') }),
        btn('Undo', () => {
          const prev = strokeHistory.pop();
          if (prev) dctx.putImageData(prev, 0, 0);
        }, { icon: RotateCcw, className: 'eis-btn-sm' }),
        btn('Clear', () => {
          pushStrokeSnapshot();
          dctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
          hasInk = false;
        }, { icon: Trash2, className: 'eis-btn-sm' }),
      );
      const wrap = el('div', 'sig-canvas-wrap');
      wrap.append(drawCanvas, el('div', 'sig-baseline', 'Sign above the line'));
      body.append(tools, wrap);
    } else if (mode === 'upload') {
      const upWrap = el('div', 'eis-dropzone');
      const fileInp = el('input');
      fileInp.type = 'file';
      fileInp.accept = '.png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml';
      fileInp.hidden = true;
      const preview = el('div', 'sig-upload-preview');
      const updatePrev = () => {
        preview.replaceChildren();
        const rec = assetCache.get(uploadedAssetId);
        if (rec) {
          const img = el('img');
          img.src = rec.dataUrl;
          img.alt = rec.name;
          preview.append(img);
        } else {
          preview.append(el('span', 'eis-muted', 'No signature uploaded yet. Supports PNG, JPG, and sanitized SVG.'));
        }
      };
      fileInp.addEventListener('change', () => {
        const f = fileInp.files?.[0];
        if (!f) return;
        const id = createId('sig_asset');
        void readFileAsSafeAsset(f, 'signature', id).then(async rec => {
          if (removeWhiteBg && rec.mimeType !== 'image/svg+xml') {
            rec.dataUrl = await stripWhiteBackground(rec.dataUrl);
          }
          assetCache.put(rec);
          await saveAsset(rec);
          uploadedAssetId = rec.id;
          updatePrev();
          notify('Signature image uploaded');
        }).catch(err => notify((err as Error).message));
      });
      const bgCheck = el('input');
      bgCheck.type = 'checkbox';
      bgCheck.checked = removeWhiteBg;
      bgCheck.addEventListener('change', () => { removeWhiteBg = bgCheck.checked; });
      const bgLabel = el('label', 'eis-check-row');
      bgLabel.append(bgCheck, el('span', '', 'Automatically remove white paper background'));
      upWrap.append(
        lucideIcon(Upload, 24),
        el('p', '', 'Select a PNG, JPG, or SVG signature image'),
        btn('Choose Signature File', () => fileInp.click(), { icon: Upload, className: 'eis-btn-primary' }),
        fileInp, bgLabel, preview,
      );
      updatePrev();
      body.append(upWrap);
    } else if (mode === 'type') {
      const previewBox = el('div', 'sig-type-preview');
      const refreshPreview = () => {
        previewBox.textContent = typedText || personName || 'Signature Preview';
        previewBox.style.fontFamily = typedFont;
        previewBox.style.color = inkColor;
        previewBox.style.opacity = String(opacity);
      };
      const grid = el('div', 'eis-grid-2');
      grid.append(
        fieldWrap('Signature text', textInput(typedText, v => { typedText = v; refreshPreview(); }, 'Type full name')),
        fieldWrap('Script style', selectInput(typedFont, SIGNATURE_FONTS, v => { typedFont = v; refreshPreview(); })),
      );
      body.append(
        grid,
        fieldWrap('Ink color', renderColorRow(refreshPreview)),
        fieldWrap('Opacity (%)', numInput(Math.round(opacity * 100), v => { opacity = Math.max(0.1, Math.min(1, v / 100)); refreshPreview(); }, { min: 10, max: 100, step: 5 })),
        previewBox,
      );
      refreshPreview();
    } else {
      const grid = el('div', 'eis-grid-2');
      grid.append(
        fieldWrap('Stamp text', textInput(stampTitle, v => { stampTitle = v; updateStamp(); }, 'APPROVED / PAID / ORIGINAL')),
        fieldWrap('Subtitle', textInput(stampSubtitle, v => { stampSubtitle = v; updateStamp(); }, 'Company name')),
        fieldWrap('Shape', selectInput(stampShape, [{ value: 'circle', label: 'Circular Seal' }, { value: 'rect', label: 'Rectangular Stamp' }], v => { stampShape = v; updateStamp(); })),
        fieldWrap('Stamp color', renderColorRow(() => updateStamp())),
      );
      const stampPreview = el('div', 'stamp-preview-box');
      const updateStamp = () => {
        stampPreview.replaceChildren();
        const badge = el('div', 'stamp-mock ' + stampShape);
        badge.style.borderColor = inkColor;
        badge.style.color = inkColor;
        badge.append(el('strong', '', (stampTitle || 'APPROVED').toUpperCase()), el('span', '', (stampSubtitle || 'AUTHORIZED').toUpperCase()));
        stampPreview.append(badge);
      };
      updateStamp();
      body.append(grid, stampPreview);
    }
  };

  const footer = el('div', 'eis-modal-footer');
  footer.append(
    btn('Cancel', () => dialog.close(), { className: 'eis-btn' }),
    btn(options.initialTab === 'stamp' ? 'Apply Stamp' : 'Save & Apply', async () => {
      if (mode === 'stamp') {
        store.mutate(w => {
          w.invoice.sections['company-stamp'].visible = true;
          const existingStamp = w.elements.find(e => e.kind === 'stamp');
          if (existingStamp) {
            existingStamp.stampTitle = stampTitle;
            existingStamp.stampSubtitle = stampSubtitle;
            existingStamp.stampShape = stampShape;
            existingStamp.style.stroke = inkColor;
            existingStamp.style.text.color = inkColor;
            existingStamp.visible = true;
          } else {
            w.elements.push({
              id: createId('el'),
              name: 'Company Stamp',
              kind: 'stamp',
              x: w.document.widthMm - w.document.margins.right - 68,
              y: w.document.heightMm - w.document.margins.bottom - 36,
              w: 24, h: 24, rotation: -12,
              zIndex: w.elements.reduce((m, e) => Math.max(m, e.zIndex), 0) + 1,
              visible: true, locked: false, groupId: null, pageMode: 'last',
              stampTitle, stampSubtitle, stampShape,
              style: {
                fill: 'transparent', gradient: null, stroke: inkColor, strokeWidthMm: 0.6, strokeDash: 'solid',
                radiusMm: 0, opacity: 0.78, paddingMm: 0,
                shadow: { enabled: false, color: 'rgba(0,0,0,0.1)', blurMm: 2, offsetXMm: 0, offsetYMm: 1 },
                text: { fontFamily: '"Segoe UI", sans-serif', fontSizePt: 6.5, fontWeight: 700, italic: false, underline: false, color: inkColor, align: 'center', verticalAlign: 'middle', lineHeight: 1.2, letterSpacing: 0.6, uppercase: true },
              },
            });
          }
        }, { scope: 'document' });
        dialog.close();
        notify('Company stamp applied');
        return;
      }

      let finalAssetId: string | null = uploadedAssetId;
      if (mode === 'draw' && hasInk) {
        const assetId = createId('sig_draw');
        const dataUrl = drawCanvas.toDataURL('image/png');
        const rec = { id: assetId, name: `Drawn Signature (${personName || 'Auth'})`, kind: 'signature' as const, mimeType: 'image/png', dataUrl, width: drawCanvas.width, height: drawCanvas.height, createdAt: Date.now() };
        assetCache.put(rec);
        await saveAsset(rec);
        finalAssetId = assetId;
      }

      const sigMode: AuthorizedSignature['mode'] = mode === 'draw' ? 'drawn' : mode === 'upload' ? 'uploaded' : 'typed';
      const nextSig: AuthorizedSignature = {
        id: existing?.id ?? createId('sig'),
        label: sigLabel || 'Authorized Signature',
        personName,
        title: personTitle,
        date: sigDate,
        mode: sigMode,
        assetId: sigMode === 'typed' ? null : finalAssetId,
        typedText: typedText || personName || 'Authorized Signatory',
        typedFont,
        color: inkColor,
        opacity,
      };

      store.mutate(w => {
        w.invoice.sections['signature'].visible = true;
        const idx = w.invoice.signatures.findIndex(s => s.id === nextSig.id);
        if (idx >= 0) w.invoice.signatures[idx] = nextSig;
        else w.invoice.signatures.push(nextSig);
      }, { scope: 'data' });
      dialog.close();
      notify('Authorized signature updated');
    }, { className: 'eis-btn-primary' }),
  );

  renderTabs();
  renderBody();
  shell.append(header, tabBar, body, footer);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}
