import { createElement, type IconNode } from 'lucide';

export type Icon = IconNode;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function lucideIcon(shape: Icon, size = 16): SVGElement {
  const svg = createElement(shape);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('stroke-width', '1.85');
  return svg;
}

export function btn(
  label: string,
  onClick: () => void,
  options: { icon?: Icon; className?: string; title?: string; size?: number; disabled?: boolean } = {},
): HTMLButtonElement {
  const b = el('button', options.className ?? 'eis-btn');
  b.type = 'button';
  if (options.title) b.title = options.title;
  if (options.disabled) b.disabled = true;
  if (options.icon) b.append(lucideIcon(options.icon, options.size ?? 15));
  if (label) b.append(el('span', '', label));
  b.addEventListener('click', onClick);
  return b;
}

/**
 * Official brand logo image (EliteStartLogo.svg) for Elite Invoice Studio.
 */
export function createBrandLogoSvg(size = 26): HTMLElement {
  const img = document.createElement('img');
  img.src = './EliteStartLogo.svg';
  img.alt = 'Elite Invoice Studio';
  img.width = size;
  img.height = size;
  img.className = 'eis-brand-logo-img';
  img.style.width = `${size}px`;
  img.style.height = `${size}px`;
  img.style.objectFit = 'contain';
  img.style.display = 'block';
  img.style.borderRadius = '6px';
  return img;
}

export function fieldWrap(label: string, control: HTMLElement, className = ''): HTMLLabelElement {
  const wrap = el('label', `eis-field ${className}`);
  wrap.append(el('span', 'eis-field-label', label), control);
  return wrap;
}

export function textInput(value: string, onInput: (v: string) => void, placeholder = '', type = 'text'): HTMLInputElement {
  const inp = el('input', 'eis-input');
  inp.type = type;
  inp.value = value;
  const ph = placeholder.toLowerCase();
  const wantsAutofill = /address|street|city|postal|zip|card|iban|email|phone|tel/.test(ph) || type === 'email' || type === 'tel';
  if (!wantsAutofill) {
    inp.autocomplete = 'off';
    inp.setAttribute('data-form-type', 'other');
    inp.setAttribute('data-lpignore', 'true');
  }
  if (placeholder) inp.placeholder = placeholder;
  inp.addEventListener('input', () => onInput(inp.value));
  return inp;
}

export function numInput(value: number, onInput: (v: number) => void, opts: { min?: number; max?: number; step?: number } = {}): HTMLInputElement {
  const inp = el('input', 'eis-input eis-num');
  inp.type = 'number';
  inp.autocomplete = 'off';
  inp.inputMode = 'decimal';
  inp.setAttribute('data-form-type', 'other');
  inp.setAttribute('data-lpignore', 'true');
  if (opts.min !== undefined) inp.min = String(opts.min);
  if (opts.max !== undefined) inp.max = String(opts.max);
  inp.step = String(opts.step ?? 'any');
  inp.value = Number.isFinite(value) ? String(value) : '0';
  inp.addEventListener('input', () => {
    const raw = inp.value.trim();
    if (raw === '' || raw === '-' || raw === '.' || raw === '-.') return;
    const n = Number(raw);
    if (Number.isFinite(n)) onInput(n);
  });
  return inp;
}

export function textArea(value: string, onInput: (v: string) => void, rows = 2, placeholder = ''): HTMLTextAreaElement {
  const ta = el('textarea', 'eis-textarea');
  ta.rows = rows;
  ta.value = value;
  if (placeholder) ta.placeholder = placeholder;
  ta.addEventListener('input', () => onInput(ta.value));
  return ta;
}

export function selectInput<T extends string>(
  value: T,
  options: { value: T; label: string }[],
  onChange: (v: T) => void,
): HTMLSelectElement {
  const sel = el('select', 'eis-select');
  options.forEach(o => {
    const opt = el('option', '', o.label);
    opt.value = o.value;
    sel.append(opt);
  });
  sel.value = value;
  sel.addEventListener('change', () => onChange(sel.value as T));
  return sel;
}
