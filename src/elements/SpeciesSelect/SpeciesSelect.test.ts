import { beforeEach, describe, expect, it, vi } from 'vitest'

import SpeciesSelect from './SpeciesSelect'
import { setupArbolado } from '../../test/helpers'

customElements.define('arbolado-species-select', SpeciesSelect)

/**
 * Renders a species select and returns it with handles to its inner elements.
 *
 * @param attributes - Extra HTML attributes for the element.
 * @return The element and its search input, list, button and empty planter checkbox.
 */
const render = (attributes = '') => {
  document.body.insertAdjacentHTML('beforeend', `<arbolado-species-select id="test" ${attributes}></arbolado-species-select>`)
  const element = document.querySelector('arbolado-species-select') as SpeciesSelect
  return {
    element,
    input: element.querySelector('[js-species-select-input]') as HTMLInputElement,
    button: element.querySelector('[js-species-select-btn]') as HTMLButtonElement,
    emptyPlanter: element.querySelector('[js-input="empty-planter"]') as HTMLInputElement,
    /** Scientific names of the options currently listed (hidden ones excluded). */
    options: () => [...element.querySelectorAll<HTMLElement>('[js-species-select-item]')]
      .filter(item => !item.hidden)
      .map(item => item.querySelector('[js-scientific-name]')?.textContent),
  }
}

/**
 * Types a search term into the input.
 *
 * @param input - The search input.
 * @param value - Text to type.
 */
const type = (input: HTMLInputElement, value: string) => {
  input.value = value
  input.dispatchEvent(new Event('input'))
}

describe('SpeciesSelect', () => {
  beforeEach(async () => {
    await setupArbolado()
  })

  it('lists the "no selection" option first and hides the empty planter species', () => {
    const { options } = render()
    expect(options()).toEqual(['Todas', 'Jacaranda mimosifolia', 'Citrus limon', 'Aloysia citriodora'])
  })

  it('uses the custom "no selection" label', () => {
    const { options } = render('data-no-selection-label="Otro"')
    expect(options()[0]).toBe('Otro')
  })

  it('can be created with document.createElement and set up once connected', () => {
    const element = document.createElement('arbolado-species-select') as SpeciesSelect
    element.id = 'created'
    expect(element.children).toHaveLength(0)
    document.body.append(element)
    expect(element.querySelector('[js-input="empty-planter"]')?.id).toBe('input-empty-planter-created')
    // Moving it doesn't render it again
    document.body.append(element)
    expect(element.querySelectorAll('[js-species-select-btn]')).toHaveLength(1)
  })

  it('makes element IDs unique per instance', () => {
    const { emptyPlanter } = render()
    expect(emptyPlanter.id).toBe('input-empty-planter-test')
  })

  it('waits for species to load if they are not loaded yet', () => {
    const species = window.Arbolado.species
    window.Arbolado.species = undefined
    const { options } = render()
    expect(options()).toEqual([])
    window.Arbolado.species = species
    window.Arbolado.emitEvent(document, 'arbolado:species/loaded')
    expect(options()).toHaveLength(4)
  })

  describe('search', () => {
    it('matches common and scientific names, ignoring case and accents', () => {
      const { input, options } = render()
      type(input, 'JACARANDA')
      expect(options()).toEqual(['Jacaranda mimosifolia'])
      type(input, 'cedron')
      expect(options()).toEqual(['Aloysia citriodora'])
      type(input, 'citr')
      expect(options()).toEqual(['Citrus limon', 'Aloysia citriodora'])
    })

    it('keeps the "no selection" option only when it matches', () => {
      const { input, options } = render()
      type(input, 'tod')
      expect(options()).toEqual(['Todas'])
      type(input, 'zzz')
      expect(options()).toEqual([])
    })

    it('never shows the empty planter species', () => {
      const { input, options } = render()
      type(input, 'plantera')
      expect(options()).toEqual([])
    })
  })

  describe('selection', () => {
    it('selects a species on click and emits arbolado:species/change', () => {
      const { element, button } = render()
      const listener = vi.fn()
      element.addEventListener('arbolado:species/change', listener)
      const option = [...element.querySelectorAll<HTMLButtonElement>('[js-species-select-item-btn]')]
        .find(btn => btn.textContent?.includes('Citrus'))!
      option.click()
      expect(element.value?.url).toBe('citrus-limon')
      expect(listener.mock.calls[0]![0].detail.species.url).toBe('citrus-limon')
      expect(button.textContent).toContain('Citrus limon')
      expect(button.textContent).toContain('Limonero')
    })

    it('the "no selection" option sets the value to undefined', () => {
      const { element } = render()
      element.setValue(window.Arbolado.species![0])
      element.querySelector<HTMLButtonElement>('[js-species-select-item-btn]')!.click()
      expect(element.value).toBeUndefined()
      expect(element.querySelector('[js-species-select-btn]')!.textContent).toBe('Todas')
    })

    it('Enter picks the first filtered option when the dropdown is open', () => {
      const { element, input, button } = render()
      type(input, 'limon')
      button.classList.add('show')
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      expect(element.value?.url).toBe('citrus-limon')
    })

    it('Enter does nothing when the dropdown is closed', () => {
      const { element, input } = render()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      expect(element.value).toBeNull()
    })

    it('arrow keys move the focused option, wrapping around', () => {
      const { element, input } = render()
      const press = (key: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      const active = () => element.querySelector<HTMLElement>('[js-species-select-item].active')?.dataset['index']
      press('ArrowDown')
      expect(active()).toBe('0')
      press('ArrowUp')
      expect(active()).toBe('3') // Wraps to the last item
      press('ArrowDown')
      expect(active()).toBe('0')
      press('ArrowDown')
      expect(active()).toBe('1')
      expect(input.getAttribute('aria-activeDescendant')).toBe('species-dropdown-1')
    })
  })

  describe('empty planter toggle', () => {
    it('selects the empty planter species and disables the dropdown', () => {
      const { element, emptyPlanter, button } = render()
      emptyPlanter.click()
      expect(element.value?.url).toBe('plantera-vacia')
      expect(button.disabled).toBe(true)
    })

    it('clears the selection when unchecked', () => {
      const { element, emptyPlanter, button } = render()
      emptyPlanter.click()
      emptyPlanter.click()
      expect(element.value).toBeNull()
      expect(button.disabled).toBe(false)
      expect(button.textContent).toBe('Seleccionar')
    })
  })

  describe('setSpeciesFromURL', () => {
    it('selects the species in /especie/<url>', () => {
      history.pushState(null, '', '/especie/aloysia-citriodora')
      const { element } = render()
      expect(element.setSpeciesFromURL()?.id).toBe(3)
    })

    it('resets to "no selection" for an unknown species', () => {
      const { element } = render()
      element.setValue(window.Arbolado.species![0])
      history.pushState(null, '', '/especie/no-existe')
      expect(element.setSpeciesFromURL()).toBeUndefined()
      expect(element.value).toBeUndefined()
    })

    it('returns null and keeps the value on other paths', () => {
      const { element } = render()
      element.setValue(window.Arbolado.species![0])
      history.pushState(null, '', '/fuente/algo')
      expect(element.setSpeciesFromURL()).toBeNull()
      expect(element.value?.id).toBe(1)
    })
  })
})
