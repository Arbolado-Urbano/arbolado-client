import { beforeEach, describe, expect, it, vi } from 'vitest'

import TreeDrawer from './TreeDrawer'
import { mockFetch, setupArbolado, SPECIES } from '../../test/helpers'

customElements.define('arbolado-tree-drawer', TreeDrawer)

// Shaped like a real `/arboles/:id` response, extra fields trimmed
const SOURCE = {
  id: 1,
  nombre: 'Censo de Arbolado',
  slug: 'censo-arbolado',
  descripcion: 'Datos del censo',
  facebook: 'https://facebook.test/censo',
  twitter: null,
  instagram: null,
  url: null,
}

/**
 * Builds a tree as the API returns it.
 *
 * @param overrides - Fields to replace.
 * @return The tree.
 */
const makeTree = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  calle: 'Calvo, Carlos',
  calle_altura: 1609,
  espacio_verde: '',
  streetview: null,
  lat: '-34.6200256348',
  lng: '-58.3890571594',
  species: {
    id: 4,
    nombre_cientifico: 'Fraxinus pennsylvanica',
    nombre_comun: 'Fresno americano',
    origen: 'Exótico',
    procedencia_exotica: 'EEUU y Canada',
    icono: '',
    url: 'fraxinus-pennsylvanica',
    family: { id: 47, familia: 'Oleaceae' },
    type: { id: 3, tipo: 'Árbol latifoliado perennifolio' },
  },
  records: [{
    id: 1,
    altura: '7.50',
    diametro_a_p: '20.00',
    diametro_copa: '0.00',
    lugar: null,
    altura_copa: null,
    altura_tronco: null,
    cobertura: null,
    inclinacion: 17,
    estado_fitosanitario: 'hueco',
    etapa_desarrollo: 'adulto',
    fecha_creacion: '2014-07-27 03:00:00',
    source: SOURCE,
  }],
  ...overrides,
})

/**
 * Mocks the species and tree endpoints.
 *
 * @param trees - Trees served by `/arboles/:id`, by id.
 * @return The mocked fetch.
 */
const mockTrees = (trees: Record<string, unknown>) => mockFetch({
  '/especies': () => SPECIES,
  ...Object.fromEntries(Object.entries(trees).map(([id, tree]) => [`/arboles/${id}`, () => tree])),
})

/**
 * Adds a tree drawer to the page.
 *
 * @return The drawer.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-tree-drawer tabindex="-1"></arbolado-tree-drawer>')
  return document.querySelector('arbolado-tree-drawer') as TreeDrawer
}

/**
 * Text of one of the drawer's tree fields.
 *
 * @param drawer - The drawer.
 * @param name - The field's `js-tree-data` name.
 * @return The field's element.
 */
const field = (drawer: TreeDrawer, name: string) => drawer.querySelector(`[js-tree-data="${name}"]`) as HTMLElement

/**
 * Lines of the latest record's data shown at the top of the drawer.
 *
 * @param drawer - The drawer.
 * @return One string per line.
 */
const recordLines = (drawer: TreeDrawer) => [...drawer.querySelector('[js-record-data]')!.children].map(line => line.textContent)

/**
 * Displays a tree with the given latest record.
 *
 * @param record - Fields to replace in the tree's record.
 * @return The drawer.
 */
const displayRecord = async (record: Record<string, unknown>) => {
  const tree = makeTree()
  mockTrees({ 1: { ...tree, records: [{ ...tree.records[0], ...record }] } })
  const drawer = render()
  await drawer.displayTree('1')
  return drawer
}

describe('TreeDrawer', () => {
  beforeEach(async () => {
    history.replaceState(null, '', '/')
    await setupArbolado()
  })

  describe('tree data', () => {
    it('shows the species and location', async () => {
      mockTrees({ 1: makeTree() })
      const drawer = render()
      await drawer.displayTree('1')
      expect(field(drawer, 'nombre_cientifico').textContent).toContain('Fraxinus pennsylvanica')
      expect(field(drawer, 'nombre_comun').textContent).toContain('Fresno americano')
      expect(field(drawer, 'tipo').textContent).toContain('Árbol latifoliado perennifolio')
      expect(field(drawer, 'familia').textContent).toBe('Familia: Oleaceae')
      expect(field(drawer, 'origen').textContent).toBe('Origen: Exótico')
      expect(field(drawer, 'procedencia_exotica').textContent).toBe('Procedencia: EEUU y Canada')
      expect(field(drawer, 'calle').textContent).toContain('Calvo, Carlos 1609')
      expect(field(drawer, 'id').textContent).toContain('1')
      expect(field(drawer, 'link').getAttribute('href')).toBe('/arbol/1')
    })

    it('hides empty fields', async () => {
      mockTrees({ 1: makeTree({ species: { ...makeTree().species, procedencia_exotica: null } }) })
      const drawer = render()
      await drawer.displayTree('1')
      expect(field(drawer, 'espacio_verde').classList).toContain('d-none')
      expect(field(drawer, 'procedencia_exotica').classList).toContain('d-none')
    })

    it('shows the green space and "s/n" for a street with no number', async () => {
      mockTrees({ 1: makeTree({ espacio_verde: 'Plaza Irlanda', calle_altura: null }) })
      const drawer = render()
      await drawer.displayTree('1')
      expect(field(drawer, 'espacio_verde').textContent).toContain('Espacio verde: Plaza Irlanda')
      expect(field(drawer, 'calle').textContent).toContain('Calvo, Carlos s/n')
    })

    it('uses the tree\'s Street View URL, or builds one from its coordinates', async () => {
      mockTrees({ 1: makeTree({ streetview: 'https://streetview.test/custom' }), 2: makeTree({ id: 2 }) })
      const drawer = render()
      await drawer.displayTree('1')
      expect(field(drawer, 'streetview').getAttribute('src')).toBe('https://streetview.test/custom')
      await drawer.displayTree('2')
      expect(field(drawer, 'streetview').getAttribute('src'))
        .toBe('https://streetview.test/embed?mode=streetview&key=test-key&location=-34.6200256348,-58.3890571594')
    })
  })

  describe('record data', () => {
    it('formats the latest record, skipping missing values and measures equal to 0', async () => {
      const drawer = await displayRecord({})
      expect(recordLines(drawer)).toEqual([
        'Altura: 7,5 m',
        'Inclinación: Moderadamente inclinado (15º a 25º)',
        'Diámetro de tronco: 20 cm',
        'Etapa de desarrollo: Adulto',
        'Estado fitosanitario: Tronco ahuecado',
      ])
    })

    it.each([
      [0, 'Tronco normal (0º a 5º)'],
      [5, 'Tronco normal (0º a 5º)'],
      [6, 'Levemente inclinado (5º a 15º)'],
      [35, 'Riesgo de caída (25º a 35º)'],
      [90, 'Muy riesgoso (más de 35º)'],
    ])('labels an inclination of %iº', async (inclinacion, label) => {
      const drawer = await displayRecord({ inclinacion })
      expect(recordLines(drawer)).toContain(`Inclinación: ${label}`)
    })

    it('formats the CIHE census fields', async () => {
      const drawer = await displayRecord({
        altura: null, diametro_a_p: null, inclinacion: null, estado_fitosanitario: null, etapa_desarrollo: null,
        diametro_copa: '3.20', altura_copa: '4', altura_tronco: '2', cobertura: '26-50', lugar: 'plaza-parque',
      })
      expect(recordLines(drawer)).toEqual([
        'Diámetro de copa: 3,2 m',
        'Altura de copa: 4 m',
        'Altura de tronco: 2 m',
        'Cobertura de copa: 26% a 50%',
        'Lugar: Plaza / Parque',
      ])
    })

    it('capitalizes values with no label', async () => {
      const drawer = await displayRecord({ estado_fitosanitario: 'seco', lugar: 'vereda' })
      expect(recordLines(drawer)).toContain('Estado fitosanitario: Seco')
      expect(recordLines(drawer)).toContain('Lugar: Vereda')
    })

    it('hides the record data when there is none', async () => {
      const drawer = await displayRecord({ altura: null, diametro_a_p: null, inclinacion: null, estado_fitosanitario: null, etapa_desarrollo: null })
      expect(recordLines(drawer)).toEqual([])
      expect(drawer.querySelector('[js-record-data]')!.classList).toContain('d-none')
    })
  })

  describe('records', () => {
    it('lists every record with its source, only the first one expanded', async () => {
      const tree = makeTree()
      const older = { ...tree.records[0], id: 2, fecha_creacion: '2010-01-05 03:00:00', source: { ...SOURCE, nombre: 'Aporte', descripcion: '', facebook: null, url: 'https://source.test' } }
      mockTrees({ 1: { ...tree, records: [tree.records[0], older] } })
      const drawer = render()
      await drawer.displayTree('1')

      const records = [...drawer.querySelectorAll('[js-sources] .accordion-item')]
      expect(records).toHaveLength(2)
      const [first, second] = records

      expect(first.querySelector('[js-record-date]')!.textContent).toBe('27/07/2014')
      expect(first.querySelector('[js-source-name]')!.textContent).toBe('Censo de Arbolado')
      expect(first.querySelector('[js-source-description]')!.textContent).toBe('Datos del censo')
      expect(first.querySelector<HTMLAnchorElement>('[js-source-facebook]')!.href).toBe('https://facebook.test/censo')
      expect(first.querySelector('[js-source-url]')).toBeNull()
      expect(first.querySelector('[js-record-collapse]')!.classList).toContain('show')
      expect(first.querySelector('[js-record-toggle]')!.getAttribute('aria-expanded')).toBe('true')

      expect(second.querySelector('[js-record-date]')!.textContent).toBe('05/01/2010')
      expect(second.querySelector('[js-source-description]')).toBeNull()
      expect(second.querySelector('[js-source-facebook]')).toBeNull()
      expect(second.querySelector<HTMLAnchorElement>('[js-source-url]')!.href).toBe('https://source.test/')
      expect(second.querySelector('[js-record-collapse]')!.classList).not.toContain('show')
      expect(second.querySelector('[js-record-collapse]')!.id).toBe('tree-record-2')
      expect(second.querySelector('[js-record-toggle]')!.getAttribute('aria-controls')).toBe('tree-record-2')
    })

    it('expands and collapses a record with its toggle', async () => {
      const tree = makeTree()
      mockTrees({ 1: { ...tree, records: [tree.records[0], { ...tree.records[0], id: 2 }] } })
      const drawer = render()
      await drawer.displayTree('1')
      const second = drawer.querySelectorAll('[js-sources] .accordion-item')[1]
      const toggle = second.querySelector<HTMLButtonElement>('[js-record-toggle]')!
      const collapse = second.querySelector('[js-record-collapse]')!

      toggle.click()
      expect(collapse.classList).toContain('show')
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
      expect(toggle.classList).not.toContain('collapsed')

      toggle.click()
      expect(collapse.classList).not.toContain('show')
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      expect(toggle.classList).toContain('collapsed')
    })

    it('replaces the records when another tree is displayed', async () => {
      mockTrees({ 1: makeTree(), 2: makeTree({ id: 2 }) })
      const drawer = render()
      await drawer.displayTree('1')
      await drawer.displayTree('2')
      expect(drawer.querySelectorAll('[js-sources] .accordion-item')).toHaveLength(1)
    })
  })

  describe('opening and closing', () => {
    it('opens the drawer, pushes the tree URL and emits the tree', async () => {
      mockTrees({ 1: makeTree() })
      const drawer = render()
      const displayed = vi.fn()
      drawer.addEventListener('arbolado:tree/displayed', displayed)
      await drawer.displayTree('1')
      expect(drawer.classList).toContain('show')
      expect(document.querySelector('[js-overlay]')!.classList).toContain('show')
      expect(location.pathname).toBe('/arbol/1')
      expect(displayed.mock.calls[0][0].detail.tree.id).toBe(1)
    })

    it('the close button closes it and restores the previous URL', async () => {
      history.replaceState(null, '', '/especie/citrus-limon')
      mockTrees({ 1: makeTree() })
      const drawer = render()
      await drawer.displayTree('1')
      drawer.querySelector<HTMLButtonElement>('[js-close]')!.click()
      expect(drawer.classList).not.toContain('show')
      expect(document.querySelector('[js-overlay]')!.classList).not.toContain('show')
      expect(location.pathname).toBe('/especie/citrus-limon')
    })

    it('switching to another tree keeps the URL to restore and a single Esc handler', async () => {
      history.replaceState(null, '', '/especie/citrus-limon')
      mockTrees({ 1: makeTree(), 2: makeTree({ id: 2 }) })
      const drawer = render()
      await drawer.displayTree('1')
      await drawer.displayTree('2')
      expect(location.pathname).toBe('/arbol/2')
      expect(window.Arbolado.callOnEsc).toHaveLength(1)

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(drawer.classList).not.toContain('show')
      expect(location.pathname).toBe('/especie/citrus-limon')
      expect(window.Arbolado.callOnEsc).toEqual([])
    })

    it('closes on Esc and on overlay click', async () => {
      mockTrees({ 1: makeTree() })
      const drawer = render()
      await drawer.displayTree('1')
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(drawer.classList).not.toContain('show')
      expect(window.Arbolado.callOnEsc).toEqual([])

      await drawer.displayTree('1')
      document.querySelector<HTMLElement>('[js-overlay]')!.click()
      expect(drawer.classList).not.toContain('show')
    })

    it('opens the tree in the URL when connected, without pushing it again', async () => {
      history.replaceState(null, '', '/arbol/1')
      const fetchMock = mockTrees({ 1: makeTree() })
      const historyLength = history.length
      const drawer = render()
      const displayed = new Promise(resolve => drawer.addEventListener('arbolado:tree/displayed', resolve, { once: true }))
      await displayed
      expect(fetchMock.mock.calls[0][0].toString()).toBe('https://api.test/arboles/1')
      expect(drawer.classList).toContain('show')
      expect(history.length).toBe(historyLength)

      // With no previous URL, closing goes to the home page
      drawer.querySelector<HTMLButtonElement>('[js-close]')!.click()
      expect(location.pathname).toBe('/')
    })

    it('moves the focus into the drawer, and back where it was when it closes', async () => {
      mockTrees({ 1: makeTree() })
      document.body.insertAdjacentHTML('beforeend', '<button type="button" js-opener>Abrir</button>')
      const opener = document.querySelector<HTMLButtonElement>('[js-opener]')!
      const drawer = render()
      opener.focus()
      await drawer.displayTree('1')
      expect(document.activeElement).toBe(drawer)

      drawer.querySelector<HTMLButtonElement>('[js-close]')!.focus()
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(document.activeElement).toBe(opener)
    })

    it('keeps the focus inside while open', async () => {
      mockTrees({ 1: makeTree() })
      document.body.insertAdjacentHTML('beforeend', '<button type="button" js-outside>Fuera</button>')
      const drawer = render()
      await drawer.displayTree('1')
      document.querySelector<HTMLButtonElement>('[js-outside]')!.focus()
      expect(document.activeElement).toBe(drawer)
    })

    it('closes when navigating back to a page without a tree', async () => {
      mockTrees({ 1: makeTree() })
      const drawer = render()
      await drawer.displayTree('1')
      history.replaceState(null, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
      expect(drawer.classList).not.toContain('show')
      expect(location.pathname).toBe('/')
    })
  })

  describe('errors', () => {
    it('alerts when the tree does not exist', async () => {
      mockTrees({})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      const drawer = render()
      await drawer.displayTree('1')
      expect(alert).toHaveBeenCalledWith('danger', expect.stringContaining('No encontramos ese árbol'))
      expect(drawer.classList).not.toContain('show')
    })

    it('alerts when the request fails', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      const drawer = render()
      await drawer.displayTree('1')
      expect(alert).toHaveBeenCalledWith('danger', expect.stringContaining('Revisá tu conexión'))
      expect(drawer.classList).not.toContain('show')
    })
  })
})
