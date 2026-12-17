/** A `getToken` call waiting for the challenge to finish. */
type PendingRequest = {
  /** Resolves the call with a token, or with null when the user has to solve the challenge. */
  resolve: (token: string | null) => void
  /** Rejects the call when the challenge fails. */
  reject: (error: Error) => void
  /** Timer that gives up waiting. */
  timeout: ReturnType<typeof setTimeout>
}

/**
 * Cloudflare Turnstile captcha, put in the form it protects. Once started, it runs in the background so that a token
 * is usually ready by the time the form is sent. It stays invisible unless Turnstile needs the user to interact with
 * it: then the widget shows where the element is.
 */
export default class Captcha extends HTMLElement {
  /** Longest wait for a token, in milliseconds, before giving up. */
  static readonly timeout = 30000
  /** Loader text while waiting for a token. */
  static readonly loadingText = 'Verificando que seas humano'
  /** Text announced when the challenge needs the user. */
  static readonly interactiveText = 'Confirmá que sos humano para continuar.'

  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false
  /** Whether the Turnstile widget has been rendered, or is about to once the script loads. */
  private started = false
  /** Container where Turnstile renders the widget. */
  private widget!: HTMLElement
  /** Live region telling the user to solve the challenge. */
  private status!: HTMLElement
  /** Token ready to be used, if any. */
  private token: string | null = null
  /** Whether the challenge is waiting for the user. */
  private interactive = false
  /** Request waiting for a token, if any. */
  private pending: PendingRequest | null = null

  /**
   * Binds the Turnstile callbacks.
   */
  constructor() {
    super()
    this.handleToken = this.handleToken.bind(this)
    this.handleError = this.handleError.bind(this)
    this.handleExpired = this.handleExpired.bind(this)
    this.handleBeforeInteractive = this.handleBeforeInteractive.bind(this)
    this.handleAfterInteractive = this.handleAfterInteractive.bind(this)
  }

  /**
   * Adds the widget's container and the status message the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.widget = document.createElement('div')
    this.status = document.createElement('p')
    this.status.className = 'form-text captcha__status'
    this.status.setAttribute('role', 'status')
    this.append(this.widget, this.status)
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
   * Starts running the challenge in the background, once the Turnstile script loads. Does nothing if already started.
   */
  start() {
    if (this.started) return
    this.started = true
    if (window.turnstile) {
      this.render()
    } else {
      document.addEventListener('arbolado:captcha/loaded', () => this.render(), { once: true })
    }
  }

  /**
   * Renders the Turnstile widget, which runs the challenge right away and again whenever it's reset.
   */
  private render() {
    window.turnstile.render(this.widget, {
      sitekey: this.sitekey,
      appearance: 'interaction-only',
      language: 'es',
      callback: this.handleToken,
      'error-callback': this.handleError,
      'expired-callback': this.handleExpired,
      'before-interactive-callback': this.handleBeforeInteractive,
      'after-interactive-callback': this.handleAfterInteractive,
    })
  }

  /**
   * Gets a token to send with the form. If the challenge is still running, shows the loader until it finishes. If it
   * needs the user, points them to it instead: they send the form again once solved.
   *
   * @param loadingIndicator - Whether to show the loader while waiting. True by default.
   * @return Promise that resolves with the token, or with null if the user has to solve the challenge first. Rejects
   * if the challenge fails or takes too long.
   */
  async getToken(loadingIndicator = true): Promise<string | null> {
    this.start()
    if (this.token) return this.takeToken()
    if (this.interactive) {
      this.promptUser()
      return null
    }
    // Only one call waits at a time: the loader blocks the form while it does
    this.settle(null)
    if (loadingIndicator) window.Arbolado.setLoading(true, Captcha.loadingText)
    try {
      return await new Promise<string | null>((resolve, reject) => {
        const timeout = setTimeout(() => this.settle(new Error('Turnstile timed out')), Captcha.timeout)
        this.pending = { resolve, reject, timeout }
      })
    } finally {
      if (loadingIndicator) window.Arbolado.setLoading(false)
    }
  }

  /**
   * Ends the waiting request, if any.
   *
   * @param result - Token or null to resolve it with, or error to reject it with.
   */
  private settle(result: string | null | Error) {
    const pending = this.pending
    if (!pending) return
    this.pending = null
    clearTimeout(pending.timeout)
    if (result instanceof Error) pending.reject(result)
    else pending.resolve(result)
  }

  /**
   * Hands out the ready token, which can only be used once, and runs the challenge again for the next one.
   *
   * @return The token.
   */
  private takeToken() {
    const token = this.token!
    this.token = null
    window.turnstile.reset(this.widget)
    return token
  }

  /**
   * Tells the user to solve the challenge, bringing it into view.
   */
  private promptUser() {
    // Set again so the live region announces it
    this.status.textContent = ''
    this.status.textContent = Captcha.interactiveText
    this.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }

  /**
   * Called by Turnstile when the challenge is solved: gives the token to the waiting request, or keeps it for later.
   *
   * @param token - The captcha token.
   */
  private handleToken(token: string) {
    this.token = token
    if (this.pending) this.settle(this.takeToken())
  }

  /**
   * Called by Turnstile when the challenge fails: fails the waiting request. Turnstile retries on its own.
   *
   * @param code - Turnstile's error code.
   */
  private handleError(code: string) {
    this.token = null
    this.settle(new Error(`Turnstile error ${code}`))
  }

  /**
   * Called by Turnstile when the token expires, before refreshing it on its own.
   */
  private handleExpired() {
    this.token = null
  }

  /**
   * Called by Turnstile when the challenge needs the user, as it shows the widget: lets them use the form again to
   * solve it.
   */
  private handleBeforeInteractive() {
    this.interactive = true
    this.classList.add('captcha--interactive')
    if (this.pending) {
      this.settle(null)
      this.promptUser()
    }
  }

  /**
   * Called by Turnstile once the user has interacted with the challenge.
   */
  private handleAfterInteractive() {
    this.interactive = false
    this.classList.remove('captcha--interactive')
    this.status.textContent = ''
  }
}
