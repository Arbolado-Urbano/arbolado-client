import { beforeEach, describe, expect, it, vi } from 'vitest'

import Captcha from './Captcha'
import { setupArbolado } from '../test/helpers'

customElements.define('arbolado-captcha', Captcha)

/**
 * Adds a captcha to the page.
 *
 * @return The captcha element.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-captcha></arbolado-captcha>')
  return document.querySelector('arbolado-captcha') as Captcha
}

describe('Captcha', () => {
  /** Fake Turnstile API. */
  let turnstile: { render: ReturnType<typeof vi.fn>, execute: ReturnType<typeof vi.fn>, reset: ReturnType<typeof vi.fn> }

  beforeEach(async () => {
    await setupArbolado()
    vi.stubEnv('VITE_CAPTCHA_KEY', 'site-key')
    turnstile = { render: vi.fn(), execute: vi.fn(), reset: vi.fn() }
    vi.stubGlobal('turnstile', turnstile)
  })

  it('renders the widget once the Turnstile script loads', () => {
    const captcha = render()
    expect(captcha.rendered).toBe(false)
    window.Arbolado.emitEvent(document, 'arbolado:captcha/loaded')
    expect(turnstile.render).toHaveBeenCalledWith(captcha, { sitekey: 'site-key', callback: captcha.callback, size: 'normal' })
    expect(captcha.rendered).toBe(true)
  })

  it('renders the widget on execute if the script loaded first', () => {
    const captcha = render()
    captcha.execute()
    expect(turnstile.render).toHaveBeenCalledWith(captcha, expect.anything())
    expect(turnstile.execute).toHaveBeenCalledWith(captcha)
  })

  it('does not render the widget twice', () => {
    const captcha = render()
    window.Arbolado.emitEvent(document, 'arbolado:captcha/loaded')
    turnstile.render.mockClear()
    captcha.execute()
    expect(turnstile.render).not.toHaveBeenCalled()
  })

  it('resolves execute with the token and hides itself', async () => {
    const captcha = render()
    const token = captcha.execute()
    expect(captcha.classList).toContain('show')
    // Turnstile calls back with the token
    captcha.callback('the-token')
    await expect(token).resolves.toBe('the-token')
    expect(captcha.classList).not.toContain('show')
    expect(turnstile.reset).toHaveBeenCalledOnce()
  })

  it('shows as a popover, under the alerts', () => {
    const captcha = render()
    expect(captcha.getAttribute('popover')).toBe('manual')
    const showPopover = vi.spyOn(captcha, 'showPopover')
    const raiseAlerts = vi.spyOn(window.Arbolado, 'raiseAlerts')
    captcha.execute()
    expect(showPopover).toHaveBeenCalledOnce()
    expect(raiseAlerts).toHaveBeenCalledAfter(showPopover)
  })

  it('rejects execute when Turnstile fails and hides itself', async () => {
    const captcha = render()
    const error = new Error('turnstile failed')
    turnstile.execute.mockImplementation(() => { throw error })
    await expect(captcha.execute()).rejects.toBe(error)
    expect(captcha.classList).not.toContain('show')
  })

  it('does not let a failed execute take the next token', async () => {
    const captcha = render()
    turnstile.execute.mockImplementationOnce(() => { throw new Error('turnstile failed') })
    await expect(captcha.execute()).rejects.toThrow()
    const token = captcha.execute()
    // The failed request's listener would hide the widget as soon as the callback event fires
    const hide = vi.spyOn(captcha.classList, 'remove')
    captcha.callback('the-token')
    await expect(token).resolves.toBe('the-token')
    expect(hide).toHaveBeenCalledOnce()
  })
})
