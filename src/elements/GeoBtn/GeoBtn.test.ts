import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import GeoBtn from './GeoBtn'
import { setupArbolado } from '../../test/helpers'

customElements.define('arbolado-geo-btn', GeoBtn)

// jsdom has no geolocation: these are the standard error codes
const ERROR_CODES = { PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }

/** Coordinates returned by the fake geolocation. */
const COORDS = { latitude: -34.6, longitude: -58.4 } as GeolocationCoordinates

/**
 * Adds a button to the page and records the events it emits.
 *
 * @return The element, a helper to click it and the event listeners.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-geo-btn></arbolado-geo-btn>')
  const element = document.querySelector('arbolado-geo-btn') as GeoBtn
  const searching = vi.fn()
  const success = vi.fn()
  const error = vi.fn()
  element.addEventListener('arbolado:geo/searching', searching)
  element.addEventListener('arbolado:geo/success', (event) => success(event.detail))
  element.addEventListener('arbolado:geo/error', (event) => error(event.detail))
  return {
    element,
    /** Clicks the button. */
    click: () => element.querySelector<HTMLButtonElement>('[js-geo-btn]')!.click(),
    searching,
    success,
    error,
  }
}

/**
 * Lets pending promises resolve.
 *
 * @return Promise that resolves on the next macrotask.
 */
const settle = () => new Promise(resolve => setTimeout(resolve))

describe('GeoBtn', () => {
  /** Fake `navigator.geolocation.getCurrentPosition`. */
  let getCurrentPosition: ReturnType<typeof vi.fn>
  /** Spy on `window.alert`, which jsdom doesn't implement. */
  let alert: ReturnType<typeof vi.spyOn>

  beforeEach(async () => {
    await setupArbolado()
    getCurrentPosition = vi.fn()
    Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition }, configurable: true })
    vi.stubGlobal('GeolocationPositionError', ERROR_CODES)
    alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    delete (navigator as { geolocation?: Geolocation }).geolocation
  })

  it('renders the button only once', () => {
    const { element } = render()
    document.body.append(element)
    expect(element.querySelectorAll('[js-geo-btn]')).toHaveLength(1)
  })

  it('emits the browser location', async () => {
    getCurrentPosition.mockImplementation((resolve: PositionCallback) => resolve({ coords: COORDS } as GeolocationPosition))
    const { click, searching, success, error } = render()
    click()
    expect(searching).toHaveBeenCalledOnce()
    await settle()
    expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), { enableHighAccuracy: true })
    expect(success).toHaveBeenCalledExactlyOnceWith({ lat: -34.6, lng: -58.4 })
    expect(error).not.toHaveBeenCalled()
  })

  it.each([
    [ERROR_CODES.PERMISSION_DENIED, 'está desactivado'],
    [ERROR_CODES.POSITION_UNAVAILABLE, 'Error al acceder'],
    [ERROR_CODES.TIMEOUT, 'Error al acceder'],
    [99, 'No es posible determinar'],
  ])('alerts and emits an error when the browser fails with code %i', async (code, message) => {
    const err = { code, message: 'fail' }
    getCurrentPosition.mockImplementation((_: PositionCallback, reject: PositionErrorCallback) => reject(err as GeolocationPositionError))
    const { click, success, error } = render()
    click()
    await settle()
    expect(alert).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(message))
    expect(error).toHaveBeenCalledExactlyOnceWith({ error: err })
    expect(success).not.toHaveBeenCalled()
  })

  describe('inside the iOS app', () => {
    /** Fake location method of the iOS wrapper. */
    let iosGetCurrentPosition: ReturnType<typeof vi.fn>

    beforeEach(() => {
      iosGetCurrentPosition = vi.fn()
      vi.stubGlobal('ios', { getCurrentPosition: iosGetCurrentPosition })
    })

    /**
     * Answers the location request like the iOS app does.
     *
     * @param detail - The event detail.
     */
    const answer = (detail: HTMLElementEventMap['arbolado:ios/location']['detail']) => {
      document.dispatchEvent(new CustomEvent('arbolado:ios/location', { detail }))
    }

    it('asks the app instead of the browser', () => {
      const { click } = render()
      click()
      expect(iosGetCurrentPosition).toHaveBeenCalledOnce()
      expect(getCurrentPosition).not.toHaveBeenCalled()
    })

    it('emits the location the app returns', () => {
      const { click, success } = render()
      click()
      answer({ coords: COORDS })
      expect(success).toHaveBeenCalledExactlyOnceWith({ lat: -34.6, lng: -58.4 })
    })

    it.each([
      ['2' as const, 'Configuración'],
      ['3' as const, 'Error al acceder'],
    ])('alerts and emits error "%s"', (code, message) => {
      const { click, error } = render()
      click()
      answer({ error: code })
      expect(alert).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(message))
      expect(error).toHaveBeenCalledExactlyOnceWith({ error: code })
    })

    it('emits an error without alerting when the user just denied access', () => {
      const { click, error } = render()
      click()
      // Error "1" isn't in the event type, but the app sends it
      answer({ error: '1' } as unknown as { error: '2' })
      expect(alert).not.toHaveBeenCalled()
      expect(error).toHaveBeenCalledOnce()
    })

    it('handles only one answer per click', () => {
      const { click, success } = render()
      click()
      answer({ coords: COORDS })
      answer({ coords: COORDS })
      expect(success).toHaveBeenCalledOnce()
    })
  })
})
