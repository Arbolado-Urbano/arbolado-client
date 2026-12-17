// Service worker: keeps the app's files on the device, so it opens without a connection or with a slow one. Built
// to /sw.js by the plugin in vite.config.ts, which fills in BUILD. Without imports from the app: it runs on its own.
import { route } from './routes'

/** The service worker's global scope. */
const worker = self as unknown as ServiceWorkerGlobalScope

/** What the build kept for offline use: its version, and each file's path with a hash of its contents. */
const BUILD: { version: string, files: [path: string, revision: string][] } = JSON.parse('__ARBOLADO_SW_BUILD__')

/** Prefix of the caches holding each version's files. */
const SHELL_PREFIX = 'arbolado-shell-'
/** Cache holding this version's files. */
const SHELL_CACHE = `${SHELL_PREFIX}${BUILD.version}`
/** Cache holding the web fonts. */
const FONTS_CACHE = 'arbolado-fonts'
/** Header storing a kept file's hash, to reuse it in the next version if it didn't change. */
const REVISION_HEADER = 'X-Arbolado-Revision'
/** Paths of the kept files. */
const FILES: ReadonlySet<string> = new Set(BUILD.files.map(([path]) => path))

/**
 * Keeps a file in the new version's cache: the previous version's copy if it didn't change, else downloaded again.
 *
 * @param cache - The new version's cache.
 * @param path - The file's path.
 * @param revision - Hash of its contents.
 */
const keep = async (cache: Cache, path: string, revision: string) => {
  const previous = await caches.match(path)
  if (previous?.headers.get(REVISION_HEADER) === revision) return cache.put(path, previous)
  // Built code and styles have their hash in their names, so the HTTP cache (filled by the page that just loaded them)
  // has the right ones. Other files keep their names: check that its copy is still current
  const response = await fetch(path, { cache: path.startsWith('/assets/') ? 'default' : 'no-cache' })
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  const headers = new Headers(response.headers)
  headers.set(REVISION_HEADER, revision)
  await cache.put(path, new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers }))
}

/**
 * Answers with a copy kept on install, or from the network if it's missing.
 *
 * @param request - The request.
 * @param path - Path of the kept file that answers it.
 * @return The response.
 */
const fromShell = async (request: Request, path: string) => {
  const cache = await caches.open(SHELL_CACHE)
  return (await cache.match(path)) ?? fetch(request)
}

/**
 * Answers with the kept copy if there is one, updating it from the network in the background. Font responses that
 * the page can't read (opaque) aren't kept: the browser counts each as megabytes of storage.
 *
 * @param event - The fetch event, to keep the worker alive while updating.
 * @return The response.
 */
const staleWhileRevalidate = async (event: FetchEvent) => {
  const cache = await caches.open(FONTS_CACHE)
  const cached = await cache.match(event.request)
  const network = fetch(event.request).then(async (response) => {
    if (response.ok && response.type !== 'opaque') await cache.put(event.request, response.clone())
    return response
  })
  if (!cached) return network
  event.waitUntil(network.catch(() => undefined))
  return cached
}

// Keep this version's files, then take over without waiting for every tab to close: the app loads all its code at
// start, so pages already open don't need the previous version's files
worker.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE)
    await Promise.all(BUILD.files.map(([path, revision]) => keep(cache, path, revision)))
    await worker.skipWaiting()
  })())
})

// Drop the previous versions' files
worker.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter((name) => name.startsWith(SHELL_PREFIX) && name !== SHELL_CACHE).map((name) => caches.delete(name)))
    await worker.clients.claim()
  })())
})

worker.addEventListener('fetch', (event) => {
  const strategy = route(event.request, worker.location.origin, FILES)
  if (strategy === 'shell') event.respondWith(fromShell(event.request, '/index.html'))
  else if (strategy === 'precache') event.respondWith(fromShell(event.request, new URL(event.request.url).pathname))
  else if (strategy === 'fonts') event.respondWith(staleWhileRevalidate(event))
})
