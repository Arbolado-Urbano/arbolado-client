import { beforeEach, describe, expect, it, vi } from 'vitest'

import Modal from '../Modal'
import TreeList from './TreeList'
import { setupArbolado } from '../../test/helpers'

customElements.define('arbolado-modal', Modal)
customElements.define('arbolado-tree-list', TreeList)

/**
 * Renders the list inside its modal, as in the page.
 *
 * @return The list and its modal.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', `
    <arbolado-modal js-modal="tree-list">
      <dialog class="modal" tabindex="-1" js-dialog>
        <div class="modal-content" js-modal-content>
          <arbolado-tree-list js-tree-list></arbolado-tree-list>
        </div>
      </dialog>
    </arbolado-modal>
  `)
  return {
    modal: document.querySelector('arbolado-modal') as Modal,
    list: document.querySelector('arbolado-tree-list') as TreeList,
  }
}

/**
 * Gets the text above the list.
 *
 * @param list - The list.
 * @return The text.
 */
const summary = (list: TreeList) => list.querySelector('[js-tree-list-summary]')!.textContent

/**
 * Gets the trees' buttons.
 *
 * @param list - The list.
 * @return The buttons.
 */
const buttons = (list: TreeList) => [...list.querySelectorAll<HTMLButtonElement>('[js-tree-list-item-btn]')]

describe('TreeList', () => {
  beforeEach(async () => {
    await setupArbolado()
  })

  it('lists the trees with their species and position', () => {
    const { list } = render()
    list.render([
      { id: 10, species: 1, distance: 12, bearing: 0 },
      { id: 11, species: 4, distance: 1500, bearing: 270 },
      { id: 12, species: 99, distance: 3, bearing: 0 },
    ], 3)
    expect(summary(list)).toBe('Hay 3 árboles en esta zona del mapa, ordenados por distancia al centro.')
    const names = buttons(list).map((btn) => btn.textContent!.replace(/\s+/g, ' ').trim())
    expect(names).toEqual([
      'Jacaranda mimosifolia (Jacarandá) , 12 m al norte',
      'Plantera vacía , 1,5 km al oeste',
      'Especie desconocida , En el centro',
    ])
  })

  it('says when only the closest trees are listed', () => {
    const { list } = render()
    list.render([{ id: 10, species: 1, distance: 12, bearing: 0 }, { id: 11, species: 1, distance: 20, bearing: 0 }], 1234)
    expect(summary(list)).toBe('Hay 1.234 árboles en esta zona del mapa. Se muestran los 2 más cercanos al centro: acercá el mapa o buscá un lugar para ver otros.')
  })

  it('says when there are no trees, and replaces the previous list', () => {
    const { list } = render()
    list.render([{ id: 10, species: 1, distance: 12, bearing: 0 }], 1)
    expect(summary(list)).toBe('Hay 1 árbol en esta zona del mapa, ordenados por distancia al centro.')
    list.render([], 0)
    expect(summary(list)).toBe('No hay árboles en esta zona del mapa. Buscá otro lugar o alejá el mapa.')
    expect(buttons(list)).toHaveLength(0)
  })

  it('closes the modal before selecting the tree', async () => {
    const { modal, list } = render()
    modal.show()
    list.render([{ id: 10, species: 1, distance: 12, bearing: 0 }], 1)
    const selected = vi.fn()
    list.addEventListener('arbolado:tree/selected', ({ detail }) => selected(detail.id, modal.open, history.state?.modal))
    buttons(list)[0].click()
    await vi.waitFor(() => expect(selected).toHaveBeenCalled())
    expect(selected).toHaveBeenCalledWith('10', false, undefined)
  })
})
