import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import Alert from './Alert'
import { setupArbolado } from '../../test/helpers'

/**
 * Adds an alert to the page.
 *
 * @param alert - The alert.
 * @return The same alert.
 */
const connect = (alert: Alert) => {
  document.body.append(alert)
  return alert
}

describe('Alert', () => {
  beforeEach(async () => {
    await setupArbolado()
  })

  it('renders nothing until connected', () => {
    const alert = new Alert('success', 'Árbol guardado')
    expect(alert.children).toHaveLength(0)
    expect(alert.classList).toHaveLength(0)
  })

  it('renders its type and content once connected', () => {
    const alert = connect(new Alert('success', 'Árbol guardado'))
    expect(alert.classList).toContain('alert-success')
    expect(alert.getAttribute('role')).toBe('alert')
    expect(alert.querySelector('[js-alert-content]')!.textContent).toBe('Árbol guardado')
    // The template is rendered only once
    expect(alert.querySelectorAll('[js-alert-close]')).toHaveLength(1)
  })

  describe('timeout', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('hides itself after the default timeout', () => {
      const alert = connect(new Alert('info', 'hola'))
      vi.advanceTimersByTime(Alert.DEFAULT_TIMEOUT - 1)
      expect(alert.classList).not.toContain('hide')
      vi.advanceTimersByTime(1)
      expect(alert.classList).toContain('hide')
    })

    it('hides itself after the given timeout', () => {
      const alert = connect(new Alert('info', 'hola', 1000))
      vi.advanceTimersByTime(1000)
      expect(alert.classList).toContain('hide')
    })

    it('stays until closed with a timeout of 0', () => {
      const alert = connect(new Alert('info', 'hola', 0))
      vi.advanceTimersByTime(60000)
      expect(alert.classList).not.toContain('hide')
    })

    it('waits while it has the focus, starting over when it loses it', () => {
      const outside = document.createElement('button')
      document.body.append(outside)
      const alert = connect(new Alert('info', 'hola', 1000))
      alert.querySelector<HTMLButtonElement>('[js-alert-close]')!.focus()
      vi.advanceTimersByTime(5000)
      expect(alert.classList).not.toContain('hide')
      outside.focus()
      vi.advanceTimersByTime(999)
      expect(alert.classList).not.toContain('hide')
      vi.advanceTimersByTime(2)
      expect(alert.classList).toContain('hide')
    })

    it('waits while the pointer is on it', () => {
      const alert = connect(new Alert('info', 'hola', 1000))
      alert.dispatchEvent(new MouseEvent('mouseenter'))
      vi.advanceTimersByTime(5000)
      expect(alert.classList).not.toContain('hide')
      alert.dispatchEvent(new MouseEvent('mouseleave'))
      vi.advanceTimersByTime(1000)
      expect(alert.classList).toContain('hide')
    })
  })

  it('emits "closed" once the hide animation ends', async () => {
    const alert = connect(new Alert('info', 'hola'))
    let finish = () => {}
    const finished = new Promise<void>((resolve) => { finish = resolve })
    alert.getAnimations = () => [{ finished } as unknown as Animation]
    const listener = vi.fn()
    alert.addEventListener('arbolado:alert/closed', listener)
    alert.querySelector<HTMLButtonElement>('[js-alert-close]')!.click()
    await Promise.resolve()
    expect(listener).not.toHaveBeenCalled()
    finish()
    await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
  })

  it('Arbolado.alert shows it in a popover, removed with it when closed', async () => {
    window.Arbolado.alert('danger', 'Error')
    const alert = document.querySelector('arbolado-alert') as Alert
    const container = alert.parentElement!
    expect(container.getAttribute('popover')).toBe('manual')
    const hidePopover = vi.spyOn(container, 'hidePopover')
    vi.spyOn(container, 'matches').mockReturnValue(true)
    alert.hide()
    await vi.waitFor(() => expect(document.querySelector('arbolado-alert')).toBeNull())
    expect(hidePopover).toHaveBeenCalledOnce()
  })

  it('Arbolado.raiseAlerts shows the alerts again, on top of the top layer', () => {
    // Nothing to raise yet
    expect(() => window.Arbolado.raiseAlerts()).not.toThrow()
    window.Arbolado.alert('danger', 'Error')
    const container = document.querySelector('arbolado-alert')!.parentElement!
    const showPopover = vi.spyOn(container, 'showPopover')
    const hidePopover = vi.spyOn(container, 'hidePopover')
    vi.spyOn(container, 'matches').mockReturnValue(true)
    window.Arbolado.raiseAlerts()
    expect(hidePopover).toHaveBeenCalledOnce()
    expect(showPopover).toHaveBeenCalledOnce()
  })
})
