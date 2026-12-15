// Global setup for the Vitest suite, loaded before every test file.
import nodeConsole from 'node:console'

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, vi } from 'vitest'

import Alert from '../elements/Alert/Alert'
import { DB_NAME } from '../Database'

// happy-dom lacks ElementInternals; form-associated elements only need the call not to throw
HTMLElement.prototype.attachInternals ??= function () { return {} as ElementInternals }

// happy-dom parses innerHTML straight into the element, so a custom element in it connects before its own
// children are parsed. Browsers parse into a fragment first: do the same (templates keep their own setter).
const innerHTML = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!
Object.defineProperty(Element.prototype, 'innerHTML', {
  ...innerHTML,
  set(this: Element, html: string) {
    const template = document.createElement('template')
    template.innerHTML = html
    this.replaceChildren(template.content)
  },
})

// Alert is instantiated with `new`, which needs the element to be registered
if (!customElements.get('arbolado-alert')) customElements.define('arbolado-alert', Alert)

beforeEach(() => {
  // happy-dom doesn't load iframes and logs an error for each one (like the tree drawer's Street View).
  // It logs to Node's own console, not to the test's.
  const consoleError = nodeConsole.error
  vi.spyOn(nodeConsole, 'error').mockImplementation((...args: unknown[]) => {
    if (args[0] instanceof Error && args[0].message.includes('Iframe page loading is disabled')) return
    consoleError.call(nodeConsole, ...args)
  })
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
