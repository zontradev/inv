import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FolderOpen,
  HardDrive,
  Shield,
  Trash2,
  Upload,
  X,
} from 'lucide';
import type { StudioStore } from '../../state/studioStore.ts';
import {
  applyBackupBundle,
  deleteProject,
  downloadJson,
  exportLocalBackup,
  getProject,
  getStorageMeta,
  listAssets,
  listApprovedFonts,
  listProjects,
} from '../../engine/storage/indexedDb.ts';
import { validateBackupPayload, type BackupValidationResult } from '../../engine/storage/backup.ts';
import {
  formatBytes,
  getStorageHealthReport,
  requestPersistentStorage,
} from '../../engine/storage/storageHealth.ts';
import { assetCache } from '../../engine/storage/assetCache.ts';
import { fontManager } from '../../engine/fonts/fontManager.ts';
import { sanitizeFilename } from '../../utils/formatters.ts';
import { btn, el, lucideIcon } from '../dom.ts';
import { openConfirmDialog } from './CustomDialog.ts';

function formatTime(ts: number | null | undefined): string {
  if (!ts) return 'Never';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return 'Unknown';
  }
}

export function openStorageModal(
  store: StudioStore,
  notify: (msg: string) => void,
  onWorkspaceRestored: () => void,
): void {
  if (document.querySelector('dialog.eis-storage-dialog[open]')) return;
  const dialog = el('dialog', 'eis-modal eis-storage-dialog');
  dialog.style.width = 'min(540px, 94vw)';
  const shell = el('div', 'eis-modal-shell');

  const header = el('div', 'eis-modal-header');
  const titleWrap = el('div');
  titleWrap.append(
    el('h2', '', 'Local Storage & Backup'),
    el('p', 'eis-muted', 'Offline-first IndexedDB database (v4) with binary Blob asset storage.'),
  );
  header.append(titleWrap, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }));

  const body = el('div', 'eis-modal-body');
  const statusWrap = el('div', 'eis-storage-status');
  const projectsWrap = el('div', 'eis-section-block mt-3');
  const backupWrap = el('div', 'eis-section-block mt-3');
  const ownershipBox = el('div', 'eis-alert info mt-3');
  ownershipBox.append(
    lucideIcon(Shield, 15),
    el(
      'div',
      '',
      'Your browser profile owns this local database. Clearing website data, using private/incognito browsing, or losing this device can permanently remove local invoices and uploads. Export periodic backups to stay protected.',
    ),
  );

  let pendingValidation: BackupValidationResult | null = null;
  const restorePreview = el('div', 'mt-2');

  const restoreInput = el('input');
  restoreInput.type = 'file';
  restoreInput.accept = '.json,application/json';
  restoreInput.hidden = true;
  restoreInput.addEventListener('change', () => {
    const file = restoreInput.files?.[0];
    restoreInput.value = '';
    if (!file) return;
    void file.text().then(text => {
      try {
        const raw = JSON.parse(text) as unknown;
        pendingValidation = validateBackupPayload(raw);
      } catch {
        pendingValidation = {
          ok: false,
          errors: ['Selected file is not valid JSON.'],
          summary: { scope: 'unknown', exportedAt: null, projectCount: 0, templateCount: 0, assetCount: 0, fontCount: 0, hasWorkspace: false },
        };
      }
      renderRestorePreview();
    });
  });

  const renderRestorePreview = () => {
    restorePreview.replaceChildren();
    if (!pendingValidation) return;
    if (!pendingValidation.ok || !pendingValidation.bundle) {
      const box = el('div', 'eis-alert warn');
      const col = el('div');
      col.append(el('strong', '', 'Backup validation failed'));
      pendingValidation.errors.forEach(err => col.append(el('div', '', err)));
      box.append(lucideIcon(AlertTriangle, 14), col);
      restorePreview.append(box);
      return;
    }
    const { summary, bundle } = pendingValidation;
    const card = el('div', 'eis-mini-card');
    card.append(
      el('strong', '', `Ready to restore (${summary.scope} backup)`),
      el('div', 'eis-muted eis-num', `${summary.projectCount} project(s) · ${summary.templateCount} template(s) · ${summary.assetCount} asset(s) · ${summary.fontCount} font(s)`),
      el('div', 'eis-muted', `Exported: ${formatTime(summary.exportedAt)}`),
    );
    const actRow = el('div', 'eis-inline-row mt-2');
    const doRestore = async (mode: 'merge' | 'replace') => {
      if (mode === 'replace') {
        const confirmed = await openConfirmDialog({
          title: 'Replace Local Data',
          message: 'Replace your current local workspace, projects, and saved items with this backup? This cannot be undone.',
          confirmLabel: 'Replace Data',
          danger: true,
        });
        if (!confirmed) return;
      }
      const res = await applyBackupBundle(bundle, mode);
      if (!res.ok) {
        notify(res.message || 'Restore failed.');
        return;
      }
      const [assets, fonts] = await Promise.all([listAssets(), listApprovedFonts()]);
      assetCache.hydrate(assets);
      fontManager.hydrateApprovedFonts(fonts);
      if (bundle.workspace) {
        store.state = bundle.workspace;
        store.ensurePages();
        store.calculation = store.workerClient.calculateSync(bundle.workspace.invoice);
        onWorkspaceRestored();
      }
      pendingValidation = null;
      restorePreview.replaceChildren();
      notify(`Restored ${res.restoredCounts.projects} project(s), ${res.restoredCounts.templates} template(s), ${res.restoredCounts.assets} asset(s)`);
      void refresh();
    };
    actRow.append(
      btn('Merge (Safe)', () => { void doRestore('merge'); }, { className: 'eis-btn-primary eis-btn-sm' }),
      btn('Replace Local Data', () => { void doRestore('replace'); }, { className: 'eis-btn-danger eis-btn-sm' }),
      btn('Cancel', () => { pendingValidation = null; restorePreview.replaceChildren(); }, { className: 'eis-btn-sm' }),
    );
    card.append(actRow);
    restorePreview.append(card);
  };

  backupWrap.append(
    el('div', 'eis-field-label', 'Backup & Restore'),
    restoreInput,
  );
  const bGrid = el('div', 'eis-grid-2');
  bGrid.append(
    btn('Export Full Backup', () => {
      void exportLocalBackup('full', store.state).then(bundle => {
        const name = `elite-invoice-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
        downloadJson(name, bundle);
        notify(`Exported ${name}`);
      });
    }, { icon: Download, className: 'eis-btn-primary eis-btn-sm' }),
    btn('Restore From Backup', () => restoreInput.click(), { icon: Upload, className: 'eis-btn eis-btn-sm' }),
    btn('Export Current Invoice', () => {
      void exportLocalBackup('project', store.state).then(bundle => {
        const name = `${sanitizeFilename(store.state.invoice.number || 'invoice')}-bundle.json`;
        downloadJson(name, bundle);
        notify(`Exported ${name}`);
      });
    }, { icon: Download, className: 'eis-btn-sm' }),
    btn('Export All Templates', () => {
      void exportLocalBackup('templates').then(bundle => {
        const name = `elite-invoice-templates-${new Date().toISOString().slice(0, 10)}.json`;
        downloadJson(name, bundle);
        notify(`Exported ${name}`);
      });
    }, { icon: Download, className: 'eis-btn-sm' }),
  );
  backupWrap.append(bGrid, restorePreview);

  const refresh = async () => {
    const [health, meta, projects] = await Promise.all([
      getStorageHealthReport(),
      getStorageMeta(),
      listProjects(),
    ]);

    statusWrap.replaceChildren();
    const healthCard = el('div', 'eis-mini-card');
    const topLine = el('div', 'eis-spread');
    const leftTitle = el('div', 'eis-inline-row');
    leftTitle.style.gap = '6px';
    leftTitle.append(
      lucideIcon(health.persisted ? CheckCircle2 : Database, 15),
      el('strong', '', health.persisted ? 'Persistent Storage Active' : 'Standard Browser Storage (Best-Effort)'),
    );
    topLine.append(leftTitle, el('span', 'eis-badge-soft', health.level.toUpperCase()));
    healthCard.append(topLine);

    if (health.supported && health.quotaBytes > 0) {
      const meter = el('div', 'eis-storage-meter mt-2');
      const fill = el('div', `eis-storage-meter-fill level-${health.level}`);
      fill.style.width = `${Math.max(2, Math.min(100, health.percentUsed)).toFixed(1)}%`;
      meter.append(fill);
      healthCard.append(
        meter,
        el('div', 'eis-muted eis-num mt-1', `Used ${formatBytes(health.usageBytes)} of ${formatBytes(health.quotaBytes)} (${health.percentUsed.toFixed(1)}%)`),
      );
    } else {
      healthCard.append(el('div', 'eis-muted mt-1', 'Storage quota estimate unavailable in this browser context.'));
    }

    if (health.level === 'warning' || health.level === 'critical') {
      const warn = el('div', 'eis-alert warn mt-2');
      warn.append(
        lucideIcon(AlertTriangle, 14),
        el('div', '', health.level === 'critical'
          ? 'Storage is almost full. Export a full backup and remove unused uploaded assets immediately.'
          : 'Storage usage is above 75%. Consider exporting a backup soon.'),
      );
      healthCard.append(warn);
    }

    const metaRow = el('div', 'eis-muted eis-num mt-2');
    metaRow.textContent = `Last saved: ${formatTime(meta.lastSavedAt ?? store.state.lastSavedAt)}  ·  Modified: ${formatTime(meta.documentUpdatedAt ?? store.state.lastModified)}`;
    healthCard.append(metaRow);

    if (!health.persisted) {
      healthCard.append(
        btn('Enable Persistent Storage', () => {
          void requestPersistentStorage().then(res => {
            if (!res.supported) notify('Persistent storage API not supported in this browser.');
            else if (res.granted) notify('Persistent storage enabled — browser will protect local data.');
            else notify('Browser kept standard storage mode (export backups regularly).');
            void refresh();
          });
        }, { icon: HardDrive, className: 'eis-btn-sm mt-2' }),
      );
    }
    statusWrap.append(healthCard);

    // Projects list
    projectsWrap.replaceChildren();
    projectsWrap.append(el('div', 'eis-field-label', `Local Projects (${projects.length})`));
    if (projects.length === 0) {
      projectsWrap.append(el('div', 'eis-muted', 'No saved projects yet. Changes autosave automatically.'));
    } else {
      const list = el('div', 'catalog-list');
      projects.slice(0, 12).forEach(proj => {
        const isCurrent = proj.id === (store.state.projectId ?? meta.activeProjectId);
        const row = el('div', 'catalog-row');
        const info = el('div');
        info.append(
          el('strong', '', `${proj.name}${isCurrent ? ' (Active)' : ''}`),
          el('div', 'eis-muted eis-num', `${proj.invoiceNumber || 'No #'} · ${proj.paperFormat} · ${proj.pageCount} pg · ${formatTime(proj.lastSavedAt)}`),
        );
        const acts = el('div', 'eis-inline-row');
        if (!isCurrent) {
          acts.append(btn('Open', () => {
            void getProject(proj.id).then(rec => {
              if (!rec) { notify('Project data missing or corrupted.'); return; }
              store.state = rec.workspace;
              store.ensurePages();
              store.calculation = store.workerClient.calculateSync(rec.workspace.invoice);
              onWorkspaceRestored();
              notify(`Opened "${proj.name}"`);
              dialog.close();
            });
          }, { icon: FolderOpen, className: 'eis-btn-xs' }));
        }
        if (projects.length > 1 && !isCurrent) {
          acts.append(btn('', () => {
            void openConfirmDialog({
              title: 'Delete Local Project',
              message: `Delete local project "${proj.name}"? This cannot be undone.`,
              confirmLabel: 'Delete',
              danger: true,
            }).then(ok => {
              if (!ok) return;
              void deleteProject(proj.id).then(() => {
                notify(`Deleted "${proj.name}"`);
                void refresh();
              });
            });
          }, { icon: Trash2, className: 'eis-icon-btn danger', title: 'Delete project', size: 12 }));
        }
        row.append(info, acts);
        list.append(row);
      });
      projectsWrap.append(list);
    }
  };

  body.append(statusWrap, projectsWrap, backupWrap, ownershipBox);
  const footer = el('div', 'eis-modal-footer');
  footer.append(btn('Close', () => dialog.close(), { className: 'eis-btn-primary' }));

  shell.append(header, body, footer);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  void refresh();
}
