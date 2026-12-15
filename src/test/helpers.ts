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
 * Replaces the global `fetch` with a mock that answers by URL path.
 * Unknown paths get a 404.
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
