import { FileSpreadsheet, Plus, Trash2, X } from 'lucide';
import type { StudioStore } from '../../state/studioStore.ts';
import type { LineItem } from '../../types/invoice.ts';
import { createId } from '../../utils/id.ts';
import { formatMoney } from '../../utils/formatters.ts';
import { btn, el, fieldWrap, numInput, textArea, textInput } from '../dom.ts';

export function openCatalogModal(store: StudioStore, notify: (msg: string) => void): void {
  const dialog = el('dialog', 'eis-modal eis-modal-lg');
  const shell = el('div', 'eis-modal-shell');

  const header = el('div', 'eis-modal-header');
  const titleWrap = el('div');
  titleWrap.append(
    el('h2', '', 'Product & Service Catalog'),
    el('p', 'eis-muted', 'Insert saved products or bulk-import hundreds of rows via CSV.'),
  );
  header.append(titleWrap, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn' }));

  const body = el('div', 'eis-modal-body');
  let desc = '', sku = '', barcode = '', unit = 'pcs', price = 0, tax = '';
  let csvText = '';

  const render = () => {
    body.replaceChildren();
    const list = el('div', 'catalog-list');
    const items = store.state.catalog;
    if (items.length === 0) {
      list.append(el('p', 'eis-muted', 'No catalog items saved yet.'));
    } else {
      items.forEach((it, idx) => {
        const row = el('div', 'catalog-row');
        const info = el('div');
        info.append(
          el('strong', '', it.description || 'Untitled item'),
          el('small', 'eis-muted eis-num', `${it.sku || 'No SKU'}  ·  ${formatMoney(it.price, store.state.invoice.settings.currency)}  ·  ${it.unit || 'pcs'}`),
        );
        const actions = el('div', 'eis-inline-row');
        actions.append(
          btn('Add', () => {
            store.mutate(w => { w.invoice.items.push({ ...structuredClone(it), id: createId('item') }); }, { scope: 'data' });
            notify(`Added "${it.description}"`);
          }, { icon: Plus, className: 'eis-btn-sm' }),
          btn('', () => {
            store.mutate(w => { w.catalog.splice(idx, 1); }, { scope: 'visual' });
            render();
          }, { icon: Trash2, className: 'eis-icon-btn' }),
        );
        row.append(info, actions);
        list.append(row);
      });
    }
    body.append(list);

    const form = el('div', 'eis-section-card');
    form.append(el('div', 'eis-field-label', 'Save New Catalog Item'));
    const g = el('div', 'eis-grid-3');
    g.append(
      fieldWrap('Description', textInput(desc, v => { desc = v; }, 'Service or product')),
      fieldWrap('SKU', textInput(sku, v => { sku = v; }, 'SKU-001')),
      fieldWrap('Barcode', textInput(barcode, v => { barcode = v; }, 'Optional')),
      fieldWrap('Unit', textInput(unit, v => { unit = v; }, 'pcs / hrs')),
      fieldWrap('Price', numInput(price, v => { price = v; }, { min: 0 })),
      fieldWrap('Tax Override %', textInput(tax, v => { tax = v; }, 'Default')),
    );
    form.append(g, btn('Save to Catalog', () => {
      if (!desc.trim()) { notify('Enter a description'); return; }
      const item: LineItem = {
        id: createId('cat'), description: desc.trim(), sku: sku.trim(), barcode: barcode.trim(),
        unit: unit.trim() || 'pcs', quantity: 1, price, discount: 0, discountType: 'amount',
        tax: tax.trim() === '' ? null : Number(tax), customValues: {},
      };
      store.mutate(w => { w.catalog.push(item); }, { scope: 'visual' });
      desc = ''; sku = ''; barcode = ''; price = 0; tax = '';
      render();
      notify('Saved to catalog');
    }, { icon: Plus, className: 'eis-btn' }));
    body.append(form);

    const bulk = el('div', 'eis-section-card');
    bulk.append(
      el('div', 'eis-field-label', 'Bulk CSV Import (Description, Qty, Unit Price, SKU, Tax%)'),
      textArea(csvText, v => { csvText = v; }, 3, 'Web Hosting, 12, 49.00, HOST-01, 10\nSSL Certificate, 2, 75.00, SSL-02, 10'),
      btn('Import CSV Rows', () => {
        const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        if (lines.length === 0) return;
        const imported: LineItem[] = lines.map(line => {
          const cols = line.split(',').map(c => c.trim());
          return {
            id: createId('item'),
            description: cols[0] || 'Imported item',
            quantity: Number(cols[1]) || 1,
            price: Number(cols[2]) || 0,
            sku: cols[3] || '',
            tax: cols[4] ? Number(cols[4]) : null,
            barcode: '', unit: 'pcs', discount: 0, discountType: 'amount', customValues: {},
          };
        });
        store.mutate(w => { w.invoice.items.push(...imported); }, { scope: 'data' });
        notify(`Imported ${imported.length} line items`);
        dialog.close();
      }, { icon: FileSpreadsheet, className: 'eis-btn' }),
    );
    body.append(bulk);
  };

  render();
  shell.append(header, body);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}
