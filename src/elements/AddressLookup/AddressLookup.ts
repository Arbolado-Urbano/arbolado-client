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
    this.itemTemplate = this.querySelector('[js-template="address-lookup-item"]') as HTMLTemplateElement

    this.inputElement.addEventListener('keydown', (event: KeyboardEvent) => this.handleKeydown(event))
    this.searchBtn.addEventListener('click', () => this.handleSearch())
  }

  public setBounds(bounds: LngLatBounds) {
    this.bounds = bounds
  }

  private toggleLoading(loading: boolean) {
    if (loading) {
      this.loadingElement.classList.remove('d-none')
      this.searchBtn.classList.add('d-none')
    } else {
      this.loadingElement.classList.add('d-none')
      this.searchBtn.classList.remove('d-none')
    }
  }

  private handleKeydown(event: KeyboardEvent) {
    if ((event.key === 'Enter') || (event.key === 'NumpadEnter')) {
      event.preventDefault()
      this.handleSearch()
    }
  }

  private async handleSearch() {
    this.toggleLoading(true)
    // Search withing the map bounds
    const results = await window.Arbolado.addressLookup(this.inputElement.value, this.bounds)
    // Load the search results
    if (results?.length) {
      this.resultsElement.classList.remove('d-none')
      this.loadResults(results)
    } else {
      this.resultsElement.classList.add('d-none')
    }
    this.toggleLoading(false)
  }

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

  private selectAddress(address: NominatimSearchResult) {
    window.Arbolado.emitEvent(this, 'arbolado:address/selected', { lat: Number(address.lat), lng: Number(address.lon) })
    this.inputElement.value = address.display_name
    this.resultsElement.classList.add('d-none')
  }
}