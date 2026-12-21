import { beforeEach, describe, expect, it } from 'vitest'

import OutboxBadge from './OutboxBadge'
import { setupArbolado } from '../../test/helpers'

customElements.define('arbolado-outbox-badge', OutboxBadge)

/**
 * Tells that the number of trees waiting changed.
 *
 * @param count - Trees waiting.
 */
const change = (count: number) => window.Arbolado.emitEvent(document, 'arbolado:outbox/change', { count })

describe('OutboxBadge', () => {
  let button: HTMLButtonElement
  let badge: OutboxBadge

  beforeEach(async () => {
    await setupArbolado()
    document.body.insertAdjacentHTML('beforeend', '<button aria-label="Agregar árbol"><span>Agregar árbol</span><arbolado-outbox-badge></arbolado-outbox-badge></button>')
    button = document.querySelector('button')!
    badge = document.querySelector('arbolado-outbox-badge') as OutboxBadge
  })

  it('is hidden while no tree is waiting', () => {
    expect(badge.hidden).toBe(true)
    expect(badge.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows how many trees are waiting, also in the button\'s name and tooltip', () => {
    change(2)
    expect(badge.hidden).toBe(false)
    expect(badge.textContent).toBe('2')
    expect(button.getAttribute('aria-label')).toBe('Agregar árbol (2 árboles sin enviar)')
    expect(button.title).toBe('Agregar árbol (2 árboles sin enviar)')
    change(1)
    expect(button.getAttribute('aria-label')).toBe('Agregar árbol (1 árbol sin enviar)')
    change(0)
    expect(badge.hidden).toBe(true)
    expect(button.getAttribute('aria-label')).toBe('Agregar árbol')
    expect(button.hasAttribute('title')).toBe(false)
  })

  it('tells while the trees are being sent', () => {
    change(2)
    window.Arbolado.emitEvent(document, 'arbolado:outbox/sending', { sending: true })
    expect(badge.hasAttribute('sending')).toBe(true)
    expect(button.getAttribute('aria-label')).toBe('Agregar árbol (2 árboles sin enviar, enviando)')
    change(1)
    expect(button.getAttribute('aria-label')).toBe('Agregar árbol (1 árbol sin enviar, enviando)')
    window.Arbolado.emitEvent(document, 'arbolado:outbox/sending', { sending: false })
    expect(badge.hasAttribute('sending')).toBe(false)
    expect(button.getAttribute('aria-label')).toBe('Agregar árbol (1 árbol sin enviar)')
  })
})
