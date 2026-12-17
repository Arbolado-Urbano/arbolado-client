/**
 * How the service worker answers a request:
 * - `shell`: the app's page, from the files kept on install (the server answers every app URL with it).
 * - `precache`: a file kept on install, from there.
 * - `fonts`: the web fonts, from a copy refreshed in the background.
 */
export type Strategy = 'shell' | 'precache' | 'fonts'

/** The request data the routing depends on: a subset of `Request`. */
export type RouteRequest = Pick<Request, 'url' | 'method' | 'mode'>

/** Paths the app answers: the home page, and the tree, species and source pages. Others (notas/...) are the server's. */
const APP_PATH = /^\/(index\.html)?$|^\/(arbol|especie|fuente)\/[^/]+\/?$/

/** Hosts of the web fonts: the stylesheet and the font files. */
export const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com']

/**
 * Chooses how to answer a request. Anything not listed goes to the network as if there were no service worker: the
 * API (the outbox and the trees' IndexedDB copy handle being offline), the map (Mapbox caches its tiles), the captcha.
 *
 * @param request - The request.
 * @param origin - The app's origin.
 * @param files - Paths of the files kept on install.
 * @return The strategy, or undefined to leave the request alone.
 */
export const route = (request: RouteRequest, origin: string, files: ReadonlySet<string>): Strategy | undefined => {
  if (request.method !== 'GET') return undefined
  const url = new URL(request.url)
  if (url.origin === origin) {
    if (request.mode === 'navigate') return APP_PATH.test(url.pathname) ? 'shell' : undefined
    return files.has(url.pathname) ? 'precache' : undefined
  }
  return FONT_HOSTS.includes(url.hostname) ? 'fonts' : undefined
}
