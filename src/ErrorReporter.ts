/** An error waiting to be sent to the API, in the shape `POST /errores` takes plus local bookkeeping. */
export type ErrorReport = {
  /** Local ID, to remove it once sent. */
  id: string
  /** Error message. */
  mensaje: string
  /** Stack trace, if any. */
  stack?: string
  /** Path of the page where it happened. */
  url: string
  /** When it first happened, in ISO 8601. */
  fecha: string
  /** How many times it happened. */
  veces: number
}

/**
 * Logs errors to the console and reports them to the API (`POST /errores`), which only takes them from censists, with
 * their session's cookie. Reports are kept in localStorage until sent: censists often work offline. Failed requests
 * aren't reported: they're expected without a connection, and the API logs its own errors.
 */
export default class ErrorReporter {
  /** localStorage key for the reports waiting to be sent. */
  static readonly STORAGE_KEY = 'errorReports'
  /** Most reports kept: the API takes up to this many per request. */
  static readonly MAX_REPORTS = 20
  /** Milliseconds after which a report is dropped unsent. */
  static readonly MAX_AGE = 7 * 24 * 60 * 60 * 1000
  /** Milliseconds to wait after an error before sending, to send the ones that follow it together. */
  static readonly SEND_DELAY = 2000
  /** Longest message the API takes. */
  static readonly MAX_MESSAGE = 1000
  /** Longest stack trace the API takes. */
  static readonly MAX_STACK = 5000

  /** Tells whether the user may be a censist with a session in the API: otherwise reports aren't kept or sent. */
  private canSend: () => boolean
  /** Timer of the next send, while one is scheduled. */
  private timer?: ReturnType<typeof setTimeout>
  /** Whether a request is being sent. */
  private sending = false

  /**
   * Creates the reporter.
   *
   * @param canSend - Tells whether the user may be a censist with a session in the API.
   */
  constructor(canSend: () => boolean) {
    this.canSend = canSend
  }

  /**
   * Reports uncaught errors from now on, and sends the reports left from before.
   */
  start() {
    window.addEventListener('error', (event) => this.report(event.error ?? event.message, false))
    window.addEventListener('unhandledrejection', (event) => this.report(event.reason, false))
    window.addEventListener('online', () => this.send())
    this.send()
  }

  /**
   * Logs an error to the console and reports it to the API.
   *
   * @param error - The error.
   * @param log - Whether to log it to the console: the browser already does for uncaught ones.
   */
  report(error: unknown, log = true) {
    if (log) console.error(error)
    if (ErrorReporter.isIgnored(error) || !this.canSend()) return
    const { mensaje, stack } = ErrorReporter.describe(error)
    const reports = this.load()
    const existing = reports.find((report) => report.mensaje === mensaje && report.stack === stack)
    if (existing) {
      existing.veces++
    } else {
      const fecha = new Date().toISOString()
      reports.push({ id: crypto.randomUUID(), mensaje, stack, url: window.location.pathname, fecha, veces: 1 })
    }
    // The oldest are dropped first
    this.store(reports.slice(-ErrorReporter.MAX_REPORTS))
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.send(), ErrorReporter.SEND_DELAY)
  }

  /**
   * Sends the reports waiting, if possible. Kept if the request fails, unless the API refuses them as invalid: they'd
   * be refused again.
   *
   * @return Promise that resolves when done. Never rejects.
   */
  async send() {
    if (this.sending || !navigator.onLine || !this.canSend()) return
    const reports = this.load()
    if (!reports.length) return
    this.sending = true
    try {
      const body = JSON.stringify({ errores: reports.map(({ id: _id, ...report }) => report) })
      const headers = new Headers({ 'Content-Type': 'application/json' })
      const response = await window.Arbolado.fetchAPI('/errores', {
        method: 'POST', body, headers, credentials: 'include', loadingIndicator: false,
      })
      if (response.ok || response.status === 422) this.remove(reports)
    } catch (error) {
      // Only to the console: reporting it would try to send it again
      console.error(error)
    } finally {
      this.sending = false
    }
  }

  /**
   * Removes sent reports, keeping the times they happened again while they were being sent.
   *
   * @param sent - The reports sent.
   */
  private remove(sent: ErrorReport[]) {
    const sentTimes = new Map(sent.map((report) => [report.id, report.veces]))
    const reports = this.load().flatMap((report) => {
      const times = sentTimes.get(report.id)
      if (times === undefined) return [report]
      return report.veces > times ? [{ ...report, veces: report.veces - times }] : []
    })
    this.store(reports)
  }

  /**
   * Reads the reports waiting, dropping the ones too old to send.
   *
   * @return The reports.
   */
  private load(): ErrorReport[] {
    try {
      const reports: ErrorReport[] = JSON.parse(localStorage.getItem(ErrorReporter.STORAGE_KEY) ?? '[]')
      const oldest = Date.now() - ErrorReporter.MAX_AGE
      return reports.filter((report) => Date.parse(report.fecha) > oldest)
    } catch {
      return []
    }
  }

  /**
   * Saves the reports waiting.
   *
   * @param reports - The reports.
   */
  private store(reports: ErrorReport[]) {
    try {
      if (reports.length) {
        localStorage.setItem(ErrorReporter.STORAGE_KEY, JSON.stringify(reports))
      } else {
        localStorage.removeItem(ErrorReporter.STORAGE_KEY)
      }
    } catch (error) {
      // Storage full or blocked: there's nowhere to keep it
      console.error(error)
    }
  }

  /**
   * Tells whether an error isn't worth reporting: a failed or timed out request, or a cross-origin script's error,
   * which the browser hides.
   *
   * @param error - The error.
   * @return Whether to ignore it.
   */
  static isIgnored(error: unknown) {
    if (error instanceof DOMException) return error.name === 'TimeoutError' || error.name === 'AbortError'
    // What each browser's fetch throws, and `Arbolado.uploadAPI`
    if (error instanceof TypeError) {
      return /^(Failed to fetch|NetworkError when attempting to fetch resource\.|Load failed|Network request failed)$/
        .test(error.message)
    }
    return error === 'Script error.'
  }

  /**
   * Gets an error's message and stack trace, cut to what the API takes.
   *
   * @param error - The error: usually an Error, but anything can be thrown.
   * @return The message and stack trace.
   */
  static describe(error: unknown): Pick<ErrorReport, 'mensaje' | 'stack'> {
    let mensaje: string
    let stack: string | undefined
    if (error instanceof Error) {
      mensaje = `${error.name}: ${error.message}`
      stack = error.stack?.slice(0, ErrorReporter.MAX_STACK)
    } else if (typeof error === 'string') {
      mensaje = error
    } else {
      try {
        mensaje = JSON.stringify(error) ?? String(error)
      } catch {
        mensaje = String(error)
      }
    }
    return { mensaje: mensaje.slice(0, ErrorReporter.MAX_MESSAGE) || 'Error sin mensaje', stack }
  }
}
