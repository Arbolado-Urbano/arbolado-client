/**
 * Number of trees waiting to be sent, on the button that opens the form to add one, pulsing while they're being sent.
 * The button's accessible name tells both too. Hidden while there are none.
 */
export default class OutboxBadge extends HTMLElement {
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false
  /** The button it's on. */
  private button?: HTMLElement | null
  /** The button's name without the count. */
  private label = ''
  /** Trees waiting. */
  private count = 0

  /**
   * Binds the handlers.
   */
  constructor() {
    super()
    this.handleChange = this.handleChange.bind(this)
    this.handleSending = this.handleSending.bind(this)
  }

  /**
   * Follows the outbox the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.classList.add('outbox-badge')
    // The button's name says it: don't read the number twice
    this.setAttribute('aria-hidden', 'true')
    this.button = this.closest('button')
    this.label = this.button?.getAttribute('aria-label') ?? ''
    this.hidden = true
    document.addEventListener('arbolado:outbox/change', this.handleChange)
    document.addEventListener('arbolado:outbox/sending', this.handleSending)
  }

  /**
   * Shows the number of trees waiting.
   *
   * @param event - The outbox change.
   */
  private handleChange({ detail: { count } }: CustomEvent<{ count: number }>) {
    this.count = count
    this.hidden = !count
    this.textContent = count ? count.toString() : ''
    this.updateLabel()
  }

  /**
   * Shows whether the trees are being sent.
   *
   * @param event - The outbox's state.
   */
  private handleSending({ detail: { sending } }: CustomEvent<{ sending: boolean }>) {
    this.toggleAttribute('sending', sending)
    this.updateLabel()
  }

  /**
   * Tells the number of trees waiting, and whether they're being sent, in the button's name. Also in its tooltip, to
   * explain the number: without trees waiting there's none, the button's text says it all.
   */
  private updateLabel() {
    if (!this.button) return
    const count = this.count === 1 ? '1 árbol sin enviar' : `${this.count} árboles sin enviar`
    const sending = this.hasAttribute('sending') ? ', enviando' : ''
    const label = this.count ? `${this.label} (${count}${sending})` : this.label
    this.button.setAttribute('aria-label', label)
    if (this.count) this.button.setAttribute('title', label)
    else this.button.removeAttribute('title')
  }
}
