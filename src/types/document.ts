export type MeasurementUnit = 'mm' | 'cm' | 'in' | 'px';
export type Orientation = 'portrait' | 'landscape';

export type PaperFormatId =
  | 'A0' | 'A1' | 'A2' | 'A3' | 'A4' | 'A5' | 'A6' | 'A7'
  | 'B0' | 'B1' | 'B2' | 'B3' | 'B4' | 'B5' | 'B6'
  | 'Letter' | 'Legal' | 'Executive' | 'Tabloid' | 'DL'
  | 'Receipt80' | 'Receipt58'
  | 'Custom';

export interface PaperFormatSpec {
  id: PaperFormatId;
  label: string;
  group: 'ISO A' | 'ISO B' | 'North America' | 'Specialty' | 'Custom';
  widthMm: number;
  heightMm: number;
  description: string;
}

export interface MarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DocumentSizePreset {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  orientation: Orientation;
  unit: MeasurementUnit;
  margins: MarginsMm;
}

export interface SafetyLimits {
  maxEdgePx: number;
  maxTotalPixels: number;
  maxMemoryMb: number;
  maxExportMb: number;
}

export type ResolutionPreset = 72 | 96 | 150 | 200 | 300 | 480 | 600 | 'max' | 'custom';
export type ExportFormat = 'pdf' | 'png' | 'jpeg' | 'svg';
export type PdfMode = 'exact' | 'vector';

export interface ExportSettings {
  resolutionPreset: ResolutionPreset;
  dpi: number;
  customPixelWidth: number | null;
  customPixelHeight: number | null;
  lockAspectRatio: boolean;
  quality: number;
  format: ExportFormat;
  pdfMode: PdfMode;
  includeAllPages: boolean;
  includeSearchableText: boolean;
  limits: SafetyLimits;
}

export interface DocumentConfig {
  format: PaperFormatId;
  widthMm: number;
  heightMm: number;
  orientation: Orientation;
  unit: MeasurementUnit;
  margins: MarginsMm;
  paddingMm: number;
  backgroundColor: string;
  backgroundGradient: GradientFill | null;
  backgroundImageAssetId: string | null;
  backgroundImageOpacity: number;
  backgroundImageFit: 'cover' | 'contain' | 'tile';
  backgroundImageScale?: number;
  backgroundImageOffsetX?: number;
  backgroundImageOffsetY?: number;
  watermark: WatermarkConfig;
  grid: GridConfig;
  exportSettings: ExportSettings;
}

export interface GradientStop {
  offset: number;
  color: string;
}

export interface GradientFill {
  type: 'linear' | 'radial';
  angle: number;
  stops: GradientStop[];
}

export interface WatermarkConfig {
  enabled: boolean;
  text: string;
  color: string;
  opacity: number;
  fontSizePt: number;
  angle: number;
}

export interface GridConfig {
  showGrid: boolean;
  snapToGrid: boolean;
  gridSizeMm: number;
  showMargins: boolean;
  showPrintableArea: boolean;
  showRulers: boolean;
  showSmartGuides: boolean;
}
