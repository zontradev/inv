import { BookmarkPlus, Trash2, X } from 'lucide';
import type { StudioStore } from '../../state/studioStore.ts';
import type { DocumentSizePreset, MeasurementUnit, Orientation, PaperFormatId } from '../../types/document.ts';
import {
  PAPER_FORMATS,
  defaultMarginsForSize,
  getDimensionsForFormat,
  mmToUnit,
  unitToMm,
} from '../../engine/document/paperSizes.ts';
import { reflowLayoutToDocument } from '../../engine/document/layoutReflow.ts';
import { deleteSizePreset, listSizePresets, saveSizePreset } from '../../engine/storage/indexedDb.ts';
import { createId } from '../../utils/id.ts';
import { btn, el, fieldWrap, numInput, selectInput, textInput } from '../dom.ts';
import { openConfirmDialog } from './CustomDialog.ts';

export function openDocumentSizeModal(store: StudioStore, notify: (msg: string) => void): void {
  const dialog = el('dialog', 'eis-modal eis-modal-lg');
  const shell = el('div', 'eis-modal-shell');
  const cur = store.state.document;

  let format: PaperFormatId = cur.format;
  let orientation: Orientation = cur.orientation;
  let unit: MeasurementUnit = cur.unit;
  let widthMm = cur.widthMm;
  let heightMm = cur.heightMm;
  let margins = { ...cur.margins };
  let autoReflow = true;
  let presetName = '';
  let savedPresets: DocumentSizePreset[] = [];

  const header = el('div', 'eis-modal-header');
  const titleWrap = el('div');
  titleWrap.append(
    el('h2', '', 'Document Size & Layout Engine'),
    el('p', 'eis-muted', 'Choose ISO A/B, North America, Specialty, or custom dimensions. Layout dynamically adapts.'),
  );
  header.append(titleWrap, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn' }));

  const body = el('div', 'eis-modal-body');

  const render = () => {
    body.replaceChildren();

    const groups: ('ISO A' | 'ISO B' | 'North America' | 'Specialty')[] = ['ISO A', 'ISO B', 'North America', 'Specialty'];
    const formatsWrap = el('div', 'size-groups');
    groups.forEach(group => {
      const box = el('div', 'size-group');
      box.append(el('div', 'eis-field-label', group));
      const chips = el('div', 'size-chip-grid');
      PAPER_FORMATS.filter(f => f.group === group).forEach(spec => {
        const chip = el('button', 'size-chip' + (format === spec.id ? ' active' : ''));
        chip.type = 'button';
        chip.append(
          el('strong', '', spec.label),
          el('span', 'eis-num', `${spec.widthMm}×${spec.heightMm}`),
        );
        chip.title = spec.description;
        chip.addEventListener('click', () => {
          format = spec.id;
          const dims = getDimensionsForFormat(format, orientation);
          widthMm = dims.widthMm;
          heightMm = dims.heightMm;
          margins = defaultMarginsForSize(widthMm, heightMm);
          render();
        });
        chips.append(chip);
      });
      box.append(chips);
      formatsWrap.append(box);
    });
    body.append(formatsWrap);

    const grid = el('div', 'eis-grid-3');
    grid.append(
      fieldWrap('Orientation', selectInput<Orientation>(orientation, [
        { value: 'portrait', label: 'Portrait' },
        { value: 'landscape', label: 'Landscape' },
      ], v => {
        orientation = v;
        const nextW = v === 'landscape' ? Math.max(widthMm, heightMm) : Math.min(widthMm, heightMm);
        const nextH = v === 'landscape' ? Math.min(widthMm, heightMm) : Math.max(widthMm, heightMm);
        widthMm = nextW; heightMm = nextH;
        render();
      })),
      fieldWrap('Units', selectInput<MeasurementUnit>(unit, [
        { value: 'mm', label: 'Millimeters (mm)' },
        { value: 'cm', label: 'Centimeters (cm)' },
        { value: 'in', label: 'Inches (in)' },
        { value: 'px', label: 'CSS Pixels (96 DPI)' },
      ], v => { unit = v; render(); })),
      fieldWrap(`Width (${unit})`, numInput(Number(mmToUnit(widthMm, unit).toFixed(2)), v => {
        format = 'Custom';
        widthMm = Math.max(40, Math.min(2000, unitToMm(v, unit)));
      }, { min: 1, max: 20000, step: 0.5 })),
      fieldWrap(`Height (${unit})`, numInput(Number(mmToUnit(heightMm, unit).toFixed(2)), v => {
        format = 'Custom';
        heightMm = Math.max(40, Math.min(2500, unitToMm(v, unit)));
      }, { min: 1, max: 20000, step: 0.5 })),
      fieldWrap(`Margin Top (${unit})`, numInput(Number(mmToUnit(margins.top, unit).toFixed(2)), v => { margins.top = Math.max(0, unitToMm(v, unit)); }, { min: 0, max: 100, step: 0.5 })),
      fieldWrap(`Margin Right (${unit})`, numInput(Number(mmToUnit(margins.right, unit).toFixed(2)), v => { margins.right = Math.max(0, unitToMm(v, unit)); }, { min: 0, max: 100, step: 0.5 })),
      fieldWrap(`Margin Bottom (${unit})`, numInput(Number(mmToUnit(margins.bottom, unit).toFixed(2)), v => { margins.bottom = Math.max(0, unitToMm(v, unit)); }, { min: 0, max: 100, step: 0.5 })),
      fieldWrap(`Margin Left (${unit})`, numInput(Number(mmToUnit(margins.left, unit).toFixed(2)), v => { margins.left = Math.max(0, unitToMm(v, unit)); }, { min: 0, max: 100, step: 0.5 })),
    );
    body.append(grid);

    const reflowChk = el('input');
    reflowChk.type = 'checkbox';
    reflowChk.checked = autoReflow;
    reflowChk.addEventListener('change', () => { autoReflow = reflowChk.checked; });
    const reflowLbl = el('label', 'eis-check-row');
    reflowLbl.append(reflowChk, el('span', '', 'Dynamically reflow layout, spacing, typography & table columns to fit new dimensions'));
    body.append(reflowLbl);

    // Save custom preset
    const saveRow = el('div', 'eis-inline-row mt-3');
    const nameInp = textInput(presetName, v => { presetName = v; }, 'Save current size as preset name…');
    saveRow.append(nameInp, btn('Save Preset', async () => {
      if (!presetName.trim()) { notify('Enter a preset name'); return; }
      const preset: DocumentSizePreset = {
        id: createId('sz'), name: presetName.trim(), widthMm, heightMm, orientation, unit, margins: { ...margins },
      };
      await saveSizePreset(preset);
      savedPresets = await listSizePresets();
      presetName = '';
      render();
      notify('Custom size preset saved');
    }, { icon: BookmarkPlus, className: 'eis-btn' }));
    body.append(saveRow);

    if (savedPresets.length > 0) {
      const list = el('div', 'preset-list');
      list.append(el('div', 'eis-field-label', 'Saved Custom Presets'));
      savedPresets.forEach(p => {
        const row = el('div', 'preset-row');
        row.append(
          el('span', '', `${p.name} (${p.widthMm.toFixed(0)} × ${p.heightMm.toFixed(0)} mm)`),
          btn('Apply', () => {
            format = 'Custom'; widthMm = p.widthMm; heightMm = p.heightMm; orientation = p.orientation; unit = p.unit; margins = { ...p.margins };
            render();
          }, { className: 'eis-btn-sm' }),
          btn('', async () => {
            await deleteSizePreset(p.id);
            savedPresets = await listSizePresets();
            render();
          }, { icon: Trash2, className: 'eis-icon-btn' }),
        );
        list.append(row);
      });
      body.append(list);
    }
  };

  const footer = el('div', 'eis-modal-footer');
  footer.append(
    btn('Cancel', () => dialog.close(), { className: 'eis-btn' }),
    btn('Use Blank Page', async () => {
      const ok = await openConfirmDialog({
        title: 'Start Blank Page',
        message: `Clear all elements on the current page and start a blank ${format} (${widthMm.toFixed(0)} × ${heightMm.toFixed(0)} mm) sheet? You can re-add essential blocks from the Right Document Inspector.`,
        confirmLabel: 'Create Blank Page',
        cancelLabel: 'Cancel',
      });
      if (!ok) return;
      const oldDoc = store.state.document;
      const nextDoc = {
        ...structuredClone(oldDoc),
        format,
        widthMm: Number(widthMm.toFixed(2)),
        heightMm: Number(heightMm.toFixed(2)),
        orientation,
        unit,
        margins: { ...margins },
      };
      store.replaceDocument(nextDoc, [], store.state.table);
      notify(`Created blank ${format} page — add blocks from Right Inspector`);
      dialog.close();
    }, { className: 'eis-btn' }),
    btn('Apply Size & Reflow', () => {
      const oldDoc = store.state.document;
      const nextDoc = {
        ...structuredClone(oldDoc),
        format, widthMm: Number(widthMm.toFixed(2)), heightMm: Number(heightMm.toFixed(2)),
        orientation, unit, margins: { ...margins },
      };
      if (autoReflow && (Math.abs(oldDoc.widthMm - nextDoc.widthMm) > 0.5 || Math.abs(oldDoc.heightMm - nextDoc.heightMm) > 0.5)) {
        const reflowed = reflowLayoutToDocument(store.state.elements, oldDoc, nextDoc, store.state.table, false);
        store.replaceDocument(reflowed.document, reflowed.elements, reflowed.table);
        notify(`Reflowed layout to ${format} (${widthMm.toFixed(0)} × ${heightMm.toFixed(0)} mm)`);
      } else {
        store.replaceDocument(nextDoc, store.state.elements, store.state.table);
        notify(`Document updated to ${format} (${widthMm.toFixed(0)} × ${heightMm.toFixed(0)} mm)`);
      }
      dialog.close();
    }, { className: 'eis-btn-primary' }),
  );

  void listSizePresets().then(list => { savedPresets = list; render(); });
  render();
  shell.append(header, body, footer);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}
