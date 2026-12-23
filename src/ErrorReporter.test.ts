import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ErrorReporter, { type ErrorReport } from './ErrorReporter'
import { mockFetch, setupArbolado } from './test/helpers'

/**
 * The reports waiting in localStorage.
 *
 * @return The reports.
 */
const stored = (): ErrorReport[] => JSON.parse(localStorage.getItem(ErrorReporter.STORAGE_KEY) ?? '[]')

/**
 * The bodies sent to `/errores`, in order.
 *
 * @param fetchMock - The mocked fetch.
 * @return Each request's errors.
 */
const sent = (fetchMock: ReturnType<typeof mockFetch>) => fetchMock.mock.calls
  .filter(([url]) => new URL(url.toString()).pathname === '/errores')
  .map(([, init]) => JSON.parse(init!.body as string).errores as Omit<ErrorReport, 'id'>[])

describe('ErrorReporter', () => {
  let canSend: boolean
  let reporter: ErrorReporter

  beforeEach(async () => {
    localStorage.clear()
    await setupArbolado()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    canSend = true
    reporter = new ErrorReporter(() => canSend)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('logs errors to the console', () => {
    const error = new Error('Boom')
    reporter.report(error)
    expect(console.error).toHaveBeenCalledWith(error)
  })

  it('sends errors after a short delay, together', async () => {
    vi.useFakeTimers()
    const fetchMock = mockFetch({ '/errores': () => new Response(null, { status: 204 }) })
    reporter.report(new Error('Uno'))
    reporter.report('Dos')
    expect(sent(fetchMock)).toEqual([])

    await vi.advanceTimersByTimeAsync(ErrorReporter.SEND_DELAY)

    const [errors] = sent(fetchMock)
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatchObject({ mensaje: 'Error: Uno', url: '/', veces: 1 })
    expect(errors[0].stack).toContain('Uno')
    expect(errors[1]).toMatchObject({ mensaje: 'Dos' })
    expect(errors[0]).not.toHaveProperty('id')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'include' })
    expect(stored()).toEqual([])
  })

  it('counts repeated errors once', () => {
    const error = new Error('Boom')
    reporter.report(error)
    reporter.report(error)
    expect(stored()).toMatchObject([{ mensaje: 'Error: Boom', veces: 2 }])
  })

  it('ignores failed and timed out requests', () => {
    reporter.report(new TypeError('Failed to fetch'))
    reporter.report(new TypeError('Network request failed'))
    reporter.report(new DOMException('The request timed out', 'TimeoutError'))
    reporter.report('Script error.')
    expect(stored()).toEqual([])
    expect(console.error).toHaveBeenCalledTimes(4)
  })

  it('reports other TypeErrors', () => {
    reporter.report(new TypeError('x is undefined'))
    expect(stored()).toMatchObject([{ mensaje: 'TypeError: x is undefined' }])
  })

  it("doesn't keep errors when the user can't send them", () => {
    canSend = false
    reporter.report(new Error('Boom'))
    expect(stored()).toEqual([])
  })

  it('keeps the errors when the request fails', async () => {
    const fetchMock = mockFetch({ '/errores': () => new Response(null, { status: 401 }) })
    reporter.report(new Error('Boom'))
    await reporter.send()
    expect(sent(fetchMock)).toHaveLength(1)
    expect(stored()).toHaveLength(1)

    mockFetch({ '/errores': () => { throw new TypeError('Failed to fetch') } })
    await reporter.send()
    expect(stored()).toHaveLength(1)
  })

  it('drops the errors the API refuses as invalid', async () => {
    mockFetch({ '/errores': () => new Response(null, { status: 422 }) })
    reporter.report(new Error('Boom'))
    await reporter.send()
    expect(stored()).toEqual([])
  })

  it("doesn't send offline", async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const fetchMock = mockFetch({ '/errores': () => new Response(null, { status: 204 }) })
    reporter.report(new Error('Boom'))
    await reporter.send()
    expect(sent(fetchMock)).toEqual([])
    expect(stored()).toHaveLength(1)
  })

  it('keeps the times an error happened again while being sent', async () => {
    let respond!: () => void
    mockFetch({
      '/errores': () => new Promise<Response>((resolve) => {
        respond = () => resolve(new Response(null, { status: 204 }))
      }),
    })
    const error = new Error('Boom')
    reporter.report(error)
    const sending = reporter.send()
    await vi.waitFor(() => expect(respond).toBeDefined())
    reporter.report(error)
    reporter.report(new Error('Otro'))
    respond()
    await sending
    expect(stored()).toMatchObject([{ mensaje: 'Error: Boom', veces: 1 }, { mensaje: 'Error: Otro', veces: 1 }])
  })

  it('keeps only the latest errors', () => {
    for (let i = 0; i <= ErrorReporter.MAX_REPORTS; i++) reporter.report(new Error(`Error ${i}`))
    const reports = stored()
    expect(reports).toHaveLength(ErrorReporter.MAX_REPORTS)
    expect(reports[0].mensaje).toBe('Error: Error 1')
  })

  it('drops errors too old to send', () => {
    const fecha = new Date(Date.now() - ErrorReporter.MAX_AGE - 1000).toISOString()
    localStorage.setItem(ErrorReporter.STORAGE_KEY, JSON.stringify([{ id: 'a', mensaje: 'Viejo', url: '/', fecha, veces: 1 }]))
    reporter.report(new Error('Nuevo'))
    expect(stored()).toMatchObject([{ mensaje: 'Error: Nuevo' }])
  })

  it('cuts messages and stack traces to what the API takes', () => {
    const error = new Error('a'.repeat(2000))
    error.stack = 'b'.repeat(6000)
    const { mensaje, stack } = ErrorReporter.describe(error)
    expect(mensaje).toHaveLength(ErrorReporter.MAX_MESSAGE)
    expect(stack).toHaveLength(ErrorReporter.MAX_STACK)
  })

  it('describes thrown values that are not errors', () => {
    expect(ErrorReporter.describe({ code: 1 }).mensaje).toBe('{"code":1}')
    expect(ErrorReporter.describe(undefined).mensaje).toBe('undefined')
    expect(ErrorReporter.describe('').mensaje).toBe('Error sin mensaje')
  })

  it('reports uncaught errors and rejections once started', () => {
    reporter.start()
    window.dispatchEvent(new ErrorEvent('error', { error: new Error('Uncaught'), message: 'Uncaught' }))
    const rejection = new Event('unhandledrejection') as PromiseRejectionEvent
    Object.defineProperty(rejection, 'reason', { value: new Error('Rejected') })
    window.dispatchEvent(rejection)
    expect(stored()).toMatchObject([{ mensaje: 'Error: Uncaught' }, { mensaje: 'Error: Rejected' }])
    // The browser logs them already
    expect(console.error).not.toHaveBeenCalled()
  })
})

describe('Arbolado.errors', () => {
  beforeEach(async () => {
    localStorage.clear()
    await setupArbolado()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it("reports a remembered censist's errors", () => {
    localStorage.setItem('code', 'ABC123')
    window.Arbolado.logError(new Error('Boom'))
    expect(stored()).toHaveLength(1)
  })

  it("doesn't report other users' errors", () => {
    window.Arbolado.logError(new Error('Boom'))
    expect(stored()).toEqual([])
  })

  it('sends the errors kept once a session is opened', async () => {
    localStorage.setItem(ErrorReporter.STORAGE_KEY, JSON.stringify([
      { id: 'a', mensaje: 'Boom', url: '/', fecha: new Date().toISOString(), veces: 1 },
    ]))
    const fetchMock = mockFetch({
      '/usuarios': () => ({ slug: 'censo' }),
      '/errores': () => new Response(null, { status: 204 }),
    })
    await window.Arbolado.outbox.validateCode('ABC123', 'captcha-token', false)
    await vi.waitFor(() => expect(stored()).toEqual([]))
    expect(sent(fetchMock)).toMatchObject([[{ mensaje: 'Boom' }]])
  })
})
