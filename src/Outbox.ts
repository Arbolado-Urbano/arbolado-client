import { Database, STORE_NAMES } from './Database'

/** API path a tree is sent to: `/arboles` for censists, `/aportes` for contributors. */
export type OutboxPath = '/arboles' | '/aportes'

/** A tree waiting to be sent, stored on the device until the API accepts it. */
export type PendingTree = {
  /** Generated when the tree is added: the API ignores a tree sent again with the same one. */
  uuid: string
  /** Where it's sent. */
  path: OutboxPath
  /** Text fields of the request body, as `[name, value]` pairs. */
  fields: [string, string][]
  /** Photos of the request body, as `[name, file]` pairs. */
  files: [string, File][]
  /** Census code it's sent with, for `/arboles`: it opens the session again when it has expired. */
  code?: string
  /** Whether the user chose to remember their data: if not, the session is closed after each run. */
  remember: boolean
  /** When it was added, in milliseconds since the epoch. */
  savedAt: number
  /** What the tree is, to show it to the user, as `[label, value]` pairs. */
  summary: [string, string][]
  /** Why the API refused it, if it did: it isn't sent again until the user retries it. */
  error?: string
}

/** What happened to a tree in a run. */
export type SendResult =
  /** The API has it. */
  | { status: 'sent' }
  /** It couldn't be sent now (no connection, too slow, server error): it's retried later. */
  | { status: 'queued', error?: unknown }
  /** The captcha needs the user, or failed: it's retried later. */
  | { status: 'captcha', failed: boolean }
  /** The API refused it: the HTTP status, or `code` when the census code doesn't exist anymore. */
  | { status: 'refused', reason: number | 'code' }

/** Options of `Outbox.flush`. */
export type FlushOptions = {
  /** Whether to show the loader, with each upload's progress. False by default: runs go unnoticed. */
  loadingIndicator?: boolean
  /** What the loader says while a tree is sent. */
  loadingText?: string
}

/** Milliseconds before each retry of a run that couldn't send everything. The last one repeats. */
const RETRY_DELAYS = [30000, 60000, 120000, 300000, 600000]

/**
 * Trees waiting to be sent. Each tree is stored on the device before it's sent, and sent again until the API takes
 * it: when the page loads, when the connection comes back, when the page is shown again and, after a failure, after
 * a growing wait.
 *
 * Censists' trees need a session in the API, opened by validating the census code with a captcha. It's opened again
 * when it expires, and closed after each run when the user didn't choose to remember their data.
 */
export default class Outbox {
  /** Gets a captcha token, set by the form that has the captchas. Resolves with null if the user has to solve it. */
  captchaToken?: (loadingIndicator: boolean) => Promise<string | null>
  /** Code of the session opened from this page, while it's believed to be open. */
  private sessionCode?: string
  /** Whether this page opened a census session that's believed to be still open. */
  get hasSession() {
    return this.sessionCode !== undefined
  }

  /** Runs, one after the other. */
  private queue: Promise<unknown> = Promise.resolve()
  /** Number of retries in a row, to pick the next wait. */
  private retries = 0
  /** Timer of the next retry. */
  private retryTimer?: ReturnType<typeof setTimeout>
  /** Whether a run is sending trees now. */
  private sendingNow = false

  /** Whether a run is sending trees now (see `arbolado:outbox/sending`). */
  get sending() {
    return this.sendingNow
  }

  /**
   * Binds the handlers.
   */
  constructor() {
    this.handleOnline = this.handleOnline.bind(this)
    this.handleVisibility = this.handleVisibility.bind(this)
  }

  /**
   * Tells how many trees are waiting, and starts sending: now, when the connection comes back and when the page is
   * shown again.
   *
   * @return Promise that resolves when the first run ends.
   */
  start() {
    window.addEventListener('online', this.handleOnline)
    document.addEventListener('visibilitychange', this.handleVisibility)
    // A run only tells the count after sending: offline, or with only refused trees, it wouldn't be told. Queued, so
    // that it's told before the run's
    this.queue = this.queue.then(() => this.notify()).catch((error) => window.Arbolado.logError(error))
    return this.flush()
  }

  /** Sends the pending trees when the connection comes back. */
  private handleOnline() {
    this.flush()
  }

  /** Sends the pending trees when the page is shown again: it may have been in the background for long. */
  private handleVisibility() {
    if (document.visibilityState === 'visible') this.flush()
  }

  /**
   * Lists the trees waiting to be sent, oldest first.
   *
   * @return The trees.
   */
  async list() {
    const trees = await Database.getAll<PendingTree>(STORE_NAMES.outbox)
    return trees.sort((a, b) => a.savedAt - b.savedAt)
  }

  /**
   * Stores a tree to be sent. It isn't sent until the next run (see `flush`).
   *
   * @param tree - The tree.
   * @return Promise that resolves when it's stored.
   */
  async add(tree: PendingTree) {
    await Database.put(STORE_NAMES.outbox, tree, tree.uuid)
    await this.notify()
  }

  /**
   * Forgets a tree without sending it.
   *
   * @param uuid - The tree's UUID.
   * @return Promise that resolves when it's gone.
   */
  async remove(uuid: string) {
    await Database.delete(STORE_NAMES.outbox, uuid)
    await this.notify()
  }

  /**
   * Sends again a tree the API refused, with the next run.
   *
   * @param uuid - The tree's UUID.
   * @return Promise that resolves when the run ends.
   */
  async retry(uuid: string) {
    const tree = await Database.get<PendingTree>(STORE_NAMES.outbox, uuid)
    if (tree) {
      delete tree.error
      await Database.put(STORE_NAMES.outbox, tree, uuid)
    }
    return this.flush({ loadingIndicator: true, loadingText: 'Enviando el árbol' })
  }

  /**
   * Emits `arbolado:outbox/change` with the number of trees waiting.
   *
   * @return Promise that resolves once emitted.
   */
  private async notify() {
    const count = (await Database.getAll<PendingTree>(STORE_NAMES.outbox)).length
    window.Arbolado.emitEvent(document, 'arbolado:outbox/change', { count })
  }

  /**
   * Sends the pending trees, after the run in progress if any. Trees the API refused wait for the user.
   *
   * @param options - Run options.
   * @return What happened to each tree, by UUID.
   */
  flush(options: FlushOptions = {}) {
    const run = this.queue.then(() => this.run(options))
    this.queue = run.catch((error) => window.Arbolado.logError(error))
    return run
  }

  /**
   * Sends the pending trees, telling while it does. When the user didn't start the run, tells them what was sent.
   *
   * @param options - Run options.
   * @return What happened to each tree, by UUID.
   */
  private async run(options: FlushOptions) {
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    const results = new Map<string, SendResult>()
    const trees = (await this.list()).filter((tree) => !tree.error)
    if (!trees.length) return results
    if (!navigator.onLine) {
      // Sent when the connection comes back
      for (const tree of trees) results.set(tree.uuid, { status: 'queued' })
      return results
    }
    this.setSending(true)
    try {
      await this.sendAll(trees, results, options)
    } finally {
      this.setSending(false)
    }
    const sent = [...results.values()].filter(({ status }) => status === 'sent').length
    // Runs the user didn't start go unnoticed until they've sent something: tell them it's done
    if (sent && !options.loadingIndicator) {
      window.Arbolado.alert('success', sent === 1
        ? 'Se envió 1 árbol que estaba pendiente.'
        : `Se enviaron ${sent} árboles que estaban pendientes.`)
    }
    return results
  }

  /**
   * Sends trees, oldest first, stopping at the first one that can't be sent now: the rest would fail too.
   *
   * @param trees - The trees, oldest first.
   * @param results - Where to put what happened to each tree, by UUID.
   * @param options - Run options.
   */
  private async sendAll(trees: PendingTree[], results: Map<string, SendResult>, options: FlushOptions) {
    let closeSession = false
    let stopped = false
    for (const tree of trees) {
      if (stopped || !navigator.onLine) {
        // Sent when the connection comes back
        results.set(tree.uuid, { status: 'queued' })
        continue
      }
      const result = await this.send(tree, options)
      results.set(tree.uuid, result)
      if (result.status === 'sent') {
        await Database.delete(STORE_NAMES.outbox, tree.uuid)
        if (!tree.remember && tree.path === '/arboles') closeSession = true
      } else if (result.status === 'refused') {
        await Database.put(STORE_NAMES.outbox, { ...tree, error: Outbox.refusedText(result.reason, tree.path) }, tree.uuid)
      } else {
        stopped = true
      }
    }
    if (closeSession) await this.closeSession()
    const sent = [...results].filter(([, { status }]) => status === 'sent').map(([uuid]) => uuid)
    if (sent.length) {
      window.Arbolado.emitEvent(document, 'arbolado:outbox/sent', { uuids: sent })
      // Show the new trees on the map
      window.Arbolado.dataSource.syncNewTrees()
    }
    if (stopped) this.scheduleRetry()
    else this.retries = 0
    await this.notify()
  }

  /**
   * Tells whether a run is sending trees now.
   *
   * @param sending - Whether it is.
   */
  private setSending(sending: boolean) {
    this.sendingNow = sending
    window.Arbolado.emitEvent(document, 'arbolado:outbox/sending', { sending })
  }

  /**
   * Runs again after a growing wait. Not while offline: the connection coming back starts a run.
   */
  private scheduleRetry() {
    if (!navigator.onLine) return
    const delay = RETRY_DELAYS[Math.min(this.retries, RETRY_DELAYS.length - 1)]
    this.retries++
    this.retryTimer = setTimeout(() => this.flush(), delay)
  }

  /**
   * Sends a tree, opening the census session first if needed.
   *
   * @param tree - The tree.
   * @param options - Run options.
   * @return What happened to it.
   */
  private async send(tree: PendingTree, options: FlushOptions): Promise<SendResult> {
    try {
      if (tree.path === '/aportes') {
        const token = await this.token(options)
        if (typeof token !== 'string') return token
        return Outbox.result(await this.upload(tree, options, token))
      }
      // Without "remember", each run asks for the captcha again, unless this page has just opened the session
      if (!tree.remember && this.sessionCode !== tree.code) {
        const failure = await this.openSession(tree, options)
        if (failure) return failure
      }
      let response = await this.upload(tree, options)
      if (response.status === 401) {
        // The session expired, or it's another censist's: open it again with the tree's code
        this.sessionCode = undefined
        const failure = await this.openSession(tree, options)
        if (failure) return failure
        response = await this.upload(tree, options)
        // Refused with the session just opened for its code: it would fail the same way on every run
        if (response.status === 401) return { status: 'refused', reason: 401 }
      }
      return Outbox.result(response)
    } catch (error) {
      window.Arbolado.logError(error)
      return { status: 'queued', error }
    }
  }

  /**
   * Gets a captcha token for a request.
   *
   * @param options - Run options: the loader shows while waiting if it's shown for the run.
   * @return The token, or the result for the tree when there's none.
   */
  private async token(options: FlushOptions): Promise<string | SendResult> {
    if (!this.captchaToken) return { status: 'captcha', failed: false }
    try {
      return await this.captchaToken(options.loadingIndicator ?? false) ?? { status: 'captcha', failed: false }
    } catch (error) {
      window.Arbolado.logError(error)
      return { status: 'captcha', failed: true }
    }
  }

  /**
   * Opens the census session with a tree's code.
   *
   * @param tree - The tree.
   * @param options - Run options.
   * @return Nothing if it's open, or the result for the tree otherwise.
   */
  private async openSession(tree: PendingTree, options: FlushOptions): Promise<SendResult | undefined> {
    const token = await this.token(options)
    if (typeof token !== 'string') return token
    const response = await this.validateCode(tree.code ?? '', token, tree.remember, options.loadingIndicator ?? false)
    if (response.ok) return
    if (response.status === 404) return { status: 'refused', reason: 'code' }
    // The code is sent, so a validation error means the captcha failed
    if (response.status === 422) return { status: 'captcha', failed: true }
    return { status: 'queued' }
  }

  /**
   * Validates a census code, opening a session in the API for it.
   *
   * @param code - The census code.
   * @param captcha - A captcha token.
   * @param remember - Whether the user chose to remember their data: if not, the session is short.
   * @param loadingIndicator - Whether to show the loader.
   * @return The API's response: the code's census, 404 if the code doesn't exist, 422 if the captcha failed.
   */
  async validateCode(code: string, captcha: string, remember: boolean, loadingIndicator = true) {
    const body = new FormData()
    body.set('code', code)
    body.set('captcha', captcha)
    body.set('remember', remember ? '1' : '0')
    const response = await window.Arbolado.fetchAPI('/usuarios', { method: 'POST', body, credentials: 'include', loadingIndicator })
    if (response.ok) {
      this.sessionCode = code
      // Errors kept from before can be sent now
      window.Arbolado.errors.send()
    }
    return response
  }

  /**
   * Closes the census session, if any: on a shared device the next person can't send trees with it. Failures are
   * only logged: it expires anyway.
   *
   * @return Promise that resolves when done.
   */
  async closeSession() {
    this.sessionCode = undefined
    try {
      await window.Arbolado.fetchAPI('/sesion', { method: 'DELETE', credentials: 'include', loadingIndicator: false })
    } catch (error) {
      window.Arbolado.logError(error)
    }
  }

  /**
   * Sends a tree's request.
   *
   * @param tree - The tree.
   * @param options - Run options.
   * @param captcha - Captcha token, for requests that need one.
   * @return The API's response.
   */
  private upload(tree: PendingTree, options: FlushOptions, captcha?: string) {
    const body = new FormData()
    for (const [name, value] of tree.fields) body.append(name, value)
    body.set('uuid', tree.uuid)
    if (captcha) body.set('captcha', captcha)
    for (const [name, file] of tree.files) body.append(name, file)
    return window.Arbolado.uploadAPI(tree.path, body, {
      loadingIndicator: options.loadingIndicator ?? false,
      loadingText: options.loadingText,
      withCredentials: tree.path === '/arboles',
    })
  }

  /**
   * Tells what a response means for the tree sent.
   *
   * @param response - The API's response.
   * @return The result.
   */
  private static result(response: Response): SendResult {
    if (response.ok) return { status: 'sent' }
    // Expired again right away, too many requests or a server error: may work later
    if (response.status === 401 || response.status === 408 || response.status === 429 || response.status >= 500) {
      return { status: 'queued' }
    }
    return { status: 'refused', reason: response.status }
  }

  /**
   * Explains why the API refused a tree, to show it with the tree.
   *
   * @param reason - HTTP status of the response, or `code` when the census code doesn't exist anymore.
   * @param path - Where the tree was sent: a 409 means something different for each.
   * @return The explanation.
   */
  static refusedText(reason: number | 'code', path: OutboxPath) {
    switch (reason) {
      case 'code':
        return 'Tu código de censista ya no es válido. Pedile ayuda a quien coordina el censo.'
      case 401:
        return 'El servidor no aceptó tu código de censista. Pedile ayuda a quien coordina el censo.'
      case 404:
        return 'La especie elegida ya no está en el listado.'
      case 409:
        // On /arboles, another censist already sent a tree with the same UUID
        return path === '/aportes'
          ? 'El email pertenece a una fuente censista: cargá el árbol con tu código.'
          : 'Ya hay otro árbol guardado con el mismo identificador. Cancelá este y cargalo de nuevo.'
      case 413:
        return 'Las fotos pesan demasiado.'
      case 422:
        return 'Algunos datos no son válidos.'
      default:
        return `El servidor no aceptó el árbol (error ${reason}).`
    }
  }
}
