import { RotateCcw, Trash2, X } from 'lucide';
import type { StudioStore } from '../../state/studioStore.ts';
import { btn, el, fieldWrap, numInput, selectInput } from '../dom.ts';

export function openBackgroundModal(
  store: StudioStore,
  notify: (msg: string) => void,
  onDone?: () => void,
): void {
  const dialog = el('dialog', 'eis-modal');
  dialog.style.width = 'min(420px, 92vw)';
  const shell = el('div', 'eis-modal-shell');

  const header = el('div', 'eis-modal-header');
  const titleWrap = el('div');
  titleWrap.append(
    el('h2', '', 'Background Settings'),
    el('p', 'eis-muted', 'Adjust background fit, size, position, and transparency live.'),
  );
  header.append(titleWrap, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }));

  const body = el('div', 'eis-modal-body');
  const doc = store.state.document;

  const fitSel = selectInput<'cover' | 'contain' | 'tile'>(
    doc.backgroundImageFit,
    [
      { value: 'cover', label: 'Cover (Fill Page)' },
      { value: 'contain', label: 'Contain (Fit Whole Image)' },
      { value: 'tile', label: 'Tile (Repeat Pattern)' },
    ],
    v => store.mutate(w => { w.document.backgroundImageFit = v; }, { scope: 'visual' }),
  );

  const opPct = Math.round((doc.backgroundImageOpacity ?? 0.15) * 100);
  const opRange = el('input', 'eis-range');
  opRange.type = 'range'; opRange.min = '2'; opRange.max = '100'; opRange.value = String(opPct);
  const opVal = el('span', 'eis-num', `${opPct}%`);
  opRange.addEventListener('input', () => {
    opVal.textContent = `${opRange.value}%`;
    store.mutate(w => { w.document.backgroundImageOpacity = Number(opRange.value) / 100; }, { scope: 'visual', coalesceKey: 'bg.op' });
  });
  const opWrap = el('div', 'eis-field');
  const opTop = el('div', 'eis-spread');
  opTop.append(el('span', 'eis-field-label', 'Transparency / Opacity'), opVal);
  opWrap.append(opTop, opRange);

  const scPct = Math.round((doc.backgroundImageScale ?? 1) * 100);
  const scRange = el('input', 'eis-range');
  scRange.type = 'range'; scRange.min = '20'; scRange.max = '250'; scRange.value = String(scPct);
  const scVal = el('span', 'eis-num', `${scPct}%`);
  scRange.addEventListener('input', () => {
    scVal.textContent = `${scRange.value}%`;
    store.mutate(w => { w.document.backgroundImageScale = Number(scRange.value) / 100; }, { scope: 'visual', coalesceKey: 'bg.sc' });
  });
  const scWrap = el('div', 'eis-field');
  const scTop = el('div', 'eis-spread');
  scTop.append(el('span', 'eis-field-label', 'Size / Scale'), scVal);
  scWrap.append(scTop, scRange);

  const oxInp = numInput(doc.backgroundImageOffsetX ?? 0, v => {
    store.mutate(w => { w.document.backgroundImageOffsetX = Math.max(-300, Math.min(300, v)); }, { scope: 'visual', coalesceKey: 'bg.ox' });
  }, { min: -300, max: 300, step: 2 });
  const oyInp = numInput(doc.backgroundImageOffsetY ?? 0, v => {
    store.mutate(w => { w.document.backgroundImageOffsetY = Math.max(-300, Math.min(300, v)); }, { scope: 'visual', coalesceKey: 'bg.oy' });
  }, { min: -300, max: 300, step: 2 });
  const posGrid = el('div', 'eis-grid-2');
  posGrid.append(fieldWrap('Position X (mm)', oxInp), fieldWrap('Position Y (mm)', oyInp));

  const resetBtn = btn('Reset Position & Scale', () => {
    scRange.value = '100'; scVal.textContent = '100%';
    oxInp.value = '0'; oyInp.value = '0';
    opRange.value = '18'; opVal.textContent = '18%';
    store.mutate(w => {
      w.document.backgroundImageScale = 1;
      w.document.backgroundImageOffsetX = 0;
      w.document.backgroundImageOffsetY = 0;
      w.document.backgroundImageOpacity = 0.18;
      w.document.backgroundImageFit = 'cover';
    }, { scope: 'visual' });
  }, { icon: RotateCcw, className: 'eis-btn-sm' });

  body.append(fieldWrap('Fit Mode', fitSel), opWrap, scWrap, posGrid, resetBtn);

  const footer = el('div', 'eis-modal-footer');
  footer.append(
    btn('Remove Background', () => {
      store.mutate(w => {
        w.document.backgroundImageAssetId = null;
        w.document.backgroundImageOffsetX = 0;
        w.document.backgroundImageOffsetY = 0;
        w.document.backgroundImageScale = 1;
      }, { scope: 'document' });
      dialog.close();
      onDone?.();
      notify('Background removed');
    }, { icon: Trash2, className: 'eis-btn-danger' }),
    btn('Done', () => {
      dialog.close();
      onDone?.();
    }, { className: 'eis-btn-primary' }),
  );

  shell.append(header, body, footer);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    onDone?.();
  });
  dialog.showModal();
}
