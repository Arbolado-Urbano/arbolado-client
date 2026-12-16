import AlertTemplate from './Alert.html?raw'

/**
 * Dismissible alert, sliding in when connected. Hides itself after a timeout, paused while the pointer or the focus is
 * on it. Emits `arbolado:alert/closed` once its hide animation ends. Show them with `Arbolado.alert`.
 */
export default class Alert extends HTMLElement {
  /** Milliseconds alerts stay on screen when no timeout is given. */
  static readonly DEFAULT_TIMEOUT = 5000
  /** Alert type (color). */
  private type: AlertType
  /** Alert message. */
  private content: string
  /** Milliseconds after which the alert hides itself, 0 to stay until closed. */
  private timeout: number
  /** Pending timer that hides the alert. */
  private timer?: ReturnType<typeof setTimeout>
  /** Whether the alert is hiding (or hidden). */
  private hiding = false
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Stores the alert's type, message and timeout. They're applied when the element is connected.
   *
   * @param type - Alert type (color).
   * @param content - Alert message, as text.
   * @param timeout - Milliseconds after which it hides itself, 0 to stay until closed.
   */
  constructor(type: AlertType, content: string, timeout: number = Alert.DEFAULT_TIMEOUT) {
    super()
    this.hide = this.hide.bind(this)
    this.pause = this.pause.bind(this)
    this.resume = this.resume.bind(this)
    this.handleFocusOut = this.handleFocusOut.bind(this)
    this.handleAnimationEnd = this.handleAnimationEnd.bind(this)
    this.type = type
    this.content = content
    this.timeout = timeout
  }

  /**
   * Renders the alert and starts the countdown the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = AlertTemplate
    this.classList.add('alert', `alert-${this.type}`)
    this.setAttribute('role', 'alert')
    this.querySelector('[js-alert-content]')!.textContent = this.content
    this.querySelector('[js-alert-close]')!.addEventListener('click', this.hide)
    // Give users the time they need to read it or reach the close button
    this.addEventListener('mouseenter', this.pause)
    this.addEventListener('mouseleave', this.resume)
    this.addEventListener('focusin', this.pause)
    this.addEventListener('focusout', this.handleFocusOut)
    this.addEventListener('animationend', this.handleAnimationEnd)
    this.resume()
  }

  /**
   * Hides the alert, emitting `arbolado:alert/closed` when the hide animation ends.
   */
  hide() {
    if (this.hiding) return
    this.hiding = true
    this.pause()
    this.classList.add('hide')
    // Wait for the animation to finish before dispatching the "closed" event. None runs with reduced motion
    const animations = this.getAnimations?.() ?? []
    Promise.allSettled(animations.map((animation) => animation.finished))
      .then(() => window.Arbolado.emitEvent(this, 'arbolado:alert/closed'))
  }

  /**
   * Stops the countdown, while the pointer or the focus is on the alert.
   */
  private pause() {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  /**
   * Starts the countdown again, from the beginning, unless the alert stays until closed or the pointer or the focus is
   * still on it.
   */
  private resume() {
    if (!this.timeout || this.hiding) return
    if (this.matches(':hover') || this.contains(document.activeElement)) return
    this.pause()
    this.timer = setTimeout(this.hide, this.timeout)
  }

  /**
   * Resumes the countdown when the focus leaves the alert, not when it moves within it.
   *
   * @param event - The focusout event.
   */
  private handleFocusOut(event: FocusEvent) {
    if (this.contains(event.relatedTarget as Node | null)) return
    // The alert still has the focus until the event ends
    setTimeout(this.resume)
  }

  /**
   * Marks the alert as shown once it has slid in, so it doesn't slide in again when its container is moved or shown
   * again (see `Arbolado.raiseAlerts`).
   *
   * @param event - The animationend event, maybe from the alert's content.
   */
  private handleAnimationEnd(event: AnimationEvent) {
    if (event.target === this && !this.hiding) this.classList.add('shown')
  }
}

/** Available alert types. */
export type AlertType = 'danger' | 'info' | 'success'
