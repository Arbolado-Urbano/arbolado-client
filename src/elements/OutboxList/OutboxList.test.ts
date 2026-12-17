import { beforeEach, describe, expect, it, vi } from 'vitest'

import OutboxList from './OutboxList'
import { type PendingTree } from '../../Outbox'
import { mockFetch, setupArbolado } from '../../test/helpers'

customElements.define('arbolado-outbox', OutboxList)

/**
 * Builds a tree waiting to be sent.
 *
 * @param overrides - Values that differ from a contributor's tree.
 * @return The tree.
 */
const pendingTree = (overrides: Partial<PendingTree> = {}): PendingTree => ({
  uuid: crypto.randomUUID(),
  path: '/aportes',
  fields: [['email', 'ana@example.com']],
  files: [],
  remember: true,
  savedAt: new Date(2026, 11, 17, 10, 32).getTime(),
  summary: [['Especie', 'Jacarandá (Jacaranda mimosifolia)'], ['Coordenadas', '-34.6, -58.4']],
  ...overrides,
})

/** Lets the list render. */
const settle = () => new Promise(resolve => setTimeout(resolve))

/**
 * Adds the list to the page, with a captcha inside, once rendered.
 *
 * @return The list.
 */
const render = async () => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-outbox><arbolado-captcha js-captcha="outbox"></arbolado-captcha></arbolado-outbox>')
  const list = document.querySelector('arbolado-outbox') as OutboxList
  await list.render()
  return list
}

describe('OutboxList', () => {
  beforeEach(async () => {
    await setupArbolado()
    vi.spyOn(window.Arbolado.dataSource, 'syncNewTrees').mockResolvedValue()
    window.Arbolado.outbox.captchaToken = async () => 'captcha-token'
  })

  it('is hidden while no tree is waiting', async () => {
    const list = await render()
    expect(list.classList.contains('d-none')).toBe(true)
  })

  it('shows the trees waiting, read-only, and keeps its captcha', async () => {
    await window.Arbolado.outbox.add(pendingTree())
    const list = await render()
    expect(list.classList.contains('d-none')).toBe(false)
    expect(list.querySelector('summary')?.textContent).toContain('1 árbol sin enviar')
    const item = list.querySelector('li')!
    expect(item.querySelector('[js-tree-title]')?.textContent).toBe('Cargado el 17 de diciembre a las 10:32')
    expect([...item.querySelectorAll('dt, dd')].map((element) => element.textContent)).toEqual(['Especie', 'Jacarandá (Jacaranda mimosifolia)', 'Coordenadas', '-34.6, -58.4'])
    expect(item.querySelector('input, textarea, select')).toBeNull()
    expect(list.querySelector('details [js-captcha="outbox"]')).not.toBeNull()
  })

  it('follows the outbox', async () => {
    const list = await render()
    await window.Arbolado.outbox.add(pendingTree())
    await window.Arbolado.outbox.add(pendingTree())
    // Renders after reading the device's storage: may take more than a tick
    await vi.waitFor(() => expect(list.querySelector('summary')?.textContent).toContain('2 árboles sin enviar'))
  })

  it('says when they\'re sent, depending on the connection', async () => {
    await window.Arbolado.outbox.add(pendingTree())
    const list = await render()
    const status = list.querySelector('[js-outbox-status]')!
    expect(status.textContent).toContain('Se envían solos')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    window.dispatchEvent(new Event('offline'))
    expect(status.textContent).toContain('No hay conexión')
  })

  it('discards a tree once confirmed', async () => {
    const tree = pendingTree()
    await window.Arbolado.outbox.add(tree)
    const list = await render()
    const discard = list.querySelector<HTMLButtonElement>('[js-tree-discard]')!
    // It says which tree it discards
    expect(discard.getAttribute('aria-describedby')).toBe(`outbox-tree-${tree.uuid}`)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    discard.click()
    await settle()
    expect(await window.Arbolado.outbox.list()).toHaveLength(1)

    confirm.mockReturnValue(true)
    discard.click()
    await vi.waitFor(() => expect(list.classList.contains('d-none')).toBe(true))
    expect(await window.Arbolado.outbox.list()).toEqual([])
  })

  it('shows why the API refused a tree, and sends it again', async () => {
    const tree = pendingTree({ error: 'Algunos datos no son válidos.' })
    await window.Arbolado.outbox.add(tree)
    const list = await render()
    const error = list.querySelector('[js-tree-error]')!
    expect(error.textContent).toBe('No se envió: Algunos datos no son válidos.')
    const retry = list.querySelector<HTMLButtonElement>('[js-tree-retry]')!
    expect(retry.classList.contains('d-none')).toBe(false)
    expect(retry.getAttribute('aria-describedby')).toBe(`outbox-tree-${tree.uuid} ${error.id}`)

    const fetchMock = mockFetch({ '/aportes': () => ({}) })
    const alert = vi.spyOn(window.Arbolado, 'alert')
    retry.click()
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith('success', 'Se envió el árbol.'))
    expect(fetchMock).toHaveBeenCalled()
    expect(await window.Arbolado.outbox.list()).toEqual([])
  })

  it('sends them when asked, telling if it couldn\'t', async () => {
    await window.Arbolado.outbox.add(pendingTree())
    const list = await render()
    mockFetch({ '/aportes': () => new Response('', { status: 503 }) })
    const alert = vi.spyOn(window.Arbolado, 'alert')
    list.querySelector<HTMLButtonElement>('[js-outbox-send]')!.click()
    await vi.waitFor(() => expect(alert).toHaveBeenCalledWith('danger', expect.stringContaining('Se van a volver a intentar solos')))
  })

  it('tells while the trees are being sent, with its buttons unavailable', async () => {
    await window.Arbolado.outbox.add(pendingTree({ error: 'Algunos datos no son válidos.' }))
    const list = await render()
    const status = list.querySelector('[js-outbox-status]')!
    expect(status.getAttribute('role')).toBe('status')
    const sending = vi.spyOn(window.Arbolado.outbox, 'sending', 'get').mockReturnValue(true)
    window.Arbolado.emitEvent(document, 'arbolado:outbox/sending', { sending: true })
    expect(status.textContent).toBe('Enviando los árboles…')
    const buttons = [...list.querySelectorAll<HTMLButtonElement>('[js-outbox-send], [js-tree-retry], [js-tree-discard]')]
    expect(buttons.map((button) => button.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true'])
    const fetchMock = mockFetch({ '/aportes': () => ({}) })
    const confirm = vi.spyOn(window, 'confirm')
    for (const button of buttons) button.click()
    await settle()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()

    sending.mockReturnValue(false)
    window.Arbolado.emitEvent(document, 'arbolado:outbox/sending', { sending: false })
    expect(status.textContent).toContain('Se envían solos')
    expect(buttons.some((button) => button.hasAttribute('aria-disabled'))).toBe(false)
  })
})
