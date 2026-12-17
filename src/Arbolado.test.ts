import { beforeEach, describe, expect, it, vi } from 'vitest'

import Arbolado from './Arbolado'
import { Database, STORE_KEYS, STORE_NAMES } from './Database'
import { mockFetch, setupArbolado, SPECIES } from './test/helpers'

describe('Arbolado', () => {
  let arbolado: Arbolado

  beforeEach(async () => {
    arbolado = await setupArbolado()
  })

  /** Waits for the species copy the setup's load keeps, and deletes it, as on a device that never loaded them. */
  const forgetSpecies = async () => {
    await vi.waitFor(async () => expect(await Database.get(STORE_NAMES.meta, STORE_KEYS.meta.species)).toBeDefined())
    await Database.delete(STORE_NAMES.meta, STORE_KEYS.meta.species)
  }

  describe('loadSpecies', () => {
    it('keeps only species with a URL and a scientific name', async () => {
      arbolado = await setupArbolado([
        ...SPECIES,
        { id: 10, nombre_cientifico: 'Sin URL' },
        { id: 11, url: 'sin-nombre' },
      ])
      expect(arbolado.species?.map(species => species.id)).toEqual([1, 2, 3, 4])
    })

    it('shows an alert and leaves species undefined when the API fails', async () => {
      await forgetSpecies()
      mockFetch({ '/especies': () => new Response('boom', { status: 500 }) })
      vi.spyOn(console, 'error').mockImplementation(() => {})
      arbolado = new Arbolado()
      await vi.waitFor(() => expect(document.querySelector('arbolado-alert')).not.toBeNull())
      expect(arbolado.species).toBeUndefined()
      expect(document.querySelector('arbolado-alert')?.classList).toContain('alert-danger')
    })

    it('uses the copy kept from the last load when the API fails', async () => {
      await vi.waitFor(async () => expect(await Database.get(STORE_NAMES.meta, STORE_KEYS.meta.species)).toHaveLength(4))
      mockFetch({ '/especies': () => new Response('boom', { status: 500 }) })
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await arbolado.loadSpecies()
      expect(arbolado.species?.map(species => species.id)).toEqual([1, 2, 3, 4])
      expect(document.querySelector('arbolado-alert')).toBeNull()
    })

    it('uses the copy without asking the API while offline', async () => {
      await vi.waitFor(async () => expect(await Database.get(STORE_NAMES.meta, STORE_KEYS.meta.species)).toHaveLength(4))
      const fetchMock = mockFetch({ '/especies': () => [] })
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
      const loaded = vi.fn()
      document.addEventListener('arbolado:species/loaded', loaded)
      await arbolado.loadSpecies()
      expect(fetchMock).not.toHaveBeenCalled()
      expect(arbolado.species).toHaveLength(4)
      expect(loaded).toHaveBeenCalledOnce()
    })

    it('shows an alert when offline with no copy', async () => {
      await forgetSpecies()
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
      arbolado = new Arbolado()
      await vi.waitFor(() => expect(document.querySelector('arbolado-alert')).not.toBeNull())
      expect(arbolado.species).toBeUndefined()
    })

    it('toggles the loading state around the request', async () => {
      const states: boolean[] = []
      document.addEventListener('arbolado:loading', event => states.push(event.detail.loading))
      await arbolado.loadSpecies()
      expect(states).toEqual([true, false])
    })
  })

  describe('setLoading', () => {
    it('stays loading until every overlapping task has ended', () => {
      const states: boolean[] = []
      document.addEventListener('arbolado:loading', event => states.push(event.detail.loading))
      arbolado.setLoading(true)
      arbolado.setLoading(true)
      arbolado.setLoading(false)
      expect(states).toEqual([true])
      arbolado.setLoading(false)
      expect(states).toEqual([true, false])
    })

    it('ignores extra ends', () => {
      const states: boolean[] = []
      document.addEventListener('arbolado:loading', event => states.push(event.detail.loading))
      arbolado.setLoading(false)
      arbolado.setLoading(true)
      expect(states).toEqual([true])
    })
  })

  describe('fetchAPI', () => {
    it('prefixes the API URL and asks for JSON', async () => {
      const fetchMock = mockFetch({ '/arboles': () => [] })
      await arbolado.fetchAPI('/arboles')
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
      expect(url).toBe('https://api.test/arboles')
      expect((init.headers as Headers).get('Accept')).toBe('application/json')
    })

    it('does not emit loading events when loadingIndicator is false', async () => {
      mockFetch({ '/arboles': () => [] })
      const listener = vi.fn()
      document.addEventListener('arbolado:loading', listener)
      await arbolado.fetchAPI('/arboles', { loadingIndicator: false })
      expect(listener).not.toHaveBeenCalled()
    })

    it('clears the loading state even if the request throws', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
      const states: boolean[] = []
      document.addEventListener('arbolado:loading', event => states.push(event.detail.loading))
      await expect(arbolado.fetchAPI('/arboles')).rejects.toThrow('offline')
      expect(states).toEqual([true, false])
    })

    it('gives up when the response takes too long to start arriving', async () => {
      vi.useFakeTimers()
      // Never answers, but stops when aborted, like the real one
      vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason))
      })))
      const states: boolean[] = []
      document.addEventListener('arbolado:loading', event => states.push(event.detail.loading))
      const request = arbolado.fetchAPI('/arboles')
      const result = expect(request).rejects.toSatisfy(Arbolado.isTimeout)
      vi.advanceTimersByTime(Arbolado.FETCH_TIMEOUT)
      await result
      expect(states).toEqual([true, false])
      vi.useRealTimers()
    })

    it('takes a custom timeout', async () => {
      vi.useFakeTimers()
      vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason))
      })))
      const request = arbolado.fetchAPI('/arboles', { timeout: 1000 })
      const result = expect(request).rejects.toSatisfy(Arbolado.isTimeout)
      vi.advanceTimersByTime(1000)
      await result
      vi.useRealTimers()
    })
  })

  describe('uploadAPI', () => {
    it('posts the body to the API and returns its response', async () => {
      const fetchMock = mockFetch({ '/arboles': () => ({ id: 1 }) })
      const body = new FormData()
      body.set('species', 'Tipuana tipu')
      const response = await arbolado.uploadAPI('/arboles', body)
      expect(response.status).toBe(200)
      expect(response.headers.get('Content-Type')).toBe('application/json')
      expect(await response.json()).toEqual({ id: 1 })
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
      expect(url).toBe('https://api.test/arboles')
      expect(init.method).toBe('POST')
      expect(init.body).toBe(body)
      expect((init.headers as Headers).get('Accept')).toBe('application/json')
    })

    it('returns error responses instead of rejecting', async () => {
      mockFetch({ '/arboles': () => new Response('', { status: 422 }) })
      const response = await arbolado.uploadAPI('/arboles', new FormData())
      expect(response.status).toBe(422)
    })

    it('shows the loader with its text and the upload progress', async () => {
      mockFetch({ '/arboles': () => ({}) })
      const loading: { loading: boolean, text?: string }[] = []
      const progress: number[] = []
      const onProgress = vi.fn()
      document.addEventListener('arbolado:loading', event => loading.push(event.detail))
      document.addEventListener('arbolado:loading/progress', event => progress.push(event.detail.progress))
      await arbolado.uploadAPI('/arboles', new FormData(), { loadingText: 'Enviando el árbol', onProgress })
      expect(loading).toEqual([{ loading: true, text: 'Enviando el árbol' }, { loading: false }])
      expect(progress[0]).toBe(0)
      expect(progress[progress.length - 1]).toBe(1)
      expect(onProgress.mock.calls.map(([value]) => value)).toEqual(progress)
    })

    it('neither shows the loader nor its progress when loadingIndicator is false', async () => {
      mockFetch({ '/arboles': () => ({}) })
      const listener = vi.fn()
      document.addEventListener('arbolado:loading', listener)
      document.addEventListener('arbolado:loading/progress', listener)
      const onProgress = vi.fn()
      await arbolado.uploadAPI('/arboles', new FormData(), { loadingIndicator: false, onProgress })
      expect(listener).not.toHaveBeenCalled()
      expect(onProgress).toHaveBeenCalled()
    })

    it('rejects and hides the loader when the connection fails', async () => {
      mockFetch({ '/arboles': () => { throw new TypeError('Failed to fetch') } })
      const states: boolean[] = []
      document.addEventListener('arbolado:loading', event => states.push(event.detail.loading))
      await expect(arbolado.uploadAPI('/arboles', new FormData())).rejects.toThrow(TypeError)
      expect(states).toEqual([true, false])
    })

    it('gives up when the upload stalls', async () => {
      vi.useFakeTimers()
      const abort = vi.fn()
      // Sends nothing and never answers. Aborting ends it, like the real one
      vi.stubGlobal('XMLHttpRequest', class extends EventTarget {
        upload = new EventTarget()
        open() {}
        setRequestHeader() {}
        send() {}
        abort() {
          abort()
          this.dispatchEvent(new ProgressEvent('loadend'))
        }
      })
      const states: boolean[] = []
      document.addEventListener('arbolado:loading', event => states.push(event.detail.loading))
      const result = expect(arbolado.uploadAPI('/arboles', new FormData())).rejects.toSatisfy(Arbolado.isTimeout)
      vi.advanceTimersByTime(Arbolado.UPLOAD_STALL_TIMEOUT - 1)
      expect(abort).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      await result
      expect(abort).toHaveBeenCalledOnce()
      expect(states).toEqual([true, false])
      vi.useRealTimers()
    })
  })

  it('emitEvent dispatches a CustomEvent with the given detail', () => {
    const listener = vi.fn()
    document.addEventListener('arbolado:search', listener)
    arbolado.emitEvent(document, 'arbolado:search', { filters: { flavors: true } })
    expect(listener.mock.calls[0]![0].detail).toEqual({ filters: { flavors: true } })
  })

  it('loadTemplate returns a fresh copy of the HTML each time', () => {
    const html = '<p js-test>hola</p>'
    const first = arbolado.loadTemplate(html) as DocumentFragment
    const second = arbolado.loadTemplate(html) as DocumentFragment
    expect(first.querySelector('[js-test]')?.textContent).toBe('hola')
    expect(first.firstChild).not.toBe(second.firstChild)
  })

  describe('URL handling', () => {
    it('pushURL keeps the current query params', () => {
      arbolado.queryParams = new URLSearchParams('user_sabores=1')
      arbolado.pushURL('/especie/citrus-limon')
      expect(window.location.pathname).toBe('/especie/citrus-limon')
      expect(window.location.search).toBe('?user_sabores=1')
    })

    it('pushURL omits the "?" when there are no query params', () => {
      arbolado.queryParams = new URLSearchParams()
      arbolado.pushURL('/especie/citrus-limon')
      expect(window.location.href).toMatch(/\/especie\/citrus-limon$/)
    })

    it('loadSourceFromURL sets the source filter from /fuente/<slug>', () => {
      history.pushState(null, '', '/fuente/mi-fuente')
      window.scrollTo = vi.fn()
      const listener = vi.fn()
      document.addEventListener('arbolado:search', listener)
      arbolado.loadSourceFromURL()
      expect(arbolado.dataSource.filters).toEqual({ sourceUrl: 'mi-fuente' })
      expect(listener).toHaveBeenCalledOnce()
    })

    it('loadSourceFromURL ignores other paths', () => {
      history.pushState(null, '', '/especie/citrus-limon')
      arbolado.loadSourceFromURL()
      expect(arbolado.dataSource.filters).toEqual({})
    })

    it('updates queryParams and emits an event when navigating to another URL', () => {
      const emit = vi.spyOn(arbolado, 'emitEvent')
      history.pushState(null, '', '/?user_sabores=1')
      window.dispatchEvent(new PopStateEvent('popstate'))
      expect(arbolado.queryParams.get('user_sabores')).toBe('1')
      expect(emit).toHaveBeenCalledExactlyOnceWith(document, 'arbolado:url/change')
    })

    it('ignores navigating to an entry with the same URL', () => {
      const emit = vi.spyOn(arbolado, 'emitEvent')
      history.pushState({ modal: 'test' }, '', location.href)
      window.dispatchEvent(new PopStateEvent('popstate'))
      expect(emit).not.toHaveBeenCalled()
    })

    it('pushHistory replaces the entry of an open modal instead of adding one', () => {
      history.pushState({ modal: 'test' }, '', location.href)
      const length = history.length
      arbolado.pushHistory('/especie/citrus-limon')
      expect(history.length).toBe(length)
      expect(history.state).toBeNull()
      expect(location.pathname).toBe('/especie/citrus-limon')
      arbolado.pushHistory('/')
      expect(history.length).toBe(length + 1)
    })
  })

  describe('Escape key stack', () => {
    const pressEsc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))

    it('calls only the most recently pushed handler', () => {
      const first = vi.fn()
      const second = vi.fn()
      arbolado.callOnEscPush(first)
      arbolado.callOnEscPush(second)
      pressEsc()
      expect(second).toHaveBeenCalledOnce()
      expect(first).not.toHaveBeenCalled()
      pressEsc()
      expect(first).toHaveBeenCalledOnce()
    })

    it('ignores other keys and removed handlers', () => {
      const handler = vi.fn()
      arbolado.callOnEscPush(handler)
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      arbolado.callOnEscRemove(handler)
      pressEsc()
      expect(handler).not.toHaveBeenCalled()
    })
  })

  it('body scroll is only restored after every hide has been undone', () => {
    arbolado.hideBodyScroll()
    arbolado.hideBodyScroll()
    arbolado.showBodyScroll()
    expect(document.body.classList).toContain('disable-scroll')
    arbolado.showBodyScroll()
    expect(document.body.classList).not.toContain('disable-scroll')
    // Extra calls must not push the counter below zero
    arbolado.showBodyScroll()
    arbolado.hideBodyScroll()
    expect(document.body.classList).toContain('disable-scroll')
  })

  it('validateForm flags the form and focuses the first invalid input', () => {
    document.body.insertAdjacentHTML('beforeend', `
      <form>
        <input name="ok" value="x" required>
        <input name="missing" required>
      </form>
    `)
    const form = document.querySelector('form')!
    expect(arbolado.validateForm(form)).toBe(false)
    expect(form.classList).toContain('was-validated')
    expect(document.activeElement?.getAttribute('name')).toBe('missing')
    ;(form.elements.namedItem('missing') as HTMLInputElement).value = 'y'
    expect(arbolado.validateForm(form)).toBe(true)
  })

  it('emits an event when the overlay is clicked', () => {
    const listener = vi.fn()
    document.addEventListener('arbolado:overlay/click', listener)
    arbolado.overlay.click()
    expect(listener).toHaveBeenCalledOnce()
  })

  it('addressLookup sends a bounded search to Nominatim', async () => {
    const fetchMock = mockFetch({ '/search': () => [{ lat: '1', lon: '2' }] })
    const bounds = { getWest: () => 1, getSouth: () => 2, getEast: () => 3, getNorth: () => 4 }
    const result = await arbolado.addressLookup('Plaza', bounds as never)
    expect(result).toEqual([{ lat: '1', lon: '2' }])
    const url = new URL(fetchMock.mock.calls[0]![0].toString())
    expect(url.searchParams.get('q')).toBe('Plaza')
    expect(url.searchParams.get('viewbox')).toBe('1,2,3,4')
  })
})
