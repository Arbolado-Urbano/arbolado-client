import TreeListTemplate from './TreeList.html?raw'

import { describePosition, type NearbyTree } from '../../nearbyTrees'

import type Modal from '../Modal'

/**
 * List of the trees in the map's visible area, the closest to its center first: a way to open trees without
 * pointing at them on the map, for keyboard and screen reader users. Lives in a modal, and emits
 * `arbolado:tree/selected` once the modal has closed when a tree is picked.
 */
export default class TreeList extends HTMLElement {
  /** How many trees to list at most. */
  static readonly limit = 50
  /** Text above the list: how many trees there are, or why there are none. */
  private summaryElement!: HTMLElement
  /** The list. */
  private listElement!: HTMLElement
  /** Template for each tree. */
  private itemTemplate!: HTMLTemplateElement
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Renders the template the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = TreeListTemplate
    this.summaryElement = this.querySelector('[js-tree-list-summary]') as HTMLElement
    this.listElement = this.querySelector('[js-tree-list-items]') as HTMLElement
    this.itemTemplate = this.querySelector('[js-template="tree-list-item"]') as HTMLTemplateElement
  }

  /**
   * Shows a list of trees.
   *
   * @param trees - Trees to list, the closest to the center first.
   * @param total - How many trees there are in the visible area, listed or not.
   */
  render(trees: NearbyTree[], total: number) {
    this.summaryElement.textContent = this.summary(trees.length, total)
    this.listElement.replaceChildren(...trees.map((tree) => this.renderItem(tree)))
  }

  /**
   * Builds the text above the list.
   *
   * @param listed - How many trees are listed.
   * @param total - How many trees there are in the visible area.
   * @return The text.
   */
  private summary(listed: number, total: number) {
    if (!total) return 'No hay árboles en esta zona del mapa. Buscá otro lugar o alejá el mapa.'
    const count = total === 1 ? 'Hay 1 árbol' : `Hay ${total.toLocaleString('es-AR')} árboles`
    if (listed < total) {
      return `${count} en esta zona del mapa. Se muestran los ${listed} más cercanos al centro: acercá el mapa o buscá un lugar para ver otros.`
    }
    return `${count} en esta zona del mapa, ordenados por distancia al centro.`
  }

  /**
   * Builds a tree's item, with a button that opens it.
   *
   * @param tree - The tree.
   * @return The item.
   */
  private renderItem(tree: NearbyTree) {
    const item = this.itemTemplate.content.cloneNode(true) as DocumentFragment
    const species = window.Arbolado.species?.find(({ id }) => id === tree.species)
    const scientificName = item.querySelector('[js-tree-list-scientific-name]') as HTMLElement
    const commonName = item.querySelector('[js-tree-list-common-name]') as HTMLElement
    scientificName.textContent = species?.nombre_cientifico ?? 'Especie desconocida'
    if (species?.nombre_comun) commonName.textContent = `(${species.nombre_comun})`
    else commonName.remove()
    const position = item.querySelector('[js-tree-list-position]') as HTMLElement
    position.textContent = describePosition(tree)
    const btn = item.querySelector('[js-tree-list-item-btn]') as HTMLButtonElement
    btn.addEventListener('click', () => this.select(tree.id))
    return item
  }

  /**
   * Closes the modal and then emits `arbolado:tree/selected`. Waits for the modal to be gone, history entry and all,
   * so the tree drawer opening next gets the focus and its own history entry.
   *
   * @param id - ID of the picked tree.
   */
  private async select(id: number) {
    const modal = this.closest<Modal>('arbolado-modal')
    const dialog = modal?.querySelector('dialog')
    if (modal?.open && dialog) {
      const closed = new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }))
      // The modal goes back to remove its history entry, if it's still the current one
      const wentBack = history.state?.modal
        ? new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }))
        : undefined
      modal.hide()
      await Promise.all([closed, wentBack])
    }
    window.Arbolado.emitEvent(this, 'arbolado:tree/selected', { id: id.toString() })
  }
}
