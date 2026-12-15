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
   * Turnstile site key, from the `data-sitekey` attribute.
   *
   * @return The site key, or an empty string if not set.
   */
  private get sitekey() {
    return this.getAttribute('data-sitekey') || ''
  }

  execute(): Promise<string> {
    this.classList.add("show")
    if (!this.rendered) this.render()
    return new Promise((resolve, reject) => {
      document.addEventListener('arbolado:captcha/callback', (event) => {
        const { token } = event.detail
        this.classList.remove("show")
        resolve(token)
      }, { once: true })
      try {
        window.turnstile.execute(this)
      } catch (error) {
        this.classList.remove("show")
        reject(error)
      }
    })
  }

  render() {
    window.turnstile.render(this, {
      sitekey: this.sitekey,
      callback: this.callback,
      size: 'normal',
    })
    this.rendered = true
  }

  callback(token: string) {
    window.Arbolado.emitEvent(document, 'arbolado:captcha/callback', { token })
    window.turnstile.reset()
  }
}