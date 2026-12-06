# UX/UI del carrito y checkout

Guía de replicación del flujo de compra del storefront: qué ve el usuario,
qué aviso recibe, dónde aparece, cuánto dura y qué lo dispara.

Referencia de implementación:

| Pieza | Archivo |
|---|---|
| Estado del carrito + eventos | `storefront/src/lib/cart.ts` |
| Aviso flotante global | `storefront/src/lib/flash-toast.ts` + `.dsp-flash` en `global.css` |
| Validación / botón ocupado / pulso | `storefront/src/lib/ux.ts` + clases `.dsp-*` |
| Diálogo de confirmación | `storefront/src/lib/dialog.ts` + `.dsp-dialog*` |
| Header, mini paneles y drawer | `storefront/src/components/store/StoreDrawer.astro` |
| Ficha de producto | `storefront/src/pages/producto/[slug].astro` |
| Tarjeta de catálogo | `storefront/src/components/product/ProductCard.astro` |
| Favoritos | `storefront/src/pages/favoritos.astro` |
| Página de carrito | `storefront/src/pages/carrito.astro` |
| Checkout | `storefront/src/components/checkout/CheckoutPage.astro` |
| Confirmación | `storefront/src/components/order/OrderConfirmation.astro` |
| Precios / envío | `storefront/src/lib/pricing.ts`, `shipping.ts`, `settings.ts` |
| APIs | `src/pages/api/checkout.ts`, `api/shipping/quote.ts`, `api/coupon.ts` |

Rutas:

- Registrados: `/checkout` y `/confirmacion` (privadas).
- Invitados: `/invitado/checkout` y `/invitado/confirmacion` (públicas).
- El middleware redirige `/checkout` sin sesión a `/entrar?next=...`.
- La página de carrito decide el CTA con `Astro.locals.user`; el drawer con
  `Astro.locals.isAuthenticated`.

---

## 1. Principios que sostienen toda la experiencia

1. **El servidor es la única verdad del dinero.** El navegador manda solo
   `variantId` + `qty`; el precio, el envío y el cupón se recalculan en
   `/api/checkout`. Lo que se ve en el carrito es referencial y se refresca
   contra la base de datos (`refreshCartPrices`).
2. **Una acción, una confirmación.** Añadir, quitar, mover cantidades o guardar
   un favorito producen un aviso breve; no se abre un panel ni se bloquea la
   página para confirmar algo trivial.
3. **Una sola forma de avisar.** Todo el feedback de acciones pasa por
   `showFlashToast` (centro de la pantalla) o por los bloques inline ya
   definidos. No hay toasts diminutos distintos por página.
4. **Una sola espera visible.** Los esqueletos usan `.shimmer` y copian la forma
   final. Los botones en vuelo usan `busy()` y el pago usa un overlay de
   transición. Nada de textos "Cargando..." sin forma.
5. **Nada de doble render.** En el carrito se pinta una vez, cuando los precios
   ya están; si Supabase tarda, un fallback de 1.5 s pinta lo local.
6. **La mirada va al problema.** Si falta un campo, se sacude el control, se le
   pone anillo rojo y el mensaje aparece debajo. El foco salta al primer campo
   inválido.
7. **Sin grises.** Bordes y textos usan blanco con opacidad, negro o los colores
   de marca (oro `#FFE28A`). El rojo `#ff5c5c` se reserva para errores.
8. **Copy localizado en servidor.** `getCopy(lang)` arma un objeto `ui` que se
   serializa en `<script type="application/json" id="...">` y el navegador lee
   con `uiText(key)`. El navegador nunca escribe textos nuevos a mano.
9. **Movimiento opcional.** Todo respeta `prefers-reduced-motion`; las
   animaciones se apagan, pero el anillo y el mensaje de error permanecen.

---

## 2. Modelo del carrito y sincronización

### 2.1 Forma del artículo

```ts
interface CartItem {
  variantId: string;
  productId: string;
  slug?: string | null;      // ruta pública /producto/<slug>
  name: string;
  variantName: string;       // "M · Negro"
  price: number;             // referencial; se refresca
  qty: number;               // 1..99
  image?: string;
  size?: string | null;
  color?: string | null;
}
```

- Clave de `localStorage`: `dsp_cart`.
- Clave auxiliar de sincronización: `dsp_cart_sync`.
- Canal entre pestañas: `dsp:cart`.
- Evento interno: `cart:updated` con `detail = getCart()`.
- El dinero se muestra con `formatMXN` (alias histórico): dos decimales y
  separador de miles en formato `en-US`, p. ej. `$1,234.00`.
- Marcas efímeras: `lastAdded` y `lastRemoved` (nombre, variante, imagen).
  - `takeLastAdded()` / `takeLastRemoved()` las consumen y las vacían.
  - Solo existen en la pestaña que hizo la acción. Por eso un cambio recibido
    de otra pestaña repinta sin lanzar un toast falso.
- `startCartSync()` abre `BroadcastChannel` y escucha `storage`. Es idempotente
  y se llama una vez por página.
- `saveCart()` escribe, avisa a las otras pestañas y emite `cart:updated`.
- `addToCart()` suma cantidad si la variante ya existe; no reemplaza nombre ni
  precio. Deja `lastAdded`.
- `removeFromCart()` quita la variante y deja `lastRemoved`.
- `updateQty()` limita entre 1 y 99.
- `clearCart()` guarda `[]` (se usa al confirmar un pedido pagado).

### 2.2 Refresco contra el servidor

`refreshCartPrices()` consulta `product_variants` + `products` y:

- Actualiza nombre, slug, variante, precio, talla, color e imagen.
- Devuelve en `removed` las piezas cuya variante o producto ya no existe, está
  borrado o inactivo.
- Guarda solo si algo cambió.
- Si Supabase falla, devuelve el carrito local intacto.

El carrito no bloquea por stock: valida existencia y vigencia del producto. El
servidor tampoco reserva stock en `priceItems`; el stock se usa para la UI de la
ficha y las tarjetas, no como candado de compra.

### 2.3 Flujo de eventos

```text
addToCart / updateQty / removeFromCart
        │
        ├─ escribe localStorage
        ├─ BroadcastChannel → otras pestañas → cart:updated
        └─ cart:updated (esta pestaña)
                 ├─ StoreDrawer: toast + bump del badge
                 ├─ /carrito: repinta filas y totales
                 ├─ /checkout: repinta resumen, desmonta pago y re-cotiza
                 └─ mini paneles: repintan contenido
```

### 2.4 Protección contra avisos duplicados

`StoreDrawer` escucha `cart:updated` y decide si muestra toast comparando una
**firma** del carrito:

```ts
items.map(i => `${i.variantId}:${i.qty}`).sort().join('|')
```

- Si la firma no cambió (solo cambió un precio, por ejemplo), no hay aviso.
- `refreshCartPrices()` no dispara "añadido" ni "eliminado".
- Los marcadores `lastAdded` / `lastRemoved` se consumen siempre.
- `cartToastMuteUntil` silencia el aviso global durante 900 ms cuando se añaden
  varias piezas de golpe y la página muestra un único toast resumen.

---

## 3. Entradas al carrito

### 3.1 Ficha de producto (`/producto/<slug>`)

El usuario elige talla y color. Si solo hay una opción, se preselecciona.

Al pulsar **Agregar al carrito**:

1. Si faltan tallas: se sacuden todos los botones de talla en cascada
   (`nudgeGroup`, 45 ms entre uno y otro), se pinta debajo del CTA
   `Selecciona una talla` y no se añade nada.
2. Si falta color: igual, con `Selecciona un color`.
3. Si la combinación no existe: se sacude el grupo de tallas y se pinta
   `Combinación no disponible`.
4. Elegir talla o color oculta el aviso pendiente al instante.
5. Si todo está bien:
   - `addToCart(...)` con la imagen visible en la galería.
   - El botón recibe `confirm()`: pulso dorado de 900 ms.
   - El toast global de "Producto añadido al carrito" lo emite `StoreDrawer`
     desde `cart:updated`; la ficha no lo duplica.
   - El contador del header salta (`dsp-bump`).

La ficha no muestra un texto inline de éxito: la confirmación es el pulso del
botón + el toast + el contador.

**Barra fija de móvil**

- Precio + botón "Agregar al carrito" siempre al alcance del pulgar.
- Se oculta cuando el CTA real ya está visible (`IntersectionObserver`,
  `threshold: 0.4`).
- Si falta talla/color, no añade: hace scroll suave al selector.
- Si ya hay talla, dispara el mismo botón real (una sola ruta de compra).

**CTA secundario**

El enlace con apariencia de "Ver mi carrito" hoy navega directo a
`/checkout` o `/invitado/checkout` según `data-auth`. Es una decisión
deliberada del código, aunque la etiqueta pueda confundir.

### 3.2 Tarjeta de producto (catálogo)

La tarjeta entera es un enlace a la ficha. El botón de carrito de la tarjeta
es un quick-add:

- **Una sola variante comprable:** añade directo, sin abrir nada.
- **Varias variantes:** abre un panel flotante sobre la imagen con las tallas
  disponibles y un botón "Cancelar". Al elegir talla, añade y cierra el panel.
- **Agotado:** el botón no se muestra (`canQuickAdd` exige stock).
- No hay texto de éxito local: el toast global y el contador hacen el trabajo.

### 3.3 Favoritos (`/favoritos`)

Cada tarjeta abre un flujo dentro de la propia tarjeta:

1. "Agregar al carrito" → aparecen tallas.
2. "Aceptar" valida talla; si hay varios colores, pide color.
3. Luego pide cantidad (1 a 5, limitada por stock).
4. "Agregar al carrito" añade y muestra un toast contextual:
   - `Ya está en tu carrito` si la misma variante ya estaba.
   - `Ya tienes esta pieza en otra talla` si hay otra variante del producto.
   - `Producto añadido al carrito` si es nueva.
5. La tarjeta vuelve a su estado inicial.

La página de favoritos dispara su toast contextual justo después de
`addToCart`; el listener global también alcanza a pintar el genérico, pero el
contextual lo reemplaza en la misma llamada. Visualmente se ve un solo toast.

Los errores de talla/color se muestran inline (`data-flow-msg`, `role="alert"`)
y el grupo correspondiente se sacude con `nudge`.

### 3.4 Mini favoritos del header

- "Añadir al carrito" en una pieza abre un selector de talla + cantidad
  dentro del mini panel.
- Si no hay talla elegida, se pinta `Elige la talla primero` y se sacude el
  `<select>`.
- "Añadir todo al carrito" abre el selector en todas las piezas visibles;
  valida todas antes de agregar.
- Al confirmar, se agregan las piezas y se muestra **un solo** toast con hasta
  tres nombres y `(+N)` si hay más. El toast global de cada pieza se silencia
  con `cartToastMuteUntil`.
- "Carrito nuevo con estos" reemplaza el carrito; el botón pasa a
  `Añadiendo…`, luego `Añadidas N` o `Nada disponible`, y vuelve a su texto a
  los 1.6 s. El toast es `Carrito nuevo listo` o `Nada disponible`.

---

## 4. Aviso flotante global (toast)

Implementación: `showFlashToast(title, { detail, tone })`.

### 4.1 Comportamiento

- Nodo único por página: `#dsp-flash-toast`, creado en `document.body`.
- Posición: fija, centrada horizontal y verticalmente (`top/left: 50%`),
  `z-index: 130`, por encima de paneles y drawer.
- Fondo negro, borde dorado de 2 px, icono en caja dorada translúcida.
- Título blanco; detalle en oro, una sola línea con ellipsis.
- `role="status"`, `aria-live="polite"`, `aria-atomic="true"`.
- No bloquea la página (`pointer-events: none`).
- Aparece con `opacity/transform` de 0.22 s y se va solo a los **2600 ms**.
- Si se dispara otra vez, se reinicia la animación y el temporizador; no se
  apilan varios toasts.
- El texto llega ya traducido; el detalle se escapa antes de entrar en
  `innerHTML`.
- `tone` decide el icono:
  - `cart`: carrito.
  - `wish`: corazón (relleno).
  - `info`: círculo informativo.

### 4.2 Cuándo se usa

- Añadir o quitar del carrito.
- Añadir o quitar de favoritos.
- Cambiar cantidad desde el mini carrito (`Cant. N` + nombre).
- Acciones masivas de favoritos.
- Errores suaves de acciones del mini panel (`No se pudo completar...`).
- Aviso "Nada disponible".

### 4.3 Lo que NO hace

- No se usa para errores de formulario del checkout: esos van inline o en
  banners para que no desaparezcan antes de leerse.
- No confirma un cambio remoto de otra pestaña: la marca de "añadido" solo
  existe en la pestaña que lo hizo.
- No confirma el vaciado del carrito al pagar: `clearCart()` no deja
  `lastAdded`/`lastRemoved`, así que la firma cambia pero no hay toast.

---

## 5. Mini paneles del header y drawer

### 5.1 Header

- Dos iconos: favoritos y carrito, cada uno con badge numérico
  (`#wish-count`, `#cart-count`). El badge se oculta en 0.
- Al hacer clic, navegan a `/favoritos` o `/carrito`; no abren el drawer.
- En dispositivos con hover (`hover: hover and pointer: fine`), al pasar el
  mouse se abre un mini panel:
  - Ancho 348 px, borde blanco/dorado, fondo casi negro.
  - Muestra hasta 3 piezas.
  - Carrito: miniatura, nombre, variante, precio, stepper y quitar; subtotal;
    "Finalizar compra"; "Ver carrito completo".
  - Favoritos: miniatura, nombre, precio; "Abrir pieza", "Añadir al carrito",
    quitar, "Añadir todo al carrito", "Carrito nuevo con estos", "Ver todos".
  - Invitado con favoritos: aviso para iniciar sesión y no perderlos al
    cambiar de dispositivo.
  - Un "puente" invisible de 14 px evita que el panel se cierre al mover el
    mouse del icono al panel.
  - Al hacer clic en el icono se marca `.is-leaving` para que el panel no
    parpadee durante la navegación.
  - El foco de teclado también mantiene el panel abierto.
- En táctil no hay hover: los iconos navegan a las páginas completas.

### 5.2 Drawer completo

- Existe `#drawer` con pestañas Carrito/Favoritos, backdrop, panel lateral,
  bloqueo de scroll, Escape, foco devuelto al disparador y `aria-modal`.
- Se abre con el evento `store:open` (lo usa el menú móvil).
- Comparte la misma lógica de carrito: stepper, quitar, subtotal, aviso de
  envío gratis y CTA.
- **Hoy convive con los mini paneles.** Si se replica, se puede elegir uno de
  los dos sistemas; el toast global debe seguir montado en el layout.

### 5.3 Acciones del mini carrito

- `+`: suma uno, actualiza total, badge y lanza toast `Cant. N` + nombre.
- `−`: resta uno; si llega a 0, desvanece la fila 200 ms y quita la pieza.
- Quitar: desvanece la fila y quita; el toast de "eliminado" lo emite el
  listener global.
- Quitar un favorito: baja opacidad y deshabilita el botón mientras espera;
  si falla, restaura y avisa `No se pudo completar, intenta otra vez`.

---

## 6. Página `/carrito`

### 6.1 Render inicial sin saltos

- El servidor entrega:
  - `ui` (textos) en `#cart-ui`.
  - Reglas de envío en `#cart-rules` (umbral y costo).
  - `checkoutHref` ya resuelto: registrado → `/checkout`; invitado →
    `/invitado/checkout`.
- El HTML inicial muestra:
  - Título "Carrito".
  - Texto `Cargando…` a la derecha.
  - Esqueleto `#cart-loading` con la **misma** rejilla y alturas que el
    contenido real: 3 filas de pieza + caja de resumen.
  - Estado vacío y contenido real ocultos.
  - Carrusel de sugerencias oculto.
- El esqueleto usa `.shimmer` y `aria-hidden="true"`.

### 6.2 Pintado único

1. Se lee el carrito local.
2. `refreshCartPrices()` actualiza precios/disponibilidad.
3. Si hay piezas retiradas, se muestran avisos.
4. `paint()` renderiza una sola vez y arranca la sincronización.
5. Un temporizador de **1500 ms** pinta el carrito local aunque Supabase no
   responda. Nunca se queda el esqueleto para siempre.

El detalle importante: `refreshCartPrices()` emite `cart:updated`, pero el
listener de repintado se registra **después** de `paint()`. Así no se pinta dos
veces ni parpadean las fotos.

### 6.3 Estados

- **Vacío:** título, texto "Encuentra tu próxima pieza del drop", CTA dorado a
  la tienda; se oculta la barra móvil.
- **Con piezas:**
  - Resumen superior: `N producto(s)`.
  - Filas con miniatura 64/72 px, nombre, variante, botón de quitar, stepper
    −/+ y total de línea.
  - En móvil la fila se reordena en dos líneas; en desktop es una sola.
  - Quitar: la fila se desvanece y se desplaza 14 px durante 220 ms antes de
    desaparecer. El usuario ve **qué** se borró.
  - Decrementar desde 1 quita la pieza.
- **Sugerencias:** carrusel "Por si te sirve" aparece junto con el estado real,
  no antes, para no empujar el layout.

### 6.4 Resumen y envío gratis

- Subtotal, envío y total en la caja lateral (sticky en desktop).
- El envío de esta página es una **estimación con la tarifa plana** de
  `store_settings`; el monto real se cotiza en el checkout. Al inicio el texto
  es `Calculado al pagar`; al renderizar se muestra `Gratis` o `$costo`.
- Barra de progreso dorada:
  - `Ya tienes envío gratis ✓` al llegar al umbral.
  - `Te faltan $X para envío gratis` si no.
  - En modo demo el envío siempre es gratis y la barra se oculta.
- Línea "Envío gratis desde $150 USD" (valor real del panel).
- Nota "Piezas producidas bajo pedido · 2 a 3 semanas".

### 6.5 Cupón

- Input + botón "Aplicar".
- Enter en el input dispara el botón.
- Mientras valida: botón deshabilitado y texto `…`.
- Se llama a `POST /api/coupon` con código, subtotal local e idioma.
- Éxito: guarda el código en `sessionStorage` (`dsp_coupon`) y pinta
  `−$X` en oro.
- Fallo: pinta el mensaje del API o `Ese cupón no existe.` en rojo.
- Error de red: `No se pudo validar el cupón. Intenta otra vez.` en rojo.
- El descuento real se recalcula en `/api/checkout`; el preview del carrito no
  se cobra.

### 6.6 Barra fija de móvil

- Total estimado (subtotal + envío de tarifa plana) + CTA "Ir al pago".
- Aparece solo con piezas.
- Usa `env(safe-area-inset-bottom)` y el layout reserva su alto.
- Mismo `checkoutHref` que el CTA del resumen.

### 6.7 Avisos de piezas retiradas

- Bloque `#cart-notices` arriba de la lista, con borde dorado translúcido.
- Mensaje: `Retiramos piezas que ya no están disponibles. (N): nombres`.
- No hay botón de cerrar; permanece durante la visita.

### 6.8 Sincronización

- `startCartSync()` + `cart:updated` hacen que cualquier cambio en otra pestaña
  repinte filas, totales y barra móvil sin recargar.
- El contador del header también se actualiza.

---

## 7. Checkout (`CheckoutPage.astro`)

La misma UI sirve para registrados e invitados. `guest` solo añade la nota de
compra como invitado y el enlace para iniciar sesión.

### 7.1 Estructura visual

- Migas: `Carrito / Finalizar compra`.
- Título, subtítulo "Producción bajo pedido · Pago seguro con Stripe".
- Aviso global `#checkout-alert` (`role="alert"`), oculto por defecto.
- Estado vacío `#checkout-empty` oculto por defecto.
- Rejilla:
  - Formulario 2/3.
  - Resumen 1/3.
  - En móvil el resumen va **primero** y plegado; el formulario va después.
  - En desktop el resumen va al lado y es sticky (`top-28`).
- Resumen Móvil: `<details>` con piezas + total en la línea cerrada; en
  desktop se abre automáticamente (`min-width: 1024px`).
- Barra fija de móvil con total vivo y CTA del paso actual.
- Overlay de pago a pantalla completa al enviar.

### 7.2 Indicador de pasos

- Barra de progreso + tres pestañas: Contacto, Envío, Pago.
- Paso actual: `aria-current="step"`.
- Pasos anteriores: clase `step-done`.
- Pasos futuros: `step-ahead`.
- Barra interna se llena según `step / total`.
- Un `sr-only` con `role="status" aria-live="polite"` anuncia
  "Paso N de 3".
- Se puede navegar con las pestañas:
  - Hacia atrás: sin validar.
  - Hacia adelante: valida cada paso intermedio.
- El indicador es sticky debajo del header.

### 7.3 Paso 1 — Contacto

Campos: nombre, apellido, correo. Prellenados desde `Astro.locals` / `/api/profile`
si están vacíos. Botón "Continuar".

### 7.4 Paso 2 — Envío

Campos: ZIP, ciudad, estado (`select` solo regiones habilitadas), calle,
colonia (opcional), teléfono (obligatorio, FedEx lo pide para la guía), país
(readonly EE. UU.), referencias y notas (obligatorios por operación del taller).

**ZIP primero**

- Al completar 5 dígitos, o al salir con `12345`/`12345-6789`, se consulta
  `/api/zipcode-lookup`.
- Mientras espera, aparece una píldora `.shimmer` dentro del campo y la nota
  `Buscando ciudad y estado…`.
- Si existe: rellena ciudad/estado y avisa
  `Ciudad y estado completados con tu código postal. Puedes corregirlos.`
- Si el estado no está habilitado:
  `Ese código postal pertenece a un estado que no está disponible para envío...`
- Si no existe: limpia **solo** lo autocompletado (lo escrito a mano se
  respeta) y avisa `No encontramos ese código postal...`.
- Nunca bloquea: el cliente puede escribir ciudad y estado a mano.
- Si el ZIP se borra, se limpia lo autocompletado y se permite volver a buscar.

**Cotización de envío**

- Solo aparece si hay FedEx configurado; si no, se usa la tarifa plana.
- Si el envío es gratis, el bloque se oculta y no se cotiza.
- Si el destino no está completo, se muestra la pista
  `Completa código postal y estado para ver las tarifas.` y no se pinta error.
- Al cambiar ZIP/estado/ciudad se espera **500 ms** (debounce) y se cotiza.
- Mientras cotiza: dos bloques `.shimmer` de 56 px.
- Si FedEx devuelve opciones:
  - Se ordenan de menor a mayor precio.
  - Se selecciona la primera por defecto.
  - Cada opción es un radio con nombre, precio y ETA (días o fecha).
  - Si el plazo es de respaldo, se marca `estimado` y se muestra la nota
    `Tarifas estimadas: se confirman al generar la guía.`
- Si no hay opciones después de un intento real:
  `No pudimos cotizar ahora. Aplicamos la tarifa estándar.`
- Respuestas viejas se descartan con un contador de secuencia.
- No se puede continuar mientras hay una cotización en vuelo: banner
  `Cotizando envíos…`.

### 7.5 Validación

- El formulario es `novalidate`: no hay popups nativos.
- Reglas:
  - Requerido: `Este campo es obligatorio.`
  - Email: regex simple; `Escribe un correo electrónico válido.`
  - Teléfono: 10 a 15 dígitos; `El teléfono debe tener 10 dígitos (o incluir lada).`
  - ZIP: `^\d{5}(-\d{4})?$`; `Código postal de 5 dígitos (o 4-6 si es de otro país).`
- Al fallar un campo:
  - Se sacude (`nudge`) y se le pone anillo rojo.
  - Se crea/actualiza `.error-message` debajo, con `.dsp-alert`.
  - El texto es blanco en negritas con subrayado rojo y un `!` palpitante.
- Al intentar avanzar, se valida el paso; el primer campo inválido recibe foco
  y scroll suave al centro.
- Al corregir y salir del campo, el error desaparece.
- En el paso 3, si algo falla, además se muestra el banner
  `Por favor corrige los errores en el formulario.`

### 7.6 Paso 3 — Pago

- Stripe Payment Element embebido (`layout: 'tabs'`).
- Apariencia: tema noche, primario oro, fondo `#050505`, texto blanco,
  `borderRadius: 6px`.
- Antes de montar: overlay de esqueleto con 3 barras `.shimmer` sobre el
  contenedor del Payment Element.
- El botón "Pagar y confirmar" está deshabilitado hasta que Stripe emite
  `ready`.
- Se crea un PaymentIntent al entrar al paso 3, no al pulsar pagar. Así el
  cobro es inmediato.
- `preparePayment()` es idempotente:
  - Firma = carrito + opción de envío + monto + ZIP + estado.
  - Un solo PaymentIntent por combinación.
  - Si cambia el carrito en otra pestaña, se desmonta el pago y se repite.
  - Si ya estaba montado y nada cambió, no se pide otro.
- Si Stripe no está configurado:
  - Se pinta un bloque `#payment-unavailable`.
  - El botón queda deshabilitado.
  - Al cargar se muestra el banner
    `El pago con tarjeta no está disponible en este momento.`

### 7.7 Resumen del pedido

- Miniaturas, nombre, variante × cantidad y total de línea.
- Subtotal, envío y total.
- Mientras cotiza: envío y total muestran `—`.
- Envío gratis: `Gratis`.
- Nota de la opción elegida (servicio y `estimado` si aplica).
- Si `refreshCartPrices()` retira piezas:
  - Se muestra `#checkout-summary-error` con
    `Retiramos N pieza(s) que ya no están disponibles. (nombres)`.
- El resumen se repinta con cada cambio de carrito. Si el cambio viene de
  otra pestaña, se desmonta el Payment Element, se vuelve a cotizar y, si el
  usuario sigue en el paso 3, se prepara un PaymentIntent nuevo: nunca se cobra
  un carrito que ya no es el que se ve.

### 7.8 Envío principal

- El formulario usa `getCart()` en el evento submit; no se queda con una copia
  vieja.
- Si el carrito está vacío: `Tu carrito está vacío. Agrega productos antes de continuar.`
- Si los precios aún se están verificando: `Espera mientras verificamos tu carrito…`
- Si hay una cotización viva: `Cotizando envíos…`.
- Si Stripe no está listo: `Preparando el pago seguro…`.
- Si falta algo: banner + campos.

### 7.9 Pago y transición

1. Se valida todo el formulario.
2. Se asegura el PaymentIntent.
3. Se comprueba que Stripe esté montado y `ready`.
4. Se llama a `busy(payBtn, 'Preparando el pago…')`: el botón queda
   deshabilitado, con spinner y `aria-busy="true"`.
5. Se bloquea el scroll y se muestra el overlay:
   - Spinner.
   - Texto "Pago seguro".
   - `Estamos procesando tu pago de forma segura. No cierres esta ventana.`
   - `role="status"`, `aria-live="assertive"`.
6. `stripe.confirmPayment({ redirect: 'if_required' })`.
7. Éxito: se navega a la confirmación con `order`, `payment_intent` y
   `redirect_status`.
8. Error de Stripe: se oculta el overlay, se restaura el botón y se muestra el
   mensaje de Stripe bajo el Payment Element.
9. Error de red: banner
   `No pudimos conectar con la tienda. Revisa tu conexión e intenta de nuevo.`
10. Si Stripe resolvió sin devolver el PaymentIntent, el overlay se queda
    (Stripe está terminando; no se le pide al usuario tocar nada).

### 7.10 Errores del servidor y casos especiales

- `SHIPPING_CHANGED`:
  - Se muestra el diálogo propio de la tienda (no `window.confirm`):
    - Título: `El envío cambió de precio`
    - Mensaje: `La nueva tarifa es $X (servicio).`
    - Botón: `Aceptar y pagar`
    - Cancelar: `Cancelar`
  - Si acepta, se actualiza la opción, se repinta el resumen y se reintenta el
    pago con `acceptShippingChange = true`.
  - Si cancela, no se cobra.
- `NO_SESSION`:
  - Se guarda el mensaje en `sessionStorage` (`dsp_checkout_error`).
  - Se redirige a `/entrar?next=<ruta actual>`.
- `PAYMENT_UNAVAILABLE` / `PAYMENT_ERROR` / `UNAVAILABLE` / `BAD_REQUEST`:
  - Se traducen con `friendlyError`.
  - Se muestran en el banner superior y en `#pay-error`.
  - El detalle crudo de Stripe solo se agrega en modo demo.
- Errores de cupón: el checkout se corta con `INVALID_COUPON` en vez de cobrar
  de más.

### 7.11 Comportamientos de navegación

- Enter en un campo:
  - En pasos 1–2: avanza si el paso es válido.
  - En paso 3: envía y paga.
- Las secciones ocultas no se desmontan: conservar valores al volver atrás.
- Recargar la página vuelve al paso 1 y pierde los campos escritos; el carrito
  sí persiste.
- La barra móvil dice "Continuar" en pasos 1–2 y "Pagar" en el 3.
- El CTA móvil del paso 3 llama a `requestSubmit()`.

---

## 8. Contrato del servidor (lo que produce cada aviso)

### 8.1 `/api/checkout`

- Única puerta para iniciar el pago.
- Relee el carrito, recalcula precios con `priceItems`, re-cotiza envío y
  revalida cupón.
- Crea el pedido en `pending` y devuelve `clientSecret`, `orderNumber` y
  `returnPath`.
- Nunca marca pagado; eso lo hacen el webhook o la consulta server-side al
  volver.

Códigos de error que el navegador traduce:

| Código | HTTP | Qué muestra el usuario |
|---|---|---|
| `NO_SESSION` | 401 | Se va a iniciar sesión con `next` |
| `AUTH_UNAVAILABLE` | 503 | No se pudo validar la sesión |
| `BAD_REQUEST` | 400 | Revisa los datos de contacto y envío |
| `PAYMENT_UNAVAILABLE` | 503 | Pago con tarjeta no disponible |
| `UNAVAILABLE` | 409 | Una pieza ya no está disponible |
| `SERVER` | 500 | No pudimos validar tu carrito |
| `SHIPPING_CHANGED` | 409 | Diálogo de nueva tarifa |
| `INVALID_COUPON` | 409 | Mensaje del cupón |
| `PAYMENT_ERROR` | 502 | No pudimos iniciar el pago |

### 8.2 `/api/shipping/quote`

- Público.
- Si FedEx no está configurado: `configured: false`, sin opciones.
- Si falla: `configured: true`, `options: []`, `reason`. El checkout cae a la
  tarifa plana sin romper la compra.
- Un paquete por pieza (peso/medidas por defecto en `lib/shipping.ts`).

### 8.3 `/api/coupon`

- Solo preview; el descuento real se recalcula en `/api/checkout`.
- Devuelve `ok`, `discount`, `code` o `reason` + `message`.
- Motivos: `invalid`, `inactive`, `not_started`, `expired`, `exhausted`,
  `min_subtotal`.
- En modo demo: `Los cupones están desactivados en modo demo.`

### 8.4 Después de pagar

- El webhook `payment_intent.succeeded` o la consulta al volver marcan el
  pedido pagado, escriben `order_items` y registran el pago.
- Se envía el recibo por correo si el pedido no estaba pagado antes.
- Se cancela el recordatorio de carrito programado al abrir el pago.
- Si algo falla al crear el PaymentIntent, el pedido `pending` y sus items se
  borran para no dejar basura.

---

## 9. Confirmación (`/confirmacion` y `/invitado/confirmacion`)

### 9.1 Determinación del pedido

- Registrado: `?order=FOLIO` + sesión.
- Invitado: `?order=FOLIO&session_id=...` o `?payment_intent=...`.
  - Se comprueba que la sesión/intent de Stripe apunte a ese pedido.
  - Si está pagado, se aplica en el acto (el webhook puede tardar segundos).
  - Se deja cookie HttpOnly `dsp_guest_order` con el UUID del pedido por 30
    días.
  - Después la URL se limpia y el enlace se puede compartir solo con el folio.
- Invitado que ya abrió su pedido: la cookie sustituye al `session_id` aunque
  la URL ya esté limpia.
- Invitado sin permiso: pantalla para desbloquear con el correo de la compra.

### 9.2 Estado pagado / pendiente

- **Pagado** (`payment_status === 'approved'`):
  - Cabecera con logo, `Pago aprobado`, `Gracias, <primer nombre>`, folio y
    fecha.
  - Badge de estado.
  - No muestra el aviso de "actualizar".
- **Pendiente:**
  - Cabecera `Pago en proceso` / `Estamos confirmando tu pago`.
  - Aviso: `Si ya pagaste, esto puede tardar unos segundos: actualizar`.
  - Nota: si el pago fue rechazado, el pedido se cancela y no se fabrica.
  - El carrito **no** se vacía.

### 9.3 Limpieza del navegador

- Si el pedido está pagado, `clearCart()`.
  - El vaciado no produce toast.
- Se eliminan de la URL `session_id`, `stripe`, `payment_intent`,
  `payment_intent_client_secret` y `redirect_status` con
  `history.replaceState`, conservando `order`.

### 9.4 Contenido

- Línea de tiempo de estados:
  `pending → confirmed → design → preparing → ready → shipped → delivered`.
  - Punto dorado si ya ocurrió; activo con su pista; sello de fecha/hora.
  - `cancelled` y `returned` se muestran aparte, con punto rojo/dorado.
- Guía de rastreo si existe (`carrier` + `tracking_number`).
- Lista de piezas con variante y cantidad.
- Resumen de dinero.
- Dirección de envío.
- CTA a "Mis pedidos" (solo registrados) y "Seguir comprando".
- Si el pedido no se encuentra:
  - Registrado: invita a entrar/ver sus pedidos.
  - Invitado: formulario de correo para desbloquear.

### 9.5 Formulario de invitado

- Campo de correo + "Ver mi pedido".
- Mientras comprueba: botón deshabilitado y texto `Comprobando…`.
- Éxito: `Abriendo tu pedido…` y recarga.
- Error: `Ese correo no coincide con el pedido...`
- 429: `Demasiados intentos. Espera unos minutos.`
- Fallo de red: `No se pudo comprobar. Intenta otra vez.`
- Mensaje con `role="status"`, `aria-live="polite"`.

---

## 10. Inventario de avisos (resumen rápido)

| Disparador | Texto | Detalle | Forma | Duración |
|---|---|---|---|---|
| Añadir al carrito | Producto añadido al carrito | Nombre · variante | Toast `cart` + bump del badge | 2.6 s |
| Quitar del carrito | Producto eliminado del carrito | Nombre · variante | Toast `cart` | 2.6 s |
| Cambiar cantidad (mini carrito) | Cant. N | Nombre | Toast `cart` | 2.6 s |
| Añadir varios favoritos | Producto añadido al carrito | Hasta 3 nombres (+N) | Un solo toast `cart` | 2.6 s |
| Carrito nuevo desde favoritos | Carrito nuevo listo | Nombres (+N) | Toast `cart` | 2.6 s |
| Nada comprable en favoritos | Nada disponible | — | Toast `info` | 2.6 s |
| Bajar cantidad de un favorito a 0 | Mínimo 1 en el carrito | — | Toast `info` | 2.6 s |
| Fallo de acción en mini panel | No se pudo completar, intenta otra vez | — | Toast `info` | 2.6 s |
| Guardar favorito | Producto guardado en favoritos | Nombre | Toast `wish` | 2.6 s |
| Quitar favorito | Producto eliminado de favoritos | Nombre | Toast `wish` | 2.6 s |
| Añadir desde ficha | (sin texto inline) | — | Pulso dorado del botón | 0.9 s |
| Falta talla en ficha | Selecciona una talla | — | Sacudida del grupo + texto subrayado | 4.2 s |
| Falta color en ficha | Selecciona un color | — | Sacudida del grupo + texto subrayado | 4.2 s |
| Combinación no disponible | Combinación no disponible | — | Sacudida + texto subrayado | 4.2 s |
| Falta talla en favoritos | Selecciona una talla | — | Texto inline + sacudida | Persistente hasta corregir |
| Misma variante ya en carrito | Ya está en tu carrito | Nombre | Toast `cart` | 2.6 s |
| Otra talla ya en carrito | Ya tienes esta pieza en otra talla | Nombre | Toast `cart` | 2.6 s |
| Piezas retiradas al abrir carrito | Retiramos piezas que ya no están disponibles (N): nombres | — | Bloque dorado arriba de la lista | Persistente |
| Envío gratis alcanzado | Ya tienes envío gratis ✓ | — | Barra 100% + texto | Persistente |
| Falta para envío gratis | Te faltan $X para envío gratis | — | Barra parcial + texto | Persistente |
| Cupón inválido | Mensaje del API / Ese cupón no existe. | — | Texto rojo bajo el input | Persistente |
| Cupón válido | −$X | — | Texto oro bajo el input | Persistente |
| Campo obligatorio vacío | Este campo es obligatorio. | — | Anillo rojo + texto subrayado | Persistente hasta corregir |
| Correo inválido | Escribe un correo electrónico válido. | — | Igual | Igual |
| Teléfono inválido | El teléfono debe tener 10 dígitos (o incluir lada). | — | Igual | Igual |
| ZIP inválido | Código postal de 5 dígitos (o 4-6 si es de otro país). | — | Igual | Igual |
| Errores al pagar | Por favor corrige los errores en el formulario. | — | Banner superior + foco al primero | Persistente |
| Carrito vacío al pagar | Tu carrito está vacío. Agrega productos antes de continuar. | — | Banner | Persistente |
| Verificando carrito | Espera mientras verificamos tu carrito… | — | Banner | Persistente |
| Cotización en vuelo | Cotizando envíos… | — | Banner | Persistente |
| Sin tarifas | No pudimos cotizar ahora. Aplicamos la tarifa estándar. | — | Texto bajo el selector | Persistente |
| Envío cambió de precio | El envío cambió de precio / La nueva tarifa es $X (servicio). | — | Diálogo propio | Hasta decidir |
| Pago no disponible | El pago con tarjeta no está disponible en este momento. | — | Banner + bloque | Persistente |
| Stripe no monta | No pudimos preparar el pago. Intenta de nuevo. | — | Texto bajo el elemento | Persistente |
| Stripe rechaza | Mensaje de Stripe / No pudimos procesar el pago... | — | Texto bajo el elemento | Persistente |
| Error de red al pagar | No pudimos conectar con la tienda. Revisa tu conexión e intenta de nuevo. | — | Banner + texto | Persistente |
| Pago en curso | Estamos procesando tu pago de forma segura. No cierres esta ventana. | — | Overlay full screen | Hasta terminar |
| Pedido pagado | Pago aprobado / Gracias, nombre | — | Cabecera de confirmación | Persistente |
| Pedido pendiente | Pago en proceso / Si ya pagaste... actualizar | — | Cabecera + aviso | Persistente |
| Pedido de invitado bloqueado | Consulta tu pedido / Escribe el correo... | — | Formulario | Persistente |

> Todos los textos existen en español e inglés en
> `storefront/src/lib/i18n.ts`; el navegador recibe solo el idioma activo.

---

## 11. Tiempos y constantes útiles

| Elemento | Valor |
|---|---|
| Toast visible | 2600 ms |
| Reinicio de toast | Reinicia animación y timer |
| Fila de carrito al quitar | 220 ms |
| Fila de mini panel al quitar | 200 ms |
| Sacudida de campo | 550 ms de animación; clases se limpian a 1600 ms |
| Sacudida escalonada de grupo | 45 ms entre botones |
| Mensaje de error inline | 4200 ms |
| Mensaje de éxito inline | 2600 ms |
| Pulso de confirmación | 900 ms |
| Bump del badge | 600 ms |
| Fallback de pintado del carrito | 1500 ms |
| Debounce de cotización | 500 ms |
| Silencio de toast en lote | 900 ms |
| Máximo por artículo | 99 |
| Máximo en favoritos/qty rápida | 5 o stock de la variante |
| Envío gratis por defecto | $150 USD |
| Envío estándar por defecto | $15 USD |
| Moneda | USD |

---

## 12. Checklist para replicarlo

1. Copiar `cart.ts` y llamar `startCartSync()` una vez por página desde el
   layout global.
2. Montar `StoreDrawer` (o al menos su listener de `cart:updated`) en el
   layout, para que el toast y el badge existan en todas las páginas.
3. Copiar `flash-toast.ts` + estilos `.dsp-flash`.
4. Copiar `ux.ts` + estilos `.dsp-nudge`, `.dsp-invalid`, `.dsp-alert`,
   `.dsp-spinner`, `.dsp-confirmed`, `.dsp-bump`, `.shimmer`.
5. Copiar `dialog.ts` + `.dsp-dialog*` si se va a usar el diálogo de envío
   cambiado.
6. Usar `addToCart()` en todas las entradas; no mostrar el toast de "añadido"
   a mano salvo que se quiera reemplazar por un mensaje contextual (favoritos).
7. Construir `/carrito` con esqueleto de forma final, `refreshCartPrices()`,
   pintado único y fallback de 1.5 s.
8. Construir el checkout con tres pasos, validación custom, ZIP, cotización,
   resumen plegable y barra móvil.
9. Implementar `/api/checkout` con precios de servidor, pedido `pending`,
   PaymentIntent y errores con código.
10. Implementar la confirmación con limpieza de carrito solo si está pagado,
    limpieza de URL y desbloqueo de invitado.
11. Centralizar copy en un `getCopy(lang)` y serializarlo al navegador.
12. Probar: `cart-sync.test.ts`, `flash-toast.test.ts`, `ux.test.ts`,
    `mobile-checkout.test.ts`, `stripe-checkout.test.ts`,
    `zip-autocomplete.test.ts`, `pricing.test.ts`.

---

## 13. Rarezas / cosas a decidir al portar

- **Drawer completo vs mini paneles.** El header ya no abre el drawer; los
  iconos navegan a las páginas. El drawer queda para el menú móvil
  (`store:open`). Si el nuevo proyecto no necesita ambos, se puede conservar
  solo uno.
- **Bug latente en el drawer completo.** En `StoreDrawer.astro`, los estados
  vacíos usan `localize(lang, 'shop')` dentro del `<script>` del navegador,
  donde `lang` no existe (debería ser `pageLang`). Si se abre el drawer con el
  carrito o favoritos vacíos, ese render puede lanzar `ReferenceError`.
- **Texto del cupón.** Al terminar la petición, el botón vuelve a `'Aplicar'`
  hardcodeado, no a `uiText('couponApply')`.
- **CTA secundario de la ficha.** Dice "Ver mi carrito" pero navega al
  checkout. Decidir si se corrige la etiqueta o el destino.
- **`addedToCart` de la ficha.** `t.product.added` se serializa en `ui` pero no
  se usa; la ficha solo pulsa el botón y deja el toast global.
- **Mensaje de `NO_SESSION`.** Se guarda en `sessionStorage`, pero quien lo lee
  hoy es `/cuenta`, no `/entrar`; si se replica, conviene mostrarlo en la
  pantalla de acceso.
- **Stock.** La UI de ficha/tarjeta usa stock para deshabilitar, pero
  `priceItems` no reserva ni valida stock al crear el pedido. Si el nuevo
  proyecto necesita sobreventa cero, hay que agregar esa validación en el
  servidor.
- **Modo demo.** Cambia reglas visibles: envío gratis, cupones desactivados,
  detalle crudo de Stripe en errores. No es el comportamiento de producción.
