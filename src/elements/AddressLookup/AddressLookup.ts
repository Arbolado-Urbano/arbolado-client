import { LngLatBounds } from 'mapbox-gl'

import { type NominatimSearchResult } from '../../types/NominatimResponse'

import AddressLookupTemplate from './AddressLookup.html?raw'

/** Address search box backed by Nominatim, limited to the map's visible area. */
export default class AddressLookup extends HTMLElement {
  /** Spinner shown while searching. */
  private loadingElement!: HTMLElement
  /** Search button, hidden while searching. */
  private searchBtn!: HTMLButtonElement
  /** Search text input. */
  private inputElement!: HTMLInputElement
  /** List of search results. */
  private resultsElement!: HTMLElement
  /** Live region announcing the result of a search. */
  private statusElement!: HTMLElement
  /** Template for each search result. */
  private itemTemplate!: HTMLTemplateElement
  /** Area to search within. */
  private bounds?: LngLatBounds
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Renders the template and wires up the search the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = AddressLookupTemplate
    this.loadingElement = this.querySelector('[js-address-lookup-loading]') as HTMLElement
    this.searchBtn = this.querySelector('[js-address-lookup-btn]') as HTMLButtonElement
    this.inputElement = this.querySelector('[js-address-lookup-input]') as HTMLInputElement
    this.resultsElement = this.querySelector('[js-address-lookup-results]') as HTMLElement
    this.statusElement = this.querySelector('[js-address-lookup-status]') as HTMLElement
    this.itemTemplate = this.querySelector('[js-template="address-lookup-item"]') as HTMLTemplateElement

    this.inputElement.addEventListener('keydown', (event: KeyboardEvent) => this.handleKeydown(event))
    this.searchBtn.addEventListener('click', () => this.handleSearch())
  }

  /**
   * Sets the area to search within.
   *
   * @param bounds - The area, usually the map's visible area.
   */
  public setBounds(bounds: LngLatBounds) {
    this.bounds = bounds
  }

  /**
   * Shows the spinner instead of the search button while searching.
   *
   * @param loading - Whether a search is running.
   */
  private toggleLoading(loading: boolean) {
    if (loading) {
      // The button is hidden: keep the focus in the search box instead of losing it
      if (document.activeElement === this.searchBtn) this.inputElement.focus()
      this.loadingElement.classList.remove('d-none')
      this.searchBtn.classList.add('d-none')
    } else {
      this.loadingElement.classList.add('d-none')
      this.searchBtn.classList.remove('d-none')
    }
  }

  /**
   * Searches on Enter.
   *
   * @param event - The key press in the search box.
   */
  private handleKeydown(event: KeyboardEvent) {
    if ((event.key === 'Enter') || (event.key === 'NumpadEnter')) {
      event.preventDefault()
      this.handleSearch()
    }
  }

  /**
   * Searches the typed text within the bounds, then lists the results and announces how many there are.
   */
  private async handleSearch() {
    this.toggleLoading(true)
    this.setStatus('')
    // Search within the map bounds
    const results = await window.Arbolado.addressLookup(this.inputElement.value, this.bounds)
    // Load the search results
    if (results?.length) {
      this.resultsElement.classList.remove('d-none')
      this.loadResults(results)
      this.setStatus(results.length === 1 ? '1 resultado' : `${results.length} resultados`, true)
    } else {
      this.resultsElement.classList.add('d-none')
      // A failed search already shows an alert
      if (results) this.setStatus('No se encontraron lugares en la zona del mapa.')
    }
    this.toggleLoading(false)
  }

  /**
   * Sets the text of the live region announcing the search result.
   *
   * @param text - Text to announce, empty to clear it.
   * @param hidden - Whether to only read it out, not show it.
   */
  private setStatus(text: string, hidden: boolean = false) {
    this.statusElement.textContent = text
    this.statusElement.classList.toggle('visually-hidden', hidden)
  }

  /**
   * Lists the search results, replacing the previous ones.
   *
   * @param results - The results.
   */
  private loadResults(results: NominatimSearchResult[]) {
    this.resultsElement.innerHTML = ''
    for (const result of results) {
      const templateClone = this.itemTemplate.content.cloneNode(true) as HTMLElement
      const btn = templateClone.querySelector('[js-address-lookup-item-btn]') as HTMLButtonElement
      btn.textContent = result.display_name
      btn.addEventListener('click', () => this.selectAddress(result))
      this.resultsElement.appendChild(templateClone)
    }
  }

  /**
   * Emits the chosen address, shows it in the search box and hides the results.
   *
   * @param address - The chosen result.
   */
  private selectAddress(address: NominatimSearchResult) {
    window.Arbolado.emitEvent(this, 'arbolado:address/selected', { lat: Number(address.lat), lng: Number(address.lon) })
    this.inputElement.value = address.display_name
    this.resultsElement.classList.add('d-none')
    this.setStatus('')
    // The focused result button is hidden: put the focus back in the search box
    this.inputElement.focus()
  }
}