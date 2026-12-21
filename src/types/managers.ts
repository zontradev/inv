import type { CurrencyCode, InvoiceData } from './invoice.ts';
import type { StudioWorkspace } from './template.ts';

export type InvoicePaymentStatus =
  | 'paid'
  | 'unpaid'
  | 'partially-paid'
  | 'overdue'
  | 'draft'
  | 'void'
  | 'cancelled';

export type InvoiceLifecycleStatus = 'active' | 'archived';

export type ExportFileFormat = 'pdf' | 'png' | 'jpeg' | 'svg';

export interface ManagedInvoiceRecord {
  id: string;
  invoiceNumber: string;
  title: string;
  customerName: string;
  issueDate: string;
  dueDate: string;
  totalAmount: number;
  currency: CurrencyCode;
  paymentStatus: InvoicePaymentStatus;
  lifecycleStatus: InvoiceLifecycleStatus;
  lastExportFormat?: ExportFileFormat;
  lastExportedAt?: number;
  createdAt: number;
  updatedAt: number;
  /** Snapshot of the full editable invoice source (independent of exported files). */
  invoiceSnapshot: InvoiceData;
  /** Full workspace snapshot for faithful Open/Edit reopening. */
  workspaceSnapshot?: StudioWorkspace;
  /** Search index helper (lowercase concatenated searchable text). */
  searchText: string;
}

export interface InvoiceExportRecord {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  filename: string;
  format: ExportFileFormat;
  dpi?: number;
  sizeBytes: number;
  exportedAt: number;
  /** Key inside `assetBlobs` when the exported Blob is retained locally. */
  blobKey?: string;
  /** Optional relinked local file metadata (from browser file picker). */
  relinkedFileName?: string;
  relinkedAt?: number;
  status: 'available' | 'missing' | 'relinked';
}

export type ItemType = 'product' | 'service' | 'digital' | 'custom-charge' | 'other';

export interface ItemCategoryRecord {
  id: string;
  name: string;
  color: string;
  isDefault: boolean;
  createdAt: number;
}

export interface CatalogItemRecord {
  id: string;
  sku: string;
  name: string;
  description: string;
  categoryId: string;
  itemType: ItemType;
  unit: string;
  unitPrice: number;
  currency: CurrencyCode;
  taxRate: number | null;
  discount: number;
  discountType: 'amount' | 'percent';
  imageAssetId: string | null;
  barcode: string;
  tags: string[];
  notes: string;
  status: 'active' | 'archived';
  createdAt: number;
  updatedAt: number;
}

export interface InvoiceItemHistoryRecord {
  id: string;
  invoiceId: string;
  sourceItemId: string | null;
  sku: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  discountType: 'amount' | 'percent';
  taxRate: number | null;
  recordedAt: number;
}

export interface ImportRowValidation {
  rowIndex: number;
  sku: string;
  name: string;
  unitPrice: number;
  currency: CurrencyCode;
  categoryName: string;
  itemType: ItemType;
  unit: string;
  description: string;
  taxRate: number | null;
  barcode: string;
  tags: string[];
  isDuplicateSku: boolean;
  errors: string[];
}

export interface ImportPreviewReport {
  totalRows: number;
  validRows: ImportRowValidation[];
  invalidRows: ImportRowValidation[];
  duplicateRows: ImportRowValidation[];
}

export type DuplicateStrategy = 'skip' | 'update' | 'create-copy';

export interface SavedPreferenceRecord {
  id: string;
  name: string;
  category: string;
  description: string;
  icon: string;
  tags: string[];
  defaultCurrency: CurrencyCode;
  defaultTaxRate: number | null;
  defaultDiscount: number;
  defaultDiscountType: 'amount' | 'percent';
  defaultUnit: string;
  createdAt: number;
  updatedAt: number;
}

export interface SavedPreferenceItemRecord {
  id: string;
  preferenceId: string;
  itemId: string;
  sortOrder: number;
  createdAt: number;
}

