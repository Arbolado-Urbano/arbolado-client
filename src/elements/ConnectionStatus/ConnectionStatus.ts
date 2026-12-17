import ConnectionStatusTemplate from './ConnectionStatus.html?raw'

/** Connection state shown by the indicator: lost, or just restored. */
type State = 'offline' | 'restored'

/**
 * Tells that the device lost its connection, and when it comes back, following the browser's `online` and `offline`
 * events. Hidden while the connection is fine.
 */
export default class ConnectionStatus extends HTMLElement {
  /** Text for each state. */
  static readonly texts: Record<State, string> = {
    offline: 'Sin conexión',
    restored: 'Conexión restablecida',
  }
  /** Milliseconds "Conexión restablecida" stays on screen. */
  static readonly restoredTimeout = 5000
  /** Delay before setting the text, in milliseconds, so that it's announced: a live region must be shown first. */
  private static readonly announceDelay = 100
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false
  /** Text of the current state. */
  private text!: HTMLElement
  /** Timer that sets the text once shown. */
  private textTimeout?: ReturnType<typeof setTimeout>
  /** Timer that hides "Conexión restablecida". */
  private hideTimeout?: ReturnType<typeof setTimeout>

  /**
   * Binds the handlers.
   */
  constructor() {
    super()
    this.handleOnline = this.handleOnline.bind(this)
    this.handleOffline = this.handleOffline.bind(this)
  }

  /**
   * Renders the template and starts following the connection the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = ConnectionStatusTemplate
    this.text = this.querySelector('[js-connection-status-text]') as HTMLElement
    this.setAttribute('role', 'status')
    this.classList.add('connection-status')
    window.addEventListener('online', this.handleOnline)
    window.addEventListener('offline', this.handleOffline)
    if (!navigator.onLine) this.show('offline')
  }

  /** Tells that the connection is back, for a few seconds. */
  private handleOnline() {
    // Only worth telling if the user was told it was lost
    if (this.getAttribute('state') !== 'offline') return
    this.show('restored')
    this.hideTimeout = setTimeout(() => this.hide(), ConnectionStatus.restoredTimeout)
  }

  /** Tells that the connection was lost, until it comes back. */
  private handleOffline() {
    this.show('offline')
  }

  /**
   * Shows a state, announcing it to screen readers.
   *
   * @param state - State to show.
   */
  private show(state: State) {
    clearTimeout(this.hideTimeout)
    clearTimeout(this.textTimeout)
    this.setAttribute('state', state)
    this.text.textContent = ''
    this.textTimeout = setTimeout(() => { this.text.textContent = ConnectionStatus.texts[state] }, ConnectionStatus.announceDelay)
  }

  /** Hides the indicator. */
  private hide() {
    clearTimeout(this.textTimeout)
    this.removeAttribute('state')
    this.text.textContent = ''
  }
}
