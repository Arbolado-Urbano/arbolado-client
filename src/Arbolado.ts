import { type LngLatBounds } from 'mapbox-gl'

import { type NominatimSearchResult } from './types/NominatimResponse'
import { type Species } from './types/Species'

import Alert, { AlertType } from './elements/Alert/Alert'
import Modal from './elements/Modal'
import { Datasource } from './Datasource'

type EventDetail<T> = T extends CustomEvent<infer D> ? D : T extends Event ? void : never

type OptionalArg<D> = D extends void ? [] : [data: D]

type fetchOptions = { method?: string, body?: BodyInit, headers?: Headers, loadingIndicator?: boolean }

export default class Arbolado {
  overlay: HTMLElement
  callOnEsc: Function[] = []
  bodyScrollHide: number = 0
  species?: Species[]
  queryParams: URLSearchParams
  dataSource = new Datasource()
  /** URL last pushed or navigated to, to tell real URL changes from history entries that only modals add. */
  private url = window.location.href
  /** Number of tasks currently loading: the loader stays visible until all of them are done. */
  private loadingCount = 0
  /** Popover holding the alerts, created with the first one. */
  private alertsContainer?: HTMLElement

  constructor() {
    this.loadSpecies()
    this.overlay = document.querySelector('[js-overlay]') as HTMLElement
    this.queryParams = new URLSearchParams(window.location.search)
    document.addEventListener('keydown', this.handleEsc.bind(this))
    window.addEventListener('popstate', this.handlePopState)
    this.overlay.addEventListener('click', () => this.emitEvent(document, 'arbolado:overlay/click'))
  }

  ready = (fn: () => any) => {
    document.addEventListener('DOMContentLoaded', fn)
  }

  loadTemplate = (HTMLContent: string): Node => {
    const template = document.createElement('template')
    template.innerHTML = HTMLContent
    return template.content.cloneNode(true)
  }

  emitEvent = <T extends keyof HTMLElementEventMap>(element: Node, name: T, ...data: OptionalArg<EventDetail<HTMLElementEventMap[T]>>) => {
    element.dispatchEvent(new CustomEvent(name, { detail: data[0] }))
  }

  /**
   * Marks the start or end of a loading task. Tasks can overlap or nest, so `arbolado:loading` is only
   * emitted when the first one starts and when the last one ends.
   *
   * @param loading - Whether a task is starting (true) or ending (false).
   * @param text - What the loader says while the task runs, if it's the first one. "Cargando" by default.
   */
  setLoading = (loading: boolean, text?: string) => {
    if (loading) {
      this.loadingCount++
      if (this.loadingCount === 1) this.emitEvent(document, 'arbolado:loading', { loading, text })
    } else if (this.loadingCount > 0) {
      this.loadingCount--
      if (this.loadingCount === 0) this.emitEvent(document, 'arbolado:loading', { loading })
    }
  }

  /**
   * Adds a URL to the history. If the current entry is an open modal's (see Modal), it's replaced instead, so that
   * going back from the new URL skips the modal, which closes anyway.
   *
   * @param url - URL to navigate to.
   */
  pushHistory = (url: string) => {
    if (history.state?.modal) history.replaceState(null, '', url)
    else history.pushState(null, '', url)
    this.url = window.location.href
  }

  /**
   * Adds a path to the history, with the current query params.
   *
   * @param path - Path to navigate to.
   */
  pushURL = (path: string) => {
    let queryParams = ''
    if (this.queryParams.toString()) queryParams = `?${this.queryParams.toString()}`
    this.pushHistory(`${window.location.protocol}//${window.location.host}${path}${queryParams}`)
  }

  /**
   * Adds the current path with the current query params to the history.
   */
  pushQueryParams = () => {
    this.pushHistory(`${window.location.protocol}//${window.location.host}${window.location.pathname}?${this.queryParams.toString()}`)
  }

  /**
   * Emits `arbolado:url/change` when navigating back or forth changes the URL. Entries that only differ in their state
   * (the ones modals add) are ignored.
   */
  private handlePopState = () => {
    if (window.location.href === this.url) return
    this.url = window.location.href
    this.queryParams = new URLSearchParams(window.location.search)
    this.emitEvent(document, 'arbolado:url/change')
  }

  fetch = async (url: string, options?: fetchOptions) => {
    const { method, body, headers, loadingIndicator = true } = { ...options }
    if (loadingIndicator) this.setLoading(true)
    try {
      return await fetch(url, { method, headers, body })
    } finally {
      if (loadingIndicator) this.setLoading(false)
    }
  }

  fetchAPI = async (path: string, options?: fetchOptions) => {
    const fetchOptions = { ...options }
    if (!fetchOptions.headers) {
      fetchOptions.headers = new Headers()
    }
    fetchOptions.headers.append('Accept', 'application/json')
    return await this.fetch(`${import.meta.env.VITE_API_URL}${path}`, fetchOptions)
  }

  loadSpecies = async () => {
    this.setLoading(true)
    try {
      const response = await this.fetchAPI('/especies', { loadingIndicator: false })
      if (!response.ok) throw new Error(await response.text())
      const species: Species[] | undefined = await response.json()
      this.species = species?.filter(species => !!species.url && !!species.nombre_cientifico) ?? []
      this.emitEvent(document, 'arbolado:species/loaded')
    } catch (error) {
      this.alert('danger', 'No se pudo cargar el listado de especies. Recargá la página para intentar de nuevo.')
      console.error(error)
    }
    this.setLoading(false)
  }

  /**
   * Shows an alert on top of everything, under the ones already shown.
   *
   * @param type - Alert type (color).
   * @param content - Alert message, as text.
   * @param timeout - Milliseconds after which it hides itself, 0 to stay until closed.
   * @return The alert, to hide it early.
   */
  alert = (type: AlertType, content: string, timeout: number = Alert.DEFAULT_TIMEOUT) => {
    if (!this.alertsContainer) {
      this.alertsContainer = document.createElement('div')
      this.alertsContainer.className = 'alerts'
      this.alertsContainer.setAttribute('popover', 'manual')
      document.body.append(this.alertsContainer)
    }
    const container = this.alertsContainer
    const alert = new Alert(type, content, timeout)
    alert.addEventListener('arbolado:alert/closed', () => {
      alert.remove()
      if (!container.children.length && container.matches(':popover-open')) container.hidePopover()
    })
    container.append(alert)
    this.raiseAlerts()
    return alert
  }

  /**
   * Moves the alerts to the top of the top layer, so they stay visible and usable over the modals or loader
   * shown after them. Call it after showing any of those, and after closing a modal.
   */
  raiseAlerts = () => {
    const container = this.alertsContainer
    if (!container?.children.length) return
    // Inside the topmost modal: a modal dialog makes everything else inert, even what shows on top of it
    const host = Modal.topDialog ?? document.body
    // Moving it hides it
    if (container.parentElement !== host) host.append(container)
    // Showing a popover again is what moves it to the top
    if (container.matches(':popover-open')) container.hidePopover()
    container.showPopover()
  }

  validateForm = (form: HTMLFormElement): boolean => {
    const inputs = form.elements
    for (const input of inputs) {
      const inputElement = input as HTMLInputElement
      if (!inputElement.checkValidity()) {
        form.classList.add('was-validated')
        inputElement.focus()
        return false
      }
    }
    return true
  }

  toggleOverlay = (show: boolean) => {
    if (show) this.overlay.classList.add('show')
    else this.overlay.classList.remove('show')
  }

  /**
   * Calls the last function waiting for Escape (e.g. closes the last modal or dropdown opened).
   *
   * @param event - Key press anywhere in the document.
   */
  handleEsc = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    const callback = this.callOnEsc.pop()
    if (!callback) return
    // Keep the browser from also closing an open modal dialog
    event.preventDefault()
    callback()
  }

  callOnEscPush = (f: Function) => {
    this.callOnEsc.push(f)
  }

  callOnEscRemove = (f: Function) => {
    const index = this.callOnEsc.indexOf(f)
    if (index === -1) return
    this.callOnEsc.splice(index, 1)
  }

  hideBodyScroll = () => {
    this.bodyScrollHide++
    document.body.classList.add('disable-scroll')
  }

  showBodyScroll = () => {
    this.bodyScrollHide--
    if (this.bodyScrollHide < 0) this.bodyScrollHide = 0
    if (this.bodyScrollHide === 0) {
      document.body.classList.remove('disable-scroll')
    }
  }

  loadSourceFromURL = () => {
    const path = window.location.pathname.split('/')
    if (path[1] !== 'fuente') return
    const sourceUrl = path[2]
    if (!sourceUrl) return
    try {
      this.dataSource.filters = { sourceUrl }
      window.scrollTo({ top: 0, behavior: 'smooth' }) // Scroll up to the map (for mobile)
    } catch (error) {
      console.error(error)
    }
  }

  // Looks up an address or place and returns its coordinates.
  addressLookup = async (query: string, bounds?: LngLatBounds): Promise<NominatimSearchResult[] | undefined> => {
    const { VITE_NOMINATIM_URL } = import.meta.env
    const data = new URLSearchParams({
      'accept-language': 'es',
      addressdetails: '1',
      bounded: '1',
      format: 'json',
      q: query,
    })
    if (bounds) data.set('viewbox', `${bounds.getWest()},${bounds.getSouth()},${bounds.getEast()},${bounds.getNorth()}`)
    const url = `${VITE_NOMINATIM_URL}?${data.toString()}`
    try {
      const headers = new Headers({ 'Accept': 'application/json' })
      const response = await this.fetch(url, { headers, loadingIndicator: false })
      return await response.json()
    } catch (error) {
      console.error(error)
      this.alert('danger', 'No se pudo buscar la dirección. Revisá tu conexión a internet e intentá de nuevo.')
    }
  }
}