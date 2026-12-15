import { Offcanvas } from 'bootstrap'

import SearchFormTemplate from './SearchForm.html?raw'

import { EMPTY_PLANTER_URL } from '../../constants/emptyPlanter'

import SpeciesSelect from '../SpeciesSelect/SpeciesSelect'

/** Tree search filters (species and edible/medicinal), kept in sync with the URL. */
export default class SearchForm extends HTMLElement {
  /** The filters form. */
  private form!: HTMLFormElement
  /** "Flavors" (edible or medicinal) checkbox. */
  private flavors!: HTMLInputElement
  /** Species dropdown. */
  private species!: SpeciesSelect
  /** Sidebar holding the filters on small screens. */
  private filtersSidebar!: bootstrap.Offcanvas
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Binds the handlers.
   */
  constructor() {
    super()
    this.handleSpeciesChange = this.handleSpeciesChange.bind(this)
  }

  /**
   * Renders the form and wires it up the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = SearchFormTemplate
    // Init form fields
    this.form = this.querySelector('[js-form]') as HTMLFormElement
    this.flavors = this.querySelector('[js-input=flavors]') as HTMLInputElement
    this.species = this.querySelector('[js-input=species]') as SpeciesSelect
    this.filtersSidebar = new Offcanvas(document.querySelector('[js-filters-menu]') as HTMLElement)
    // Submit handler
    this.form.addEventListener('submit', (event) => {
      event.preventDefault()
      this.search()
    })
    // Set the initial form values when the species have loaded
    if (window.Arbolado.species !== undefined) {
      this.updateFormValues()
    } else {
      document.addEventListener('arbolado:species/loaded', () => this.updateFormValues())
    }
    // Update the form values if the user navigates back/forth trough the session's history
    document.addEventListener('arbolado:queryParams/update', () => this.updateFormValues())
    // Disable all filters if empty planter has been selected
    this.species.addEventListener('arbolado:species/change', this.handleSpeciesChange)
  }

  private handleSpeciesChange(event: HTMLElementEventMap['arbolado:species/change']) {
    if (event.detail.species?.url === EMPTY_PLANTER_URL) {
      this.flavors.disabled = true
      this.flavors.checked = false
    } else {
      this.flavors.disabled = false
    }
  }

  private updateFormValues() {
    // Set the form field values from the URL query parameters if any
    this.flavors.checked = window.Arbolado.queryParams.get('user_sabores') !== null
    this.species.setSpeciesFromURL()
    if (this.species.value?.url || this.flavors.checked) {
      this.search(false)
    }
  }

  // If checked => the query param "name" will be set with the value "value", otherwise the param will be deleted
  private setQueryParam(name: string, checked: boolean, value: string = '1') {
    if (checked) {
      window.Arbolado.queryParams.set(name, value)
    } else {
      window.Arbolado.queryParams.delete(name)
    }
  }

  private search(updateURL: boolean = true) {
    // Validate the form
    if (!window.Arbolado.validateForm(this.form)) return

    // Set the URL query params to update the URL
    if (updateURL) this.setQueryParam('user_sabores', this.flavors.checked)

    if (this.species.value?.url) {
      if (updateURL) window.Arbolado.pushURL(`/especie/${this.species.value.url}`)
    } else {
      if (updateURL) window.Arbolado.pushURL('')
    }

    // Close the filters sidebar
    this.filtersSidebar.hide()

    // Make the search
    window.Arbolado.dataSource.filters = {
      speciesUrl: this.species.value?.url,
      flavors: this.flavors.checked,
    }
    window.scrollTo({ top: 0, behavior: 'smooth' }) // Scroll up to the map (for mobile)
  }
}