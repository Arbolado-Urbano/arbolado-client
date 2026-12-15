import AlertTemplate from './Alert.html?raw'

/** Dismissible alert. Emits `arbolado:alert/closed` once its hide animation ends. */
export default class Alert extends HTMLElement {
  /** Element holding the alert's message. Only exists once connected. */
  private contentElement?: HTMLElement
  /** Alert type, applied when connected if set before. */
  private type?: AlertType
  /** Alert message, rendered when connected if set before. */
  private content: string
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Stores the alert's type and message. They're rendered when the element is connected.
   *
   * @param type - Alert type (color).
   * @param content - Alert message, as HTML.
   */
  constructor(type?: AlertType, content: string = '') {
    super()
    this.show = this.show.bind(this)
    this.hide = this.hide.bind(this)
    this.setType = this.setType.bind(this)
    this.setContent = this.setContent.bind(this)
    this.type = type
    this.content = content
  }

  /**
   * Renders the template, type and content the first time the element is connected.
   * The `data-content` attribute, if present, overrides the content given to the constructor.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = AlertTemplate
    this.classList.add('alert', 'alert-dismissible', 'fade')
    this.setAttribute('role', 'alert')
    // A popover, to show in the top layer on top of modals
    this.setAttribute('popover', 'manual')
    this.contentElement = this.querySelector('[js-alert-content]') as HTMLElement
    if (this.type) this.setType(this.type)
    this.setContent(this.dataset['content'] ?? this.content)
    const closeElement = this.querySelector('[js-alert-close]') as HTMLButtonElement
    closeElement.addEventListener('click', this.hide)
  }

  /**
   * Shows the alert, in the top layer: on top of any modal open by then.
   *
   * @param time - If given, milliseconds after which the alert hides itself.
   */
  show(time?: number) {
    if (!this.matches(':popover-open')) this.showPopover()
    this.classList.add('show')
    if (time) setTimeout(this.hide, time)
  }

  /**
   * Hides the alert, emitting `arbolado:alert/closed` when the hide animation ends.
   */
  hide() {
    // Wait for the animation to finish before dispatching the "closed" event
    this.addEventListener('transitionend', () => window.Arbolado.emitEvent(this, 'arbolado:alert/closed'), { once: true })
    this.classList.remove('show')
  }

  /**
   * Sets the alert type (color).
   *
   * @param type - The new type.
   */
  setType(type: AlertType) {
    this.type = type
    if (!this.initialized) return
    this.classList.remove('alert-danger', 'alert-info', 'alert-success')
    this.classList.add(`alert-${type}`)
  }

  /**
   * Sets the alert message.
   *
   * @param content - The new message, as HTML.
   */
  setContent(content: string) {
    this.content = content
    if (this.contentElement) this.contentElement.innerHTML = content
  }
}

/** Available alert types. */
export type AlertType = 'danger' | 'info' | 'success'
