import { type Map as MapboxMap } from 'mapbox-gl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Database, STORE_KEYS, STORE_NAMES } from './Database'
import { Datasource } from './Datasource'
import type Alert from './elements/Alert/Alert'
import { mockFetch, jsonResponse, setupArbolado, SPECIES } from './test/helpers'
import { type Filters } from './types/Filters'
import { type GeoJSONTrees, type Trees } from './types/Tree'

const TREES: Trees = [
  { id: 1, lat: -34.9, lng: -56.1, species: 1, deleted: null as never },
  { id: 2, lat: -34.8, lng: -56.2, species: 2, deleted: null as never },
  { id: 3, lat: -34.7, lng: -56.3, species: 3, deleted: null as never },
  { id: 4, lat: -34.6, lng: -56.4, species: 1, deleted: '2026-01-01' },
]

const LAST_MODIFIED = 'Mon, 01 Dec 2026 10:00:00 GMT'

/**
 * Builds a minimal Mapbox map stand-in that records the data given to its source.
 *
 * @return The fake map and a getter for the last data set on the source.
 */
const fakeMap = () => {
  let data: GeoJSONTrees | undefined
  const source = { setData: vi.fn((d: GeoJSONTrees) => { data = d }) }
  let hasSource = false
  const map = {
    getSource: () => (hasSource ? source : undefined),
    addSource: vi.fn((_id: string, options: { data: GeoJSONTrees }) => { hasSource = true; data = options.data }),
  }
  return { map: map as unknown as MapboxMap, source, data: () => data }
}

/**
 * Loads the trees through the public API and returns the IDs on the map.
 *
 * @param datasource - Datasource to load from.
 * @param filters - Filters to apply.
 * @return Sorted tree IDs.
 */
const loadIds = async (datasource: Datasource, filters: Filters = {}) => {
  const { map } = fakeMap()
  const trees = await datasource.loadTrees(map, 'trees', 14, filters)
  return trees.features.map(feature => feature.properties.id).sort()
}

describe('Datasource', () => {
  let datasource: Datasource
  let fetchMock: ReturnType<typeof mockFetch>

  beforeEach(async () => {
    await setupArbolado()
    // Don't leave the 15 minute sync timer running
    vi.spyOn(globalThis, 'setInterval').mockReturnValue(0 as never)
    fetchMock = mockFetch({
      '/arboles': () => jsonResponse(TREES, { headers: { 'Last-Modified': LAST_MODIFIED } }),
    })
    datasource = new Datasource()
  })

  // A failed load leaves a retry pending, which then runs as soon as the connection is back: run it now
  afterEach(() => { window.dispatchEvent(new Event('online')) })

  describe('first load (empty IndexedDB)', () => {
    it('fetches every tree from the API, skipping deleted ones', async () => {
      expect(await loadIds(datasource)).toEqual([1, 2, 3])
      expect(fetchMock).toHaveBeenCalledOnce()
    })

    it('converts trees to GeoJSON points as [lng, lat]', async () => {
      const { map } = fakeMap()
      const trees = await datasource.loadTrees(map, 'trees', 14)
      expect(trees.features.find(f => f.properties.id === 1)).toEqual({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-56.1, -34.9] },
        properties: { id: 1, species: 1 },
      })
    })

    it('caches the trees and the Last-Modified date in IndexedDB', async () => {
      await loadIds(datasource)
      await vi.waitFor(async () => {
        expect(await Database.get(STORE_NAMES.meta, STORE_KEYS.meta.lastSync)).toBe(LAST_MODIFIED)
      })
      expect(await Database.get(STORE_NAMES.meta, STORE_KEYS.meta.lastFullSync)).toBeCloseTo(Date.now(), -4)
      const stored = await Database.get<Map<number, unknown>>(STORE_NAMES.trees, STORE_KEYS.trees.all)
      expect([...stored!.keys()]).toEqual([1, 2, 3])
    })

    it('does not save the sync date if storing the trees fails', async () => {
      const put = Database.put.bind(Database)
      vi.spyOn(Database, 'put').mockImplementation((store, data, key) => (
        store === STORE_NAMES.trees ? Promise.reject(new Error('quota exceeded')) : put(store, data, key)
      ))
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      // The map still loads with the data from the API
      expect(await loadIds(datasource)).toEqual([1, 2, 3])
      await vi.waitFor(() => expect(consoleError).toHaveBeenCalledWith(expect.objectContaining({ message: 'quota exceeded' })))
      expect(await Database.get(STORE_NAMES.meta, STORE_KEYS.meta.lastSync)).toBeUndefined()
    })

    it('only calls the API once for concurrent loads', async () => {
      await Promise.all([loadIds(datasource), loadIds(datasource)])
      expect(fetchMock).toHaveBeenCalledOnce()
    })

    it('throws when the API fails', async () => {
      mockFetch({ '/arboles': () => new Response('', { status: 500 }) })
      await expect(loadIds(datasource)).rejects.toThrow('500')
    })
  })

  describe('filters', () => {
    it('filters by species URL', async () => {
      expect(await loadIds(datasource, { speciesUrl: 'jacaranda-mimosifolia' })).toEqual([1])
    })

    it('"flavors" keeps edible or medicinal species', async () => {
      expect(await loadIds(datasource, { flavors: true })).toEqual([2, 3])
    })

    it('combines species and flavors filters', async () => {
      expect(await loadIds(datasource, { speciesUrl: 'jacaranda-mimosifolia', flavors: true })).toEqual([])
      expect(await loadIds(datasource, { speciesUrl: 'citrus-limon', flavors: true })).toEqual([2])
    })

    it('loads a source\'s trees straight from the API', async () => {
      fetchMock = mockFetch({ '/fuentes/mi-fuente': () => [TREES[2]] })
      expect(await loadIds(datasource, { sourceUrl: 'mi-fuente' })).toEqual([3])
      expect(fetchMock.mock.calls[0]![0]).toBe('https://api.test/fuentes/mi-fuente')
    })

    it('setting filters emits arbolado:search', () => {
      const listener = vi.fn()
      document.addEventListener('arbolado:search', listener)
      datasource.filters = { flavors: true }
      expect(listener.mock.calls[0]![0].detail).toEqual({ filters: { flavors: true } })
    })
  })

  it('updates the existing map source instead of adding a new one', async () => {
    const { map, source, data } = fakeMap()
    await datasource.loadTrees(map, 'trees', 14)
    await datasource.loadTrees(map, 'trees', 14, { speciesUrl: 'citrus-limon' })
    expect(map.addSource).toHaveBeenCalledOnce()
    expect(source.setData).toHaveBeenCalledOnce()
    expect(data()?.features.map(f => f.properties.id)).toEqual([2])
  })

  describe('with cached data', () => {
    beforeEach(async () => {
      const cached = new Map(TREES.slice(0, 2).map(tree => [tree.id, tree]))
      await Database.put(STORE_NAMES.trees, cached, STORE_KEYS.trees.all)
      await Database.put(STORE_NAMES.meta, LAST_MODIFIED, STORE_KEYS.meta.lastSync)
      await Database.put(STORE_NAMES.meta, Date.now(), STORE_KEYS.meta.lastFullSync)
    })

    it('reads trees from IndexedDB and asks the API only for changes since the last sync', async () => {
      fetchMock = mockFetch({ '/arboles': () => [] })
      expect(await loadIds(datasource)).toEqual([1, 2])
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
      const url = new URL(fetchMock.mock.calls[0]![0].toString())
      expect(url.searchParams.get('fecha')).toBe(LAST_MODIFIED)
    })

    it.each([
      ['more than 7 days ago', Date.now() - 8 * 24 * 60 * 60 * 1000],
      ['never', undefined],
    ])('downloads every tree again, replacing the cached ones, when the last full download was %s', async (_when, lastFullSync) => {
      if (lastFullSync === undefined) {
        await Database.delete(STORE_NAMES.meta, STORE_KEYS.meta.lastFullSync)
      } else {
        await Database.put(STORE_NAMES.meta, lastFullSync, STORE_KEYS.meta.lastFullSync)
      }
      const newSync = 'Tue, 02 Dec 2026 10:00:00 GMT'
      fetchMock = mockFetch({
        '/arboles': () => jsonResponse(TREES.slice(1), { headers: { 'Last-Modified': newSync } }),
      })
      const listener = vi.fn()
      document.addEventListener('arbolado:trees/update', listener)
      // The cached trees show right away
      expect(await loadIds(datasource)).toEqual([1, 2])
      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      document.removeEventListener('arbolado:trees/update', listener)
      const url = new URL(fetchMock.mock.calls[0]![0].toString())
      expect(url.searchParams.has('fecha')).toBe(false)
      // Tree 1 isn't in the new list, so it's gone
      expect(await loadIds(datasource)).toEqual([2, 3])
      await vi.waitFor(async () => {
        expect(await Database.get(STORE_NAMES.meta, STORE_KEYS.meta.lastSync)).toBe(newSync)
      })
      expect(await Database.get(STORE_NAMES.meta, STORE_KEYS.meta.lastFullSync)).toBeCloseTo(Date.now(), -4)
      const stored = await Database.get<Map<number, unknown>>(STORE_NAMES.trees, STORE_KEYS.trees.all)
      expect([...stored!.keys()]).toEqual([2, 3])
    })

    /** Loads from the cache and waits for the background sync it starts to finish. */
    const loadAndSettle = async () => {
      const initialSync = mockFetch({ '/arboles': () => [] })
      await loadIds(datasource)
      await vi.waitFor(() => expect(initialSync).toHaveBeenCalledOnce())
      await new Promise(resolve => setTimeout(resolve))
    }

    it('syncNewTrees merges additions, updates and deletions, then emits an event', async () => {
      await loadAndSettle()
      const newSync = 'Tue, 02 Dec 2026 10:00:00 GMT'
      mockFetch({
        '/arboles': () => jsonResponse([
          { id: 1, lat: 0, lng: 0, species: 2, deleted: '2026-12-02' },
          { id: 2, lat: 1, lng: 1, species: 3, deleted: null },
          { id: 5, lat: 2, lng: 2, species: 1, deleted: null },
        ], { headers: { 'Last-Modified': newSync } }),
      })
      const listener = vi.fn()
      document.addEventListener('arbolado:trees/update', listener)

      await datasource.syncNewTrees()

      expect(listener).toHaveBeenCalledOnce()
      const { map } = fakeMap()
      const trees = await datasource.loadTrees(map, 'trees', 14)
      expect(trees.features.map(f => [f.properties.id, f.properties.species])).toEqual([[2, 3], [5, 1]])
      await vi.waitFor(async () => {
        expect(await Database.get(STORE_NAMES.meta, STORE_KEYS.meta.lastSync)).toBe(newSync)
      })
    })

    it('syncNewTrees does nothing when there are no changes', async () => {
      await loadAndSettle()
      mockFetch({ '/arboles': () => [] })
      const listener = vi.fn()
      document.addEventListener('arbolado:trees/update', listener)
      await datasource.syncNewTrees()
      expect(listener).not.toHaveBeenCalled()
    })

    it('syncNewTrees shows an alert instead of throwing when the API fails', async () => {
      mockFetch({ '/arboles': () => new Response('', { status: 503 }) })
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await expect(datasource.syncNewTrees()).resolves.toBeUndefined()
      expect(alert).toHaveBeenCalledWith('danger', expect.any(String))
    })

    it('syncNewTrees only alerts once until a sync succeeds', async () => {
      mockFetch({ '/arboles': () => new Response('', { status: 503 }) })
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await datasource.syncNewTrees()
      await datasource.syncNewTrees()
      expect(alert).toHaveBeenCalledOnce()
      mockFetch({ '/arboles': () => [] })
      await datasource.syncNewTrees()
      mockFetch({ '/arboles': () => new Response('', { status: 503 }) })
      await datasource.syncNewTrees()
      expect(alert).toHaveBeenCalledTimes(2)
    })

    it('syncNewTrees waits for the connection while offline, then syncs once', async () => {
      await loadAndSettle()
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
      fetchMock = mockFetch({ '/arboles': () => [] })
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await datasource.syncNewTrees()
      await datasource.syncNewTrees()
      expect(fetchMock).not.toHaveBeenCalled()
      expect(alert).not.toHaveBeenCalled()

      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
      window.dispatchEvent(new Event('online'))
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
      window.dispatchEvent(new Event('online'))
      await new Promise(resolve => setTimeout(resolve))
      expect(fetchMock).toHaveBeenCalledOnce()
    })

    it('syncNewTrees does not alert when the connection drops while syncing, and retries when it is back', async () => {
      await loadAndSettle()
      const onLine = vi.spyOn(navigator, 'onLine', 'get')
      fetchMock = mockFetch({
        '/arboles': () => {
          onLine.mockReturnValue(false)
          throw new TypeError('Failed to fetch')
        },
      })
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await datasource.syncNewTrees()
      expect(alert).not.toHaveBeenCalled()

      fetchMock = mockFetch({ '/arboles': () => [] })
      onLine.mockReturnValue(true)
      window.dispatchEvent(new Event('online'))
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    })
  })

  describe('failed load', () => {
    /** Answers the tree list with a server error. */
    const failTrees = () => mockFetch({ '/arboles': () => new Response('', { status: 503 }) })

    it('alerts until the trees load, retrying when the connection comes back', async () => {
      failTrees()
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await expect(datasource.loadTrees(fakeMap().map, 'trees', 14)).rejects.toThrow()
      expect(alert).toHaveBeenCalledExactlyOnceWith('danger', expect.stringContaining('No se pudieron cargar los árboles'), 0)
      const errorAlert = alert.mock.results[0].value as Alert
      const hide = vi.spyOn(errorAlert, 'hide')

      const update = vi.fn()
      document.addEventListener('arbolado:trees/update', update)
      window.dispatchEvent(new Event('online'))
      expect(update).toHaveBeenCalledOnce()
      // The map reloads the trees on that event: this time it works
      mockFetch({ '/arboles': () => jsonResponse(TREES, { headers: { 'Last-Modified': LAST_MODIFIED } }) })
      expect(await loadIds(datasource)).toEqual([1, 2, 3])
      expect(hide).toHaveBeenCalled()
      expect(alert).toHaveBeenLastCalledWith('success', expect.stringContaining('ya se cargaron'))
      // The retry is done: no more of them
      window.dispatchEvent(new Event('online'))
      expect(update).toHaveBeenCalledOnce()
      document.removeEventListener('arbolado:trees/update', update)
    })

    it('alerts only once while it keeps failing', async () => {
      failTrees()
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await expect(datasource.loadTrees(fakeMap().map, 'trees', 14)).rejects.toThrow()
      await expect(datasource.loadTrees(fakeMap().map, 'trees', 14)).rejects.toThrow()
      expect(alert).toHaveBeenCalledOnce()
    })

    it('retries the scheduled load after a growing delay', async () => {
      failTrees()
      const setTimeout = vi.spyOn(window, 'setTimeout')
      await expect(datasource.loadTrees(fakeMap().map, 'trees', 14)).rejects.toThrow()
      expect(setTimeout).toHaveBeenLastCalledWith(expect.any(Function), 10000)
      window.dispatchEvent(new Event('online'))
      await expect(datasource.loadTrees(fakeMap().map, 'trees', 14)).rejects.toThrow()
      expect(setTimeout).toHaveBeenLastCalledWith(expect.any(Function), 20000)
    })
  })

  it('uses only species with an icon in the marker expression', async () => {
    window.Arbolado.species = [
      { ...SPECIES[0]!, icono: 'jacaranda.png' },
      SPECIES[1]!,
    ]
    const map = {
      addLayer: vi.fn(),
      hasImage: () => false,
      addImage: vi.fn(),
      loadImage: (_path: string, callback: (error: Error | null, image?: unknown) => void) => callback(null, {}),
    }
    await datasource.addLayers(map as unknown as MapboxMap, 'trees', 'clusters', 'count', 'icons')
    const iconLayer = map.addLayer.mock.calls.find(([layer]) => layer.id === 'icons')![0]
    expect(iconLayer.layout['icon-image']).toEqual(['match', ['get', 'species'], 1, 'jacaranda.png', 'marker-default.png'])
    expect(map.addImage.mock.calls.map(([name]) => name)).toEqual(['jacaranda.png', 'marker-default.png'])
  })
})
