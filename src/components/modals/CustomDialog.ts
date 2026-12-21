import { X } from 'lucide';
import { btn, el, fieldWrap, textInput } from '../dom.ts';

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export function openConfirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  return new Promise(resolve => {
    const dialog = el('dialog', 'eis-modal eis-confirm-dialog');
    dialog.style.width = 'min(410px, 92vw)';
    const shell = el('div', 'eis-modal-shell');
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      dialog.close();
      resolve(value);
    };

    const header = el('div', 'eis-modal-header');
    header.append(
      el('h2', '', options.title),
      btn('', () => finish(false), { icon: X, className: 'eis-icon-btn', title: 'Close' }),
    );

    const body = el('div', 'eis-modal-body');
    const msg = el('p', '', options.message);
    msg.style.fontSize = '12.5px';
    msg.style.lineHeight = '1.5';
    msg.style.color = '#334155';
    msg.style.margin = '0';
    body.append(msg);

    const footer = el('div', 'eis-modal-footer');
    const cancelBtn = btn(options.cancelLabel || 'Cancel', () => finish(false), { className: 'eis-btn' });
    const confirmBtn = btn(
      options.confirmLabel || 'Confirm',
      () => finish(true),
      { className: options.danger ? 'eis-btn-danger' : 'eis-btn-primary' },
    );
    footer.append(cancelBtn, confirmBtn);

    dialog.addEventListener('keydown', e => {
      if (e.key === 'Enter' && document.activeElement !== cancelBtn) {
        e.preventDefault();
        finish(true);
      }
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (!settled) { settled = true; resolve(false); }
    });

    shell.append(header, body, footer);
    dialog.append(shell);
    document.body.append(dialog);
    dialog.showModal();
    confirmBtn.focus();
  });
}

export interface PromptDialogOptions {
  title: string;
  label: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  requiredMessage?: string;
}

export function openPromptDialog(options: PromptDialogOptions): Promise<string | null> {
  return new Promise(resolve => {
    const dialog = el('dialog', 'eis-modal eis-prompt-dialog');
    dialog.style.width = 'min(410px, 92vw)';
    const shell = el('div', 'eis-modal-shell');
    let settled = false;
    let value = options.defaultValue ?? '';
    const errEl = el('div', 'eis-muted mt-1');
    errEl.style.color = '#b91c1c';
    errEl.hidden = true;

    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      dialog.close();
      resolve(result);
    };

    const submit = () => {
      const clean = value.trim();
      if (!clean) {
        errEl.textContent = options.requiredMessage || 'Please enter a value.';
        errEl.hidden = false;
        inp.focus();
        return;
      }
      finish(clean);
    };

    const header = el('div', 'eis-modal-header');
    header.append(
      el('h2', '', options.title),
      btn('', () => finish(null), { icon: X, className: 'eis-icon-btn', title: 'Close' }),
    );

    const body = el('div', 'eis-modal-body');
    const inp = textInput(value, v => {
      value = v;
      if (!errEl.hidden && v.trim()) errEl.hidden = true;
    }, options.placeholder || '');
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    body.append(fieldWrap(options.label, inp), errEl);

    const footer = el('div', 'eis-modal-footer');
    footer.append(
      btn(options.cancelLabel || 'Cancel', () => finish(null), { className: 'eis-btn' }),
      btn(options.confirmLabel || 'Save', submit, { className: 'eis-btn-primary' }),
    );

    dialog.addEventListener('close', () => {
      dialog.remove();
      if (!settled) { settled = true; resolve(null); }
    });

    shell.append(header, body, footer);
    dialog.append(shell);
    document.body.append(dialog);
    dialog.showModal();
    inp.focus();
    inp.select();
  });
}
