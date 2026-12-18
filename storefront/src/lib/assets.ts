/**
 * Rutas que sirve la plataforma o el build estático, sin pasar por el
 * middleware: assets de Astro, fuentes, imágenes y endpoints internos de
 * Vercel (`_vercel` → Analytics / Speed Insights).
 *
 * El middleware no debe procesar `/_vercel/insights/script.js`: si lo hace,
 * Astro lo renderiza como página y devuelve su 404 en vez del script.
 */
const PUBLIC_ASSET =
  /^\/(_astro|_image|_vercel|fonts|images|icons)\/|^\/(favicon|og-image|robots|sitemap)\./i;

const PUBLIC_FILE =
  /\.(?:css|js|mjs|map|svg|png|jpe?g|webp|avif|gif|ico|woff2?|ttf|otf|txt|xml|json)$/i;

/** ¿Se puede servir sin sesión ni consultas a Supabase? */
export function isStaticAsset(pathname: string): boolean {
  if (PUBLIC_ASSET.test(pathname)) return true;
  // Los endpoints de la API sí se procesan aunque acaben en .json/.js.
  return PUBLIC_FILE.test(pathname) && !pathname.startsWith('/api/');
}
