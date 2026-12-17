import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ConnectionStatus from './ConnectionStatus'
import { setupArbolado } from '../../test/helpers'

customElements.define('arbolado-connection-status', ConnectionStatus)

/**
 * Adds a connection indicator to the page.
 *
 * @return The indicator.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-connection-status></arbolado-connection-status>')
  return document.querySelector('arbolado-connection-status') as ConnectionStatus
}

/**
 * Makes the browser lose or get back the connection.
 *
 * @param online - Whether it's online.
 */
const setOnline = (online: boolean) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  window.dispatchEvent(new Event(online ? 'online' : 'offline'))
}

describe('ConnectionStatus', () => {
  beforeEach(async () => {
    await setupArbolado()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is a live region, hidden while online', () => {
    const status = render()
    expect(status.getAttribute('role')).toBe('status')
    expect(status.hasAttribute('state')).toBe(false)
    expect(status.textContent!.trim()).toBe('')
  })

  it('renders its template only once', () => {
    const status = render()
    document.body.append(status)
    expect(status.querySelectorAll('arbolado-icon')).toHaveLength(2)
  })

  it('tells when the connection is lost, once shown so that it is announced', () => {
    const status = render()
    setOnline(false)
    expect(status.getAttribute('state')).toBe('offline')
    expect(status.textContent!.trim()).toBe('')
    vi.runAllTimers()
    expect(status.textContent!.trim()).toBe('Sin conexión')
  })

  it('starts shown when the page loads offline', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const status = render()
    vi.runAllTimers()
    expect(status.getAttribute('state')).toBe('offline')
    expect(status.textContent!.trim()).toBe('Sin conexión')
  })

  it('tells for a few seconds that the connection is back', () => {
    const status = render()
    setOnline(false)
    vi.runAllTimers()
    setOnline(true)
    expect(status.getAttribute('state')).toBe('restored')
    vi.advanceTimersByTime(ConnectionStatus.restoredTimeout - 1)
    expect(status.textContent!.trim()).toBe('Conexión restablecida')
    vi.advanceTimersByTime(1)
    expect(status.hasAttribute('state')).toBe(false)
    expect(status.textContent!.trim()).toBe('')
  })

  it('stays offline if the connection drops again while telling it came back', () => {
    const status = render()
    setOnline(false)
    setOnline(true)
    setOnline(false)
    vi.runAllTimers()
    expect(status.getAttribute('state')).toBe('offline')
    expect(status.textContent!.trim()).toBe('Sin conexión')
  })

  it('says nothing when the browser reports being online without having been offline', () => {
    const status = render()
    setOnline(true)
    vi.runAllTimers()
    expect(status.hasAttribute('state')).toBe(false)
  })
})
