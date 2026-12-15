import SpeciesSelectTemplate from './SpeciesSelect.html?raw'
import SpeciesSelectItemTemplate from './SpeciesSelectItem.html?raw'

import { Species } from '../../types/Species'

import { EMPTY_PLANTER_URL } from '../../constants/emptyPlanter'

/** Lowercases and strips diacritics (á → a, ñ → n, ü → u) for accent-insensitive search */
const normalize = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Searchable species dropdown, with an "empty planter" toggle. Form-associated. */
export default class SpeciesSelect extends HTMLElement {
  /** Selected species: `undefined` for the "no selection" option, `null` when nothing was chosen. */
  public value: Species | null | undefined = null
  /** Species currently listed, in display order. */
  private filtered: Species[] = []
  /** Button that opens the dropdown and shows the selection. */
  private btnElement!: HTMLButtonElement
  /** The dropdown, with the search input and the list. */
  private dropdownElement!: HTMLElement
  /** Whether the dropdown is open. */
  private isOpen = false
  /** Search text input. */
  private inputElement!: HTMLInputElement
  /** List of species options. */
  private listElement!: HTMLElement
  /** The "no selection" option (e.g. "Todas"), labelled by the `data-no-selection-label` attribute. */
  private noSelectionElement!: Species
  /** "Empty planter" checkbox. */
  private emptyPlanterElement!: HTMLInputElement
  /** The "empty planter" pseudo-species, if the API has it. */
  private emptyPlanter: Species | undefined
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false
  /** Makes the element take part in forms. */
  static formAssociated = true

  /**
   * Binds the handlers and attaches the form internals.
   */
  constructor() {
    super()
    this.attachInternals()
    this.handleKeyDown = this.handleKeyDown.bind(this)
    this.renderSpecies = this.renderSpecies.bind(this)
    this.addSpeciesOption = this.addSpeciesOption.bind(this)
    this.handleInput = this.handleInput.bind(this)
    this.selectSpeciesFromURL = this.selectSpeciesFromURL.bind(this)
    this.handleEmptyPlanterToggle = this.handleEmptyPlanterToggle.bind(this)
    this.resetFilter = this.resetFilter.bind(this)
    this.openDropdown = this.openDropdown.bind(this)
    this.closeDropdown = this.closeDropdown.bind(this)
    this.handleDocumentClick = this.handleDocumentClick.bind(this)
  }

  /**
   * Renders the dropdown and wires it up the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = SpeciesSelectTemplate

    this.inputElement = this.querySelector('[js-species-select-input]') as HTMLInputElement
    this.listElement = this.querySelector('[js-species-select-list]') as HTMLElement
    this.btnElement = this.querySelector('[js-species-select-btn]') as HTMLButtonElement
    this.dropdownElement = this.querySelector('[js-species-dropdown]') as HTMLElement
    this.emptyPlanterElement = this.querySelector('[js-input="empty-planter"]') as HTMLInputElement

    // Set IDs
    const emptyPlanterId = `${this.emptyPlanterElement.id}-${this.id}`
    this.querySelector(`[for=${this.emptyPlanterElement.id}]`)?.setAttribute('for', emptyPlanterId)
    this.emptyPlanterElement.id = emptyPlanterId
    this.dropdownElement.id += `-${this.id}`

    // Setup the "no species selected" option
    const noSelectionLabel = this.getAttribute('data-no-selection-label') ?? 'Todas'
    this.noSelectionElement = { id: NaN, nombre_cientifico: noSelectionLabel, nombre_comun: '', url: '' }

    // Open and close the dropdown
    this.btnElement.addEventListener('click', () => this.isOpen ? this.closeDropdown() : this.openDropdown())
    // Filter the list when the user types in the text input
    this.inputElement.addEventListener('input', this.handleInput)
    // Arrow key navigation & enter for selecting a species
    this.addEventListener('keydown', this.handleKeyDown, true)
    // Empty planter selection toggle
    this.emptyPlanterElement.addEventListener('click', this.handleEmptyPlanterToggle)
    // Load the species list when they're loaded
    if (window.Arbolado.species !== undefined) {
      this.resetFilter()
    } else {
      document.addEventListener('arbolado:species/loaded', this.resetFilter)
    }
  }

  /**
   * Closes the dropdown if the element is removed while it's open.
   */
  disconnectedCallback() {
    this.closeDropdown(false)
  }

  formResetCallback() {
    this.handleEmptyPlanterToggle()
  }

  checkValidity() {
    return true
  }

  setValue(species: Species | null | undefined) {
    this.value = species
    this.updateBtnLabel()
    window.Arbolado.emitEvent(this, 'arbolado:species/change', { species: this.value })
    this.resetFilter()
  }

  private async handleEmptyPlanterToggle() {
    if (this.emptyPlanterElement.checked) {
      this.btnElement.disabled = true
      this.setValue(this.emptyPlanter ?? null)
    } else {
      this.btnElement.disabled = false
      this.value = null
      this.setValue(null)
      this.btnElement.textContent = 'Seleccionar'
    }
  }

  public setSpeciesFromURL() {
    const path = window.location.pathname.split('/')
    if (path[1] !== 'especie') return null
    const speciesURL = path[2]
    if (!speciesURL) return null
    return this.selectSpeciesFromURL(speciesURL)
  }

  private selectSpeciesFromURL(speciesURL: string) {
    const species = window.Arbolado.species?.find((species) => species.url === speciesURL) ?? null
    this.selectSpecies(species?.url)
    return this.value
  }

  private selectSpecies(url?: string) {
    let species = undefined
    if (url) species = window.Arbolado.species?.find((species) => species.url === url) ?? null
    this.setValue(species)
  }

  /**
   * Selects a species from the list. The "no selection" option maps to `undefined`.
   * Uses the species object directly since species added by users may not have a URL.
   */
  private chooseSpecies(species?: Species) {
    this.setValue(!species || species === this.noSelectionElement ? undefined : species)
  }

  /**
   * Opens the dropdown and focuses its search input.
   */
  private openDropdown() {
    if (this.isOpen) return
    this.isOpen = true
    this.btnElement.classList.add('show')
    this.btnElement.setAttribute('aria-expanded', 'true')
    this.dropdownElement.classList.add('show')
    this.inputElement.focus()
    window.Arbolado.callOnEscPush(this.closeDropdown)
    document.addEventListener('click', this.handleDocumentClick)
  }

  /**
   * Closes the dropdown.
   *
   * @param focusBtn - Whether to move the focus back to the button, which keyboard users need since the focused input is hidden.
   */
  private closeDropdown(focusBtn = true) {
    if (!this.isOpen) return
    this.isOpen = false
    this.btnElement.classList.remove('show')
    this.btnElement.setAttribute('aria-expanded', 'false')
    this.dropdownElement.classList.remove('show')
    window.Arbolado.callOnEscRemove(this.closeDropdown)
    document.removeEventListener('click', this.handleDocumentClick)
    if (focusBtn) this.btnElement.focus()
  }

  /**
   * Closes the dropdown on clicks outside of it and its button.
   *
   * @param event - Click anywhere in the document.
   */
  private handleDocumentClick(event: MouseEvent) {
    const target = event.target as Node
    if (!this.btnElement.contains(target) && !this.dropdownElement.contains(target)) this.closeDropdown(false)
  }

  private updateActiveDescendant() {
    let index = this.getFocusedSpecies()
    const query = index !== false ? `[js-species-select-item-btn][data-index="${index}"]` : '[js-species-select-item-btn]'
    const speciesBtn: HTMLButtonElement | null = this.querySelector(query)
    this.inputElement.setAttribute('aria-activeDescendant', speciesBtn?.id ?? '')
  }

  private getFocusedSpecies() {
    const activeSpeciesItem = this.querySelector('[js-species-select-item].active')
    let index
    if (activeSpeciesItem instanceof HTMLElement) {
      index = activeSpeciesItem.dataset['index']
    }
    return index !== undefined ? Number(index) : false
  }

  private setFocusedSpecies(index?: number) {
    const query = index !== undefined ? `[js-species-select-item][data-index="${index}"]` : '[js-species-select-item]'
    const speciesItem: HTMLElement | null = this.querySelector(query)
    const activeSpeciesItem: HTMLElement | null = this.querySelector('[js-species-select-item].active')
    activeSpeciesItem?.classList.remove('active')
    speciesItem?.classList.add('active')
  }

  private handleKeyDown(event: KeyboardEvent) {
    if ((event.key === 'Enter') || (event.key === 'NumpadEnter')) {
      if (this.isOpen) {
        event.preventDefault()
        const focusedIndex = this.getFocusedSpecies()
        this.chooseSpecies(this.filtered[focusedIndex === false ? 0 : focusedIndex])
        this.closeDropdown()
      }
    } else if ((event.key === 'ArrowUp') || (event.key === 'ArrowDown')) {
      event.preventDefault()
      const speciesItems = this.querySelectorAll('[js-species-select-item]')
      const focusedIndex = this.getFocusedSpecies()
      if (focusedIndex !== false) {
        let next = focusedIndex + (event.key === 'ArrowUp' ? -1 : 1)
        if (next < 0) next = speciesItems.length - 1
        else if (next >= speciesItems.length) next = 0
        this.setFocusedSpecies(next)
      } else {
        this.setFocusedSpecies()
      }
      this.updateActiveDescendant()
    }
  }

  private handleInput() {
    const searchTerm = normalize(this.inputElement.value)
    const matches = (species: Species) => (
      normalize(species.nombre_comun ?? '').includes(searchTerm) ||
      normalize(species.nombre_cientifico).includes(searchTerm)
    )
    const species = window.Arbolado.species?.filter((species) => species.url !== EMPTY_PLANTER_URL && matches(species)) ?? []
    // Keep the "no selection" option (e.g. "Todas" / "Otro") when the search is empty or matches its label
    this.renderSpecies(matches(this.noSelectionElement) ? [this.noSelectionElement, ...species] : species)
  }

  private updateBtnLabel() {
    this.btnElement.innerHTML = ''
    if (this.value) {
      this.btnElement.textContent = this.value.nombre_cientifico
      const commonName = document.createElement('small')
      commonName.classList.add('muted-text')
      commonName.classList.add('ms-1')
      commonName.textContent = this.value.nombre_comun ?? this.value.nombre_cientifico
      this.btnElement.appendChild(commonName)
    } else {
      this.btnElement.textContent = this.noSelectionElement.nombre_cientifico
    }
  }

  private addSpeciesOption(species: Species, index: number) {
    const templateClone = window.Arbolado.loadTemplate(SpeciesSelectItemTemplate) as HTMLElement
    const item = templateClone.querySelector('[js-species-select-item]') as HTMLLIElement
    const btn = templateClone.querySelector('[js-species-select-item-btn]') as HTMLButtonElement
    const scientificName = btn.querySelector('[js-scientific-name]') as HTMLElement
    const commonName = btn.querySelector('[js-common-name]') as HTMLElement
    item.dataset['index'] = index.toString()
    btn.dataset['index'] = index.toString()
    btn.id = `${this.btnElement.getAttribute('aria-controls')}-${index}`
    scientificName.textContent = species?.nombre_cientifico ?? ''
    commonName.textContent = species?.nombre_comun ?? ''
    if (species.url === EMPTY_PLANTER_URL) {
      item.hidden = true
    } else {
      btn.addEventListener('click', () => {
        this.chooseSpecies(species)
        this.closeDropdown()
      })
    }
    this.listElement.append(templateClone)
  }

  private resetFilter() {
    this.inputElement.value = ''
    this.listElement.innerHTML = ''
    this.emptyPlanter = window.Arbolado.species?.find(item => item.url === EMPTY_PLANTER_URL)
    this.renderSpecies([this.noSelectionElement, ...(window.Arbolado.species?.filter(item => item.url !== this.emptyPlanter?.url) ?? [])])
  }

  private renderSpecies(species: Species[]) {
    this.listElement.innerHTML = ''
    this.filtered = [...species]
    this.filtered.forEach((species, index) => this.addSpeciesOption(species, index))
  }
}