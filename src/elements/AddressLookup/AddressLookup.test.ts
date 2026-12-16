import { type LngLatBounds } from 'mapbox-gl'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import AddressLookup from './AddressLookup'
import { mockFetch, setupArbolado, type RouteHandler } from '../../test/helpers'

customElements.define('arbolado-address-lookup', AddressLookup)

// Shaped like Nominatim search results, extra fields trimmed
const RESULTS = [
  { display_name: 'Plaza Irlanda, Caballito', lat: '-34.6146', lon: '-58.4447' },
  { display_name: 'Parque Centenario, Caballito', lat: '-34.6063', lon: '-58.4355' },
]

/**
 * Adds an address lookup to the page.
 *
 * @return The element and its inner elements.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-address-lookup></arbolado-address-lookup>')
  const element = document.querySelector('arbolado-address-lookup') as AddressLookup
  return {
    element,
    input: element.querySelector('[js-address-lookup-input]') as HTMLInputElement,
    button: element.querySelector('[js-address-lookup-btn]') as HTMLButtonElement,
    loading: element.querySelector('[js-address-lookup-loading]') as HTMLElement,
    results: element.querySelector('[js-address-lookup-results]') as HTMLElement,
    status: element.querySelector('[js-address-lookup-status]') as HTMLElement,
    /** Result buttons currently listed. */
    items: () => [...element.querySelectorAll<HTMLButtonElement>('[js-address-lookup-item-btn]')],
  }
}

/**
 * Mocks the Nominatim search endpoint.
 *
 * @param handler - Answers each search.
 * @return The mocked fetch.
 */
const mockSearch = (handler: RouteHandler = () => RESULTS) => mockFetch({ '/search': handler })

/**
 * Lets pending promises (fetch, JSON parsing) resolve.
 *
 * @return Promise that resolves on the next macrotask.
 */
const settle = () => new Promise(resolve => setTimeout(resolve))

describe('AddressLookup', () => {
  beforeEach(async () => {
    await setupArbolado()
  })

  it('renders its template only once', () => {
    const { element } = render()
    document.body.append(element)
    expect(element.querySelectorAll('[js-address-lookup-input]')).toHaveLength(1)
  })

  it('searches the typed text and lists the results', async () => {
    const fetch = mockSearch()
    const { input, button, results, items } = render()
    input.value = 'plaza'
    button.click()
    await settle()
    const url = new URL(fetch.mock.calls[0][0].toString())
    expect(url.searchParams.get('q')).toBe('plaza')
    expect(url.searchParams.has('viewbox')).toBe(false)
    expect(results.classList).not.toContain('d-none')
    expect(items().map(item => item.textContent)).toEqual(RESULTS.map(result => result.display_name))
  })

  it('searches on Enter', async () => {
    const fetch = mockSearch()
    const { input } = render()
    input.value = 'plaza'
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })
    input.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    await settle()
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('ignores other keys', () => {
    const fetch = mockSearch()
    const { input } = render()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('shows the spinner instead of the button while searching', async () => {
    mockSearch()
    const { button, loading } = render()
    button.click()
    expect(loading.classList).not.toContain('d-none')
    expect(button.classList).toContain('d-none')
    await settle()
    expect(loading.classList).toContain('d-none')
    expect(button.classList).not.toContain('d-none')
  })

  it('limits the search to the given bounds', async () => {
    const fetch = mockSearch()
    const { element, button } = render()
    element.setBounds({ getWest: () => -58.5, getSouth: () => -34.7, getEast: () => -58.3, getNorth: () => -34.5 } as LngLatBounds)
    button.click()
    await settle()
    const url = new URL(fetch.mock.calls[0][0].toString())
    expect(url.searchParams.get('viewbox')).toBe('-58.5,-34.7,-58.3,-34.5')
  })

  it('replaces the previous results', async () => {
    mockSearch()
    const { button, items } = render()
    button.click()
    await settle()
    button.click()
    await settle()
    expect(items()).toHaveLength(RESULTS.length)
  })

  it('hides the list and says so when nothing is found', async () => {
    let response: unknown = RESULTS
    mockSearch(() => response)
    const { button, results, status } = render()
    button.click()
    await settle()
    response = []
    button.click()
    await settle()
    expect(results.classList).toContain('d-none')
    expect(status.textContent).toBe('No se encontraron lugares en la zona del mapa.')
    expect(status.classList).not.toContain('visually-hidden')
  })

  it('announces the number of results without showing it', async () => {
    mockSearch()
    const { button, status } = render()
    button.click()
    await settle()
    expect(status.getAttribute('role')).toBe('status')
    expect(status.textContent).toBe('2 resultados')
    expect(status.classList).toContain('visually-hidden')
  })

  it('names the search box and button', () => {
    const { input, button } = render()
    expect(input.getAttribute('aria-label')).toBe('Buscá un lugar')
    expect(button.getAttribute('aria-label')).toBe('Buscar')
  })

  it('alerts when the search fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockSearch(() => new Response('oops', { status: 500 }))
    const { button, results } = render()
    button.click()
    await settle()
    expect(results.classList).toContain('d-none')
    expect(document.querySelector('arbolado-alert')!.textContent).toContain('No se pudo buscar la dirección')
  })

  it('emits the selected address and shows it in the input', async () => {
    mockSearch()
    const { element, button, input, results, items } = render()
    const selected = vi.fn()
    element.addEventListener('arbolado:address/selected', (event) => selected(event.detail))
    button.click()
    await settle()
    items()[1].click()
    expect(selected).toHaveBeenCalledExactlyOnceWith({ lat: -34.6063, lng: -58.4355 })
    expect(input.value).toBe('Parque Centenario, Caballito')
    expect(results.classList).toContain('d-none')
    expect(document.activeElement).toBe(input)
  })
})
