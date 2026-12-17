import LoaderTemplate from './Loader.html?raw'

/** Global loading indicator, shown while `arbolado:loading` says something is loading. */
export default class Loader extends HTMLElement {
  /** What the loader says when the task doesn't say otherwise. */
  static readonly defaultText = 'Cargando'
  /** Delay before setting the text, in milliseconds, so that it's announced: a live region must be shown first. */
  private static readonly announceDelay = 100
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false
  /** Dialogs made inert while the loader is shown. */
  private inertDialogs: HTMLDialogElement[] = []
  /** Live region with the loader's text. */
  private text!: HTMLElement
  /** Timer that sets the text once shown. */
  private textTimeout?: ReturnType<typeof setTimeout>
  /** Progress bar, shown while a request reports its progress. */
  private progress!: HTMLElement
  /** The progress bar's filled part. */
  private progressBar!: HTMLElement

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
    this.text = this.querySelector('[js-loader-text]') as HTMLElement
    this.progress = this.querySelector('[js-loader-progress]') as HTMLElement
    this.progressBar = this.querySelector('[js-loader-progress-bar]') as HTMLElement
    // A popover, to show in the top layer on top of modals
    this.setAttribute('popover', 'manual')
    document.addEventListener('arbolado:loading', (event) => {
      if (event.detail.loading) this.show(event.detail.text)
      else this.hide()
    })
    document.addEventListener('arbolado:loading/progress', (event) => this.setProgress(event.detail.progress))
  }

  /**
   * Shows the loader on top of everything, keeping open modals from being used or closed until it hides.
   *
   * @param text - What the loader says.
   */
  show(text = Loader.defaultText) {
    if (this.classList.contains('active')) return
    this.classList.add('active')
    this.setAttribute('aria-hidden', 'false')
    this.showPopover()
    this.text.textContent = ''
    this.textTimeout = setTimeout(() => { this.text.textContent = text }, Loader.announceDelay)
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
    clearTimeout(this.textTimeout)
    this.progress.classList.add('d-none')
    this.inertDialogs.forEach((dialog) => { dialog.inert = false })
    this.inertDialogs = []
    window.removeEventListener('keydown', this.handleKeyDown, true)
  }

  /**
   * Shows how much of an upload was sent, while the loader is shown.
   *
   * @param progress - Fraction sent, from 0 to 1.
   */
  setProgress(progress: number) {
    if (!this.classList.contains('active')) return
    const percent = Math.round(Math.min(Math.max(progress, 0), 1) * 100)
    this.progress.classList.remove('d-none')
    this.progress.setAttribute('aria-valuenow', percent.toString())
    this.progressBar.style.width = `${percent}%`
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