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

  it('closes and stops listening to its open buttons when removed', () => {
    const { modal, openBtn } = render()
    modal.show()
    modal.remove()
    expect(modal.open).toBe(false)
    openBtn.click()
    expect(modal.open).toBe(false)
  })
})
