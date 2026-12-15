// Global setup for the Vitest suite, loaded before every test file.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach } from 'vitest'

import Alert from '../elements/Alert/Alert'
import { DB_NAME } from '../Database'

// happy-dom lacks ElementInternals; form-associated elements only need the call not to throw
HTMLElement.prototype.attachInternals ??= function () { return {} as ElementInternals }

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
