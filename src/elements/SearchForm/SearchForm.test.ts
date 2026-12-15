import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import Modal from '../Modal'
import SearchForm from './SearchForm'
import SpeciesSelect from '../SpeciesSelect/SpeciesSelect'
import { setupArbolado, SPECIES } from '../../test/helpers'

customElements.define('arbolado-modal', Modal)
customElements.define('arbolado-species-select', SpeciesSelect)
customElements.define('arbolado-form', SearchForm)

/**
 * Adds the filters sidebar and the form to the page, as the index page has them.
 *
 * @return The form and its inner elements.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', `
    <arbolado-modal js-modal="filters" js-filters-menu>
      <dialog js-dialog><aside js-modal-content><arbolado-form></arbolado-form></aside></dialog>
    </arbolado-modal>
  `)
  const element = document.querySelector('arbolado-form') as SearchForm
  return {
    element,
    form: element.querySelector('[js-form]') as HTMLFormElement,
    flavors: element.querySelector('[js-input=flavors]') as HTMLInputElement,
    species: element.querySelector('[js-input=species]') as SpeciesSelect,
    /** Submits the form like the search button does. */
    submit: () => element.querySelector<HTMLButtonElement>('[js-search-btn]')!.click(),
  }
}

/**
 * Sets the page URL without emitting events.
 *
 * @param url - Path and query string.
 */
const setURL = (url: string) => window.history.replaceState(null, '', url)

/**
 * Current path and query string.
 *
 * @return The URL without origin.
 */
const currentURL = () => window.location.pathname + window.location.search

describe('SearchForm', () => {
  /** Spy on the sidebar's `hide`. */
  let hideSidebar: ReturnType<typeof vi.spyOn>
  /** Records each search's filters. */
  let search: ReturnType<typeof vi.fn<(event: Event) => void>>

  beforeEach(() => {
    hideSidebar = vi.spyOn(Modal.prototype, 'hide').mockImplementation(() => {})
    // jsdom doesn't implement scrolling
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    search = vi.fn<(event: Event) => void>()
    document.addEventListener('arbolado:search', search)
  })

  afterEach(() => {
    document.removeEventListener('arbolado:search', search)
    setURL('/')
  })

  describe('with species loaded', () => {
    beforeEach(async () => {
      await setupArbolado()
    })

    it('does not search when the URL has no filters', () => {
      render()
      expect(search).not.toHaveBeenCalled()
    })

    it('searches on submit and updates the URL', () => {
      const { flavors, submit } = render()
      flavors.checked = true
      submit()
      expect(window.Arbolado.dataSource.filters).toEqual({ speciesUrl: undefined, flavors: true })
      expect(currentURL()).toBe('/?user_sabores=1')
      expect(hideSidebar).toHaveBeenCalledOnce()
      expect(window.scrollTo).toHaveBeenCalledOnce()
    })

    it('puts the selected species in the URL', () => {
      const { species, submit } = render()
      species.setValue(SPECIES[1])
      submit()
      expect(window.Arbolado.dataSource.filters).toEqual({ speciesUrl: 'citrus-limon', flavors: false })
      expect(currentURL()).toBe('/especie/citrus-limon')
    })

    it('clears the URL when the filters are removed', () => {
      const { species, flavors, submit } = render()
      species.setValue(SPECIES[1])
      flavors.checked = true
      submit()
      species.setValue(undefined)
      flavors.checked = false
      submit()
      expect(window.Arbolado.dataSource.filters).toEqual({ speciesUrl: undefined, flavors: false })
      expect(currentURL()).toBe('/')
    })

    it('does not search when the form is invalid', () => {
      const { flavors, form, submit } = render()
      flavors.required = true
      submit()
      expect(search).not.toHaveBeenCalled()
      expect(form.classList).toContain('was-validated')
    })

    it('disables the flavors filter when empty planter is selected', () => {
      const { species, flavors } = render()
      flavors.checked = true
      species.setValue(SPECIES[3])
      expect(flavors.disabled).toBe(true)
      expect(flavors.checked).toBe(false)
      species.setValue(SPECIES[0])
      expect(flavors.disabled).toBe(false)
    })

    it('follows the URL when navigating back and forth', () => {
      const { species, flavors } = render()
      setURL('/especie/jacaranda-mimosifolia?user_sabores=1')
      window.dispatchEvent(new PopStateEvent('popstate'))
      expect(species.value?.url).toBe('jacaranda-mimosifolia')
      expect(flavors.checked).toBe(true)
      expect(window.Arbolado.dataSource.filters).toEqual({ speciesUrl: 'jacaranda-mimosifolia', flavors: true })
      // Restoring the state from the URL must not push a new history entry
      expect(currentURL()).toBe('/especie/jacaranda-mimosifolia?user_sabores=1')
    })
  })

  it('applies the filters in the URL on load', async () => {
    setURL('/especie/citrus-limon?user_sabores=1')
    await setupArbolado()
    const { species, flavors } = render()
    expect(species.value?.url).toBe('citrus-limon')
    expect(flavors.checked).toBe(true)
    expect(window.Arbolado.dataSource.filters).toEqual({ speciesUrl: 'citrus-limon', flavors: true })
    expect(hideSidebar).toHaveBeenCalledOnce()
  })

  it('waits for the species to load before applying the URL', async () => {
    setURL('/especie/citrus-limon')
    const arbolado = await setupArbolado()
    const species = arbolado.species
    arbolado.species = undefined
    const rendered = render()
    expect(search).not.toHaveBeenCalled()
    arbolado.species = species
    arbolado.emitEvent(document, 'arbolado:species/loaded')
    expect(rendered.species.value?.url).toBe('citrus-limon')
    expect(arbolado.dataSource.filters).toEqual({ speciesUrl: 'citrus-limon', flavors: false })
  })
})
