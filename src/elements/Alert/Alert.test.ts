import { beforeEach, describe, expect, it, vi } from 'vitest'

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

  it('shows as a popover, on top of modals', () => {
    const alert = connect(new Alert('success', 'Árbol guardado'))
    const showPopover = vi.spyOn(alert, 'showPopover')
    expect(alert.getAttribute('popover')).toBe('manual')
    alert.show()
    expect(showPopover).toHaveBeenCalledOnce()
    expect(alert.classList).toContain('show')
  })

  it('applies type and content set before connecting', () => {
    const alert = new Alert()
    alert.setType('info')
    alert.setContent('hola')
    connect(alert)
    expect(alert.classList).toContain('alert-info')
    expect(alert.querySelector('[js-alert-content]')!.textContent).toBe('hola')
  })

  it('setType replaces the previous type', () => {
    const alert = connect(new Alert('danger'))
    alert.setType('info')
    expect(alert.classList).toContain('alert-info')
    expect(alert.classList).not.toContain('alert-danger')
  })

  it('hides itself after the given timeout', () => {
    vi.useFakeTimers()
    try {
      const alert = connect(new Alert('info', 'hola'))
      alert.show(1000)
      expect(alert.classList).toContain('show')
      vi.advanceTimersByTime(1000)
      expect(alert.classList).not.toContain('show')
    } finally {
      vi.useRealTimers()
    }
  })

  it('emits "closed" once the hide transition ends', () => {
    const alert = connect(new Alert('info'))
    const listener = vi.fn()
    alert.addEventListener('arbolado:alert/closed', listener)
    alert.querySelector<HTMLButtonElement>('[js-alert-close]')!.click()
    expect(listener).not.toHaveBeenCalled()
    alert.dispatchEvent(new Event('transitionend'))
    expect(listener).toHaveBeenCalledOnce()
  })

  it('Arbolado.alert adds it to the page and removes it when closed', () => {
    window.Arbolado.alert('danger', 'Error')
    const alert = document.querySelector('arbolado-alert') as Alert
    expect(alert.classList).toContain('show')
    alert.hide()
    alert.dispatchEvent(new Event('transitionend'))
    expect(document.querySelector('arbolado-alert')).toBeNull()
  })
})
