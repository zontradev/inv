import type {
  DocumentConfig,
  ExportSettings,
  MeasurementUnit,
  Orientation,
  PaperFormatId,
  PaperFormatSpec,
  ResolutionPreset,
  SafetyLimits,
} from '../../types/document.ts';

export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;
export const CSS_PX_PER_INCH = 96;
export const MM_TO_CSS_PX = CSS_PX_PER_INCH / MM_PER_INCH; // ~3.779527559
export const MM_TO_PT = PT_PER_INCH / MM_PER_INCH; // ~2.834645669

export const DEFAULT_SAFETY_LIMITS: SafetyLimits = {
  maxEdgePx: 14000,
  maxTotalPixels: 64_000_000,
  maxMemoryMb: 256,
  maxExportMb: 80,
};

export const RESOLUTION_PRESETS: { label: string; value: ResolutionPreset; note: string }[] = [
  { label: '72 DPI', value: 72, note: 'Legacy Screen' },
  { label: '96 DPI', value: 96, note: 'Screen / Web' },
  { label: '150 DPI', value: 150, note: 'Draft / Email' },
  { label: '200 DPI', value: 200, note: 'Standard Office' },
  { label: '300 DPI', value: 300, note: 'Print Quality' },
  { label: '480 DPI', value: 480, note: 'High Precision' },
  { label: '600 DPI', value: 600, note: 'Press Quality' },
  { label: 'Maximum Safe', value: 'max', note: 'Auto cap by size' },
  { label: 'Custom', value: 'custom', note: 'Manual DPI / px' },
];

export const PAPER_FORMATS: PaperFormatSpec[] = [
  // ISO A Series
  { id: 'A0', label: 'A0', group: 'ISO A', widthMm: 841, heightMm: 1189, description: 'Poster / Blueprint' },
  { id: 'A1', label: 'A1', group: 'ISO A', widthMm: 594, heightMm: 841, description: 'Large Format' },
  { id: 'A2', label: 'A2', group: 'ISO A', widthMm: 420, heightMm: 594, description: 'Medium Poster' },
  { id: 'A3', label: 'A3', group: 'ISO A', widthMm: 297, heightMm: 420, description: 'Ledger / Broadsheet' },
  { id: 'A4', label: 'A4', group: 'ISO A', widthMm: 210, heightMm: 297, description: 'Standard Business' },
  { id: 'A5', label: 'A5', group: 'ISO A', widthMm: 148, heightMm: 210, description: 'Half-Sheet Compact' },
  { id: 'A6', label: 'A6', group: 'ISO A', widthMm: 105, heightMm: 148, description: 'Pocket Receipt' },
  { id: 'A7', label: 'A7', group: 'ISO A', widthMm: 74, heightMm: 105, description: 'Mini Slip' },
  // ISO B Series
  { id: 'B0', label: 'B0', group: 'ISO B', widthMm: 1000, heightMm: 1414, description: 'ISO B0 Sheet' },
  { id: 'B1', label: 'B1', group: 'ISO B', widthMm: 707, heightMm: 1000, description: 'ISO B1 Sheet' },
  { id: 'B2', label: 'B2', group: 'ISO B', widthMm: 500, heightMm: 707, description: 'ISO B2 Sheet' },
  { id: 'B3', label: 'B3', group: 'ISO B', widthMm: 353, heightMm: 500, description: 'ISO B3 Sheet' },
  { id: 'B4', label: 'B4', group: 'ISO B', widthMm: 250, heightMm: 353, description: 'ISO B4 Statement' },
  { id: 'B5', label: 'B5', group: 'ISO B', widthMm: 176, heightMm: 250, description: 'Executive Compact' },
  { id: 'B6', label: 'B6', group: 'ISO B', widthMm: 125, heightMm: 176, description: 'Voucher / Slip' },
  // North America
  { id: 'Letter', label: 'Letter', group: 'North America', widthMm: 215.9, heightMm: 279.4, description: 'US Letter (8.5 × 11 in)' },
  { id: 'Legal', label: 'Legal', group: 'North America', widthMm: 215.9, heightMm: 355.6, description: 'US Legal (8.5 × 14 in)' },
  { id: 'Executive', label: 'Executive', group: 'North America', widthMm: 184.15, heightMm: 266.7, description: '7.25 × 10.5 in' },
  { id: 'Tabloid', label: 'Tabloid / Ledger', group: 'North America', widthMm: 279.4, heightMm: 431.8, description: '11 × 17 in' },
  // Specialty
  { id: 'DL', label: 'DL', group: 'Specialty', widthMm: 99, heightMm: 210, description: 'Compliment / Envelope Slip' },
  { id: 'Receipt80', label: 'POS 80mm', group: 'Specialty', widthMm: 80, heightMm: 200, description: 'Thermal Retail Roll' },
  { id: 'Receipt58', label: 'POS 58mm', group: 'Specialty', widthMm: 58, heightMm: 165, description: 'Compact Thermal Roll' },
  { id: 'Custom', label: 'Custom', group: 'Custom', widthMm: 210, heightMm: 297, description: 'User-defined size' },
];

export function getPaperFormat(id: PaperFormatId): PaperFormatSpec {
  return PAPER_FORMATS.find(f => f.id === id) ?? PAPER_FORMATS[4]!; // A4
}

export function getDimensionsForFormat(
  format: PaperFormatId,
  orientation: Orientation,
  customW = 210,
  customH = 297,
): { widthMm: number; heightMm: number } {
  if (format === 'Custom') {
    const w = Math.max(40, Math.min(2000, customW));
    const h = Math.max(40, Math.min(2500, customH));
    return { widthMm: w, heightMm: h };
  }
  const spec = getPaperFormat(format);
  if (orientation === 'landscape') {
    return { widthMm: Math.max(spec.widthMm, spec.heightMm), heightMm: Math.min(spec.widthMm, spec.heightMm) };
  }
  return { widthMm: Math.min(spec.widthMm, spec.heightMm), heightMm: Math.max(spec.widthMm, spec.heightMm) };
}

export function mmToUnit(mm: number, unit: MeasurementUnit): number {
  switch (unit) {
    case 'mm': return mm;
    case 'cm': return mm / 10;
    case 'in': return mm / MM_PER_INCH;
    case 'px': return mm * MM_TO_CSS_PX;
  }
}

export function unitToMm(val: number, unit: MeasurementUnit): number {
  if (!Number.isFinite(val)) return 0;
  switch (unit) {
    case 'mm': return val;
    case 'cm': return val * 10;
    case 'in': return val * MM_PER_INCH;
    case 'px': return val / MM_TO_CSS_PX;
  }
}

export function formatUnit(mm: number, unit: MeasurementUnit, precision?: number): string {
  const v = mmToUnit(mm, unit);
  const p = precision ?? (unit === 'in' ? 2 : unit === 'cm' ? 2 : unit === 'px' ? 0 : 1);
  return `${v.toFixed(p)} ${unit}`;
}

export function mmToPixelsAtDpi(mm: number, dpi: number): number {
  return Math.max(1, Math.round((mm / MM_PER_INCH) * dpi));
}

export function mmToPoints(mm: number): number {
  return (mm / MM_PER_INCH) * PT_PER_INCH;
}

export function computeMaxSafeDpi(
  widthMm: number,
  heightMm: number,
  limits: SafetyLimits = DEFAULT_SAFETY_LIMITS,
): number {
  const wIn = Math.max(0.5, widthMm / MM_PER_INCH);
  const hIn = Math.max(0.5, heightMm / MM_PER_INCH);
  const dpiByEdge = Math.min(limits.maxEdgePx / wIn, limits.maxEdgePx / hIn);
  const dpiByArea = Math.sqrt(limits.maxTotalPixels / (wIn * hIn));
  // 4 bytes per pixel RGBA * 2 buffers (canvas + tile/export copy)
  const maxPixelsByMem = (limits.maxMemoryMb * 1024 * 1024) / 8;
  const dpiByMem = Math.sqrt(maxPixelsByMem / (wIn * hIn));
  const rawMax = Math.floor(Math.min(1200, dpiByEdge, dpiByArea, dpiByMem));
  return Math.max(72, rawMax);
}

export interface ComputedExportPlan {
  requestedDpi: number;
  effectiveDpi: number;
  widthPx: number;
  heightPx: number;
  totalPixels: number;
  estimatedMemoryMb: number;
  estimatedPngMb: number;
  capped: boolean;
  capReason: string | null;
  requiresTiling: boolean;
  tileHeightPx: number;
}

export function computeExportPlan(
  doc: Pick<DocumentConfig, 'widthMm' | 'heightMm'>,
  settings: ExportSettings,
): ComputedExportPlan {
  const limits = settings.limits ?? DEFAULT_SAFETY_LIMITS;
  const maxSafeDpi = computeMaxSafeDpi(doc.widthMm, doc.heightMm, limits);

  let requestedDpi: number;
  if (settings.resolutionPreset === 'max') {
    requestedDpi = maxSafeDpi;
  } else if (settings.resolutionPreset === 'custom' && settings.customPixelWidth && settings.customPixelWidth > 0) {
    requestedDpi = Math.round((settings.customPixelWidth / (doc.widthMm / MM_PER_INCH)));
  } else if (settings.resolutionPreset === 'custom') {
    requestedDpi = Math.max(36, Math.min(1200, Math.round(settings.dpi || 300)));
  } else {
    requestedDpi = typeof settings.resolutionPreset === 'number' ? settings.resolutionPreset : settings.dpi;
  }

  let effectiveDpi = requestedDpi;
  let capped = false;
  let capReason: string | null = null;

  if (effectiveDpi > maxSafeDpi) {
    effectiveDpi = maxSafeDpi;
    capped = true;
    capReason = `Capped from ${requestedDpi} DPI to ${maxSafeDpi} DPI to stay within ${limits.maxTotalPixels / 1_000_000} MP / ${limits.maxEdgePx} px / ${limits.maxMemoryMb} MB safety limits.`;
  }

  let widthPx = mmToPixelsAtDpi(doc.widthMm, effectiveDpi);
  let heightPx = mmToPixelsAtDpi(doc.heightMm, effectiveDpi);

  if (settings.resolutionPreset === 'custom' && settings.customPixelWidth && settings.customPixelHeight && !settings.lockAspectRatio) {
    const rw = Math.max(100, Math.round(settings.customPixelWidth));
    const rh = Math.max(100, Math.round(settings.customPixelHeight));
    const scale = Math.min(
      1,
      limits.maxEdgePx / rw,
      limits.maxEdgePx / rh,
      Math.sqrt(limits.maxTotalPixels / (rw * rh)),
    );
    widthPx = Math.max(1, Math.round(rw * scale));
    heightPx = Math.max(1, Math.round(rh * scale));
    if (scale < 1) {
      capped = true;
      capReason = `Custom pixel dimensions scaled to ${widthPx} × ${heightPx} px for browser safety.`;
    }
  }

  const totalPixels = widthPx * heightPx;
  const estimatedMemoryMb = Number(((totalPixels * 4 * 2) / (1024 * 1024)).toFixed(1));
  // Realistic compressed invoice PNG heuristic (~0.06–0.18 bytes/pixel)
  const estimatedPngMb = Number(Math.max(0.05, (totalPixels * 0.12) / (1024 * 1024)).toFixed(2));
  const requiresTiling = totalPixels > 12_000_000 || heightPx > 4096 || widthPx > 4096;
  const tileHeightPx = requiresTiling ? Math.max(512, Math.min(2048, Math.floor(8_000_000 / Math.max(1, widthPx)))) : heightPx;

  return {
    requestedDpi,
    effectiveDpi,
    widthPx,
    heightPx,
    totalPixels,
    estimatedMemoryMb,
    estimatedPngMb,
    capped,
    capReason,
    requiresTiling,
    tileHeightPx,
  };
}

export function defaultMarginsForSize(widthMm: number, heightMm: number) {
  const minEdge = Math.min(widthMm, heightMm);
  if (minEdge <= 65) return { top: 4, right: 4, bottom: 5, left: 4 };
  if (minEdge <= 90) return { top: 5, right: 5, bottom: 6, left: 5 };
  if (minEdge <= 110) return { top: 7, right: 7, bottom: 7, left: 7 };
  if (minEdge <= 155) return { top: 10, right: 10, bottom: 10, left: 10 };
  if (minEdge <= 190) return { top: 12, right: 12, bottom: 12, left: 12 };
  if (minEdge <= 260) return { top: 14, right: 14, bottom: 13, left: 14 };
  if (minEdge <= 380) return { top: 18, right: 18, bottom: 16, left: 18 };
  return { top: 24, right: 24, bottom: 22, left: 24 };
}

export function defaultExportSettings(): ExportSettings {
  return {
    resolutionPreset: 300,
    dpi: 300,
    customPixelWidth: null,
    customPixelHeight: null,
    lockAspectRatio: true,
    quality: 0.92,
    format: 'pdf',
    pdfMode: 'exact',
    includeAllPages: true,
    includeSearchableText: true,
    limits: { ...DEFAULT_SAFETY_LIMITS },
  };
}

export function createDocumentConfig(
  format: PaperFormatId = 'A4',
  orientation: Orientation = 'portrait',
): DocumentConfig {
  const dims = getDimensionsForFormat(format, orientation);
  return {
    format,
    widthMm: dims.widthMm,
    heightMm: dims.heightMm,
    orientation,
    unit: 'mm',
    margins: defaultMarginsForSize(dims.widthMm, dims.heightMm),
    paddingMm: 0,
    backgroundColor: '#ffffff',
    backgroundGradient: null,
    backgroundImageAssetId: null,
    backgroundImageOpacity: 1,
    backgroundImageFit: 'cover',
    watermark: {
      enabled: false,
      text: 'DRAFT',
      color: '#94a3b8',
      opacity: 0.14,
      fontSizePt: 54,
      angle: -32,
    },
    grid: {
      showGrid: false,
      snapToGrid: true,
      gridSizeMm: 2,
      showMargins: true,
      showPrintableArea: false,
      showRulers: true,
      showSmartGuides: true,
    },
    exportSettings: defaultExportSettings(),
  };
}
