import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import Outbox, { type PendingTree } from './Outbox'
import { mockFetch, setupArbolado } from './test/helpers'

/**
 * Builds a tree waiting to be sent.
 *
 * @param overrides - Values that differ from a contributor's tree.
 * @return The tree.
 */
const pendingTree = (overrides: Partial<PendingTree> = {}): PendingTree => ({
  uuid: crypto.randomUUID(),
  path: '/aportes',
  fields: [['email', 'ana@example.com'], ['coordinates', '-34.6,-58.4']],
  files: [],
  remember: true,
  savedAt: Date.now(),
  summary: [['Especie', 'Jacarandá']],
  ...overrides,
})

/**
 * Builds a censist's tree waiting to be sent.
 *
 * @param overrides - Values that differ.
 * @return The tree.
 */
const censistTree = (overrides: Partial<PendingTree> = {}) => pendingTree({ path: '/arboles', code: 'ABC123', fields: [['code', 'ABC123']], ...overrides })

/**
 * Requests made to a path, in order.
 *
 * @param fetchMock - The mocked fetch.
 * @param path - API path.
 * @return Each request's options.
 */
const requests = (fetchMock: ReturnType<typeof mockFetch>, path: string) => fetchMock.mock.calls
  .filter(([url]) => new URL(url.toString()).pathname === path)
  .map(([, init]) => init!)

/**
 * The paths requested, in order.
 *
 * @param fetchMock - The mocked fetch.
 * @return The paths, with their methods.
 */
const requested = (fetchMock: ReturnType<typeof mockFetch>) => fetchMock.mock.calls
  .map(([url, init]) => `${init?.method ?? 'GET'} ${new URL(url.toString()).pathname}`)

describe('Outbox', () => {
  let outbox: Outbox
  let captcha: ReturnType<typeof vi.fn<(loadingIndicator: boolean) => Promise<string | null>>>

  beforeEach(async () => {
    await setupArbolado()
    outbox = window.Arbolado.outbox
    captcha = vi.fn(async () => 'captcha-token')
    outbox.captchaToken = captcha
    vi.spyOn(window.Arbolado.dataSource, 'syncNewTrees').mockResolvedValue()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps the trees added, oldest first, telling how many there are', async () => {
    const change = vi.fn()
    document.addEventListener('arbolado:outbox/change', change)
    const newer = pendingTree({ savedAt: 2 })
    const older = pendingTree({ savedAt: 1 })
    await outbox.add(newer)
    await outbox.add(older)
    expect((await outbox.list()).map(({ uuid }) => uuid)).toEqual([older.uuid, newer.uuid])
    expect(change.mock.lastCall?.[0].detail).toEqual({ count: 2 })
    await outbox.remove(older.uuid)
    expect(change.mock.lastCall?.[0].detail).toEqual({ count: 1 })
    document.removeEventListener('arbolado:outbox/change', change)
  })

  it('sends a contribution with a captcha and its ID, and forgets it', async () => {
    const tree = pendingTree()
    await outbox.add(tree)
    const fetchMock = mockFetch({ '/aportes': () => ({}) })
    const results = await outbox.flush()
    expect(results.get(tree.uuid)).toEqual({ status: 'sent' })
    const [init] = requests(fetchMock, '/aportes')
    const body = init.body as FormData
    expect(body.get('email')).toBe('ana@example.com')
    expect(body.get('uuid')).toBe(tree.uuid)
    expect(body.get('captcha')).toBe('captcha-token')
    // In the background: no loader
    expect(captcha).toHaveBeenCalledWith(false)
    expect(await outbox.list()).toEqual([])
    expect(window.Arbolado.dataSource.syncNewTrees).toHaveBeenCalled()
  })

  it('waits for the connection to come back, telling how many trees are waiting', async () => {
    const tree = pendingTree()
    await outbox.add(tree)
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const fetchMock = mockFetch({ '/aportes': () => ({}) })
    const change = vi.fn()
    document.addEventListener('arbolado:outbox/change', change)
    await outbox.start()
    document.removeEventListener('arbolado:outbox/change', change)
    expect(change.mock.lastCall?.[0].detail).toEqual({ count: 1 })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await outbox.list()).toHaveLength(1)

    onLine.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    await outbox.flush()
    expect(requests(fetchMock, '/aportes')).toHaveLength(1)
    expect(await outbox.list()).toEqual([])
  })

  it('tells while it sends, and tells the user what was sent when they didn\'t ask', async () => {
    await outbox.add(pendingTree({ savedAt: 1 }))
    await outbox.add(pendingTree({ savedAt: 2 }))
    const events: boolean[] = []
    const listener = ({ detail: { sending } }: CustomEvent<{ sending: boolean }>) => events.push(sending)
    document.addEventListener('arbolado:outbox/sending', listener)
    const alert = vi.spyOn(window.Arbolado, 'alert')
    let sendingDuring = false
    mockFetch({ '/aportes': () => {
      sendingDuring = outbox.sending
      return {}
    } })
    await outbox.flush()
    document.removeEventListener('arbolado:outbox/sending', listener)
    expect(sendingDuring).toBe(true)
    expect(outbox.sending).toBe(false)
    expect(events).toEqual([true, false])
    expect(alert).toHaveBeenCalledWith('success', 'Se enviaron 2 árboles que estaban pendientes.')
  })

  it('doesn\'t tell what was sent when the user asked, nor when nothing was', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const alert = vi.spyOn(window.Arbolado, 'alert')
    await outbox.add(pendingTree())
    mockFetch({ '/aportes': () => { throw new TypeError('Failed to fetch') } })
    await outbox.flush()
    mockFetch({ '/aportes': () => ({}) })
    await outbox.flush({ loadingIndicator: true })
    expect(await outbox.list()).toEqual([])
    expect(alert).not.toHaveBeenCalled()
  })

  it('doesn\'t tell it\'s sending while offline', async () => {
    await outbox.add(pendingTree())
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const listener = vi.fn()
    document.addEventListener('arbolado:outbox/sending', listener)
    await outbox.flush()
    document.removeEventListener('arbolado:outbox/sending', listener)
    expect(listener).not.toHaveBeenCalled()
  })

  it('tries again later when it can\'t be sent, stopping at the first failure', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await outbox.add(pendingTree({ savedAt: 1 }))
    await outbox.add(pendingTree({ savedAt: 2 }))
    let fetchMock = mockFetch({ '/aportes': () => { throw new TypeError('Failed to fetch') } })
    const results = await outbox.flush()
    expect([...results.values()].map(({ status }) => status)).toEqual(['queued', 'queued'])
    expect(requests(fetchMock, '/aportes')).toHaveLength(1)

    fetchMock = mockFetch({ '/aportes': () => ({}) })
    await vi.advanceTimersByTimeAsync(30000)
    await outbox.flush()
    expect(requests(fetchMock, '/aportes')).toHaveLength(2)
    expect(await outbox.list()).toEqual([])
  })

  it('tries again later on server errors', async () => {
    const tree = pendingTree()
    await outbox.add(tree)
    mockFetch({ '/aportes': () => new Response('', { status: 503 }) })
    expect((await outbox.flush()).get(tree.uuid)).toEqual({ status: 'queued' })
    expect(await outbox.list()).toHaveLength(1)
  })

  it('keeps a tree the API refuses with the reason, without sending it again until retried', async () => {
    const refused = pendingTree({ savedAt: 1 })
    const accepted = pendingTree({ savedAt: 2 })
    await outbox.add(refused)
    await outbox.add(accepted)
    let fetchMock = mockFetch({ '/aportes': () => new Response('', { status: 422 }) })
    fetchMock.mockImplementationOnce(async () => new Response('', { status: 422 }))
    fetchMock.mockImplementationOnce(async () => new Response('{}', { status: 200 }))
    const results = await outbox.flush()
    // The next one is still sent: it's this tree's problem, not the connection's
    expect(results.get(refused.uuid)).toEqual({ status: 'refused', reason: 422 })
    expect(results.get(accepted.uuid)).toEqual({ status: 'sent' })
    const [kept] = await outbox.list()
    expect(kept.error).toBe('Algunos datos no son válidos.')

    fetchMock = mockFetch({ '/aportes': () => ({}) })
    await outbox.flush()
    expect(fetchMock).not.toHaveBeenCalled()
    await outbox.retry(refused.uuid)
    expect(requests(fetchMock, '/aportes')).toHaveLength(1)
    expect(await outbox.list()).toEqual([])
  })

  it('explains a conflict by where the tree was sent', () => {
    expect(Outbox.refusedText(409, '/aportes')).toContain('fuente censista')
    expect(Outbox.refusedText(409, '/arboles')).toContain('mismo identificador')
  })

  it('waits for the user when the captcha needs them', async () => {
    const tree = pendingTree()
    await outbox.add(tree)
    captcha.mockResolvedValue(null)
    const fetchMock = mockFetch({ '/aportes': () => ({}) })
    expect((await outbox.flush()).get(tree.uuid)).toEqual({ status: 'captcha', failed: false })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await outbox.list()).toHaveLength(1)
  })

  describe('census session', () => {
    it('sends a remembered censist\'s tree with the session, without a captcha', async () => {
      await outbox.add(censistTree())
      const fetchMock = mockFetch({ '/arboles': () => ({}) })
      await outbox.flush()
      expect(requested(fetchMock)).toEqual(['POST /arboles'])
      expect((requests(fetchMock, '/arboles')[0].body as FormData).has('captcha')).toBe(false)
      expect(captcha).not.toHaveBeenCalled()
    })

    it('opens the session again when it expired, with the tree\'s code and a new captcha', async () => {
      await outbox.add(censistTree())
      let sessions = 0
      const fetchMock = mockFetch({
        '/usuarios': () => { sessions++; return { slug: 'cihe' } },
        '/arboles': () => sessions ? {} : new Response('', { status: 401 }),
      })
      await outbox.flush()
      expect(requested(fetchMock)).toEqual(['POST /arboles', 'POST /usuarios', 'POST /arboles'])
      const [validation] = requests(fetchMock, '/usuarios')
      expect(validation.credentials).toBe('include')
      expect(Object.fromEntries(validation.body as FormData)).toEqual({ code: 'ABC123', captcha: 'captcha-token', remember: '1' })
      expect(await outbox.list()).toEqual([])
    })

    it('keeps the tree with an error when the session just opened for its code is refused too', async () => {
      const tree = censistTree()
      await outbox.add(tree)
      mockFetch({ '/usuarios': () => ({ slug: 'cihe' }), '/arboles': () => new Response('', { status: 401 }) })
      expect((await outbox.flush()).get(tree.uuid)).toEqual({ status: 'refused', reason: 401 })
      expect((await outbox.list())[0].error).toContain('no aceptó tu código de censista')
    })

    it('keeps the tree when its code doesn\'t exist anymore', async () => {
      const tree = censistTree()
      await outbox.add(tree)
      mockFetch({ '/usuarios': () => new Response('', { status: 404 }), '/arboles': () => new Response('', { status: 401 }) })
      expect((await outbox.flush()).get(tree.uuid)).toEqual({ status: 'refused', reason: 'code' })
      expect((await outbox.list())[0].error).toContain('Tu código de censista ya no es válido')
    })

    it('opens a short session for each run when the censist\'s data isn\'t remembered, and closes it', async () => {
      await outbox.add(censistTree({ remember: false, savedAt: 1 }))
      await outbox.add(censistTree({ remember: false, savedAt: 2 }))
      let fetchMock = mockFetch({ '/usuarios': () => ({ slug: 'cihe' }), '/arboles': () => ({}), '/sesion': () => new Response(null, { status: 204 }) })
      await outbox.flush()
      expect(requested(fetchMock)).toEqual(['POST /usuarios', 'POST /arboles', 'POST /arboles', 'DELETE /sesion'])
      expect((requests(fetchMock, '/usuarios')[0].body as FormData).get('remember')).toBe('0')
      expect(requests(fetchMock, '/sesion')[0].credentials).toBe('include')

      // The next run asks for the captcha again
      await outbox.add(censistTree({ remember: false }))
      fetchMock = mockFetch({ '/usuarios': () => ({ slug: 'cihe' }), '/arboles': () => ({}), '/sesion': () => new Response(null, { status: 204 }) })
      await outbox.flush()
      expect(requested(fetchMock)).toEqual(['POST /usuarios', 'POST /arboles', 'DELETE /sesion'])
    })

    it('uses the session the form just opened, instead of asking for the captcha again', async () => {
      mockFetch({ '/usuarios': () => ({ slug: 'cihe' }) })
      await outbox.validateCode('ABC123', 'captcha-token', false)
      await outbox.add(censistTree({ remember: false }))
      const fetchMock = mockFetch({ '/arboles': () => ({}), '/sesion': () => new Response(null, { status: 204 }) })
      await outbox.flush()
      expect(requested(fetchMock)).toEqual(['POST /arboles', 'DELETE /sesion'])
    })

    it('sends censists\' trees with cookies', async () => {
      await outbox.add(censistTree())
      const send = vi.spyOn(window.Arbolado, 'uploadAPI')
      mockFetch({ '/arboles': () => ({}) })
      await outbox.flush()
      expect(send).toHaveBeenCalledWith('/arboles', expect.any(FormData), expect.objectContaining({ withCredentials: true }))
    })
  })
})
