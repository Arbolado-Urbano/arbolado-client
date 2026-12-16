/** Cloudflare Turnstile captcha widget. */
export default class Captcha extends HTMLElement {
  /** Whether the Turnstile widget has been rendered. */
  public rendered: boolean = false

  /**
   * Binds the handlers and waits for the Turnstile script to load to render the widget.
   */
  constructor() {
    super()
    this.render = this.render.bind(this)
    this.callback = this.callback.bind(this)
    document.addEventListener('arbolado:captcha/loaded', this.render, { once: true })
  }

  /**
   * Makes the element a popover, so it covers the viewport from the top layer while the challenge runs.
   */
  connectedCallback() {
    this.setAttribute('popover', 'manual')
  }

  /**
   * Turnstile site key, from the `VITE_CAPTCHA_KEY` env var.
   *
   * @return The site key, or an empty string if not set.
   */
  private get sitekey() {
    return import.meta.env.VITE_CAPTCHA_KEY || ''
  }

  /**
   * Shows the widget and runs the challenge, rendering the widget first if needed.
   *
   * @return Promise that resolves with the captcha token, or rejects if Turnstile fails.
   */
  execute(): Promise<string> {
    this.show()
    if (!this.rendered) this.render()
    return new Promise((resolve, reject) => {
      /**
       * Resolves with the token Turnstile returns.
       *
       * @param event - The callback event.
       */
      const handleCallback = (event: DocumentEventMap['arbolado:captcha/callback']) => {
        this.hide()
        resolve(event.detail.token)
      }
      document.addEventListener('arbolado:captcha/callback', handleCallback, { once: true })
      try {
        window.turnstile.execute(this)
      } catch (error) {
        // No token will come for this request: stop waiting for it
        document.removeEventListener('arbolado:captcha/callback', handleCallback)
        this.hide()
        reject(error)
      }
    })
  }

  /**
   * Shows the widget over everything but the alerts, which stay on top to be read and closed.
   */
  private show() {
    this.classList.add('show')
    if (!this.matches(':popover-open')) this.showPopover()
    window.Arbolado.raiseAlerts()
  }

  /**
   * Hides the widget.
   */
  private hide() {
    this.classList.remove('show')
    if (this.matches(':popover-open')) this.hidePopover()
  }

  /**
   * Renders the Turnstile widget.
   */
  render() {
    window.turnstile.render(this, {
      sitekey: this.sitekey,
      callback: this.callback,
      size: 'normal',
    })
    this.rendered = true
  }

  /**
   * Called by Turnstile when the challenge is solved: emits the token and resets the widget.
   *
   * @param token - The captcha token.
   */
  callback(token: string) {
    window.Arbolado.emitEvent(document, 'arbolado:captcha/callback', { token })
    window.turnstile.reset()
  }
}