import TreeDrawerTemplate from './TreeDrawer.html?raw'
import RecordAccordionTemplate from './RecordAccordion.html?raw'

import { Tree, TreeRecord } from '../../types/Tree'

type TreeData = {
  id: { element: HTMLElement, label?: string },
  nombre_cientifico: { element: HTMLElement, label?: string },
  nombre_comun: { element: HTMLElement, label?: string },
  tipo: { element: HTMLElement, label?: string },
  familia: { element: HTMLElement, label?: string },
  origen: { element: HTMLElement, label?: string },
  procedencia_exotica: { element: HTMLElement, label?: string },
  regiones: { element: HTMLElement, label?: string },
  espacio_verde: { element: HTMLElement, label?: string },
  calle: { element: HTMLElement, label?: string },
  nombre: { element: HTMLElement, label?: string },
  fecha_creacion: { element: HTMLElement, label?: string },
  descripcion: { element: HTMLElement, label?: string },
  url: { element: HTMLAnchorElement, label?: string },
  facebook: { element: HTMLAnchorElement, label?: string },
  instagram: { element: HTMLAnchorElement, label?: string },
  twitter: { element: HTMLAnchorElement, label?: string },
  streetview: { element: HTMLIFrameElement, label?: string },
  link: { element: HTMLAnchorElement, label?: string },
}
type treeDataKey = keyof TreeData

/** Side drawer showing a tree's details and records. */
export default class TreeModal extends HTMLElement {
  private static readonly healthLabels: Record<string, string> = {
    sano: 'Sano',
    hongos: 'Hojas con hongos',
    hueco: 'Tronco ahuecado',
    plaga: 'Plagado de insectos',
    otros: 'Enfermo',
  }
  private static readonly placeLabels: Record<string, string> = {
    'plantera': 'Plantera',
    'cinta verde': 'Cinta verde',
    'plaza-parque': 'Plaza / Parque',
  }
  // Upper bound (in degrees) of each inclination range, same ranges as in the add tree form
  private static readonly inclinationLabels: [number, string][] = [
    [5, 'Tronco normal (0º a 5º)'],
    [15, 'Levemente inclinado (5º a 15º)'],
    [25, 'Moderadamente inclinado (15º a 25º)'],
    [35, 'Riesgo de caída (25º a 35º)'],
    [Infinity, 'Muy riesgoso (más de 35º)'],
  ]
  /** Whether the drawer is open. */
  private open: boolean = false
  /** Element focused before the drawer opened, focused again when it closes. */
  private returnFocus: HTMLElement | null = null
  /** Base Street View embed URL, with the API key. */
  private streetViewUrl: string
  /** Close button. */
  private closeBtn!: HTMLButtonElement
  /** Elements showing each tree field. */
  private treeData!: TreeData
  /** Element holding the tree's records. */
  private recordData!: HTMLElement
  private previousUrl?: string
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Binds the handlers and builds the Street View URL.
   */
  constructor() {
    super()
    this.close = this.close.bind(this)
    this.handleFocusOut = this.handleFocusOut.bind(this)
    this.handleKeyDown = this.handleKeyDown.bind(this)

    const { VITE_GOOGLE_MAPS_STREET_VIEW_URL, VITE_GOOGLE_MAPS_API_KEY } = import.meta.env
    this.streetViewUrl = `${VITE_GOOGLE_MAPS_STREET_VIEW_URL}&key=${VITE_GOOGLE_MAPS_API_KEY}`
  }

  /**
   * Renders the template, wires it up and opens the tree in the URL, if any, the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = TreeDrawerTemplate

    this.closeBtn = this.querySelector('[js-close]') as HTMLButtonElement
    this.closeBtn.addEventListener('click', () => this.close())

    this.recordData = this.querySelector('[js-record-data]') as HTMLElement
    this.treeData = {
      id: { element: this.querySelector('[js-tree-data="id"]') as HTMLElement },
      nombre_cientifico: { element: this.querySelector('[js-tree-data="nombre_cientifico"]') as HTMLElement },
      nombre_comun: { element: this.querySelector('[js-tree-data="nombre_comun"]') as HTMLElement },
      tipo: { element: this.querySelector('[js-tree-data="tipo"]') as HTMLElement },
      familia: { element: this.querySelector('[js-tree-data="familia"]') as HTMLElement, label: 'Familia:' },
      origen: { element: this.querySelector('[js-tree-data="origen"]') as HTMLElement, label: 'Origen:' },
      procedencia_exotica: { element: this.querySelector('[js-tree-data="procedencia_exotica"]') as HTMLElement, label: 'Procedencia:' },
      regiones: { element: this.querySelector('[js-tree-data="regiones"]') as HTMLElement, label: 'Región de origen:' },
      espacio_verde: { element: this.querySelector('[js-tree-data="espacio_verde"]') as HTMLElement },
      calle: { element: this.querySelector('[js-tree-data="calle"]') as HTMLElement },
      nombre: { element: this.querySelector('[js-tree-data="nombre"]') as HTMLElement, label: 'Datos aportados por' },
      fecha_creacion: { element: this.querySelector('[js-tree-data="fecha_creacion"]') as HTMLElement },
      descripcion: { element: this.querySelector('[js-tree-data="descripcion"]') as HTMLElement },
      url: { element: this.querySelector('[js-tree-data="url"]') as HTMLAnchorElement },
      facebook: { element: this.querySelector('[js-tree-data="facebook"]') as HTMLAnchorElement },
      instagram: { element: this.querySelector('[js-tree-data="instagram"]') as HTMLAnchorElement },
      twitter: { element: this.querySelector('[js-tree-data="twitter"]') as HTMLAnchorElement },
      streetview: { element: this.querySelector('[js-tree-data="streetview"]') as HTMLIFrameElement },
      link: { element: this.querySelector('[js-tree-data="link"]') as HTMLAnchorElement },
    }
    this.loadTreeFromURL()
    document.addEventListener('arbolado:url/change', () => this.loadTreeFromURL())
    this.addEventListener('focusout', this.handleFocusOut)
    this.addEventListener('keydown', this.handleKeyDown)
    document.addEventListener('arbolado:overlay/click', () => this.close())
  }

  private setTreeValue(name: treeDataKey, value?: string, attribute?: string) {
    const treeData = this.treeData[name]
    treeData.element.classList.remove('d-none')
    if (value) {
      if (attribute) treeData.element.setAttribute(attribute, value)
      else {
        if (name === 'nombre') treeData.element.innerHTML = `${treeData.label || ''} <strong>${value}</strong>`
        else treeData.element.textContent = `${treeData.label || ''} ${value}`
      }
    } else {
      treeData.element.classList.add('d-none')
    }
  }

  /**
   * Closes the drawer and gives the focus back to where it was before opening it.
   *
   * @param updateURL - Whether to go back to the URL from before opening the drawer.
   */
  private close(updateURL: boolean = true) {
    // Marked closed first, so moving the focus out isn't undone by handleFocusOut
    this.open = false
    // Closed, it's hidden: if the focus is inside, it would be lost
    if (this.hasFocus(true)) {
      if (this.returnFocus?.isConnected) this.returnFocus.focus()
      else (document.activeElement as HTMLElement | null)?.blur()
    }
    this.returnFocus = null
    this.classList.remove('show')
    window.Arbolado.callOnEscRemove(this.close)
    window.Arbolado.toggleOverlay(false)
    if (updateURL) {
      if (this.previousUrl) window.Arbolado.pushHistory(this.previousUrl)
      else window.Arbolado.pushURL('/')
    }
  }

  private loadTreeFromURL() {
    const path = window.location.pathname.split('/')
    if (path[1] === 'arbol') {
      const treeId = path[2]
      if (treeId) this.displayTree(treeId, false)
    } else {
      this.close(false)
    }
  }

  private setTreeRecords(tree: Tree) {
    const recordsElement = this.querySelector('[js-sources]') as HTMLDivElement
    recordsElement.innerHTML = ''
    tree.records.forEach((record, index) => {
      const { descripcion, nombre, facebook, instagram, twitter, url } = record.source
      const recordElement = window.Arbolado.loadTemplate(RecordAccordionTemplate) as HTMLElement
      const toggle = recordElement.querySelector('[js-record-toggle]') as HTMLButtonElement
      const collapseElement = recordElement.querySelector('[js-record-collapse]') as HTMLDivElement
      const dateElement = recordElement.querySelector('[js-record-date]') as HTMLElement
      const sourceNameElement = recordElement.querySelector('[js-source-name]') as HTMLElement
      const descriptionElement = recordElement.querySelector('[js-source-description]') as HTMLParagraphElement
      const urlElement = recordElement.querySelector('[js-source-url]') as HTMLAnchorElement
      const facebookElement = recordElement.querySelector('[js-source-facebook]') as HTMLAnchorElement
      const instagramElement = recordElement.querySelector('[js-source-instagram]') as HTMLAnchorElement
      const twitterElement = recordElement.querySelector('[js-source-twitter]') as HTMLAnchorElement
      const collapseId = `tree-record-${record.id}`
      collapseElement.id = collapseId
      toggle.setAttribute('aria-controls', collapseId)
      dateElement.textContent = this.formatDate(record.fecha_creacion)
      sourceNameElement.textContent = nombre
      this.renderRecordData(recordElement.querySelector('[js-record-data]') as HTMLElement, record)
      if (!descripcion) descriptionElement.remove()
      else descriptionElement.textContent = descripcion
      if (!url) urlElement.remove()
      else urlElement.href = url
      if (!facebook) facebookElement.remove()
      else facebookElement.href = facebook
      if (!instagram) instagramElement.remove()
      else instagramElement.href = instagram
      if (!twitter) twitterElement.remove()
      else twitterElement.href = twitter

      // Only the most recent record starts expanded
      if (index === 0) {
        collapseElement.classList.add('show')
        this.setRecordExpanded(toggle, true)
      }
      toggle.addEventListener('click', () => this.setRecordExpanded(toggle, collapseElement.classList.toggle('show')))
      recordsElement.appendChild(recordElement)
    })
  }

  /**
   * Updates a record's toggle button to match whether the record is expanded.
   *
   * @param toggle - The record's toggle button.
   * @param expanded - Whether the record is expanded.
   */
  private setRecordExpanded(toggle: HTMLButtonElement, expanded: boolean) {
    toggle.classList.toggle('collapsed', !expanded)
    toggle.setAttribute('aria-expanded', expanded.toString())
  }

  /** Human readable label/value pairs for the data of a record, skipping empty values */
  private formatRecord(record: TreeRecord): [string, string][] {
    const { cobertura, etapa_desarrollo, estado_fitosanitario, lugar } = record
    const data: [string, string | undefined][] = [
      ['Altura', this.formatMeasure(record.altura, 'm')],
      ['Inclinación', this.formatInclination(record.inclinacion)],
      ['Diámetro de tronco', this.formatMeasure(record.diametro_a_p, 'cm')],
      ['Diámetro de copa', this.formatMeasure(record.diametro_copa, 'm')],
      ['Altura de copa', this.formatMeasure(record.altura_copa, 'm')],
      ['Altura de tronco', this.formatMeasure(record.altura_tronco, 'm')],
      ['Cobertura de copa', cobertura ? `${cobertura.replace('-', '% a ')}%` : undefined],
      ['Etapa de desarrollo', etapa_desarrollo ? this.capitalize(etapa_desarrollo) : undefined],
      ['Estado fitosanitario', estado_fitosanitario ? (TreeModal.healthLabels[estado_fitosanitario] ?? this.capitalize(estado_fitosanitario)) : undefined],
      ['Lugar', lugar ? (TreeModal.placeLabels[lugar] ?? this.capitalize(lugar)) : undefined],
    ]
    return data.filter((item): item is [string, string] => !!item[1])
  }

  private renderRecordData(container: HTMLElement, record?: TreeRecord) {
    container.innerHTML = ''
    const data = record ? this.formatRecord(record) : []
    for (const [label, value] of data) {
      const element = document.createElement('span')
      element.textContent = `${label}: ${value}`
      container.appendChild(element)
    }
    container.classList.toggle('d-none', !data.length)
  }

  /** Measures equal to 0 are treated as missing (older censuses stored 0 when there was no value) */
  private formatMeasure(value: string | undefined, unit: string) {
    const number = parseFloat(value ?? '')
    if (!number) return undefined
    return `${number.toLocaleString('es-AR')} ${unit}`
  }

  private formatInclination(value?: string) {
    const degrees = parseFloat(value ?? '')
    if (isNaN(degrees)) return undefined
    return TreeModal.inclinationLabels.find(([max]) => degrees <= max)?.[1]
  }

  private capitalize(value: string) {
    return value.charAt(0).toUpperCase() + value.slice(1)
  }

  private formatDate(dateString: string) {
    const date = new Date(dateString)
    const day = date.getDate() < 10 ? `0${date.getDate()}` : date.getDate()
    const month = date.getMonth() + 1 < 10 ? `0${date.getMonth() + 1}` : date.getMonth() + 1
    return `${day}/${month}/${date.getFullYear()}`
  }

  /**
   * Fetches a tree and opens the drawer with its data, or replaces the tree shown if it's already open.
   * @param treeId - ID of the tree to display.
   * @param updateURL - Whether to push the tree's URL to the history.
   */
  async displayTree(treeId: string, updateURL: boolean = true) {
    try {
      const response = await window.Arbolado.fetchAPI(`/arboles/${treeId}`)
      if (!response.ok) {
        window.Arbolado.alert('danger', response.status === 404
          ? 'No encontramos ese árbol: puede que lo hayan eliminado.'
          : 'No se pudo cargar el árbol por un error del servidor. Intentá de nuevo en unos minutos.')
        return
      }
      const tree: Tree | undefined = await response.json()
      if (!tree) {
        throw new Error('No JSON response from API')
      }
      // If there's no streetview URL for the tree, use its coordinates
      if (!tree.streetview) {
        tree.streetview = `${this.streetViewUrl}&location=${tree.lat},${tree.lng}`
      }

      const treeLink = `/arbol/${tree.id}`

      this.setTreeValue('nombre_cientifico', tree.species.nombre_cientifico)
      this.setTreeValue('nombre_comun', tree.species.nombre_comun)
      this.setTreeValue('tipo', tree.species.type.tipo)
      this.setTreeValue('familia', tree.species.family.familia)
      this.setTreeValue('origen', tree.species.origen)
      this.setTreeValue('procedencia_exotica', tree.species.procedencia_exotica)
      this.renderRecordData(this.recordData, tree.records[0])
      this.setTreeValue('espacio_verde', tree.espacio_verde ? `Espacio verde: ${tree.espacio_verde}` : undefined)
      this.setTreeValue('calle', `${tree.calle || ''} ${tree.calle_altura ? tree.calle_altura : 's/n'}`)
      this.setTreeValue('id', tree.id.toString())
      this.setTreeValue('link', treeLink, 'href')
      this.setTreeValue('streetview', tree.streetview, 'src')
      this.setTreeRecords(tree)

      // Open the drawer. If it's already open (another tree was clicked), keep the Esc handler and the URL to restore on close
      const wasOpen = this.open
      this.classList.add('show')
      if (!wasOpen) {
        window.Arbolado.callOnEscPush(this.close)
        // Move the focus into the drawer, so keyboard and screen reader users get to the tree
        this.returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
        this.focus()
      }
      window.Arbolado.toggleOverlay(true)
      this.open = true

      if (updateURL) {
        if (!wasOpen) this.previousUrl = window.location.toString()
        window.Arbolado.pushHistory(`${window.location.protocol}//${window.location.host}${treeLink}`)
      }

      window.Arbolado.emitEvent(this, 'arbolado:tree/displayed', { tree })
    } catch (error) {
      window.Arbolado.logError(error)
      window.Arbolado.alert('danger', 'No se pudo cargar el árbol. Revisá tu conexión a internet e intentá de nuevo.')
    }
  }

  /**
   * Whether the drawer has the focus.
   *
   * @param within - Whether to also count focus on an element inside it.
   * @return Whether it has the focus.
   */
  private hasFocus(within: boolean = false) {
    if (within) return this.matches(':focus, :focus-within')
    else return this.matches(':focus')
  }

  /**
   * Keeps the focus inside the open drawer, which is modal: tabbing past its last element goes back to its start.
   */
  private handleFocusOut() {
    if (!this.open) return
    if (!this.hasFocus(true)) this.focus()
  }

  /**
   * Keeps Shift+Tab from leaving the open drawer from its start.
   *
   * @param event - The key press.
   */
  private handleKeyDown(event: KeyboardEvent) {
    if (!this.open) return
    if (((event.shiftKey) && (event.key === 'Tab')) && (this.hasFocus())) event.preventDefault()
  }
}