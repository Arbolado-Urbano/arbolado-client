import { describe, expect, it } from 'vitest'

import { route, type RouteRequest } from './routes'

const ORIGIN = 'https://arboladourbano.com'
const FILES = new Set(['/index.html', '/assets/index-abc.js', '/imgs/logo.png'])

/**
 * Builds the request data the routing reads.
 *
 * @param url - Requested URL, absolute or relative to the app's origin.
 * @param options - Method and mode, GET and cors by default.
 * @return The request data.
 */
const request = (url: string, options: Partial<RouteRequest> = {}): RouteRequest => ({
  url: new URL(url, ORIGIN).toString(),
  method: 'GET',
  mode: 'cors',
  ...options,
})

describe('route', () => {
  it.each([
    '/',
    '/index.html',
    '/?ayuda',
    '/arbol/123',
    '/especie/jacaranda-mimosifolia',
    '/fuente/censo-2024/',
  ])('answers the app page %s with the shell', (url) => {
    expect(route(request(url, { mode: 'navigate' }), ORIGIN, FILES)).toBe('shell')
  })

  it.each([
    '/notas/',
    '/notas/una-nota',
    '/arbol/',
    '/arbol/1/editar',
    '/.well-known/assetlinks.json',
  ])('leaves the server page %s to the network', (url) => {
    expect(route(request(url, { mode: 'navigate' }), ORIGIN, FILES)).toBeUndefined()
  })

  it('answers the kept files from the cache', () => {
    expect(route(request('/assets/index-abc.js'), ORIGIN, FILES)).toBe('precache')
    expect(route(request('/imgs/logo.png?v=2'), ORIGIN, FILES)).toBe('precache')
  })

  it('leaves the files it did not keep to the network', () => {
    expect(route(request('/assets/index-old.js'), ORIGIN, FILES)).toBeUndefined()
    expect(route(request('/screenshots/narrow/1.png'), ORIGIN, FILES)).toBeUndefined()
  })

  it('answers the web fonts from their copy', () => {
    expect(route(request('https://fonts.googleapis.com/css?family=Raleway'), ORIGIN, FILES)).toBe('fonts')
    expect(route(request('https://fonts.gstatic.com/s/raleway/v1/a.woff2'), ORIGIN, FILES)).toBe('fonts')
  })

  it.each([
    'https://api.arboladourbano.com/especies',
    'https://api.mapbox.com/styles/v1/x',
    'https://challenges.cloudflare.com/turnstile/v0/api.js',
  ])('leaves %s to the network', (url) => {
    expect(route(request(url), ORIGIN, FILES)).toBeUndefined()
  })

  it('leaves requests other than GET to the network', () => {
    expect(route(request('/index.html', { method: 'POST' }), ORIGIN, FILES)).toBeUndefined()
  })
})
