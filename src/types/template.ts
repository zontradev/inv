import type { CanvasElement } from './canvas.ts';
import type { DocumentConfig, PaperFormatId, Orientation } from './document.ts';
import type { BillingSettings, BusinessInfo, ClientInfo, InvoiceData, LineItem, TableConfig, TableColumnKey } from './invoice.ts';

export type TemplateCategory =
  | 'Compact Billing'
  | 'Small Business'
  | 'Professional Business'
  | 'Enterprise & International'
  | 'Order Books'
  | 'Retail Order Sheets'
  | 'Wholesale & Field'
  | 'Warehouse & Dispatch';

export interface BrandPalette {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
}

export interface FontPairing {
  id: string;
  name: string;
  headingFont: string;
  bodyFont: string;
  monoFont: string;
  description: string;
}

export interface BrandConfig {
  paletteId: string;
  primary: string;
  secondary: string;
  accent: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  fontPairingId: string;
  headingFont: string;
  bodyFont: string;
  monoFont: string;
}

export interface TemplateMetadata {
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  features: string[];
  paperFormat: PaperFormatId;
  orientation: Orientation;
  defaultColumns: TableColumnKey[];
  isBuiltIn: boolean;
  version: number;
  updatedAt: number;
  palette: BrandPalette;
  fontPairing: FontPairing;
}

export interface TemplateDocument {
  schemaVersion: 2;
  metadata: TemplateMetadata;
  document: DocumentConfig;
  brand: BrandConfig;
  table: TableConfig;
  elements: CanvasElement[];
  sampleInvoice?: Partial<InvoiceData>;
}

export interface WorkspacePage {
  id: string;
  name: string;
  activeTemplateId: string;
  activeTemplateName: string;
  document: DocumentConfig;
  brand: BrandConfig;
  invoice: InvoiceData;
  table: TableConfig;
  elements: CanvasElement[];
}

export interface StudioWorkspace {
  schemaVersion: 2;
  activeTemplateId: string;
  activeTemplateName: string;
  document: DocumentConfig;
  brand: BrandConfig;
  invoice: InvoiceData;
  table: TableConfig;
  elements: CanvasElement[];
  catalog: LineItem[];
  businesses: BusinessInfo[];
  clients: ClientInfo[];
  lastModified: number;
  /** Multi-page studio sheets. Active page mirrors the top-level fields above. */
  pages?: WorkspacePage[];
  activePageIndex?: number;
  /** Local-first persistence metadata. */
  projectId?: string;
  lastSavedAt?: number;
  documentUpdatedAt?: number;
}

export interface BrandProfile {
  id: string;
  name: string;
  business: BusinessInfo;
  brand: BrandConfig;
  defaultTerms: string;
  defaultNotes: string;
  defaultFooter: string;
  updatedAt: number;
}

export interface SavedTablePreset {
  id: string;
  name: string;
  table: TableConfig;
  createdAt: number;
}

export interface BillingDefaultsPatch extends Partial<BillingSettings> {}
