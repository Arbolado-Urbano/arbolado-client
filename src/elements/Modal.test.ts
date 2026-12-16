import { beforeEach, describe, expect, it, vi } from 'vitest'

import Modal from './Modal'
import { setupArbolado } from '../test/helpers'

customElements.define('arbolado-modal', Modal)

/**
 * Renders a modal named "test" and a button that opens it.
 *
 * @return The modal and its parts.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', `
    <button js-modal-open="test"><span>Open</span></button>
    <arbolado-modal js-modal="test">
      <dialog class="modal" tabindex="-1" js-dialog>
        <div class="modal-content" js-modal-content>
          <input type="text">
          <button js-modal-close>Close</button>
        </div>
      </dialog>
    </arbolado-modal>
  `)
  const modal = document.querySelector('arbolado-modal') as Modal
  return {
    modal,
    dialog: modal.querySelector('dialog') as HTMLDialogElement,
    content: modal.querySelector('[js-modal-content]') as HTMLElement,
    openBtn: document.querySelector('[js-modal-open]') as HTMLButtonElement,
    closeBtn: modal.querySelector('[js-modal-close]') as HTMLButtonElement,
  }
}

/**
 * Waits for the next navigation back or forth.
 *
 * @return Promise that resolves on the next popstate event.
 */
const popState = () => new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }))

describe('Modal', () => {
  beforeEach(async () => {
    await setupArbolado()
  })

  it('opens from its open buttons, also when clicking their children', () => {
    const { modal, dialog, openBtn } = render()
    openBtn.querySelector('span')!.click()
    expect(modal.open).toBe(true)
    expect(dialog.open).toBe(true)
    expect(dialog.classList).toContain('show')
  })

  it('ignores open buttons of other modals', () => {
    const { modal } = render()
    document.body.insertAdjacentHTML('beforeend', '<button js-modal-open="other"></button>')
    document.querySelector<HTMLButtonElement>('[js-modal-open="other"]')!.click()
    expect(modal.open).toBe(false)
  })

  it('emits open and close events', () => {
    const { modal } = render()
    const opened = vi.fn()
    const closed = vi.fn()
    modal.addEventListener('arbolado:modal/open', opened)
    modal.addEventListener('arbolado:modal/close', closed)
    modal.show()
    modal.show()
    expect(opened).toHaveBeenCalledOnce()
    modal.hide()
    modal.hide()
    expect(closed).toHaveBeenCalledOnce()
  })

  it('closes with its close buttons', () => {
    const { modal, dialog, closeBtn } = render()
    modal.show()
    closeBtn.click()
    expect(modal.open).toBe(false)
    expect(dialog.open).toBe(false)
    expect(dialog.classList).not.toContain('show')
  })

  it('closes when clicking outside the content, but not inside', () => {
    const { modal, dialog, content } = render()
    modal.show()
    content.click()
    expect(modal.open).toBe(true)
    dialog.click()
    expect(modal.open).toBe(false)
  })

  it("doesn't close when a press inside the content is released outside", () => {
    const { modal, dialog, content } = render()
    modal.show()
    content.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    dialog.click()
    expect(modal.open).toBe(true)
  })

  it('closes with Escape, keeping the browser from closing the dialog too', () => {
    const { modal } = render()
    modal.show()
    const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
    document.dispatchEvent(event)
    expect(modal.open).toBe(false)
    expect(event.defaultPrevented).toBe(true)
  })

  it('closes on the browser\'s close requests, with its own transition', () => {
    const { modal, dialog } = render()
    dialog.style.transition = 'opacity .15s linear'
    modal.show()
    const event = new Event('cancel', { cancelable: true })
    dialog.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(modal.open).toBe(false)
    expect(dialog.open).toBe(true)
  })

  it('closes if the browser closes the dialog on its own', () => {
    const { modal, dialog } = render()
    const closed = vi.fn()
    modal.addEventListener('arbolado:modal/close', closed)
    dialog.style.transition = 'opacity .15s linear'
    modal.show()
    dialog.close()
    expect(modal.open).toBe(false)
    expect(dialog.classList).not.toContain('hiding')
    expect(document.body.classList).not.toContain('disable-scroll')
    expect(closed).toHaveBeenCalledOnce()
  })

  it('locks the body scroll while open', () => {
    const { modal } = render()
    modal.show()
    expect(document.body.classList).toContain('disable-scroll')
    modal.hide()
    expect(document.body.classList).not.toContain('disable-scroll')
  })

  it('opens as a modal dialog, with the focus on the dialog itself', () => {
    const { modal, dialog } = render()
    const showModal = vi.spyOn(dialog, 'showModal')
    modal.show()
    expect(showModal).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(dialog)
  })

  it('waits for the hide transition before closing the dialog', () => {
    const { modal, dialog } = render()
    dialog.style.transition = 'opacity .15s linear'
    modal.show()
    modal.hide()
    expect(dialog.open).toBe(true)
    expect(dialog.classList).toContain('hiding')
    // Transitions of the content bubble up, and must be ignored
    dialog.querySelector('input')!.dispatchEvent(new Event('transitionend', { bubbles: true }))
    expect(dialog.open).toBe(true)
    dialog.dispatchEvent(new Event('transitionend'))
    expect(dialog.open).toBe(false)
    expect(dialog.classList).not.toContain('hiding')
  })

  it('stays open if opened again during the hide transition', () => {
    const { modal, dialog } = render()
    dialog.style.transition = 'opacity .15s linear'
    modal.show()
    modal.hide()
    modal.show()
    dialog.dispatchEvent(new Event('transitionend'))
    expect(dialog.open).toBe(true)
    expect(dialog.classList).toContain('show')
    expect(dialog.classList).not.toContain('hiding')
  })

  describe('history', () => {
    it('adds a history entry with the same URL when opened, and closes when going back', async () => {
      const { modal } = render()
      const url = location.href
      const length = history.length
      modal.show()
      expect(history.length).toBe(length + 1)
      expect(history.state?.modal).toBeTruthy()
      expect(location.href).toBe(url)
      history.back()
      await popState()
      expect(modal.open).toBe(false)
    })

    it('removes its history entry when closed some other way', async () => {
      const { modal, closeBtn } = render()
      modal.show()
      const entry = history.state.modal
      const back = vi.spyOn(history, 'back')
      closeBtn.click()
      expect(back).toHaveBeenCalledOnce()
      await popState()
      expect(history.state?.modal).not.toBe(entry)
    })

    it("doesn't go back when its entry was replaced by navigating from it", () => {
      const { modal } = render()
      modal.show()
      window.Arbolado.pushHistory('/especie/citrus-limon')
      const back = vi.spyOn(history, 'back')
      modal.hide()
      expect(back).not.toHaveBeenCalled()
      expect(location.pathname).toBe('/especie/citrus-limon')
    })

    it('stays open when going back closes a modal opened over it', async () => {
      const { modal } = render()
      document.body.insertAdjacentHTML('beforeend', `
        <arbolado-modal js-modal="other">
          <dialog js-dialog><div js-modal-content></div></dialog>
        </arbolado-modal>
      `)
      const other = document.querySelector('[js-modal="other"]') as Modal
      modal.show()
      other.show()
      history.back()
      await popState()
      expect(other.open).toBe(false)
      expect(modal.open).toBe(true)
    })
  })

  it('closes and stops listening to its open buttons when removed', () => {
    const { modal, openBtn } = render()
    modal.show()
    modal.remove()
    expect(modal.open).toBe(false)
    openBtn.click()
    expect(modal.open).toBe(false)
  })

  it('keeps the alerts inside its dialog while open, the only part of the page that is not inert', () => {
    const { modal, dialog } = render()
    window.Arbolado.alert('danger', 'Error', 0)
    const container = document.querySelector('arbolado-alert')!.parentElement!
    expect(container.parentElement).toBe(document.body)
    modal.show()
    expect(container.parentElement).toBe(dialog)
    expect(Modal.topDialog).toBe(dialog)
    modal.hide()
    expect(container.parentElement).toBe(document.body)
    expect(Modal.topDialog).toBeUndefined()
  })

  it('stays open when clicking popovers shown from inside its dialog, like the alerts', () => {
    const { modal } = render()
    modal.show()
    window.Arbolado.alert('danger', 'Error', 0)
    const close = document.querySelector<HTMLButtonElement>('[js-alert-close]')!
    close.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    close.click()
    expect(modal.open).toBe(true)
  })
})
