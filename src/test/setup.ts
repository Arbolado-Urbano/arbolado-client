// Global setup for the Vitest suite, loaded before every test file.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach } from 'vitest'

import Alert from '../elements/Alert/Alert'
import { DB_NAME } from '../Database'

// jsdom has HTMLDialogElement and its `open` property, but not its methods
if (!HTMLDialogElement.prototype.show) {
  HTMLDialogElement.prototype.show = function () { this.open = true }
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function (returnValue?: string) {
    if (!this.open) return
    if (returnValue !== undefined) this.returnValue = returnValue
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
}

// Nor the Popover API
if (!HTMLElement.prototype.showPopover) {
  HTMLElement.prototype.showPopover = function () {}
  HTMLElement.prototype.hidePopover = function () {}
}

// Alert is instantiated with `new`, which needs the element to be registered
if (!customElements.get('arbolado-alert')) customElements.define('arbolado-alert', Alert)

beforeEach(() => {
  // Arbolado's constructor expects the overlay element to exist
  document.body.innerHTML = '<div js-overlay></div>'
})

afterEach(async () => {
  // Deleting the DB fires "versionchange", which closes and drops Database's cached connection
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME)
    request.addEventListener('success', () => resolve())
    request.addEventListener('error', () => reject(request.error))
  })
})
