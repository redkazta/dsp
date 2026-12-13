import { addToCart } from '../cart';
import { formatMoney } from '../pricing';
import { route, clientLang } from '../routes';
import { getOutfitCopy } from './copy';
import {
  summarize,
  validatePurchase,
  saveOutfit,
  loadOutfit,
  reconcileOutfit,
  availableSizes,
} from './state';
import type { OutfitProduct } from './types';

type Slot = 'tops' | 'bottoms';

interface OutfitViewerLike {
  setGarment: (slot: Slot, product: OutfitGarment | null) => Promise<void>;
  setView: (view: 'front' | 'back') => void;
  setAutoRotate: (on: boolean) => void;
  setFlash?: (on: boolean) => void;
  reset: () => void;
}

interface OutfitGarment {
  id: string;
  name: string;
  category: Slot;
  images: { url: string; view: 'front' | 'back' | 'side' | 'detail' | 'unknown'; confidence: number }[];
}

const root = document.querySelector<HTMLElement>('[data-outfit-root]');

if (root) {
  const copy = getOutfitCopy(clientLang());

  const raw = JSON.parse(document.getElementById('outfit-catalog')?.textContent || '[]');
  const products: OutfitProduct[] = Array.isArray(raw) ? raw : [];
  const byId = new Map(products.map((product) => [product.id, product]));

  let selection: { tops: string | null; bottoms: string | null } = { tops: null, bottoms: null };
  const choices = new Map<string, string | null>();
  let viewer: OutfitViewerLike | null = null;

  const canvas = root.querySelector<HTMLCanvasElement>('[data-outfit-canvas]');
  const loader = root.querySelector<HTMLElement>('[data-outfit-loading]');
  const fallbackPanel = root.querySelector<HTMLElement>('[data-outfit-fallback]');
  const frame = root.querySelector<HTMLElement>('[data-outfit-frame]');
  const listing = root.querySelector<HTMLElement>('[data-outfit-listing]');
  const errorEl = root.querySelector<HTMLElement>('[data-outfit-error]');
  const modal = root.querySelector<HTMLElement>('[data-size-modal]');
  const modalRows = root.querySelector<HTMLElement>('[data-size-rows]');
  const modalError = root.querySelector<HTMLElement>('[data-size-error]');
  const tabs = root.querySelectorAll<HTMLElement>('[data-outfit-tab]');
  const panels = root.querySelectorAll<HTMLElement>('[data-outfit-panel]');
  const viewerButtons = root.querySelectorAll<HTMLElement>('[data-viewer]');
  function showError(message: string, target: HTMLElement | null = errorEl) {
    if (!target) return;
    target.textContent = message;
    target.hidden = false;
  }

  function clearError(target: HTMLElement | null = errorEl) {
    if (!target) return;
    target.textContent = '';
    target.hidden = true;
  }

  function viewFor(url: string): OutfitGarment['images'][0]['view'] {
    const key = String(url ?? '').toLowerCase();
    if (/espalda|\bback\b|-back|rear/.test(key)) return 'back';
    if (/lateral|\bside\b|perfil/.test(key)) return 'side';
    if (/detalle|detail|estampa|close/.test(key)) return 'detail';
    if (/frente|\bfront\b|-front/.test(key)) return 'front';
    return 'unknown';
  }

  function garmentFor(slot: Slot, product: OutfitProduct): OutfitGarment {
    return {
      id: product.id,
      name: product.name,
      category: slot,
      images: product.images.map((url) => ({ url, view: viewFor(url), confidence: 0.8 })),
    };
  }
  function paint() {
    const summary = summarize(selection, products);

    for (const slot of ['tops', 'bottoms'] as Slot[]) {
      const row = root!.querySelector<HTMLElement>(`[data-summary-slot="${slot}"]`);
      const fallbackImage = root!.querySelector<HTMLImageElement>(`[data-fallback-image="${slot}"]`);
      const item = summary.items.find((entry) => entry.slot === slot);
      const product = item?.product ?? null;

      if (row) {
        const name = row.querySelector<HTMLElement>('[data-summary-name]');
        const price = row.querySelector<HTMLElement>('[data-summary-price]');
        const image = row.querySelector<HTMLImageElement>('[data-summary-image]');
        const remove = row.querySelector<HTMLButtonElement>('[data-summary-remove]');

        if (name) name.textContent = product ? product.name : copy.slots.empty;

        if (price) {
          price.textContent = product ? formatMoney(product.price) : '';
          price.hidden = !product;
        }

        if (remove) remove.hidden = !product;

        if (image) {
          if (product?.image) {
            image.src = product.image;
            image.alt = product.name;
            image.hidden = false;
          } else {
            image.removeAttribute('src');
            image.alt = '';
            image.hidden = true;
          }
        }
      }

      if (fallbackImage) {
        if (product?.image) {
          fallbackImage.src = product.image;
          fallbackImage.alt = product.name;
          fallbackImage.hidden = false;
        } else {
          fallbackImage.removeAttribute('src');
          fallbackImage.alt = '';
          fallbackImage.hidden = true;
        }
      }
    }
    root!.querySelectorAll<HTMLElement>('[data-outfit-total]').forEach((el) => {
      el.textContent = formatMoney(summary.total);
    });

    const count = root!.querySelector<HTMLElement>('[data-outfit-count]');
    if (count) count.textContent = `${summary.count} ${copy.summary.count}`;

    root!.querySelectorAll<HTMLElement>('[data-product-card]').forEach((card) => {
      const slot = card.dataset.slot as Slot;
      const active = Boolean(selection[slot]) && selection[slot] === card.dataset.productId;
      card.setAttribute('aria-pressed', String(active));
      card.classList.toggle('is-selected', active);
    });
  }

  function mount(slot: Slot) {
    if (!viewer) return;
    const product = selection[slot] ? byId.get(selection[slot]!) : null;
    void viewer.setGarment(slot, product ? garmentFor(slot, product) : null);
  }

  function setTab(slot: Slot) {
    tabs.forEach((tab) => {
      const active = tab.dataset.outfitTab === slot;
      tab.setAttribute('aria-selected', String(active));
      tab.classList.toggle('is-active', active);
    });
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.outfitPanel !== slot;
    });
  }

  function selectCard(slot: Slot, id: string) {
    const product = byId.get(id);
    if (!product || product.soldOut) return;

    selection[slot] = selection[slot] === id ? null : id;
    choices.delete(id);
    saveOutfit(selection);
    clearError();
    paint();
    mount(slot);
  }

  function removeSlot(slot: Slot) {
    selection[slot] = null;
    saveOutfit(selection);
    clearError();
    paint();
    mount(slot);
  }

  function handleViewer(action: string, button: HTMLElement) {
    if (!viewer) return;
    if (action === 'front') viewer.setView('front');
    else if (action === 'back') viewer.setView('back');
    else if (action === 'reset') viewer.reset();
    else if (action === 'rotate') {
      const next = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(next));
      viewer.setAutoRotate(next);
    } else if (action === 'flash') {
      const next = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(next));
      button.classList.toggle('is-active', next);
      viewer.setFlash?.(next);
    }
  }
  function buildSizeRows() {
    if (!modalRows) return;
    modalRows.innerHTML = '';

    const summary = summarize(selection, products);

    for (const item of summary.items) {
      const row = document.createElement('div');
      row.dataset.sizeRow = item.product.id;
      row.className = 'space-y-2';

      const title = document.createElement('p');
      title.className = 'font-acentos text-[11px] uppercase tracking-[0.14em] text-white/80';
      title.textContent = item.product.name;
      row.append(title);

      const options = availableSizes(item.product);
      const wrap = document.createElement('div');
      wrap.className = 'flex flex-wrap gap-2';

      if (options.length === 0) {
        const unit = document.createElement('span');
        unit.className = 'border-2 border-white/40 px-3 py-1.5 font-acentos text-[11px] uppercase tracking-[0.1em] text-white';
        unit.textContent = copy.sizes.noSize;
        wrap.append(unit);
        choices.set(item.product.id, null);
      } else {
        for (const size of options) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'outfit-size-btn';
          button.dataset.sizeValue = size;
          button.dataset.sizeProduct = item.product.id;
          button.textContent = size;
          button.setAttribute('aria-pressed', String((choices.get(item.product.id) ?? null) === size));
          wrap.append(button);
        }
      }

      row.append(wrap);
      modalRows.append(row);
    }
  }

  function openSizeModal() {
    clearError();
    clearError(modalError);

    const summary = summarize(selection, products);
    if (summary.items.length === 0) {
      showError(copy.sizes.missing);
      return;
    }

    buildSizeRows();
    if (modal) modal.hidden = false;
    listing?.setAttribute('data-closed', '');
  }

  function closeSizeModal() {
    if (modal) modal.hidden = true;
    clearError(modalError);
  }
  async function confirmAdd() {
    const summary = summarize(selection, products);
    const picked = summary.items.map((item) => ({
      productId: item.product.id,
      size: choices.get(item.product.id) ?? null,
    }));

    const result = validatePurchase(summary.items, picked);

    if (!result.ok) {
      const message = result.missing.length
        ? copy.sizes.missing
        : result.soldOut.length
          ? copy.sizes.soldOut
          : copy.sizes.unavailable;
      showError(message, modalError);
      return;
    }

    try {
      for (const entry of result.items) {
        const { product, variant } = entry;
        addToCart({
          variantId: variant.id,
          productId: product.id,
          slug: product.slug ?? null,
          name: product.name,
          variantName:
            [variant.size, variant.color].filter(Boolean).join(' / ') || variant.name,
          price: variant.price,
          qty: 1,
          image: product.image ?? undefined,
          size: variant.size,
          color: variant.color,
        });
      }
      window.location.href = route('cart');
    } catch {
      showError(copy.sizes.failed, modalError);
    }
  }
  function useFallback() {
    if (loader) loader.hidden = true;
    if (frame) frame.classList.add('hidden');
    if (fallbackPanel) fallbackPanel.hidden = false;
    viewerButtons.forEach((button) => {
      button.hidden = true;
    });
  }

  async function boot() {
    if (!canvas) {
      useFallback();
      return;
    }

    try {
      const module = await import('../../components/outfit/viewer');
      if (!module.webglAvailable()) {
        useFallback();
        return;
      }
      viewer = new module.OutfitViewer({ canvas }) as unknown as OutfitViewerLike;
      if (loader) loader.hidden = true;
      mount('tops');
      mount('bottoms');
    } catch {
      useFallback();
    }
  }
  root.addEventListener('click', (event) => {
    const target = event.target as Element;

    const card = target.closest<HTMLElement>('[data-product-card]');
    if (card) {
      selectCard(card.dataset.slot as Slot, String(card.dataset.productId));
      return;
    }

    const remove = target.closest<HTMLElement>('[data-summary-remove]');
    if (remove) {
      removeSlot(remove.dataset.summaryRemoveSlot as Slot);
      return;
    }

    const tab = target.closest<HTMLElement>('[data-outfit-tab]');
    if (tab) {
      setTab(tab.dataset.outfitTab as Slot);
      listing?.removeAttribute('data-closed');
      return;
    }

    if (target.closest('[data-outfit-close]')) {
      listing?.setAttribute('data-closed', '');
      return;
    }

    const add = target.closest<HTMLElement>('[data-add-outfit]');
    if (add) {
      openSizeModal();
      return;
    }

    const viewButton = target.closest<HTMLElement>('[data-viewer]');
    if (viewButton) {
      handleViewer(String(viewButton.dataset.viewer), viewButton);
      return;
    }

    if (target.closest('[data-size-cancel]')) {
      closeSizeModal();
      return;
    }

    if (target.closest('[data-size-confirm]')) {
      void confirmAdd();
      return;
    }

    const sizeButton = target.closest<HTMLElement>('[data-size-value]');
    if (sizeButton) {
      const productId = String(sizeButton.dataset.sizeProduct);
      choices.set(productId, String(sizeButton.dataset.sizeValue));
      sizeButton
        .closest('[data-size-row]')
        ?.querySelectorAll<HTMLElement>('[data-size-value]')
        .forEach((other) => other.setAttribute('aria-pressed', String(other === sizeButton)));
      clearError(modalError);
    }
  });
  const saved = loadOutfit();
  if (saved) {
    const { selection: reconciled } = reconcileOutfit(saved, products);
    selection = reconciled;
  }

  setTab('tops');
  paint();

  if (modal && 'hidden' in modal) modal.hidden = true;
  void boot();
}
