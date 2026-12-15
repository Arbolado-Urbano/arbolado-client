import { beforeEach, describe, expect, it } from 'vitest'

import { showActiveFilters } from './filtersIndicator'

describe('showActiveFilters', () => {
  /** The filters button. */
  let button: HTMLButtonElement

  beforeEach(() => {
    button = document.createElement('button')
    button.setAttribute('aria-label', 'Filtros')
  })

  it.each([
    ['a species', { speciesUrl: 'jacaranda' }],
    ['edible trees', { flavors: true }],
    ['a source', { sourceUrl: 'censo' }],
  ])('marks the button when filtering by %s', (_, filters) => {
    showActiveFilters(button, filters)
    expect(button.classList).toContain('filters-active')
    expect(button.getAttribute('aria-label')).toBe('Filtros (activos)')
    expect(button.title).toBe('Filtros (activos)')
  })

  it('unmarks the button when the filters are cleared', () => {
    showActiveFilters(button, { speciesUrl: 'jacaranda' })
    showActiveFilters(button, { speciesUrl: undefined, flavors: false })
    expect(button.classList).not.toContain('filters-active')
    expect(button.getAttribute('aria-label')).toBe('Filtros')
    expect(button.title).toBe('Filtros')
  })
})
