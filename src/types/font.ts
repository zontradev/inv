export type FontCategory =
  | 'Modern / Professional'
  | 'Corporate / Technical'
  | 'Editorial / Luxury'
  | 'Bangla / Multilingual'
  | 'Custom Upload';

export interface FontCatalogEntry {
  id: string;
  family: string;
  category: FontCategory;
  fallbackStack: string;
  cssFontFamily: string;
  weights: number[];
  hasItalic: boolean;
  license: 'OFL-1.1' | 'Apache-2.0' | 'User Uploaded';
  commercialUse: boolean;
  pdfEmbeddable: boolean;
  copyright: string;
  languages: ('latin' | 'bangla' | 'mono')[];
  googleFontsQuery?: string;
  isUploaded?: boolean;
}

export interface FontValidationReport {
  ok: boolean;
  format: 'TTF' | 'OTF' | 'WOFF' | 'WOFF2' | 'UNKNOWN';
  signatureHex: string;
  familyName: string;
  styleName: string;
  glyphCount: number | null;
  hasLatin: boolean;
  hasCurrency: boolean;
  hasBangla: boolean;
  sizeBytes: number;
  errors: string[];
  warnings: string[];
}

export interface StoredFontRecord {
  id: string;
  family: string;
  styleName: string;
  format: 'TTF' | 'OTF' | 'WOFF' | 'WOFF2';
  sizeBytes: number;
  buffer: ArrayBuffer;
  validation: FontValidationReport;
  uploadedAt: number;
  approved: boolean;
}
