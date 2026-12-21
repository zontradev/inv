import {
  Copy,
  FolderKanban,
  FolderOpen,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Square,
  Trash2,
} from 'lucide';
import { createInitialWorkspace, type StudioStore } from '../state/studioStore.ts';
import type { ProjectRecord, ProjectSummary } from '../engine/storage/repository.ts';
import {
  deleteProject,
  getProject,
  listProjects,
  saveProjectRecord,
  saveWorkspaceWithStatus,
} from '../engine/storage/indexedDb.ts';
import { createId } from '../utils/id.ts';
import { paginateDocument } from '../engine/canvas/paginateDocument.ts';
import { renderPageToCanvas } from '../engine/canvas/renderer.ts';
import { btn, el, lucideIcon } from './dom.ts';
import { openConfirmDialog, openPromptDialog } from './modals/CustomDialog.ts';

function formatShortDate(ts: number): string {
  if (!ts) return 'Just now';
  try {
    return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export class ProjectsView {
  private projects: ProjectSummary[] = [];
  private thumbCache = new Map<string, string>();
  private hostEl: HTMLElement | null = null;
  private search = '';
  private viewMode: 'list' | 'grid' | 'view' = (() => {
    try {
      const v = localStorage.getItem('eis_projects_view_mode');
      return v === 'grid' || v === 'view' ? v : 'list';
    } catch {
      return 'list';
    }
  })();

  private setViewMode(mode: 'list' | 'grid' | 'view'): void {
    this.viewMode = mode;
    try { localStorage.setItem('eis_projects_view_mode', mode); } catch { /* ignore */ }
    if (this.hostEl) this.renderBody(this.hostEl);
  }

  constructor(
    private store: StudioStore,
    private notify: (msg: string) => void,
    private onProjectSwitched: () => void,
  ) {}

  async refresh(): Promise<void> {
    this.projects = await listProjects();
    if (this.hostEl) this.renderBody(this.hostEl);
  }

  render(container: HTMLElement): void {
    const body = el('div', 'eis-drawer-body');
    this.hostEl = body;
    container.append(body);
    this.renderBody(body);
    void this.refresh();
  }

  private async ensureCurrentSaved(): Promise<string> {
    this.store.syncActivePageToList();
    const curId = this.store.state.projectId || 'default-project';
    await saveWorkspaceWithStatus(this.store.state, curId);
    return curId;
  }

  private async createNewProject(): Promise<void> {
    const title = await openPromptDialog({
      title: 'New Project',
      label: 'Project Title',
      placeholder: 'e.g. Q1 Corporate Billing, Retail Branch A',
      confirmLabel: 'Create Project',
      requiredMessage: 'Please enter a project title.',
    });
    if (!title) return;

    await this.ensureCurrentSaved();

    const newId = createId('proj');
    const fresh = createInitialWorkspace(this.store.state.activeTemplateId || 'tpl-corporate-slate');
    fresh.projectId = newId;
    fresh.activeTemplateName = title;
    // Keep shared business identity so the user doesn't retype company details per project
    fresh.invoice.business = structuredClone(this.store.state.invoice.business);
    fresh.lastModified = Date.now();
    fresh.lastSavedAt = Date.now();
    fresh.documentUpdatedAt = Date.now();

    const record: ProjectRecord = {
      id: newId,
      name: title,
      invoiceNumber: fresh.invoice.number,
      templateName: title,
      paperFormat: fresh.document.format,
      pageCount: fresh.pages?.length ?? 1,
      lastSavedAt: Date.now(),
      documentUpdatedAt: Date.now(),
      workspace: fresh,
    };

    const res = await saveProjectRecord(record);
    if (!res.ok) {
      this.notify(res.message || 'Could not create project.');
      return;
    }

    this.store.state = fresh;
    this.store.ensurePages();
    this.store.calculation = this.store.workerClient.calculateSync(fresh.invoice);
    await saveWorkspaceWithStatus(fresh, newId);
    this.onProjectSwitched();
    this.notify(`Created project "${title}"`);
    await this.refresh();
  }

  private async switchToProject(proj: ProjectSummary): Promise<void> {
    const curId = this.store.state.projectId || 'default-project';
    if (proj.id === curId) return;

    await this.ensureCurrentSaved();
    const rec = await getProject(proj.id);
    if (!rec) {
      this.notify('Project data could not be loaded.');
      return;
    }

    this.store.state = rec.workspace;
    this.store.state.projectId = rec.id;
    this.store.ensurePages();
    this.store.calculation = this.store.workerClient.calculateSync(rec.workspace.invoice);
    await saveWorkspaceWithStatus(this.store.state, rec.id);
    this.onProjectSwitched();
    this.notify(`Opened project "${proj.name}"`);
    await this.refresh();
  }

  private async renameProject(proj: ProjectSummary): Promise<void> {
    const nextName = await openPromptDialog({
      title: 'Rename Project',
      label: 'Project Title',
      defaultValue: proj.name,
      confirmLabel: 'Save Name',
      requiredMessage: 'Project title cannot be empty.',
    });
    if (!nextName || nextName === proj.name) return;

    const rec = await getProject(proj.id);
    if (!rec) return;
    rec.name = nextName;
    rec.templateName = nextName;
    rec.workspace.activeTemplateName = nextName;
    rec.documentUpdatedAt = Date.now();
    await saveProjectRecord(rec);

    if ((this.store.state.projectId || 'default-project') === proj.id) {
      this.store.state.activeTemplateName = nextName;
      await saveWorkspaceWithStatus(this.store.state, proj.id);
      this.onProjectSwitched();
    }
    this.notify(`Renamed to "${nextName}"`);
    await this.refresh();
  }

  private async duplicateProject(proj: ProjectSummary): Promise<void> {
    const rec = await getProject(proj.id);
    if (!rec) return;
    const newId = createId('proj');
    const copyName = `${proj.name} Copy`;
    const copyWs = structuredClone(rec.workspace);
    copyWs.projectId = newId;
    copyWs.activeTemplateName = copyName;
    copyWs.lastModified = Date.now();
    const copyRec: ProjectRecord = {
      ...rec,
      id: newId,
      name: copyName,
      templateName: copyName,
      lastSavedAt: Date.now(),
      documentUpdatedAt: Date.now(),
      workspace: copyWs,
    };
    await saveProjectRecord(copyRec);
    this.notify(`Duplicated "${proj.name}"`);
    await this.refresh();
  }

  private async removeProject(proj: ProjectSummary): Promise<void> {
    if (this.projects.length <= 1) {
      this.notify('Keep at least one project active.');
      return;
    }
    const ok = await openConfirmDialog({
      title: 'Delete Project',
      message: `Delete project "${proj.name}" and its canvas layout? Shared items, invoices, uploads, and saved templates stay safe.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;

    const isCurrent = proj.id === (this.store.state.projectId || 'default-project');
    await deleteProject(proj.id);
    this.notify(`Deleted project "${proj.name}"`);

    const remaining = await listProjects();
    if (isCurrent && remaining.length > 0) {
      const next = await getProject(remaining[0]!.id);
      if (next) {
        this.store.state = next.workspace;
        this.store.state.projectId = next.id;
        this.store.ensurePages();
        this.store.calculation = this.store.workerClient.calculateSync(next.workspace.invoice);
        await saveWorkspaceWithStatus(this.store.state, next.id);
        this.onProjectSwitched();
      }
    }
    await this.refresh();
  }

  private async getProjectThumbUrl(proj: ProjectSummary): Promise<string | null> {
    const cacheKey = `${proj.id}:${proj.documentUpdatedAt}`;
    const hit = this.thumbCache.get(cacheKey);
    if (hit) return hit;

    const isActive = proj.id === (this.store.state.projectId || 'default-project');
    const ws = isActive ? this.store.state : (await getProject(proj.id))?.workspace;
    if (!ws) return null;

    const page0 = ws.pages?.[0];
    const doc = isActive ? ws.document : (page0?.document ?? ws.document);
    const elements = isActive ? ws.elements : (page0?.elements ?? ws.elements);
    const invoice = isActive ? ws.invoice : (page0?.invoice ?? ws.invoice);
    const table = isActive ? ws.table : (page0?.table ?? ws.table);
    const brand = isActive ? ws.brand : (page0?.brand ?? ws.brand);
    const calc = this.store.workerClient.calculateSync(invoice);

    const wPx = 220;
    const hPx = Math.max(120, Math.min(310, Math.round(wPx * (doc.heightMm / Math.max(1, doc.widthMm)))));
    const canvas = document.createElement('canvas');
    canvas.width = wPx;
    canvas.height = hPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const plan = paginateDocument(doc, elements, invoice, table)[0]!;
    renderPageToCanvas(ctx, doc, elements, invoice, table, calc, brand, {
      pxPerMm: wPx / Math.max(1, doc.widthMm),
      pagePlan: plan,
      showGuides: false,
      showSelection: false,
    });
    const url = canvas.toDataURL('image/jpeg', 0.72);
    this.thumbCache.set(cacheKey, url);
    return url;
  }

  private renderBody(body: HTMLElement): void {
    body.replaceChildren();
    const curId = this.store.state.projectId || 'default-project';

    const newBtn = btn('New Project', () => { void this.createNewProject(); }, {
      icon: Plus,
      className: 'eis-btn-primary eis-btn-sm',
    });
    newBtn.style.width = '100%';
    body.append(newBtn);

    const srch = el('input', 'eis-input mt-2');
    srch.type = 'search';
    srch.placeholder = 'Filter projects...';
    srch.value = this.search;
    srch.addEventListener('input', () => {
      this.search = srch.value;
      renderList();
    });
    body.append(srch);

    const bar = el('div', 'eis-spread mt-2 mb-1');
    const info = el('span', 'eis-muted', `${this.projects.length} project${this.projects.length === 1 ? '' : 's'}`);
    const vToggle = el('div', 'eis-inline-row');
    vToggle.style.gap = '2px';
    vToggle.append(
      btn('', () => this.setViewMode('list'), { icon: List, className: 'eis-icon-btn' + (this.viewMode === 'list' ? ' active' : ''), title: 'List view', size: 13 }),
      btn('', () => this.setViewMode('grid'), { icon: LayoutGrid, className: 'eis-icon-btn' + (this.viewMode === 'grid' ? ' active' : ''), title: 'Grid 2×2 view', size: 13 }),
      btn('', () => this.setViewMode('view'), { icon: Square, className: 'eis-icon-btn' + (this.viewMode === 'view' ? ' active' : ''), title: 'Large preview view', size: 13 }),
    );
    bar.append(info, vToggle);
    body.append(bar);

    const listHost = el('div', this.viewMode === 'grid' ? 'eis-proj-grid mt-1' : 'eis-mgr-list mt-1');
    body.append(listHost);

    const renderList = () => {
      listHost.replaceChildren();
      const q = this.search.trim().toLowerCase();
      const filtered = this.projects.filter(p => !q || `${p.name} ${p.invoiceNumber} ${p.paperFormat}`.toLowerCase().includes(q));

      if (filtered.length === 0) {
        listHost.append(el('p', 'eis-muted mt-2', this.projects.length === 0
          ? 'Your active workspace will appear here after the first autosave.'
          : 'No projects match your filter.'));
        return;
      }

      filtered.forEach(proj => {
        const isActive = proj.id === curId;
        const isCardThumb = this.viewMode === 'grid' || this.viewMode === 'view';
        const card = el('div', `eis-mgr-card eis-proj-card mode-${this.viewMode}` + (isActive ? ' active' : ''));
        const thumbImg = el('img', isCardThumb ? 'eis-proj-top-thumb' : 'eis-proj-bg-thumb');
        thumbImg.alt = '';
        thumbImg.setAttribute('aria-hidden', 'true');
        void this.getProjectThumbUrl(proj).then(url => {
          if (url) {
            thumbImg.src = url;
            thumbImg.classList.add('loaded');
          }
        });
        const content = el('div', 'eis-proj-card-content');
        const top = el('div', 'eis-spread');
        const titleRow = el('div', 'eis-inline-row');
        titleRow.style.gap = '5px';
        titleRow.style.minWidth = '0';
        titleRow.style.flex = '1';
        titleRow.style.flexWrap = 'nowrap';
        titleRow.append(lucideIcon(FolderKanban, 13), el('strong', 'eis-truncate', proj.name));
        top.append(titleRow);
        if (isActive) {
          top.append(el('span', 'eis-badge-soft', 'Active'));
        }

        const meta = el('div', 'eis-muted eis-num', this.viewMode === 'grid' ? `${proj.paperFormat} · ${proj.pageCount} pg` : `${proj.paperFormat} · ${proj.pageCount} pg · ${formatShortDate(proj.lastSavedAt)}`);
        const acts = el('div', 'eis-inline-row mt-1');
        acts.style.gap = '3px';

        if (!isActive) {
          acts.append(
            btn('Enter', () => { void this.switchToProject(proj); }, {
              icon: FolderOpen,
              className: 'eis-btn-xs',
              size: 11,
            }),
          );
        }
        acts.append(
          btn('', () => { void this.renameProject(proj); }, { icon: Pencil, className: 'eis-icon-btn', title: 'Rename project', size: 12 }),
          btn('', () => { void this.duplicateProject(proj); }, { icon: Copy, className: 'eis-icon-btn', title: 'Duplicate project', size: 12 }),
        );
        if (this.projects.length > 1) {
          acts.append(
            btn('', () => { void this.removeProject(proj); }, { icon: Trash2, className: 'eis-icon-btn danger', title: 'Delete project', size: 12 }),
          );
        }

        content.append(top, meta, acts);
        card.append(thumbImg, content);
        listHost.append(card);
      });
    };
    renderList();
  }
}
