# Arquitectura del configurador — ARMA TU OUTFIT / BUILD YOUR FIT

Documento técnico del módulo `storefront/`. Describe lo que el código **hace hoy**; lo
planeado está marcado explícitamente como futuro.

## 1. Resumen y ruta

Combina una prenda superior y una inferior reales del catálogo sobre un avatar 3D estilizado
y añade el conjunto al carrito como piezas normales.

| Aspecto | Valor real |
| --- | --- |
| Ruta ES (canónica) | `/outfit` |
| Ruta EN (alias) | `/build-your-fit` |
| Archivo canónico | `src/pages/outfit.astro` |
| Definición | `src/lib/routes.ts:56` → `outfit: { es: '/outfit', en: '/build-your-fit' }` |
| Shim de alias | `src/pages/[...alias].astro` (registra la URL EN en Vercel; rewrite o 404) |
| Render | `prerender = false` (SSR; catálogo y stock se resuelven por request) |

El alias inglés no tiene página propia: el middleware llama
`aliasToCanonical('/build-your-fit')` y hace `context.rewrite('/outfit')`, conservando la URL.
Al entrar por el alias fija `locals.lang = 'en'` (`cameFromAlias`), así que se sirve en inglés
sin redirección. Existe además `src/pages/[...alias].astro` (shim sin markup) que hace el mismo
`Astro.rewrite` para que Vercel registre las URLs inglesas como rutas reales; si el alias no
coincide, responde 404. Los enlaces internos usan `localize(lang, 'outfit')` (servidor) y
`route('outfit')` (navegador).

## 2. Decisiones técnicas

- **Astro SSR sin React.** HTML de plantilla + un script de módulo; el estado vive en
  `builder.ts`. Sin islas React ni hidratación de framework.
- **Three.js cargado en diferido, solo en cliente.** `builder.ts` hace
  `await import('../../components/outfit/viewer')` al arrancar; `viewer.ts` importa `three`.
  Three no viaja al resto de la tienda ni al bundle de otras páginas.
- **Sin dependencias de pago.** Segmentación y texturas con Canvas API y heurísticas propias;
  ningún servicio de IA de terceros.
- **Control orbital propio.** `OutfitViewer` implementa arrastre con `pointer` y zoom con
  `wheel`, sin `OrbitControls` de `three/examples`.
- **Sin OBJ/GLB.** Geometría procedural (`BoxGeometry`, `TorusGeometry`) en `avatar.ts`; no
  se descargan modelos externos.

## 3. Dependencias añadidas

Declaradas en `storefront/package.json` (rangos tal cual figuran):

| Paquete | Versión | Uso |
| --- | --- | --- |
| `three` | `^0.170.0` | Renderer, escena, materiales y texturas |
| `@types/three` | `^0.170.0` | Tipos (devDependency) |

No se añadió nada más para el módulo. Las pruebas usan `vitest` y `happy-dom`, ya presentes.

## 4. Estructura de componentes y módulos

| Archivo | Responsabilidad |
| --- | --- |
| `src/pages/outfit.astro` | Página SSR: `loadOutfitCatalog(lang)` + `OutfitBuilder`. |
| `src/pages/[...alias].astro` | Shim de rutas EN: `aliasToCanonical` + `Astro.rewrite` o 404. |
| `src/components/outfit/OutfitBuilder.astro` | Markup (listado, canvas, resumen, modal de talla) y `<script>` que importa `builder.ts`. Catálogo en `<script type="application/json" id="outfit-catalog">`. |
| `src/components/outfit/viewer.ts` | `OutfitViewer`: renderer, cámara, luces, órbita propia, auto-giro, idle, `visibilitychange`, `setGarment`, `setView`, `dispose`, `webglAvailable()`. |
| `src/lib/outfit/builder.ts` | Controlador DOM: selección, tabs, `paint()`, modal de tallas, `addToCart`, arranque diferido del viewer, fallback sin WebGL. |
| `src/lib/outfit/types.ts` | Contratos: `GarmentAsset`, `GarmentAssetProvider`, `OutfitProduct`, `OutfitVariant`, `SavedOutfit`. |
| `src/lib/outfit/manifest.ts` | `classifyView`, `isFlashShot`, `categoryToGarment`, `buildManifest`, `confidenceLevel`. |
| `src/lib/outfit/segment.ts` | Pipeline Canvas: `toWorkingImage`, `estimateBackground`, `floodFromEdges`, `boundingBox`, `fabricColor`, `segment`, `composePanel`, `buildTopTexture`, `buildBottomTextures`. |
| `src/lib/outfit/provider.ts` | `ProceduralWebGarmentProvider` (real), `PreprocessedAIGarmentProvider` (stub), caché, `loadImage`. |
| `src/lib/outfit/state.ts` | Lógica pura comercial: `summarize`, `availableSizes`, `needsSizeChoice`, `variantForSize`, `validatePurchase`, `saveOutfit`/`loadOutfit`, `reconcileOutfit`. |
| `src/lib/outfit/catalog.ts` | `loadOutfitCatalog`: adapta `getProducts`/`getCategories` a `OutfitProduct[]`. |
| `src/lib/outfit/copy.ts` | Textos ES/EN (`outfitCopy`, `getOutfitCopy`), misma forma de claves. |
| `src/lib/outfit/avatar.ts` | Escena: `buildVampire`, `buildTshirt`, `buildJeans`, `textureFromUrl`, `disposeGroup`. |

Regla de separación: `types`, `manifest`, `segment`, `state` y `catalog` son puros (o solo
Canvas) y se prueban con Vitest. Solo `viewer.ts` crea un `WebGLRenderer`; `avatar.ts` solo
construye `THREE.Group`.

## 5. Contratos de activos visuales

`GarmentAsset` describe **cómo se ve** la prenda, no cuánto cuesta: `productId`, `category`,
`zone`, `geometry` (`'t-shirt' | 'jeans'`), `version`, `origin`
(`'procedural-web' | 'preprocessed-ai' | 'manual'`), `sourceImages`, `textures` (`front`,
`back`, `legLeft`, `legRight`, `side`, mangas), `baseColor`, `confidence`
(`HIGH | MEDIUM | LOW | UNAVAILABLE`), `size`, `scale`, `modelUrl` opcional, `generatedAt`.

`GarmentAssetProvider` es la interfaz única:

```ts
resolve(input: GarmentResolveInput, signal?: AbortSignal): Promise<GarmentAsset | null>
```

- **`ProceduralWebGarmentProvider`** — implementado. Texturas Canvas desde las fotos reales
  (`TEXTURE_SIZE = 512`, trabajo a `1024`). Si el canvas no puede leer píxeles (CORS) o falla
  la carga, devuelve `textures: {}`, `baseColor` de respaldo y `confidence: 'LOW'`; nunca
  rompe la compra.
- **`PreprocessedAIGarmentProvider`** — stub. `resolve()` lanza
  `«aún no está implementado (fase futura)»`, reservando el hueco para un proveedor
  preprocesado sin tocar carrito, selector ni interfaz.

## 6. Flujo de procesamiento

`segment.ts`, en orden:

1. **Normalización** — `toWorkingImage(img, max)` escala el lado mayor a `TARGET = 600`
   (el provider usa `TEXTURE_SIZE * 2 = 1024`) y extrae `ImageData`.
2. **Fondo por esquinas** — `estimateBackground` promedia cuatro parches del 10 % del lado. Si
   difieren más de `BG_TOLERANCE = 34` (euclidiana), el fondo **no es uniforme**.
3. **Flood fill desde bordes** — `floodFromEdges` marca como fondo (0) todo píxel conectado al
   borde con color cercano al fondo; no toca huecos internos.
4. **Color de tela** — `fabricColor` ordena muestras por luminancia y promedia la banda
   35 %–75 %, descartando brillos del estampado y sombras.
5. **Recorte** — `boundingBox` obtiene la caja; `composePanel` la encaja cuadrada con 6 % de
   margen y borde suavizado.
6. **Plantilla** — `buildTopTexture` pinta el color de tela y superpone el panel (torso);
   `buildBottomTextures` parte el panel por la mitad vertical y **conserva cada pierna por
   separado**, para no espejar un estampado asimétrico.

**Por qué NO se borran píxeles blancos sueltos:** una playera negra puede tener estampados
blancos, y un filtro por color los destruiría. Solo se elimina lo conectado al borde que
coincide con el fondo, así el estampado interior sobrevive intacto.

Si `uniform === false`, `segment` devuelve la máscara completa, `confidence: 0.35` y la foto
sin recorte; el activo degrada a `LOW` y la UI lo marca como vista de color.

## 7. Estrategias de caché

- **Map en memoria** (`provider.ts`): clave `` `${productId}:${geometry}:v${ASSET_VERSION}` ``
  (`ASSET_VERSION = 1`). Un cambio de algoritmo exige subir la versión para invalidar.
  `clearAssetCache()` vacía todo.
- **AbortController por slot** (`viewer.ts`): `setGarment` aborta el controlador anterior
  antes de procesar el nuevo. Tras `await`, si `signal.aborted` o
  `slots[slot].controller !== controller`, el resultado se descarta: una selección rápida no
  pinta una prenda obsoleta encima.
- **Pausa por visibilidad**: `document.visibilitychange` actualiza `visible`; el bucle
  `requestAnimationFrame` sigue vivo pero retorna sin renderizar cuando la pestaña está
  oculta. Además se respeta `prefers-reduced-motion` (sin auto-giro ni idle).
- **Sin caché persistente**: no hay `localStorage` de texturas; solo la selección
  (`dsp_outfit`, versión 1) se guarda y se reconcilia contra el catálogo actual.

## 8. Integración comercial

- **Catálogo:** `loadOutfitCatalog(lang)` reutiliza `getProducts`/`getCategories` de Supabase
  (tenant real); no hay catálogo paralelo. Reduce cada fila a `OutfitProduct`, toma variantes
  con `liveVariants`, stock con `cardStockState` y precio con `demoPrice`, igual que la tienda.
  Ordena fotos prefiriendo sin flash y vista frente → espalda.
- **Carrito:** `builder.ts` valida con `validatePurchase` y llama `addToCart` con
  `variantId`, `productId`, `slug`, `name`, `variantName`, `price`, `qty: 1`, `image`, `size`
  y `color`; después navega a `route('cart')`.
- **Precio:** el total mostrado (`summarize`) es solo informativo. `/api/checkout` recibe
  únicamente `{ variantId, qty }` y `priceItems()` recalcula importes desde `product_variants`
  en la base de datos. **El 3D nunca es fuente de precio ni de stock**: `GarmentAsset` no
  contiene importes.

## 9. Limitaciones detectadas

- **Fondo no uniforme** (persona, estudio, calle) → no se separa; confianza `LOW`: se pinta
  con el color de tela estimado y la UI lo etiqueta («Vista de color»).
- **Camisas sin foto de espalda en el seed.** El proveedor deja `textures.back` en `null`;
  `buildTshirt` usa tela lisa atrás y **nunca repite el frente**.
- **Sin calzado real.** Los pies son cajas decorativas (`0x0c0c10`), sin producto ni textura.
- **Intensidad de estampado aproximada.** El color sale de una banda de luminancia; el
  reflextivo/neón real no se reproduce con exactitud.
- **Sin probador real**: la UI lo declara (`summary.approximate`).
- **CORS**: sin `crossOrigin` legible se cae a color plano `LOW`.

## 10. Productos procesados / aproximados / que requieren mejores activos

Estado real según `scripts/seed_dsp_products.sql` y `public/img/`.

| Producto (slug) | Fotos existentes | Representación |
| --- | --- | --- |
| `camisa-dsp-v3-azul-acero` (DSP-01) | `01-frente`, `02-frente-flash` | Procesado (frente); espalda lisa |
| `camisa-dsp-v3-aurora` (DSP-02) | `01-frente`, `02-frente-flash` | Procesado (frente); espalda lisa |
| `camisa-dsp-v3-violet` (DSP-05) | `01-frente` | Aproximado (solo frente) |
| `camisa-dsp-v3-crimson` (DSP-06) | `01-frente` | Aproximado (solo frente) |
| `camisa-dsp-v3-jade` (DSP-07) | `01-frente` | Aproximado (solo frente) |
| `jeans-gris-metalico` | `01-frente`, `02-espalda`, `03`, `04-flash` | Procesado (frente y espalda) |
| `jeans-morado-reflectivo` | `01-frente`, `02-espalda`, `03`, `04-flash` | Procesado (frente y espalda) |
| `jeans-naranja-reflextivo` | `01-frente`, `03-frente-flash` | Aproximado (sin espalda) |

**Requieren mejores activos:** las tres camisas con una sola foto (Violet, Crimson, Jade) para
tener espalda; los jeans naranja para tener toma trasera; y en general cualquier foto con fondo
no uniforme, que hoy degrada a `LOW`.

## 11. Resultados de pruebas

Verificado en este repositorio:

```text
npx vitest run outfit
  Test Files  5 passed (5)
       Tests  43 passed (43)

npx vitest run
  Test Files  47 passed (47)
       Tests  285 passed (285)

npm run build
  Server built in 9.18s · Complete!
```

Los 5 archivos del módulo son `outfit-copy`, `outfit-manifest`, `outfit-routes`,
`outfit-segment` y `outfit-state`. Los dos últimos corren con `@vitest-environment happy-dom`:
la segmentación construye `WorkingImage` a mano (sin `createCanvas`) y el estado usa un
`localStorage` simulado.

## 12. Roadmap de IA (futuro, no implementado)

Nada de esto está en el código actual; se documenta como dirección y como hueco reservado por
`PreprocessedAIGarmentProvider` y `GarmentAsset`.

- **Segmentación semántica** (SAM 2 u otro modelo) para separar prenda de fondos no uniformes.
- **Remoción de fondo** de calidad fotográfica en preproceso, fuera del navegador.
- **UV maps** por prenda para mapear texturas sobre geometría real en lugar de paneles.
- **ONNX Runtime / Transformers.js** como *alternativas futuras* para inferencia en cliente;
  hoy no se usan.
- **GLB / WebGL** con modelos reales (el contrato ya prevé `modelUrl`).
- **WebP / KTX2** para texturas comprimidas y menor peso de transferencia.

## 13. Cómo añadir nuevos productos

1. **Categoría:** debe caer en `camisas|playera|shirt|tee` (slot `tops`) o
   `jean|denim|pantal` (slot `bottoms`); `categoryToGarment` y `OUTFIT_SLOTS` usan esas regex.
   Una categoría nueva (accesorios, gorras) no se viste.
2. **Fotos** en `product_images` con nombres reconocibles:
   `/img/camisas/camisa-<x>-01-frente.jpg`, `/img/jeans/<color>/<color>-01-frente.jpg`;
   añadir `-02-espalda`, `-03-frente-flash`, `-04-espalda-flash` si existen. El clasificador
   lee `frente/front`, `espalda/back`, `lateral/side`, `detalle/detail` y `flash` (`no_flash`
   excluido). Sin coincidencia la vista queda `unknown` con confianza 0.25.
3. **Fondo uniforme**: es lo que permite el flood fill. Persona o calle produce `LOW`.
4. **Variantes y stock:** `product_variants` con `size` (o `NULL` para Unitalla), `color`,
   `price` y `stock > 0`. `availableSizes` solo ofrece tallas con stock y `needsSizeChoice`
   pide talla cuando existe al menos una.
5. **Slug** obligatorio: el carrito y los enlaces usan `/producto/<slug>` ↔ `/product/<slug>`.
6. Script SQL **idempotente** y cierre con `NOTIFY pgrst, 'reload schema';`.

## 14. Reutilización por WildForgeLabs

El módulo separa **mascota** (`avatar.ts`: paleta y geometría del vampiro) de **negocio**
(`catalog`, `state`, `builder`, `copy`). `AvatarConfig` documenta que es «encapsulable en
`BrandAvatarConfig`»: otra marca solo aporta su `AvatarConfig` y sus `buildTshirt`/`buildJeans`
(reutilizables), sin tocar carrito ni catálogo.

Sustituir el proveedor cuesta lo mismo: implementar `GarmentAssetProvider` y pasarlo a
`OutfitViewer` deja intactos `state.ts`, `catalog.ts` y `builder.ts`, porque el contrato
comercial (`OutfitProduct`, `OutfitVariant`) no menciona Three.js ni texturas.
