import LoaderTemplate from './Loader.html?raw'

/** Global loading indicator, shown while `arbolado:loading` says something is loading. */
export default class Loader extends HTMLElement {
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false
  /** Dialogs made inert while the loader is shown. */
  private inertDialogs: HTMLDialogElement[] = []

  /**
   * Binds the handlers.
   */
  constructor() {
    super()
    this.handleKeyDown = this.handleKeyDown.bind(this)
  }

  /**
   * Renders the template and starts listening for loading changes the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = LoaderTemplate
    // A popover, to show in the top layer on top of modals
    this.setAttribute('popover', 'manual')
    document.addEventListener('arbolado:loading', (event) => {
      if (event.detail.loading) this.show()
      else this.hide()
    })
  }

  /**
   * Shows the loader on top of everything, keeping open modals from being used or closed until it hides.
   */
  show() {
    if (this.classList.contains('active')) return
    this.classList.add('active')
    this.setAttribute('aria-hidden', 'false')
    this.showPopover()
    // Alerts stay on top, to be read and closed while loading
    window.Arbolado.raiseAlerts()
    this.inertDialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')]
    this.inertDialogs.forEach((dialog) => { dialog.inert = true })
    // Capture phase, to stop Escape before Arbolado's handler and the dialogs get it
    window.addEventListener('keydown', this.handleKeyDown, true)
  }

  /**
   * Hides the loader and gives back the use of the modals it blocked.
   */
  hide() {
    if (!this.classList.contains('active')) return
    this.classList.remove('active')
    this.setAttribute('aria-hidden', 'true')
    this.hidePopover()
    this.inertDialogs.forEach((dialog) => { dialog.inert = false })
    this.inertDialogs = []
    window.removeEventListener('keydown', this.handleKeyDown, true)
  }

  /**
   * Ignores Escape while loading, so it doesn't close the modal behind the loader.
   *
   * @param event - Key press anywhere in the page.
   */
  private handleKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    event.preventDefault()
  }
}