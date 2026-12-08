/**
 * Traducciones del módulo ARMA TU OUTFIT / BUILD YOUR FIT.
 *
 * Se mantienen aparte de `lib/i18n.ts` (que ya es enorme) pero con la MISMA
 * forma bilingüe y el mismo tipo `Lang`, para no dispersar textos sueltos.
 */
import type { Lang } from '../i18n';

export const outfitCopy = {
  es: {
    label: 'Nuevo',
    title: 'Arma tu outfit',
    titleEn: 'Build your fit',
    intro: 'Combina piezas reales sobre nuestro vampiro. Rota, cambia y llévatelo todo.',
    categories: {
      tops: 'Playera',
      bottoms: 'Jeans',
    },
    empty: {
      tops: 'No hay playeras disponibles ahora.',
      bottoms: 'No hay jeans disponibles ahora.',
    },
    slots: {
      empty: 'Sin elegir',
      remove: 'Quitar',
    },
    viewer: {
      label: 'Vista previa visual aproximada',
      front: 'Frente',
      back: 'Espalda',
      rotate: 'Girar',
      reset: 'Restablecer',
      webglFailed: 'Tu dispositivo no puede mostrar el personaje 3D. Puedes armar y comprar tu outfit con las fotos.',
      loading: 'Preparando al vampiro',
    },
    summary: {
      title: 'Tu outfit',
      count: 'piezas',
      total: 'Total',
      add: 'Añadir outfit al carrito',
      continue: 'Seguir comprando',
      soldOut: 'Agotado',
      approximate: 'La figura es una vista aproximada, no un probador.',
    },
    sizes: {
      title: 'Tu outfit está listo',
      subtitle: 'Elige tu talla para cada pieza.',
      select: 'Selecciona tu talla',
      confirm: 'Confirmar y añadir al carrito',
      cancel: 'Cancelar',
      missing: 'Falta elegir talla en algunas piezas.',
      soldOut: 'Una pieza se agotó. Quítala para continuar.',
      unavailable: 'Esa talla ya no está disponible. Elige otra.',
      added: 'Outfit añadido al carrito',
      partial: 'Se añadieron solo algunas piezas. Revisa tu carrito.',
      failed: 'No pudimos añadir el outfit. Intenta de nuevo.',
      viewCart: 'Ver carrito',
      noSize: 'Unitalla',
    },
    fallback: {
      title: 'Outfit sin 3D',
      note: 'Tu navegador no admite el personaje 3D, pero puedes armar y comprar igual.',
    },
    badges: {
      HIGH: '',
      MEDIUM: 'Vista aproximada',
      LOW: 'Vista de color',
      UNAVAILABLE: 'Sin vista',
    },
  },
  en: {
    label: 'New',
    title: 'Build your fit',
    titleEn: 'Build your fit',
    intro: 'Mix real pieces on our vampire. Rotate, swap and take it all.',
    categories: {
      tops: 'Tee',
      bottoms: 'Jeans',
    },
    empty: {
      tops: 'No tees available right now.',
      bottoms: 'No jeans available right now.',
    },
    slots: {
      empty: 'Not set',
      remove: 'Remove',
    },
    viewer: {
      label: 'Approximate visual preview',
      front: 'Front',
      back: 'Back',
      rotate: 'Rotate',
      reset: 'Reset',
      webglFailed: 'Your device cannot show the 3D character. You can still build and buy your fit from the photos.',
      loading: 'Waking the vampire up',
    },
    summary: {
      title: 'Your outfit',
      count: 'pieces',
      total: 'Total',
      add: 'Add outfit to cart',
      continue: 'Continue shopping',
      soldOut: 'Sold out',
      approximate: 'The figure is an approximate preview, not a fitting tool.',
    },
    sizes: {
      title: 'Your fit is ready',
      subtitle: 'Pick a size for each piece.',
      select: 'Select your size',
      confirm: 'Confirm and add to cart',
      cancel: 'Cancel',
      missing: 'Pick a size for every piece.',
      soldOut: 'A piece just sold out. Remove it to continue.',
      unavailable: 'That size is no longer available. Pick another.',
      added: 'Outfit added to cart',
      partial: 'Only some pieces were added. Check your cart.',
      failed: 'We could not add the outfit. Try again.',
      viewCart: 'View cart',
      noSize: 'One size',
    },
    fallback: {
      title: 'Outfit without 3D',
      note: 'Your browser cannot show the 3D character, but you can still build and buy.',
    },
    badges: {
      HIGH: '',
      MEDIUM: 'Approximate view',
      LOW: 'Color view',
      UNAVAILABLE: 'No view',
    },
  },
};

export type OutfitCopy = typeof outfitCopy.es;

export function getOutfitCopy(lang: Lang | string | null | undefined): OutfitCopy {
  return outfitCopy[lang === 'en' ? 'en' : 'es'];
}
