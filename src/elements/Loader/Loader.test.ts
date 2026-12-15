import { beforeEach, describe, expect, it } from 'vitest'

import Loader from './Loader'
import { setupArbolado } from '../../test/helpers'

customElements.define('arbolado-loader', Loader)

/**
 * Adds a loader to the page.
 *
 * @return The loader element.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-loader aria-hidden="true"></arbolado-loader>')
  return document.querySelector('arbolado-loader') as Loader
}

describe('Loader', () => {
  beforeEach(async () => {
    await setupArbolado()
  })

  it('renders its template only once', () => {
    const loader = render()
    document.body.append(loader)
    expect(loader.querySelectorAll('.loader__spinner')).toHaveLength(1)
    expect(loader.textContent).toContain('Cargando')
  })

  it('shows and hides following the global loading state', () => {
    const loader = render()
    window.Arbolado.setLoading(true)
    expect(loader.classList).toContain('active')
    expect(loader.getAttribute('aria-hidden')).toBe('false')
    window.Arbolado.setLoading(false)
    expect(loader.classList).not.toContain('active')
    expect(loader.getAttribute('aria-hidden')).toBe('true')
  })

  it('stays visible until every overlapping task is done', () => {
    const loader = render()
    window.Arbolado.setLoading(true)
    window.Arbolado.setLoading(true)
    window.Arbolado.setLoading(false)
    expect(loader.classList).toContain('active')
    window.Arbolado.setLoading(false)
    expect(loader.classList).not.toContain('active')
  })
})
