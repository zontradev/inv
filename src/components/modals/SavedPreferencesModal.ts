import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  FolderOpen,
  LayoutGrid,
  List,
  Package,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide';
import type { StudioStore } from '../../state/studioStore.ts';
import type { CurrencyCode } from '../../types/invoice.ts';
import type {
  CatalogItemRecord,
  ItemType,
  SavedPreferenceItemRecord,
  SavedPreferenceRecord,
} from '../../types/managers.ts';
import { CURRENCY_CODES } from '../../engine/calculations/billing.ts';
import { catalogItemToLineItemSnapshot, listCatalogItems } from '../../engine/storage/managersDb.ts';
import {
  EXAMPLE_COLLECTION_PRESETS,
  createCollectionFromExamplePreset,
  deleteSavedPreference,
  duplicateSavedPreference,
  getRelatedItemsFromPreference,
  listAllPreferenceItemLinks,
  listSavedPreferences,
  saveSavedPreferenceWithItems,
} from '../../engine/storage/preferencesDb.ts';
import { formatMoney } from '../../utils/formatters.ts';
import { createId } from '../../utils/id.ts';
import { btn, el, fieldWrap, lucideIcon, numInput, selectInput, textArea, textInput } from '../dom.ts';
import { openConfirmDialog } from './CustomDialog.ts';

export function openSavedPreferencesModal(
  store: StudioStore,
  notify: (msg: string) => void,
  onOpenItemManager?: () => void,
): void {
  if (document.querySelector('dialog.eis-saved-prefs-dialog[open]')) return;
  const dialog = el('dialog', 'eis-modal eis-modal-xl eis-saved-prefs-dialog');
  const shell = el('div', 'eis-modal-shell');

  const header = el('div', 'eis-modal-header');
  const titleWrap = el('div');
  const titleEl = el('h2', '', 'Collection Group');
  const subEl = el('p', 'eis-muted', 'Reusable product collections and category-based invoice defaults.');
  titleWrap.append(titleEl, subEl);
  header.append(titleWrap, btn('', () => dialog.close(), { icon: X, className: 'eis-icon-btn', title: 'Close' }));

  const body = el('div', 'eis-modal-body');
  const footer = el('div', 'eis-modal-footer');

  let prefs: SavedPreferenceRecord[] = [];
  let links: SavedPreferenceItemRecord[] = [];
  let allItems: CatalogItemRecord[] = [];
  let activePrefId: string | null = null;
  let browserSearch = '';
  let browserView: 'grid' | 'list' = 'grid';
  let itemSearch = '';
  let itemTypeFilter: ItemType | 'all' = 'all';
  let itemSort: 'order' | 'name' | 'sku' | 'price-asc' | 'price-desc' = 'order';
  let selectedItemIds = new Set<string>();
  let recentlyAddedIds = new Set<string>();
  let addMode: 'single' | 'group' = (() => {
    try { return localStorage.getItem('eis_pref_add_mode') === 'group' ? 'group' : 'single'; } catch { return 'single'; }
  })();
  const setAddMode = (m: 'single' | 'group') => {
    addMode = m;
    try { localStorage.setItem('eis_pref_add_mode', m); } catch { /* ignore */ }
    render();
  };

  const makeModeToggle = () => {
    const seg = el('div', 'eis-seg-bar compact');
    seg.style.margin = '0';
    const bSingle = btn('Single items', () => setAddMode('single'), { className: 'eis-seg-btn' + (addMode === 'single' ? ' active' : '') });
    const bGroup = btn('Groups', () => setAddMode('group'), { className: 'eis-seg-btn' + (addMode === 'group' ? ' active' : '') });
    bSingle.title = 'Add only selected items with qty 1';
    bGroup.title = 'Add entire group with qty 0 (clicked item gets qty 1)';
    seg.append(bSingle, bGroup);
    return seg;
  };

  const loadAll = async () => {
    const [p, l, i] = await Promise.all([
      listSavedPreferences(),
      listAllPreferenceItemLinks(),
      listCatalogItems(),
    ]);
    prefs = p;
    links = l;
    allItems = i;
    render();
  };

  const countForPref = (prefId: string): number => links.filter(l => l.preferenceId === prefId).length;

  const addEntireGroupWithOptionalQty = (pref: SavedPreferenceRecord, activeItemIds: Set<string>) => {
    const itemMap = new Map(allItems.map(i => [i.id, i]));
    const orderedIds = links.filter(l => l.preferenceId === pref.id).sort((a, b) => a.sortOrder - b.sortOrder).map(l => l.itemId);
    const prefItems = orderedIds.map(id => itemMap.get(id)).filter((x): x is CatalogItemRecord => Boolean(x));
    if (prefItems.length === 0) {
      notify(`"${pref.name}" has no items yet.`);
      return;
    }

    store.mutate(w => {
      const groupAlreadyOnInvoice = w.invoice.items.some(li => li.groupName === pref.name);
      if (groupAlreadyOnInvoice && activeItemIds.size > 0) {
        prefItems.forEach(it => {
          if (!activeItemIds.has(it.id)) return;
          const existing = w.invoice.items.find(li => li.groupName === pref.name && (it.sku ? li.sku === it.sku : li.description.startsWith(it.name)));
          if (existing) {
            existing.quantity = Math.max(1, existing.quantity + 1);
          } else {
            w.invoice.items.push(catalogItemToLineItemSnapshot(it, 1, pref.name));
          }
        });
      } else {
        if (w.invoice.items.length === 1 && !w.invoice.items[0]!.description.trim() && w.invoice.items[0]!.price === 0) {
          w.invoice.items = [];
        }
        prefItems.forEach(it => {
          const qty = activeItemIds.has(it.id) ? 1 : 0;
          w.invoice.items.push(catalogItemToLineItemSnapshot(it, qty, pref.name));
        });
      }
    }, { scope: 'data', recalc: true });

    activeItemIds.forEach(id => recentlyAddedIds.add(id));
    selectedItemIds.clear();
    notify(activeItemIds.size > 0
      ? `Added "${pref.name}" group (${activeItemIds.size} item${activeItemIds.size > 1 ? 's' : ''} at qty 1, rest at qty 0)`
      : `Added "${pref.name}" group (${prefItems.length} items at qty 0)`);
    render();
  };

  const insertItemsAsSnapshots = (itemsToAdd: CatalogItemRecord[], pref: SavedPreferenceRecord) => {
    if (itemsToAdd.length === 0) return;
    if (addMode === 'group') {
      addEntireGroupWithOptionalQty(pref, new Set(itemsToAdd.map(i => i.id)));
      return;
    }
    store.mutate(w => {
      if (w.invoice.items.length === 1 && !w.invoice.items[0]!.description.trim() && w.invoice.items[0]!.price === 0) {
        w.invoice.items = [];
      }
      itemsToAdd.forEach(it => {
        const snap = catalogItemToLineItemSnapshot(it, 1, pref.name);
        const skuKey = (snap.sku || '').trim().toLowerCase();
        const descKey = (snap.description || '').trim().toLowerCase();
        const existing = w.invoice.items.find(li => {
          if (skuKey && (li.sku || '').trim().toLowerCase() === skuKey) return true;
          if (!skuKey && descKey && (li.description || '').trim().toLowerCase() === descKey) return true;
          return false;
        });
        if (existing) {
          existing.quantity = Number(((existing.quantity || 0) + 1).toFixed(3));
        } else {
          w.invoice.items.push(snap);
        }
      });
    }, { scope: 'data', recalc: true });
    itemsToAdd.forEach(it => recentlyAddedIds.add(it.id));
    selectedItemIds.clear();
    notify(`Added ${itemsToAdd.length} item${itemsToAdd.length > 1 ? 's' : ''} from "${pref.name}"`);
    render();
  };

  const openEditor = (existing: SavedPreferenceRecord | null) => {
    const currentLinkIds = existing
      ? links.filter(l => l.preferenceId === existing.id).sort((a, b) => a.sortOrder - b.sortOrder).map(l => l.itemId)
      : [];
    const draft: SavedPreferenceRecord = existing
      ? structuredClone(existing)
      : {
        id: createId('pref'),
        name: '',
        category: 'General',
        description: '',
        icon: 'package',
        tags: [],
        defaultCurrency: store.state.invoice.settings.currency,
        defaultTaxRate: store.state.invoice.settings.taxRate,
        defaultDiscount: 0,
        defaultDiscountType: 'amount',
        defaultUnit: 'pcs',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    let chosenIds = [...currentLinkIds];
    let pickerSearch = '';

    const ed = el('dialog', 'eis-modal eis-modal-lg');
    const eshell = el('div', 'eis-modal-shell');
    const eh = el('div', 'eis-modal-header');
    eh.append(el('h2', '', existing ? `Edit "${existing.name}"` : 'Create Collection Group'), btn('', () => ed.close(), { icon: X, className: 'eis-icon-btn' }));
    const eb = el('div', 'eis-modal-body');

    const g1 = el('div', 'eis-grid-2');
    const nameInp = textInput(draft.name, v => { draft.name = v; }, 'e.g. Baby Items');
    const catInp = textInput(draft.category, v => { draft.category = v; }, 'e.g. Baby & Kids');
    g1.append(fieldWrap('Preference Name *', nameInp), fieldWrap('Category', catInp));

    const g2 = el('div', 'eis-grid-3');
    g2.append(
      fieldWrap('Default Currency', selectInput<CurrencyCode>(draft.defaultCurrency, CURRENCY_CODES.map(c => ({ value: c, label: c })), v => { draft.defaultCurrency = v; })),
      fieldWrap('Default Tax (%)', numInput(draft.defaultTaxRate ?? 0, v => { draft.defaultTaxRate = v; }, { min: 0, max: 100, step: 0.5 })),
      fieldWrap('Default Unit', textInput(draft.defaultUnit, v => { draft.defaultUnit = v; }, 'pcs / pack')),
    );

    const g3 = el('div', 'eis-grid-2');
    g3.append(
      fieldWrap('Default Discount', numInput(draft.defaultDiscount, v => { draft.defaultDiscount = Math.max(0, v); }, { min: 0, step: 0.5 })),
      fieldWrap('Tags (comma separated)', textInput(draft.tags.join(', '), v => { draft.tags = v.split(',').map(s => s.trim()).filter(Boolean); }, 'baby, wholesale')),
    );

    const pickerHost = el('div', 'eis-section-block mt-2');
    const renderPicker = () => {
      pickerHost.replaceChildren();
      pickerHost.append(el('div', 'eis-field-label', `Selected Products (${chosenIds.length})`));
      const itemMap = new Map(allItems.map(i => [i.id, i]));
      if (chosenIds.length > 0) {
        const chosenList = el('div', 'catalog-list mb-2');
        chosenIds.forEach((cid, idx) => {
          const it = itemMap.get(cid);
          if (!it) return;
          const row = el('div', 'catalog-row');
          row.append(
            el('span', '', `${it.name}${it.sku ? ` (${it.sku})` : ''}`),
            (() => {
              const acts = el('div', 'eis-inline-row');
              const up = btn('', () => {
                if (idx === 0) return;
                [chosenIds[idx - 1], chosenIds[idx]] = [chosenIds[idx]!, chosenIds[idx - 1]!];
                renderPicker();
              }, { icon: ArrowUp, className: 'eis-icon-btn', title: 'Move up', size: 12 });
              up.disabled = idx === 0;
              const dn = btn('', () => {
                if (idx >= chosenIds.length - 1) return;
                [chosenIds[idx + 1], chosenIds[idx]] = [chosenIds[idx]!, chosenIds[idx + 1]!];
                renderPicker();
              }, { icon: ArrowDown, className: 'eis-icon-btn', title: 'Move down', size: 12 });
              dn.disabled = idx === chosenIds.length - 1;
              const rm = btn('', () => {
                chosenIds = chosenIds.filter(x => x !== cid);
                renderPicker();
              }, { icon: Trash2, className: 'eis-icon-btn danger', title: 'Remove from collection', size: 12 });
              acts.append(up, dn, rm);
              return acts;
            })(),
          );
          chosenList.append(row);
        });
        pickerHost.append(chosenList);
      }

      pickerHost.append(el('div', 'eis-field-label mt-2', 'Add Items from Item Manager'));
      const srch = textInput(pickerSearch, v => { pickerSearch = v; renderAvailable(); }, 'Search item name or SKU...');
      const availList = el('div', 'catalog-list mt-1');
      const renderAvailable = () => {
        availList.replaceChildren();
        const q = pickerSearch.trim().toLowerCase();
        const avail = allItems.filter(it => {
          if (it.status !== 'active' || chosenIds.includes(it.id)) return false;
          if (q && !`${it.name} ${it.sku}`.toLowerCase().includes(q)) return false;
          return true;
        });
        if (avail.length === 0) {
          availList.append(el('div', 'eis-muted', allItems.length === 0 ? 'No items in Item Manager yet — add items there or use an example preset.' : 'No matching items left to add.'));
          return;
        }
        avail.slice(0, 40).forEach(it => {
          const row = el('div', 'catalog-row');
          const info = el('div');
          info.append(el('strong', '', it.name), el('div', 'eis-muted eis-num', `${it.sku || 'No SKU'} · ${formatMoney(it.unitPrice, it.currency)}`));
          row.append(info, btn('Add', () => { chosenIds.push(it.id); renderPicker(); }, { icon: Plus, className: 'eis-btn-xs' }));
          availList.append(row);
        });
      };
      renderAvailable();
      pickerHost.append(srch, availList);
    };
    renderPicker();

    eb.append(g1, fieldWrap('Description', textArea(draft.description, v => { draft.description = v; }, 2)), g2, g3, pickerHost);

    const ef = el('div', 'eis-modal-footer');
    ef.append(
      btn('Cancel', () => ed.close(), { className: 'eis-btn' }),
      btn(existing ? 'Save Changes' : 'Create Preference', () => {
        if (!draft.name.trim()) { notify('Please enter a preference name.'); nameInp.focus(); return; }
        draft.name = draft.name.trim();
        void saveSavedPreferenceWithItems(draft, chosenIds).then(res => {
          if (!res.ok) { notify(res.message || 'Could not save preference.'); return; }
          notify(`Saved "${draft.name}" (${chosenIds.length} items)`);
          ed.close();
          void loadAll();
        });
      }, { className: 'eis-btn-primary' }),
    );
    eshell.append(eh, eb, ef);
    ed.append(eshell);
    document.body.append(ed);
    ed.addEventListener('close', () => ed.remove());
    ed.showModal();
  };

  const renderBrowser = () => {
    titleEl.textContent = 'Collection Group';
    subEl.textContent = 'Reusable product collections and category-based invoice defaults.';
    body.replaceChildren();
    footer.replaceChildren();

    const topRow = el('div', 'eis-spread');
    topRow.style.flexWrap = 'wrap';
    const srch = textInput(browserSearch, v => { browserSearch = v; renderCards(); }, 'Search collections...');
    srch.style.maxWidth = '240px';
    const rActs = el('div', 'eis-inline-row');
    rActs.append(
      makeModeToggle(),
      btn('', () => { browserView = 'grid'; renderBrowser(); }, { icon: LayoutGrid, className: 'eis-icon-btn' + (browserView === 'grid' ? ' active' : ''), title: 'Grid view', size: 14 }),
      btn('', () => { browserView = 'list'; renderBrowser(); }, { icon: List, className: 'eis-icon-btn' + (browserView === 'list' ? ' active' : ''), title: 'List view', size: 14 }),
      btn('New Group', () => openEditor(null), { icon: Plus, className: 'eis-btn-primary eis-btn-sm' }),
    );
    topRow.append(srch, rActs);
    body.append(topRow);

    const cardsHost = el('div', browserView === 'grid' ? 'eis-pref-grid mt-3' : 'eis-mgr-list mt-3');
    const renderCards = () => {
      cardsHost.replaceChildren();
      const q = browserSearch.trim().toLowerCase();
      const list = prefs.filter(p => !q || `${p.name} ${p.category} ${p.tags.join(' ')} ${p.description}`.toLowerCase().includes(q));
      if (list.length === 0) {
        cardsHost.append(el('p', 'eis-muted', prefs.length === 0
          ? 'No saved collections yet. Create one above or click an optional example below.'
          : 'No collections match your search.'));
        return;
      }
      list.forEach(p => {
        const cnt = countForPref(p.id);
        const card = el('div', 'eis-pref-card');
        const top = el('div', 'eis-spread');
        const nameWrap = el('div', 'eis-inline-row');
        nameWrap.style.gap = '6px';
        nameWrap.append(lucideIcon(Package, 15), el('strong', '', p.name));
        top.append(nameWrap, el('span', 'eis-badge-soft', p.category));
        card.append(
          top,
          el('div', 'eis-muted', `${cnt} product${cnt === 1 ? '' : 's'} · Updated ${new Date(p.updatedAt).toLocaleDateString()}`),
        );
        if (p.description) card.append(el('div', 'eis-muted eis-truncate', p.description));
        const acts = el('div', 'eis-inline-row mt-2');
        acts.style.gap = '4px';
        acts.append(
          btn('Add Group (0 qty)', () => addEntireGroupWithOptionalQty(p, new Set()), {
            icon: Plus,
            className: 'eis-btn-primary eis-btn-xs',
          }),
          btn('Open', () => {
            activePrefId = p.id;
            selectedItemIds.clear();
            recentlyAddedIds.clear();
            itemSearch = '';
            render();
          }, { icon: FolderOpen, className: 'eis-btn-xs' }),
          btn('', () => openEditor(p), { icon: Pencil, className: 'eis-icon-btn', title: 'Edit collection', size: 12 }),
          btn('', () => {
            void duplicateSavedPreference(p).then(dup => {
              if (dup) { notify(`Duplicated "${p.name}"`); void loadAll(); }
            });
          }, { icon: Copy, className: 'eis-icon-btn', title: 'Duplicate collection', size: 12 }),
          btn('', () => {
            void openConfirmDialog({
              title: 'Delete Collection',
              message: `Delete saved collection "${p.name}"? Your catalogue items in Item Manager will NOT be deleted.`,
              confirmLabel: 'Delete',
              danger: true,
            }).then(ok => {
              if (!ok) return;
              void deleteSavedPreference(p.id).then(() => {
                notify(`Deleted "${p.name}" (items kept in Item Manager)`);
                void loadAll();
              });
            });
          }, { icon: Trash2, className: 'eis-icon-btn danger', title: 'Delete collection', size: 12 }),
        );
        card.append(acts);
        cardsHost.append(card);
      });
    };
    renderCards();
    body.append(cardsHost);

    // Optional Example Collection Presets (never auto-created!)
    const exSec = el('div', 'eis-section-block mt-3');
    const exHead = el('div', 'eis-inline-row mb-1');
    exHead.style.gap = '5px';
    exHead.append(lucideIcon(Sparkles, 13), el('span', 'eis-field-label', 'Optional Example Collections'));
    exSec.append(exHead);
    const chips = el('div', 'eis-chip-row');
    EXAMPLE_COLLECTION_PRESETS.forEach(preset => {
      chips.append(btn(preset.name, () => {
        void createCollectionFromExamplePreset(
          preset,
          store.state.invoice.settings.currency,
          store.state.invoice.settings.taxRate,
        ).then(created => {
          if (!created) { notify('Could not create collection.'); return; }
          notify(`Created "${created.name}" (${preset.sampleItems.length} items)`);
          void loadAll();
        });
      }, { className: 'eis-chip' }));
    });
    exSec.append(chips);
    body.append(exSec);

    if (onOpenItemManager) {
      footer.append(btn('Open Item Manager', () => { dialog.close(); onOpenItemManager(); }, { className: 'eis-btn' }));
    }
    footer.append(btn('Close', () => dialog.close(), { className: 'eis-btn-primary' }));
  };

  const renderCollectionDetail = (pref: SavedPreferenceRecord) => {
    titleEl.textContent = pref.name;
    subEl.textContent = `${pref.category} · Default: ${pref.defaultCurrency}, Tax ${pref.defaultTaxRate ?? 0}%, Unit ${pref.defaultUnit}`;
    body.replaceChildren();
    footer.replaceChildren();

    const itemMap = new Map(allItems.map(i => [i.id, i]));
    const orderedIds = links.filter(l => l.preferenceId === pref.id).sort((a, b) => a.sortOrder - b.sortOrder).map(l => l.itemId);
    const prefItems = orderedIds.map(id => itemMap.get(id)).filter((x): x is CatalogItemRecord => Boolean(x));

    const bar = el('div', 'eis-spread mb-2');
    bar.style.flexWrap = 'wrap';
    bar.append(
      btn('All Collections', () => { activePrefId = null; selectedItemIds.clear(); recentlyAddedIds.clear(); render(); }, { icon: ArrowLeft, className: 'eis-btn-sm' }),
      (() => {
        const right = el('div', 'eis-inline-row');
        right.append(
          makeModeToggle(),
          btn('Add Group (0 qty)', () => addEntireGroupWithOptionalQty(pref, new Set()), { icon: Plus, className: 'eis-btn-sm' }),
          btn('Apply Defaults', () => {
            void openConfirmDialog({
              title: 'Apply Collection Defaults',
              message: `Apply "${pref.name}" defaults (${pref.defaultCurrency}, Tax ${pref.defaultTaxRate ?? 0}%) to the current invoice?`,
              confirmLabel: 'Apply Defaults',
            }).then(ok => {
              if (!ok) return;
              store.mutate(w => {
                w.invoice.settings.currency = pref.defaultCurrency;
                if (pref.defaultTaxRate !== null) w.invoice.settings.taxRate = pref.defaultTaxRate;
                if (pref.defaultDiscount > 0) {
                  w.invoice.settings.discount = pref.defaultDiscount;
                  w.invoice.settings.discountType = pref.defaultDiscountType;
                }
              }, { scope: 'data', recalc: true });
              notify(`Applied defaults from "${pref.name}"`);
            });
          }, { className: 'eis-btn-sm' }),
          btn('Edit', () => openEditor(pref), { icon: Pencil, className: 'eis-btn-sm' }),
        );
        return right;
      })(),
    );
    body.append(bar);

    const filterBar = el('div', 'eis-grid-3');
    filterBar.append(
      textInput(itemSearch, v => { itemSearch = v; renderItemsList(); }, 'Search name or SKU...'),
      selectInput(itemTypeFilter, [
        { value: 'all', label: 'All Types' },
        { value: 'product', label: 'Product' },
        { value: 'service', label: 'Service' },
        { value: 'digital', label: 'Digital' },
        { value: 'custom-charge', label: 'Custom Charge' },
        { value: 'other', label: 'Other' },
      ], v => { itemTypeFilter = v as ItemType | 'all'; renderItemsList(); }),
      selectInput(itemSort, [
        { value: 'order', label: 'Collection Order' },
        { value: 'name', label: 'Name (A–Z)' },
        { value: 'sku', label: 'SKU' },
        { value: 'price-asc', label: 'Price: Low–High' },
        { value: 'price-desc', label: 'Price: High–Low' },
      ], v => { itemSort = v as typeof itemSort; renderItemsList(); }),
    );
    body.append(filterBar);

    const listHost = el('div', 'eis-pref-items-grid mt-2');
    const renderItemsList = () => {
      listHost.replaceChildren();
      const q = itemSearch.trim().toLowerCase();
      const filtered = prefItems.filter(it => {
        if (itemTypeFilter !== 'all' && it.itemType !== itemTypeFilter) return false;
        if (q && !`${it.name} ${it.sku} ${it.description}`.toLowerCase().includes(q)) return false;
        return true;
      });
      if (itemSort === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name));
      else if (itemSort === 'sku') filtered.sort((a, b) => a.sku.localeCompare(b.sku));
      else if (itemSort === 'price-asc') filtered.sort((a, b) => a.unitPrice - b.unitPrice);
      else if (itemSort === 'price-desc') filtered.sort((a, b) => b.unitPrice - a.unitPrice);

      if (filtered.length === 0) {
        listHost.append(el('p', 'eis-muted', 'No items match your filter. Edit this collection to add items.'));
        return;
      }

      filtered.forEach(it => {
        const isSel = selectedItemIds.has(it.id);
        const card = el('div', 'eis-pref-item-card' + (isSel ? ' selected' : ''));
        const top = el('div', 'eis-spread');
        const chk = el('input');
        chk.type = 'checkbox';
        chk.checked = isSel;
        chk.addEventListener('change', () => {
          if (chk.checked) selectedItemIds.add(it.id);
          else selectedItemIds.delete(it.id);
          updateAddSelectedBtn();
          card.classList.toggle('selected', chk.checked);
        });
        const nm = el('strong', 'eis-truncate', it.name);
        nm.style.flex = '1';
        const left = el('div', 'eis-inline-row');
        left.style.flex = '1'; left.style.minWidth = '0'; left.style.flexWrap = 'nowrap'; left.style.gap = '6px';
        left.append(chk, nm);
        top.append(left, el('strong', 'eis-num', formatMoney(it.unitPrice, it.currency)));

        const meta = el('div', 'eis-spread mt-1');
        meta.append(
          el('span', 'eis-muted eis-num', `${it.sku || 'No SKU'} · ${it.unit}${it.status === 'archived' ? ' (archived)' : ''}`),
          btn(recentlyAddedIds.has(it.id) ? 'Added' : 'Add', () => insertItemsAsSnapshots([it], pref), {
            icon: recentlyAddedIds.has(it.id) ? Check : Plus,
            className: 'eis-btn-xs',
            size: 11,
          }),
        );
        card.append(top, meta);
        listHost.append(card);
      });
    };
    renderItemsList();
    body.append(listHost);

    // Related Products Panel — "More from <Collection>" (suggestions ONLY, never auto-added!)
    if (recentlyAddedIds.size > 0) {
      const related = getRelatedItemsFromPreference(allItems, links, pref.id, recentlyAddedIds);
      if (related.length > 0) {
        const relSec = el('div', 'eis-section-block mt-3');
        relSec.append(
          el('div', 'eis-field-label', `More from ${pref.name}`),
          el('p', 'eis-muted mb-1', 'Optional related products from this collection. Click any to add as a separate invoice row.'),
        );
        const relRow = el('div', 'eis-chip-row');
        related.slice(0, 8).forEach(rel => {
          relRow.append(btn(`+ ${rel.name} (${formatMoney(rel.unitPrice, rel.currency)})`, () => {
            insertItemsAsSnapshots([rel], pref);
          }, { className: 'eis-chip' }));
        });
        relSec.append(relRow);
        body.append(relSec);
      }
    }

    const addSelBtn = btn(`Add Selected (${selectedItemIds.size})`, () => {
      const itemsToAdd = prefItems.filter(it => selectedItemIds.has(it.id));
      insertItemsAsSnapshots(itemsToAdd, pref);
    }, { icon: Plus, className: 'eis-btn-primary', disabled: selectedItemIds.size === 0 });

    const updateAddSelectedBtn = () => {
      addSelBtn.disabled = selectedItemIds.size === 0;
      const sp = addSelBtn.querySelector('span');
      if (sp) sp.textContent = `Add Selected (${selectedItemIds.size})`;
    };

    footer.append(addSelBtn, btn('Done', () => dialog.close(), { className: 'eis-btn' }));
  };

  const render = () => {
    const active = activePrefId ? prefs.find(p => p.id === activePrefId) ?? null : null;
    if (active) renderCollectionDetail(active);
    else renderBrowser();
  };

  shell.append(header, body, footer);
  dialog.append(shell);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  void loadAll();
}
