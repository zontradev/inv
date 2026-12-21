import type { AssetRecord } from '../../types/canvas.ts';
import type { DocumentSizePreset } from '../../types/document.ts';
import type { StoredFontRecord } from '../../types/font.ts';
import type { BrandProfile, SavedTablePreset, StudioWorkspace, TemplateDocument } from '../../types/template.ts';
import type { SavedViewportState, SaveResult, StorageHealthReport } from './storageHealth.ts';

export interface ProjectRecord {
  id: string;
  name: string;
  invoiceNumber: string;
  templateName: string;
  paperFormat: string;
  pageCount: number;
  lastSavedAt: number;
  documentUpdatedAt: number;
  workspace: StudioWorkspace;
}

export interface ProjectSummary {
  id: string;
  name: string;
  invoiceNumber: string;
  templateName: string;
  paperFormat: string;
  pageCount: number;
  lastSavedAt: number;
  documentUpdatedAt: number;
}

export interface SerializedFontRecord {
  id: string;
  family: string;
  styleName: string;
  format: 'TTF' | 'OTF' | 'WOFF' | 'WOFF2';
  sizeBytes: number;
  base64: string;
  validation: StoredFontRecord['validation'];
  uploadedAt: number;
  approved: boolean;
}

export interface BackupBundle {
  backupType: 'elite-invoice-studio-backup';
  backupSchemaVersion: 1;
  scope: 'full' | 'project' | 'templates';
  exportedAt: number;
  activeProjectId?: string | null;
  workspace?: StudioWorkspace | null;
  projects?: ProjectRecord[];
  templates?: TemplateDocument[];
  assets?: AssetRecord[];
  fonts?: SerializedFontRecord[];
  sizePresets?: DocumentSizePreset[];
  brandProfiles?: BrandProfile[];
  tablePresets?: SavedTablePreset[];
  badgePresets?: {
    id: string;
    label: string;
    text: string;
    fill: string;
    textColor: string;
    borderColor: string;
    radiusMm: number;
    createdAt: number;
  }[];
}

export interface StorageMeta {
  activeProjectId: string | null;
  lastSavedAt: number | null;
  documentUpdatedAt: number | null;
  viewport: SavedViewportState | null;
}

/**
 * Cloud-ready storage repository interface.
 * Implement with LocalIndexedDbRepository for offline-first local storage,
 * or swap/compose with a future SupabaseRepository without touching UI components.
 */
export interface StorageRepository {
  readonly kind: 'local-indexeddb' | 'remote-cloud';
  getHealth(): Promise<StorageHealthReport>;
  getMeta(): Promise<StorageMeta>;
  saveViewport(viewport: SavedViewportState): Promise<boolean>;

  saveActiveWorkspace(ws: StudioWorkspace, projectId?: string | null): Promise<SaveResult>;
  loadActiveWorkspace(): Promise<StudioWorkspace | null>;

  listProjects(): Promise<ProjectSummary[]>;
  getProject(id: string): Promise<ProjectRecord | null>;
  saveProject(record: ProjectRecord): Promise<SaveResult>;
  deleteProject(id: string): Promise<boolean>;

  listTemplates(): Promise<TemplateDocument[]>;
  saveTemplate(tpl: TemplateDocument): Promise<SaveResult>;
  deleteTemplate(id: string): Promise<boolean>;

  listAssets(): Promise<AssetRecord[]>;
  saveAsset(record: AssetRecord): Promise<SaveResult>;
  deleteAsset(id: string): Promise<boolean>;

  listFonts(): Promise<StoredFontRecord[]>;
  saveFont(record: StoredFontRecord): Promise<SaveResult>;
  deleteFont(id: string): Promise<boolean>;

  exportBackup(scope: 'full' | 'project' | 'templates', currentWorkspace?: StudioWorkspace): Promise<BackupBundle>;
}
