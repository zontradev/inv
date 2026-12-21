import { FilePlus2, Layers, X } from 'lucide';
import type { TemplateDocument } from '../../types/template.ts';
import { btn, el } from '../dom.ts';

export type ApplyTemplateAction = 'current' | 'new-page';

export function openApplyTemplateModal(
  tpl: TemplateDocument,
  onSelect: (action: ApplyTemplateAction) => void,
): void {
  if (document.querySelector('dialog.eis-apply-tpl-dialog[open]')) return;
  const dialog = el('dialog', 'eis-modal eis-apply-tpl-dialog');
  dialog.style.width = 'min(430px, 92vw)';
  const shell = el('div', 'eis-modal-shell');

  const header = el('div', 'eis-modal-header');
  const titleWrap = el('div');
  titleWrap.append(el('h2', '', 'Apply Template'));
  header.append(titleWrap, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }));

  const body = el('div', 'eis-modal-body');
  const msg = el(
    'p',
    '',
    `Choose how you want to use "${tpl.metadata.name}" (${tpl.metadata.paperFormat}, ${tpl.metadata.orientation}).`,
  );
  msg.style.fontSize = '12.5px';
  msg.style.lineHeight = '1.5';
  msg.style.color = '#334155';

  const hint = el(
    'p',
    'eis-muted mt-2',
    'Applying to the current page keeps your invoice data and updates this page layout. Adding a new page keeps your current page untouched.',
  );
  hint.style.fontSize = '11.5px';
  hint.style.lineHeight = '1.45';
  body.append(msg, hint);

  const footer = el('div', 'eis-modal-footer');
  const cancelBtn = btn('Cancel', () => dialog.close(), { className: 'eis-btn' });
  const currentBtn = btn('Apply for Current page', () => {
    dialog.close();
    onSelect('current');
  }, { icon: Layers, className: 'eis-btn' });
  const addPageBtn = btn('Add new page', () => {
    dialog.close();
    onSelect('new-page');
  }, { icon: FilePlus2, className: 'eis-btn-primary' });

  footer.append(cancelBtn, currentBtn, addPageBtn);
  shell.append(header, body, footer);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  addPageBtn.focus();
}
