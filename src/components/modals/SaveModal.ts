import { Save, X } from 'lucide';
import type { StudioStore } from '../../state/studioStore.ts';
import { btn, el } from '../dom.ts';

export function openSaveChangesModal(
  store: StudioStore,
  onConfirm: (downloadBackup: boolean) => void,
): void {
  if (document.querySelector('dialog.eis-save-dialog[open]')) return;
  const dialog = el('dialog', 'eis-modal eis-save-dialog');
  dialog.style.width = 'min(420px, 92vw)';
  const shell = el('div', 'eis-modal-shell');

  const header = el('div', 'eis-modal-header');
  const titleWrap = el('div');
  titleWrap.append(el('h2', '', 'Save changes'));
  header.append(titleWrap, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }));

  const body = el('div', 'eis-modal-body');
  const historyCount = store.undoCount;
  const desc = el(
    'p',
    'eis-muted',
    `Save the current invoice layout and billing data to this device. This commits a clean save checkpoint using your undo history (${historyCount} of ${store.maxHistorySteps} step${historyCount === 1 ? '' : 's'} recorded) so you can safely keep editing or step back with Undo.`,
  );
  desc.style.fontSize = '12.5px';
  desc.style.lineHeight = '1.5';
  desc.style.color = '#334155';

  let downloadBackup = false;
  const chk = el('input');
  chk.type = 'checkbox';
  chk.checked = false;
  chk.addEventListener('change', () => { downloadBackup = chk.checked; });
  const chkRow = el('label', 'eis-check-row mt-3');
  chkRow.append(chk, el('span', '', 'Also download a portable JSON backup file'));

  body.append(desc, chkRow);

  const footer = el('div', 'eis-modal-footer');
  const cancelBtn = btn('Cancel', () => dialog.close(), { className: 'eis-btn' });
  const saveBtn = btn('Save', () => {
    dialog.close();
    onConfirm(downloadBackup);
  }, { icon: Save, className: 'eis-btn-primary' });
  footer.append(cancelBtn, saveBtn);

  dialog.addEventListener('keydown', e => {
    if (e.key === 'Enter' && document.activeElement !== cancelBtn) {
      e.preventDefault();
      dialog.close();
      onConfirm(downloadBackup);
    }
  });

  shell.append(header, body, footer);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  saveBtn.focus();
}
