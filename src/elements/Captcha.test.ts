import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import Captcha from './Captcha'
import { setupArbolado } from '../test/helpers'

customElements.define('arbolado-captcha', Captcha)

/** Parameters the captcha rendered its Turnstile widget with. */
type RenderParameters = Turnstile.RenderParameters

/**
 * Adds a captcha to the page.
 *
 * @return The captcha element.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-captcha></arbolado-captcha>')
  return document.querySelector('arbolado-captcha') as Captcha
}

/**
 * Lets pending promises resolve.
 *
 * @return Promise that resolves after the pending microtasks.
 */
const flush = () => Promise.resolve()

describe('Captcha', () => {
  /** Fake Turnstile API. */
  let turnstile: { render: ReturnType<typeof vi.fn>, reset: ReturnType<typeof vi.fn> }
  /** Global loading state changes. */
  let setLoading: ReturnType<typeof vi.spyOn>

  /**
   * Parameters of the last widget rendered, with its callbacks.
   *
   * @return The parameters.
   */
  const widget = () => turnstile.render.mock.lastCall![1] as RenderParameters

  beforeEach(async () => {
    await setupArbolado()
    vi.stubEnv('VITE_CAPTCHA_KEY', 'site-key')
    turnstile = { render: vi.fn(), reset: vi.fn() }
    vi.stubGlobal('turnstile', turnstile)
    setLoading = vi.spyOn(window.Arbolado, 'setLoading')
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders an invisible widget inside itself when started', () => {
    const captcha = render()
    expect(turnstile.render).not.toHaveBeenCalled()
    captcha.start()
    captcha.start()
    expect(turnstile.render).toHaveBeenCalledOnce()
    const [container, params] = turnstile.render.mock.lastCall!
    expect(captcha.contains(container)).toBe(true)
    expect(params).toMatchObject({ sitekey: 'site-key', appearance: 'interaction-only' })
  })

  it('waits for the Turnstile script to render', () => {
    vi.stubGlobal('turnstile', undefined)
    const captcha = render()
    captcha.start()
    vi.stubGlobal('turnstile', turnstile)
    expect(turnstile.render).not.toHaveBeenCalled()
    window.Arbolado.emitEvent(document, 'arbolado:captcha/loaded')
    expect(turnstile.render).toHaveBeenCalledOnce()
  })

  it('gives the ready token right away and runs the challenge again', async () => {
    const captcha = render()
    captcha.start()
    widget().callback!('the-token')
    await expect(captcha.getToken()).resolves.toBe('the-token')
    expect(setLoading).not.toHaveBeenCalled()
    expect(turnstile.reset).toHaveBeenCalledOnce()
  })

  it('starts the challenge when asked for a token before starting', async () => {
    const captcha = render()
    const token = captcha.getToken()
    expect(turnstile.render).toHaveBeenCalledOnce()
    widget().callback!('the-token')
    await expect(token).resolves.toBe('the-token')
  })

  it('shows the loader while the challenge runs', async () => {
    const captcha = render()
    captcha.start()
    const token = captcha.getToken()
    expect(setLoading).toHaveBeenCalledWith(true, 'Verificando que seas humano')
    widget().callback!('the-token')
    await expect(token).resolves.toBe('the-token')
    expect(setLoading).toHaveBeenLastCalledWith(false)
    // The token was used: the next one is on its way
    expect(turnstile.reset).toHaveBeenCalledOnce()
  })

  it('gives the form back when the challenge needs the user', async () => {
    const captcha = render()
    captcha.start()
    const token = captcha.getToken()
    widget()['before-interactive-callback']!()
    await expect(token).resolves.toBeNull()
    expect(setLoading).toHaveBeenLastCalledWith(false)
    expect(captcha.querySelector('[role=status]')!.textContent).toBe('Confirmá que sos humano para continuar.')
  })

  it('points to the challenge while the user has to solve it, then gives its token', async () => {
    const captcha = render()
    captcha.start()
    widget()['before-interactive-callback']!()
    await expect(captcha.getToken()).resolves.toBeNull()
    expect(setLoading).not.toHaveBeenCalled()
    const status = captcha.querySelector('[role=status]')!
    expect(status.textContent).toBe('Confirmá que sos humano para continuar.')
    widget()['after-interactive-callback']!()
    widget().callback!('the-token')
    expect(status.textContent).toBe('')
    await expect(captcha.getToken()).resolves.toBe('the-token')
  })

  it('rejects when the challenge fails', async () => {
    const captcha = render()
    captcha.start()
    const token = captcha.getToken()
    widget()['error-callback']!('300010')
    await expect(token).rejects.toThrow('300010')
    expect(setLoading).toHaveBeenLastCalledWith(false)
  })

  it('rejects when the challenge takes too long', async () => {
    vi.useFakeTimers()
    const captcha = render()
    captcha.start()
    const token = captcha.getToken()
    const rejected = expect(token).rejects.toThrow()
    vi.advanceTimersByTime(Captcha.timeout)
    await rejected
    // A late token is kept for the next request
    widget().callback!('late-token')
    await expect(captcha.getToken()).resolves.toBe('late-token')
  })

  it('drops expired tokens', async () => {
    const captcha = render()
    captcha.start()
    widget().callback!('old-token')
    widget()['expired-callback']!('old-token')
    const token = captcha.getToken()
    await flush()
    expect(setLoading).toHaveBeenCalledWith(true, expect.any(String))
    widget().callback!('new-token')
    await expect(token).resolves.toBe('new-token')
  })
})
