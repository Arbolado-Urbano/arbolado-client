import { type Filters } from './types/Filters'

/**
 * Marks the filters button while there are filters applied: shows a dot on it and says so in its name.
 *
 * @param button - The button that opens the filters.
 * @param filters - The filters applied.
 */
export const showActiveFilters = (button: HTMLButtonElement, filters: Filters) => {
  const active = Boolean(filters.speciesUrl || filters.flavors || filters.sourceUrl)
  const label = active ? 'Filtros (activos)' : 'Filtros'
  button.classList.toggle('filters-active', active)
  button.setAttribute('aria-label', label)
  button.title = label
}
