import { beforeEach, describe, expect, it, vi } from 'vitest'

import Loader from './Loader'
import { setupArbolado } from '../../test/helpers'

customElements.define('arbolado-loader', Loader)

/**
 * Adds a loader to the page.
 *
 * @return The loader element.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-loader aria-hidden="true"></arbolado-loader>')
  return document.querySelector('arbolado-loader') as Loader
}

describe('Loader', () => {
  beforeEach(async () => {
    await setupArbolado()
  })

  it('renders its template only once', () => {
    const loader = render()
    document.body.append(loader)
    expect(loader.querySelectorAll('.loader__spinner')).toHaveLength(1)
    expect(loader.textContent).toContain('Cargando')
  })

  it('shows and hides following the global loading state', () => {
    const loader = render()
    window.Arbolado.setLoading(true)
    expect(loader.classList).toContain('active')
    expect(loader.getAttribute('aria-hidden')).toBe('false')
    window.Arbolado.setLoading(false)
    expect(loader.classList).not.toContain('active')
    expect(loader.getAttribute('aria-hidden')).toBe('true')
  })

  it('announces what the task says, "Cargando" by default', () => {
    vi.useFakeTimers()
    const loader = render()
    const text = loader.querySelector('[role=status]')!
    window.Arbolado.setLoading(true, 'Verificando que seas humano')
    // Set once shown, so the live region announces it
    expect(text.textContent).toBe('')
    vi.runAllTimers()
    expect(text.textContent).toBe('Verificando que seas humano')
    window.Arbolado.setLoading(false)
    window.Arbolado.setLoading(true)
    vi.runAllTimers()
    expect(text.textContent).toBe('Cargando')
    vi.useRealTimers()
  })

  it('shows the progress of an upload while shown', () => {
    const loader = render()
    const progress = loader.querySelector('[role=progressbar]') as HTMLElement
    expect(progress.classList).toContain('d-none')
    // Ignored while hidden
    window.Arbolado.emitEvent(document, 'arbolado:loading/progress', { progress: 0.5 })
    expect(progress.classList).toContain('d-none')

    window.Arbolado.setLoading(true)
    expect(progress.classList).toContain('d-none')
    window.Arbolado.emitEvent(document, 'arbolado:loading/progress', { progress: 0.426 })
    expect(progress.classList).not.toContain('d-none')
    expect(progress.getAttribute('aria-valuenow')).toBe('43')
    expect((progress.firstElementChild as HTMLElement).style.width).toBe('43%')

    // Gone for the next task, which may not report progress
    window.Arbolado.setLoading(false)
    window.Arbolado.setLoading(true)
    expect(progress.classList).toContain('d-none')
  })

  it('stays visible until every overlapping task is done', () => {
    const loader = render()
    window.Arbolado.setLoading(true)
    window.Arbolado.setLoading(true)
    window.Arbolado.setLoading(false)
    expect(loader.classList).toContain('active')
    window.Arbolado.setLoading(false)
    expect(loader.classList).not.toContain('active')
  })

  it('shows as a popover, blocking open modals until it hides', () => {
    const loader = render()
    const showPopover = vi.spyOn(loader, 'showPopover')
    const hidePopover = vi.spyOn(loader, 'hidePopover')
    document.body.insertAdjacentHTML('beforeend', '<dialog open js-open></dialog><dialog js-closed></dialog>')
    const openDialog = document.querySelector('[js-open]') as HTMLDialogElement
    const closedDialog = document.querySelector('[js-closed]') as HTMLDialogElement
    expect(loader.getAttribute('popover')).toBe('manual')
    window.Arbolado.setLoading(true)
    expect(showPopover).toHaveBeenCalledOnce()
    expect(openDialog.inert).toBe(true)
    expect(closedDialog.inert).toBeFalsy()
    window.Arbolado.setLoading(false)
    expect(hidePopover).toHaveBeenCalledOnce()
    expect(openDialog.inert).toBeFalsy()
  })

  it('keeps Escape from closing modals while shown', () => {
    render()
    const onEsc = vi.fn()
    window.Arbolado.callOnEscPush(onEsc)
    window.Arbolado.setLoading(true)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(onEsc).not.toHaveBeenCalled()
    window.Arbolado.setLoading(false)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(onEsc).toHaveBeenCalledOnce()
  })
})
