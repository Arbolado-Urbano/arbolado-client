import { vi } from 'vitest'

import Arbolado from '../Arbolado'
import { type Species } from '../types/Species'

/** Handler for one mocked API route: returns the JSON body, or a full Response. */
export type RouteHandler = (url: URL) => unknown

/**
 * Builds a JSON Response.
 *
 * @param body - Value to serialize as the response body.
 * @param init - Optional status and headers.
 * @return The Response.
 */
export const jsonResponse = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), {
  ...init,
  headers: { 'Content-Type': 'application/json', ...init?.headers },
})

/**
 * Builds a fake `XMLHttpRequest` that answers through a mocked fetch, so that uploads (`Arbolado.uploadAPI`) show up in
 * its calls. It sends the whole body in one progress event, and fails like `fetch` when the handler throws.
 *
 * @param fetchMock - Mocked fetch answering the requests.
 * @return The fake class.
 */
const fakeXMLHttpRequest = (fetchMock: (input: string, init?: RequestInit) => Promise<Response>) => {
  return class FakeXMLHttpRequest extends EventTarget {
    /** Upload events target. */
    upload = new EventTarget()
    /** Response status, 0 until it loads. */
    status = 0
    /** Response status text. */
    statusText = ''
    /** Response body. An ArrayBuffer instead of the real one's Blob: Node's Response doesn't take jsdom's Blobs. */
    response: ArrayBuffer | null = null
    /** Ignored: see `response`. */
    responseType = ''
    /** Request method. */
    private method = 'GET'
    /** Request URL. */
    private url = ''
    /** Request headers. */
    private headers = new Headers()
    /** Response headers. */
    private responseHeaders = new Headers()
    /** Whether `abort` was called. */
    private aborted = false

    /**
     * Sets the request's method and URL.
     *
     * @param method - HTTP method.
     * @param url - URL.
     */
    open(method: string, url: string) {
      this.method = method
      this.url = url
    }

    /**
     * Adds a request header.
     *
     * @param name - Header name.
     * @param value - Header value.
     */
    setRequestHeader(name: string, value: string) {
      this.headers.append(name, value)
    }

    /**
     * Lists the response headers like the real one.
     *
     * @return The headers, one `name: value` per line.
     */
    getAllResponseHeaders() {
      return [...this.responseHeaders].map(([name, value]) => `${name}: ${value}`).join('\r\n')
    }

    /** Ignores the response, if it hasn't arrived yet. */
    abort() {
      this.aborted = true
    }

    /**
     * Sends the request through the mocked fetch.
     *
     * @param body - Request body.
     */
    send(body?: BodyInit) {
      fetchMock(this.url, { method: this.method, headers: this.headers, body }).then(async (response) => {
        if (this.aborted) return
        this.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded: 1, total: 1 }))
        this.upload.dispatchEvent(new ProgressEvent('load'))
        this.status = response.status
        this.statusText = response.statusText
        this.responseHeaders = response.headers
        this.response = await response.arrayBuffer()
        this.dispatchEvent(new ProgressEvent('load'))
        this.dispatchEvent(new ProgressEvent('loadend'))
      }, () => {
        if (this.aborted) return
        this.dispatchEvent(new ProgressEvent('error'))
        this.dispatchEvent(new ProgressEvent('loadend'))
      })
    }
  }
}

/**
 * Replaces the global `fetch` with a mock that answers by URL path, and `XMLHttpRequest` with a fake that answers
 * through it. Unknown paths get a 404.
 *
 * @param routes - Map of path (e.g. `/especies`) to handler.
 * @return The mocked fetch function, to inspect calls.
 */
export const mockFetch = (routes: Record<string, RouteHandler>) => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = new URL(input.toString())
    const handler = routes[url.pathname]
    if (!handler) return new Response('Not found', { status: 404 })
    const result = handler(url)
    return result instanceof Response ? result : jsonResponse(result)
  })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('XMLHttpRequest', fakeXMLHttpRequest(fetchMock))
  return fetchMock
}

/** Species list used across tests. */
export const SPECIES: Species[] = [
  { id: 1, url: 'jacaranda-mimosifolia', nombre_cientifico: 'Jacaranda mimosifolia', nombre_comun: 'Jacarandá' },
  { id: 2, url: 'citrus-limon', nombre_cientifico: 'Citrus limon', nombre_comun: 'Limonero', comestible: 'Sí' },
  { id: 3, url: 'aloysia-citriodora', nombre_cientifico: 'Aloysia citriodora', nombre_comun: 'Cedrón', medicinal: 'Sí' },
  { id: 4, url: 'plantera-vacia', nombre_cientifico: 'Plantera vacía' },
]

/**
 * Creates a fresh `window.Arbolado` with its species already loaded.
 *
 * @param species - Species returned by the mocked `/especies` endpoint.
 * @return The new Arbolado instance.
 */
export const setupArbolado = async (species: unknown[] = SPECIES) => {
  mockFetch({ '/especies': () => species })
  const loaded = new Promise(resolve => document.addEventListener('arbolado:species/loaded', resolve, { once: true }))
  window.Arbolado = new Arbolado()
  await loaded
  return window.Arbolado
}
