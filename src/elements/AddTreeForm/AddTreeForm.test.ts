import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import AddTreeForm from './AddTreeForm'
import Modal from '../Modal'
import SpeciesSelect from '../SpeciesSelect/SpeciesSelect'
import TabGroup from '../TabGroup'
import { Database, STORE_KEYS, STORE_NAMES } from '../../Database'
import { jsonResponse, mockFetch, setupArbolado, SPECIES } from '../../test/helpers'

/** Stand-in for the map location input, which needs WebGL. */
class FakeGeoInput extends HTMLElement {
  /** Selected coordinates, as "lat,lng". */
  value: string | null = null
  /** Centers the map. */
  setCenter = vi.fn()
  /** Clears the selected coordinates. */
  clear = vi.fn(() => { this.value = null })
  /** Selects coordinates, or clears them. */
  setValue = vi.fn((latLng?: { lat: number, lng: number }) => { this.value = latLng ? `${latLng.lat},${latLng.lng}` : null })
}

customElements.define('arbolado-modal', Modal)
customElements.define('arbolado-geo-input', FakeGeoInput)
customElements.define('arbolado-tab-group', TabGroup)
customElements.define('arbolado-species-select', SpeciesSelect)
customElements.define('arbolado-add-tree-form', AddTreeForm)

/** Buenos Aires, where the map starts for contributors. */
const DEFAULT_CENTER = [-34.618, -58.44]

// Shaped like a PlantNet identification, extra fields trimmed
const IDENTIFICATION = {
  bestMatch: 'Jacaranda mimosifolia D.Don',
  results: [{
    score: 0.9,
    species: {
      scientificNameWithoutAuthor: 'Jacaranda mimosifolia',
      scientificNameAuthorship: 'D.Don',
      scientificName: 'Jacaranda mimosifolia D.Don',
      commonNames: ['Jacarandá', 'Tarco'],
    },
  }],
}

/** Elements of a rendered form, and the fakes it talks to. */
type Rendered = {
  /** The form. */
  form: AddTreeForm
  /** The fake location input. */
  geoInput: FakeGeoInput
  /** The fake captchas' `getToken`. */
  captcha: ReturnType<typeof vi.fn<() => Promise<string | null>>>
  /** The fake captchas' `start`, by the request they protect. */
  captchaStarts: Record<string, ReturnType<typeof vi.fn>>
}

/** Form rendered by the current test, to wait for its pending draft saves before the next one. */
let lastForm: AddTreeForm | undefined

/**
 * Waits until the form's draft saves and deletions are done, so none lands in the next test's database.
 *
 * @param form - The form.
 */
const draftSaved = async (form: AddTreeForm) => {
  await settle()
  await (form as unknown as { draftQueue: Promise<unknown> }).draftQueue
}

/**
 * Adds the form to the page, fakes its captcha and opens its modal.
 *
 * @param options - `draft`: expect the notice offering a saved draft, instead of a step.
 * @return The form and its fakes.
 */
const render = async ({ draft = false } = {}): Promise<Rendered> => {
  document.body.insertAdjacentHTML('beforeend', '<arbolado-add-tree-form></arbolado-add-tree-form>')
  const form = document.querySelector('arbolado-add-tree-form') as AddTreeForm
  // The captcha element isn't defined here: fake the methods the form uses
  const captcha = vi.fn(async (): Promise<string | null> => 'captcha-token')
  const captchaStarts: Record<string, ReturnType<typeof vi.fn>> = {}
  for (const element of form.querySelectorAll('[js-captcha]')) {
    const name = element.getAttribute('js-captcha')!
    captchaStarts[name] = vi.fn()
    Object.assign(element, { getToken: captcha, start: captchaStarts[name] })
  }
  lastForm = form
  // Opening looks for a saved draft first: wait until it shows a step, or the notice
  const shown = draft
    ? vi.waitFor(() => expect(form.querySelector('[js-draft-notice]')!.classList).not.toContain('d-none'))
    : new Promise(resolve => form.addEventListener('arbolado:form/step', resolve, { once: true }))
  form.querySelector<Modal>('[js-modal]')!.show()
  await shown
  await settle()
  return { form, geoInput: form.querySelector('arbolado-geo-input') as FakeGeoInput, captcha, captchaStarts }
}

/**
 * Lets pending promises (captcha, fetch, JSON parsing) resolve.
 *
 * @return Promise that resolves on the next macrotask.
 */
const settle = () => new Promise(resolve => setTimeout(resolve))

/**
 * Finds an element in the form.
 *
 * @param form - The form.
 * @param selector - CSS selector.
 * @return The element.
 */
const $ = <T extends HTMLElement = HTMLInputElement>(form: AddTreeForm, selector: string) => form.querySelector(selector) as T

/**
 * Label of the step being shown.
 *
 * @param form - The form.
 * @return The step's `js-step` value.
 */
const currentStep = (form: AddTreeForm) => form.querySelector('[js-step]:not(.d-none)')?.getAttribute('js-step')

/**
 * Sets a text input's value.
 *
 * @param form - The form.
 * @param name - The input's `name`.
 * @param value - The value.
 */
const type = (form: AddTreeForm, name: string, value: string) => {
  $(form, `[name="${name}"]`).value = value
}

/**
 * Checks a radio button.
 *
 * @param form - The form.
 * @param name - The radio group's `name`.
 * @param value - The value to check.
 */
const check = (form: AddTreeForm, name: string, value: string) => {
  $(form, `[name="${name}"][value="${value}"]`).checked = true
}

/**
 * Clicks a button and waits for what it triggers.
 *
 * @param form - The form.
 * @param selector - The button's selector.
 */
const click = async (form: AddTreeForm, selector: string) => {
  $<HTMLButtonElement>(form, selector).click()
  await settle()
}

/**
 * Clicks "send" and waits until the tree is sent, or kept to be sent later.
 *
 * @param form - The form.
 */
const send = async (form: AddTreeForm) => {
  await click(form, '[js-submit-btn]')
  await (form as unknown as { submission?: Promise<void> }).submission
  await settle()
}

/**
 * Clicks "next" and waits for the step change.
 *
 * @param form - The form.
 */
const next = (form: AddTreeForm) => click(form, '[js-next-btn]')

/**
 * Whether an element is hidden.
 *
 * @param form - The form.
 * @param selector - The element's selector.
 * @return Whether it has `d-none`.
 */
const hidden = (form: AddTreeForm, selector: string) => $(form, selector).classList.contains('d-none')

/**
 * Selects files on a file input.
 *
 * @param input - The input.
 * @param count - How many files to select.
 */
const selectFiles = (input: HTMLInputElement, count = 1) => {
  const files = Array.from({ length: count }, (_, index) => new File(['image'], `photo-${index}.jpg`, { type: 'image/jpeg' }))
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  input.dispatchEvent(new Event('change'))
}

/**
 * Completes the ID step as a contributor with an email.
 *
 * @param form - The form.
 */
const fillContributor = async (form: AddTreeForm) => {
  type(form, 'email', 'ana@example.com')
  type(form, 'name', 'Ana')
  type(form, 'website', 'https://ana.test')
  await next(form)
}

/**
 * Completes the ID step as a censist with a code.
 *
 * @param form - The form.
 * @param slug - Slug of the censist's census.
 */
const fillCensist = async (form: AddTreeForm, slug = 'municip-colon') => {
  mockFetch({ '/especies': () => SPECIES, '/usuarios': () => ({ slug }) })
  await click(form, '[js-tab-btn="code"]')
  type(form, 'code', 'ABC123')
  await next(form)
}

/**
 * Picks a location and moves to the next step.
 *
 * @param rendered - The rendered form.
 */
const fillLocation = async ({ form, geoInput }: Rendered) => {
  geoInput.value = '-34.6,-58.4'
  await next(form)
}

/**
 * Picks a species from the list and moves to the next step.
 *
 * @param form - The form.
 * @param index - Index of the species in `SPECIES`.
 */
const fillSpecies = async (form: AddTreeForm, index = 0) => {
  $<SpeciesSelect>(form, 'arbolado-species-select').setValue(SPECIES[index])
  await next(form)
}

/**
 * Body of the last POST to the given path.
 *
 * @param fetchMock - The mocked fetch.
 * @param path - Request path.
 * @return The request's form data.
 */
const postedBody = (fetchMock: ReturnType<typeof mockFetch>, path: string) => {
  const call = [...fetchMock.mock.calls].reverse().find(([url]) => new URL(url.toString()).pathname === path)
  expect(call, `POST ${path}`).toBeDefined()
  return call![1]!.body as FormData
}

describe('AddTreeForm', () => {
  afterEach(async () => {
    if (!lastForm) return
    // Removing it closes its modal, which saves the draft: do it now, rather than in the next test's database
    lastForm.remove()
    await draftSaved(lastForm)
    lastForm = undefined
  })

  beforeEach(async () => {
    localStorage.clear()
    await setupArbolado()
    vi.spyOn(window.Arbolado.dataSource, 'syncNewTrees').mockResolvedValue()
  })

  describe('modal', () => {
    it('keeps the step when reopened', async () => {
      const { form } = await render()
      await fillContributor(form)
      const modal = $<Modal>(form, '[js-modal]')
      modal.hide()
      modal.show()
      await settle()
      expect(currentStep(form)).toBe('location')
    })

    it('closes with the cancel button', async () => {
      const { form } = await render()
      $<HTMLButtonElement>(form, '[js-cancel-btn]').click()
      expect($<Modal>(form, '[js-modal]').open).toBe(false)
    })
  })

  describe('ID step', () => {
    it('starts on the ID step with no saved data', async () => {
      const { form } = await render()
      expect(currentStep(form)).toBe('id')
      expect(hidden(form, '[js-prev-btn]')).toBe(true)
      expect($(form, '[js-progress]').getAttribute('aria-valuenow')).toBe('0')
    })

    it('requires an email and a name', async () => {
      const { form } = await render()
      await next(form)
      expect(currentStep(form)).toBe('id')
      expect($(form, '[js-step="id"]').classList).toContain('was-validated')
    })

    it('marks the invalid fields, links their errors and focuses the first one', async () => {
      const { form } = await render()
      await next(form)
      const email = $(form, '[name="email"]')
      const name = $(form, '[name="name"]')
      expect(document.activeElement).toBe(email)
      expect(email.getAttribute('aria-invalid')).toBe('true')
      const error = form.querySelector(`#${email.getAttribute('aria-describedby')}`)!
      expect(error.textContent).toContain('Por favor ingresá tu email.')
      expect(name.getAttribute('aria-invalid')).toBe('true')
      // The help text stays in the description
      expect(name.getAttribute('aria-describedby')).toMatch(/^form-name-help add-tree-error-\d+$/)
      expect($(form, '[name="website"]').hasAttribute('aria-invalid')).toBe(false)

      type(form, 'email', 'ana@example.com')
      email.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      expect(email.hasAttribute('aria-invalid')).toBe(false)
      expect(email.hasAttribute('aria-describedby')).toBe(false)
      expect(name.getAttribute('aria-invalid')).toBe('true')
    })

    it('moves on to the location, centered on Buenos Aires', async () => {
      const { form, geoInput } = await render()
      await fillContributor(form)
      expect(currentStep(form)).toBe('location')
      expect(hidden(form, '[js-prev-btn]')).toBe(false)
      expect($(form, '[js-progress]').getAttribute('aria-valuenow')).toBe('20')
      expect(geoInput.setCenter).toHaveBeenLastCalledWith(...DEFAULT_CENTER)
    })

    it('validates a census code with the API', async () => {
      const { form, captcha } = await render()
      const fetchMock = mockFetch({ '/especies': () => SPECIES, '/usuarios': () => ({ slug: 'cihe' }) })
      await click(form, '[js-tab-btn="code"]')
      type(form, 'code', 'ABC123')
      await next(form)
      expect(captcha).toHaveBeenCalled()
      const body = postedBody(fetchMock, '/usuarios')
      expect(body.get('code')).toBe('ABC123')
      expect(body.get('captcha')).toBe('captcha-token')
      expect(currentStep(form)).toBe('location')
    })

    it.each([
      [404, 'No encontramos ese código', true],
      [422, 'No se pudo verificar que no seas un robot', false],
      [500, 'No se pudo validar tu código por un error del servidor', false],
    ])('stays on the ID step when the API answers %i', async (status, message, invalid) => {
      const { form } = await render()
      mockFetch({ '/especies': () => SPECIES, '/usuarios': () => new Response('', { status }) })
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await click(form, '[js-tab-btn="code"]')
      type(form, 'code', 'WRONG')
      await next(form)
      expect(alert).toHaveBeenCalledWith('danger', expect.stringContaining(message))
      expect($(form, '[js-input=code]').classList.contains('is-invalid')).toBe(invalid)
      expect(currentStep(form)).toBe('id')
    })

    it('stays on the ID step when the request fails', async () => {
      const { form } = await render()
      mockFetch({ '/usuarios': () => { throw new TypeError('Failed to fetch') } })
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await click(form, '[js-tab-btn="code"]')
      type(form, 'code', 'ABC123')
      await next(form)
      expect(alert).toHaveBeenCalledWith('danger', expect.stringContaining('No se pudo conectar con el servidor'))
      expect(currentStep(form)).toBe('id')
    })

    it('stays on the ID step while the user has to solve the captcha', async () => {
      const { form, captcha } = await render()
      captcha.mockResolvedValue(null)
      const fetchMock = mockFetch({})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await click(form, '[js-tab-btn="code"]')
      type(form, 'code', 'ABC123')
      await next(form)
      expect(alert).not.toHaveBeenCalled()
      expect(fetchMock).not.toHaveBeenCalled()
      expect(currentStep(form)).toBe('id')
    })

    it('starts the code captcha only when the code tab is shown', async () => {
      const { form, captchaStarts } = await render()
      expect(captchaStarts.code).not.toHaveBeenCalled()
      await click(form, '[js-tab-btn="code"]')
      expect(captchaStarts.code).toHaveBeenCalled()
    })

    it('stays on the ID step when the captcha fails', async () => {
      const { form, captcha } = await render()
      captcha.mockRejectedValue(new Error('Turnstile failed'))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const fetchMock = mockFetch({})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await click(form, '[js-tab-btn="code"]')
      type(form, 'code', 'ABC123')
      await next(form)
      expect(alert).toHaveBeenCalledWith('danger', expect.stringContaining('No se pudo verificar que no seas un robot'))
      expect(fetchMock).not.toHaveBeenCalled()
      expect(currentStep(form)).toBe('id')
    })
  })

  describe('remembered data', () => {
    it('skips the ID step for a remembered contributor', async () => {
      const first = await render()
      await fillContributor(first.form)
      expect(localStorage.getItem('email')).toBe('ana@example.com')
      first.form.remove()

      const { form } = await render()
      expect(currentStep(form)).toBe('location')
      expect($(form, '[js-input=email]').value).toBe('ana@example.com')
      expect($(form, '[js-input=name]').value).toBe('Ana')
      expect($(form, '[js-input=website]').value).toBe('https://ana.test')
    })

    it('skips the ID step for a remembered censist without validating the code again', async () => {
      const first = await render()
      await fillCensist(first.form, 'cihe')
      expect(localStorage.getItem('code')).toBe('ABC123')
      expect(localStorage.getItem('census')).toBe('cihe')
      first.form.remove()

      const fetchMock = mockFetch({})
      const { form } = await render()
      expect(fetchMock).not.toHaveBeenCalled()
      expect(currentStep(form)).toBe('location')
      expect($<TabGroup>(form, '[js-tabgroup=personal-data]').currentTab()).toBe('code')
      expect($(form, '[js-input=code]').value).toBe('ABC123')
    })

    it('forgets the data when "remember" is unchecked', async () => {
      localStorage.setItem('census', 'cihe')
      localStorage.setItem('latlng', '-31,-64')
      const { form } = await render()
      $(form, '[js-input=remember]').checked = false
      await fillContributor(form)
      expect(currentStep(form)).toBe('location')
      for (const key of ['census', 'latlng', 'code', 'email', 'name', 'website']) {
        expect(localStorage.getItem(key), key).toBeNull()
      }
    })
  })

  describe('location step', () => {
    it('requires a location', async () => {
      const rendered = await render()
      const { form, geoInput } = rendered
      await fillContributor(form)
      await next(form)
      expect(currentStep(form)).toBe('location')
      expect(geoInput.classList).toContain('is-invalid')
      await fillLocation(rendered)
      expect(geoInput.classList).not.toContain('is-invalid')
    })

    it('skips the images step for contributors, in both directions', async () => {
      const rendered = await render()
      await fillContributor(rendered.form)
      await fillLocation(rendered)
      expect(currentStep(rendered.form)).toBe('species')
      await click(rendered.form, '[js-prev-btn]')
      expect(currentStep(rendered.form)).toBe('location')
    })

    it('shows the images step to censists', async () => {
      const rendered = await render()
      await fillCensist(rendered.form, 'cihe')
      await fillLocation(rendered)
      expect(currentStep(rendered.form)).toBe('images')
    })

    it.each([
      ['municip-colon', ['block', 'street']],
      ['25demayo', ['street', 'street-number']],
      ['cihe', []],
    ])('asks the %s census for its extra location fields', async (slug, fields) => {
      const { form } = await render()
      await fillCensist(form, slug)
      for (const name of ['block', 'street', 'street-number']) {
        const shown = fields.includes(name)
        expect(hidden(form, `[js-input-wrapper="${name}"]`), name).toBe(!shown)
        expect($(form, `[js-input="${name}"]`).required, name).toBe(shown)
      }
    })

    it('does not ask contributors for extra location fields', async () => {
      const { form } = await render()
      await fillContributor(form)
      for (const name of ['block', 'street', 'street-number']) {
        expect(hidden(form, `[js-input-wrapper="${name}"]`), name).toBe(true)
      }
    })
  })

  describe('species step', () => {
    it('requires a species', async () => {
      const rendered = await render()
      await fillContributor(rendered.form)
      await fillLocation(rendered)
      await next(rendered.form)
      expect(currentStep(rendered.form)).toBe('species')
      expect($(rendered.form, 'arbolado-species-select').classList).toContain('is-invalid')
      const button = $<HTMLButtonElement>(rendered.form, '[js-species-select-btn]')
      expect(document.activeElement).toBe(button)
      expect(button.getAttribute('aria-invalid')).toBe('true')
    })

    it('asks for the name when the species is not in the list', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      $<SpeciesSelect>(form, 'arbolado-species-select').setValue(undefined)
      expect(hidden(form, '[js-species-manual]')).toBe(false)
      expect($(form, '[js-input=species-manual]').required).toBe(true)
      await next(form)
      expect(currentStep(form)).toBe('species')
      type(form, 'species-manual', 'Arbolus nuevus')
      await next(form)
      expect(currentStep(form)).toBe('data')
    })

    describe('automatic identification', () => {
      /**
       * Opens the species step's automatic identification tab.
       *
       * @return The rendered form.
       */
      const openAuto = async () => {
        const rendered = await render()
        await fillContributor(rendered.form)
        await fillLocation(rendered)
        await click(rendered.form, '[js-tab-btn="auto"]')
        return rendered
      }

      it('needs at least one photo', async () => {
        const { form } = await openAuto()
        const fetchMock = mockFetch({})
        await click(form, '[js-identify-btn]')
        const imagesInput = $(form, '[js-input="species-images[]"]')
        expect(imagesInput.classList).toContain('is-invalid')
        expect(fetchMock).not.toHaveBeenCalled()
        // The error is shown, and the focus goes to the photos input, which it describes
        expect($(form, '[js-auto-species-input]').classList).toContain('is-invalid')
        expect(document.activeElement).toBe(imagesInput)
        expect(imagesInput.getAttribute('aria-invalid')).toBe('true')

        // With photos, the error moves to the "identify" button
        selectFiles(imagesInput)
        await settle()
        expect(imagesInput.hasAttribute('aria-invalid')).toBe(false)
        expect($(form, '[js-identify-btn]').getAttribute('aria-invalid')).toBe('true')
      })

      it('identifies the species from the photos', async () => {
        const { form } = await openAuto()
        const fetchMock = mockFetch({ '/identificar': () => IDENTIFICATION })
        selectFiles($(form, '[js-input="species-images[]"]'), 2)
        expect(form.querySelectorAll('[js-species-images] [js-species-image]')).toHaveLength(2)
        await click(form, '[js-identify-btn]')

        const body = postedBody(fetchMock, '/identificar')
        expect(body.getAll('images[]')).toHaveLength(2)
        expect(body.getAll('types[]')).toEqual(['auto', 'auto'])
        expect(body.get('captcha')).toBe('captcha-token')
        expect($(form, '[js-auto-species-input]').value).toBe('Jacaranda mimosifolia D.Don (Jacarandá, Tarco)')
        await next(form)
        expect(currentStep(form)).toBe('data')
      })

      it('requires an identified species', async () => {
        const { form } = await openAuto()
        await next(form)
        expect(currentStep(form)).toBe('species')
        expect($(form, '[js-auto-species-input]').classList).toContain('is-invalid')
      })

      it.each([
        ['the request fails', () => new Response('', { status: 500 })],
        ['no species matches', () => jsonResponse({ statusCode: 404, error: 'Not Found', message: 'Species not found' }, { status: 404 })],
      ])('shows an error when %s', async (_, handler) => {
        const { form } = await openAuto()
        mockFetch({ '/identificar': handler })
        vi.spyOn(console, 'error').mockImplementation(() => {})
        selectFiles($(form, '[js-input="species-images[]"]'))
        await click(form, '[js-identify-btn]')
        expect($(form, '[js-auto-species-error]').classList).toContain('d-block')
        expect($(form, '[js-auto-species-input]').value).toBe('')
      })

      it('tells to check the connection, not to try other photos, when the connection fails', async () => {
        const { form } = await openAuto()
        mockFetch({ '/identificar': () => { throw new TypeError('Failed to fetch') } })
        vi.spyOn(console, 'error').mockImplementation(() => {})
        selectFiles($(form, '[js-input="species-images[]"]'))
        await click(form, '[js-identify-btn]')
        expect($(form, '[js-auto-species-error]').classList).toContain('d-block')
        expect($(form, '[js-auto-species-error]').textContent).toContain('No se pudo conectar con el servidor')
      })

      it('tells that the connection is too slow when identifying times out', async () => {
        const { form } = await openAuto()
        vi.spyOn(window.Arbolado, 'uploadAPI').mockRejectedValue(new DOMException('', 'TimeoutError'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        selectFiles($(form, '[js-input="species-images[]"]'))
        await click(form, '[js-identify-btn]')
        expect($(form, '[js-auto-species-error]').textContent).toContain('La conexión está muy lenta')
      })

      it('tells that identifying needs a connection while offline, without trying', async () => {
        const { form } = await openAuto()
        const fetchMock = mockFetch({ '/identificar': () => IDENTIFICATION })
        const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
        window.dispatchEvent(new Event('offline'))
        const btn = $(form, '[js-identify-btn]')
        const note = $(form, '[js-identify-offline]')
        expect(note.classList).not.toContain('d-none')
        expect(btn.getAttribute('aria-disabled')).toBe('true')
        expect(btn.getAttribute('aria-describedby')?.split(' ')).toContain(note.id)
        selectFiles($(form, '[js-input="species-images[]"]'))
        await click(form, '[js-identify-btn]')
        const identifyCalls = () => fetchMock.mock.calls.filter(([input]) => input.toString().includes('/identificar'))
        expect(identifyCalls()).toHaveLength(0)
        expect($(form, '[js-auto-species-error]').classList).toContain('d-block')
        expect($(form, '[js-auto-species-error]').textContent).toContain('Sin conexión')
        // Back online, the button works again and the offline error goes away
        onLine.mockReturnValue(true)
        window.dispatchEvent(new Event('online'))
        expect(note.classList).toContain('d-none')
        expect(btn.hasAttribute('aria-disabled')).toBe(false)
        expect(btn.getAttribute('aria-describedby') ?? '').not.toContain(note.id)
        expect($(form, '[js-auto-species-error]').classList).not.toContain('d-block')
        await click(form, '[js-identify-btn]')
        expect(identifyCalls()).toHaveLength(1)
        expect($(form, '[js-auto-species-input]').value).not.toBe('')
      })

      it('shows that it is identifying the species while sending the photos', async () => {
        const { form } = await openAuto()
        mockFetch({ '/identificar': () => IDENTIFICATION })
        const listener = vi.fn()
        document.addEventListener('arbolado:loading', listener)
        selectFiles($(form, '[js-input="species-images[]"]'))
        await click(form, '[js-identify-btn]')
        expect(listener.mock.calls[0][0].detail).toEqual({ loading: true, text: 'Identificando la especie' })
      })

      it('sends what each photo shows', async () => {
        const { form } = await openAuto()
        const fetchMock = mockFetch({ '/identificar': () => IDENTIFICATION })
        selectFiles($(form, '[js-input="species-images[]"]'), 2)
        const groups = form.querySelectorAll('[js-species-images] [role="radiogroup"]')
        expect(groups[1].getAttribute('aria-label')).toBe('Qué muestra la foto 2')
        $(form, '#image-type-flower-1').click()
        await click(form, '[js-identify-btn]')
        expect(postedBody(fetchMock, '/identificar').getAll('types[]')).toEqual(['auto', 'flower'])
        // The labels go with their own photo's buttons
        expect(form.querySelector('[for="image-type-flower-1"]')).not.toBeNull()
        expect($(form, '#image-type-auto-0').checked).toBe(true)
      })

      it('accepts up to 5 photos', async () => {
        const { form } = await openAuto()
        const input = $(form, '[js-input="species-images[]"]')
        selectFiles(input, 3)
        expect(input.disabled).toBe(false)
        selectFiles(input, 3)
        expect(form.querySelectorAll('[js-species-images] [js-species-image]')).toHaveLength(5)
        expect(input.disabled).toBe(true)
        expect($(form, '[js-input="species-images-camera"]').disabled).toBe(true)

        // Removing one enables them again
        await click(form, '[js-species-images] [js-remove]')
        expect(form.querySelectorAll('[js-species-images] [js-species-image]')).toHaveLength(4)
        expect(input.disabled).toBe(false)
      })
    })
  })

  describe('data step', () => {
    /**
     * Moves a censist of the given census to the data step.
     *
     * @param slug - The census.
     * @param species - Index of the species in `SPECIES`.
     * @return The form.
     */
    const censistData = async (slug: string, species = 0) => {
      const rendered = await render()
      await fillCensist(rendered.form, slug)
      await fillLocation(rendered)
      await next(rendered.form) // Images
      await fillSpecies(rendered.form, species)
      expect(currentStep(rendered.form)).toBe('data')
      return rendered.form
    }

    it('asks contributors for the common fields', async () => {
      const rendered = await render()
      await fillContributor(rendered.form)
      await fillLocation(rendered)
      await fillSpecies(rendered.form)
      for (const name of ['development', 'height', 'diameter', 'inclination', 'health']) {
        expect(hidden(rendered.form, `[js-input-wrapper="${name}"]`), name).toBe(false)
      }
      for (const name of ['place', 'diameter-canopy', 'canopy-height', 'trunk-height', 'coverage', 'vitality']) {
        expect(hidden(rendered.form, `[js-input-wrapper="${name}"]`), name).toBe(true)
      }
      expect(hidden(rendered.form, '[js-submit-btn]')).toBe(false)
      expect(hidden(rendered.form, '[js-next-btn]')).toBe(true)
    })

    it('asks the CIHE census for its own fields, without inclination or health', async () => {
      const form = await censistData('cihe')
      for (const name of ['development', 'height', 'diameter', 'place', 'diameter-canopy', 'canopy-height', 'trunk-height', 'coverage', 'vitality']) {
        expect(hidden(form, `[js-input-wrapper="${name}"]`), name).toBe(false)
      }
      for (const name of ['inclination', 'health']) {
        expect(hidden(form, `[js-input-wrapper="${name}"]`), name).toBe(true)
      }
    })

    it('only asks where an empty planter is', async () => {
      const form = await censistData('cihe', 3)
      expect(hidden(form, '[js-input-wrapper="place"]')).toBe(false)
      for (const name of ['development', 'height', 'diameter', 'inclination', 'health', 'diameter-canopy', 'canopy-height', 'trunk-height', 'coverage', 'vitality']) {
        expect(hidden(form, `[js-input-wrapper="${name}"]`), name).toBe(true)
      }
    })
  })

  describe('submit', () => {
    it('sends a contribution to /aportes', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      type(form, 'height', '7,5')
      type(form, 'diameter-trunk', '30')
      type(form, 'notes', 'Florece en noviembre')
      check(form, 'development', 'adulto')
      check(form, 'health', 'sano')
      check(form, 'inclination', '10')
      const fetchMock = mockFetch({ '/aportes': () => ({}) })
      await send(form)

      // Inputs of other steps and tabs are sent empty
      const body = postedBody(fetchMock, '/aportes')
      expect(Object.fromEntries(body)).toMatchObject({
        email: 'ana@example.com',
        name: 'Ana',
        website: 'https://ana.test',
        coordinates: '-34.6,-58.4',
        speciesUrl: 'jacaranda-mimosifolia',
        height: '7.5',
        diameterTrunk: '30',
        notes: 'Florece en noviembre',
        development: 'adulto',
        health: 'sano',
        inclination: '10',
        captcha: 'captcha-token',
      })
      expect(body.has('species')).toBe(false)
      expect(currentStep(form)).toBe('end')
      expect(hidden(form, '[js-close-btn]')).toBe(false)
      expect(hidden(form, '[js-reset-btn]')).toBe(false)
      expect(hidden(form, '[js-cancel-btn]')).toBe(true)
      expect(window.Arbolado.dataSource.syncNewTrees).toHaveBeenCalled()
    })

    it('tells that the trees kept from before were sent too', async () => {
      await window.Arbolado.outbox.add({
        uuid: crypto.randomUUID(),
        path: '/aportes',
        fields: [['email', 'ana@example.com']],
        files: [],
        remember: true,
        savedAt: 1,
        summary: [],
      })
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      mockFetch({ '/aportes': () => ({}) })
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await send(form)
      expect(currentStep(form)).toBe('end')
      expect(alert).toHaveBeenCalledWith('success', 'También se envió 1 árbol que estaba pendiente.')
      expect(await window.Arbolado.outbox.list()).toEqual([])
    })

    it('starts its captcha on the data step', async () => {
      const rendered = await render()
      await fillContributor(rendered.form)
      await fillLocation(rendered)
      expect(rendered.captchaStarts.submit).not.toHaveBeenCalled()
      await fillSpecies(rendered.form)
      expect(rendered.captchaStarts.submit).toHaveBeenCalled()
    })

    it('sends nothing while the user has to solve the captcha', async () => {
      const rendered = await render()
      const { form, captcha } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      captcha.mockResolvedValue(null)
      const fetchMock = mockFetch({ '/aportes': () => ({}) })
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await send(form)
      expect(fetchMock).not.toHaveBeenCalled()
      expect(alert).not.toHaveBeenCalled()
      expect(currentStep(form)).toBe('data')
    })

    it('sends the typed name for a species not in the list', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      $<SpeciesSelect>(form, 'arbolado-species-select').setValue(undefined)
      type(form, 'species-manual', 'Arbolus nuevus')
      await next(form)
      const fetchMock = mockFetch({ '/aportes': () => ({}) })
      await send(form)
      const body = postedBody(fetchMock, '/aportes')
      expect(body.get('species')).toBe('Arbolus nuevus')
      expect(body.has('speciesUrl')).toBe(false)
    })

    it('sends a CIHE census tree to /arboles with its own fields and photos', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillCensist(form, 'cihe')
      await fillLocation(rendered)
      selectFiles($(form, '[js-input="images[]"]'), 2)
      expect(form.querySelectorAll('[js-images] [js-image]')).toHaveLength(2)
      await next(form)
      await fillSpecies(form)
      check(form, 'place', 'cinta verde')
      type(form, 'diameter-canopy', '3,2')
      type(form, 'canopy-height', '4')
      check(form, 'coverage', '26-50')
      check(form, 'vitality', '2')
      const fetchMock = mockFetch({ '/arboles': () => ({}) })
      await send(form)

      const body = postedBody(fetchMock, '/arboles')
      expect(body.get('code')).toBe('ABC123')
      expect(body.get('place')).toBe('cinta verde')
      expect(body.get('diameterCanopy')).toBe('3.2')
      expect(body.get('canopyHeight')).toBe('4')
      expect(body.has('trunkHeight')).toBe(false)
      expect(body.get('coverage')).toBe('26-50')
      expect(body.get('vitality')).toBe('2')
      expect(body.getAll('images[]')).toHaveLength(2)
      expect(currentStep(form)).toBe('end')
    })

    it('sends the extra location fields of the Colón census, but not the CIHE ones', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillCensist(form, 'municip-colon')
      type(form, 'block', 'A12')
      type(form, 'street', 'San Martín')
      await fillLocation(rendered)
      await next(form) // Images
      await fillSpecies(form)
      check(form, 'place', 'plantera')
      const fetchMock = mockFetch({ '/arboles': () => ({}) })
      await send(form)

      const body = postedBody(fetchMock, '/arboles')
      expect(body.get('block')).toBe('A12')
      expect(body.get('street')).toBe('San Martín')
      expect(body.has('place')).toBe(false)
    })

    it('sends a census email back to the code tab', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      mockFetch({ '/aportes': () => jsonResponse({ error: 'census_source' }, { status: 409 }) })
      await send(form)
      expect(currentStep(form)).toBe('id')
      expect($<TabGroup>(form, '[js-tabgroup=personal-data]').currentTab()).toBe('code')
      expect(hidden(form, '[js-census-email-error]')).toBe(false)
    })

    it('sends a censist whose code stopped being valid back to it', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillCensist(form, 'municip-colon')
      await fillLocation(rendered)
      await next(form) // Images
      await fillSpecies(form)
      check(form, 'place', 'plantera')
      mockFetch({ '/arboles': () => new Response('', { status: 401 }) })
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await send(form)
      expect(alert).toHaveBeenCalledWith('danger', expect.stringContaining('tu código de censista ya no es válido'), 0)
      expect(currentStep(form)).toBe('id')
      expect($(form, '[js-input=code]').classList.contains('is-invalid')).toBe(true)
    })

    it.each([
      ['a chosen species is gone', () => new Response('', { status: 404 }), 'la especie elegida ya no está'],
      ['the photos are too large', () => new Response('', { status: 413 }), 'las fotos pesan demasiado'],
      ['some data is invalid', () => new Response('', { status: 422 }), 'algunos datos no son válidos'],
      ['the API refuses it otherwise', () => new Response('', { status: 400 }), 'por un error del servidor'],
    ])('alerts and stays on the data step, keeping nothing to send, when %s', async (_case, handler, message) => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      mockFetch({ '/aportes': handler })
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await send(form)
      expect(alert.mock.lastCall?.slice(0, 2)).toEqual(['danger', expect.stringContaining(message)])
      expect(currentStep(form)).toBe('data')
      expect(window.Arbolado.dataSource.syncNewTrees).not.toHaveBeenCalled()
      expect(await window.Arbolado.outbox.list()).toEqual([])
    })

    it.each([
      ['the API answers with an error', () => { mockFetch({ '/aportes': () => new Response('', { status: 500 }) }) }],
      ['the request fails', () => { mockFetch({ '/aportes': () => { throw new TypeError('Failed to fetch') } }) }],
      ['sending times out', () => { vi.spyOn(window.Arbolado, 'uploadAPI').mockRejectedValue(new DOMException('', 'TimeoutError')) }],
    ])('keeps the tree to send it later when %s', async (_case, fail) => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      fail()
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await send(form)
      expect(alert).not.toHaveBeenCalled()
      expect(currentStep(form)).toBe('end')
      expect(hidden(form, '[js-end-queued]')).toBe(false)
      expect(hidden(form, '[js-end-sent]')).toBe(true)
      const [tree] = await window.Arbolado.outbox.list()
      expect(tree.path).toBe('/aportes')
      expect(tree.fields).toContainEqual(['email', 'ana@example.com'])
      expect(tree.summary).toEqual([['Especie', 'Jacarandá (Jacaranda mimosifolia)'], ['Coordenadas', '-34.6, -58.4']])
    })

    it('says the kept tree was sent once the outbox sends it', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      mockFetch({ '/aportes': () => new Response('', { status: 500 }) })
      await send(form)
      expect(hidden(form, '[js-end-queued]')).toBe(false)

      // Another tree sent doesn't change it
      window.Arbolado.emitEvent(document, 'arbolado:outbox/sent', { uuids: ['other'] })
      expect(hidden(form, '[js-end-queued]')).toBe(false)

      mockFetch({ '/aportes': () => ({}) })
      await window.Arbolado.outbox.flush()
      expect(hidden(form, '[js-end-queued]')).toBe(true)
      expect(hidden(form, '[js-end-sent]')).toBe(false)
    })

    it('sends the tree once when "send" is tapped twice', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      const fetchMock = mockFetch({ '/aportes': () => ({}) })
      $<HTMLButtonElement>(form, '[js-submit-btn]').click()
      await send(form)
      expect(fetchMock.mock.calls.filter(([url]) => url.toString().endsWith('/aportes'))).toHaveLength(1)
    })

    it('sends a censist tree with its session instead of a captcha, and an ID against duplicates', async () => {
      const rendered = await render()
      const { form } = rendered
      const usuarios = mockFetch({ '/especies': () => SPECIES, '/usuarios': () => ({ slug: 'municip-colon' }) })
      await click(form, '[js-tab-btn="code"]')
      type(form, 'code', 'ABC123')
      await next(form)
      const [, init] = usuarios.mock.calls.find(([url]) => url.toString().endsWith('/usuarios'))!
      expect(init?.credentials).toBe('include')
      expect((init!.body as FormData).get('remember')).toBe('1')
      await fillLocation(rendered)
      await next(form) // Images
      await fillSpecies(form)
      check(form, 'place', 'plantera')
      const fetchMock = mockFetch({ '/arboles': () => ({}) })
      await send(form)
      const body = postedBody(fetchMock, '/arboles')
      expect(body.has('captcha')).toBe(false)
      expect(body.get('uuid')).toMatch(/^[0-9a-f-]{36}$/)
      expect(hidden(form, '[js-end-sent]')).toBe(false)
      expect(await window.Arbolado.outbox.list()).toEqual([])
    })

    it('shows that it is sending the tree, with its progress', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      mockFetch({ '/aportes': () => ({}) })
      const loading = vi.fn()
      const progress = vi.fn()
      document.addEventListener('arbolado:loading', loading)
      document.addEventListener('arbolado:loading/progress', progress)
      await send(form)
      expect(loading.mock.calls[0][0].detail).toEqual({ loading: true, text: 'Enviando el árbol' })
      expect(progress).toHaveBeenCalled()
    })

    it('"add another" starts over centered on the last tree', async () => {
      const rendered = await render()
      const { form, geoInput } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      mockFetch({ '/aportes': () => ({}) })
      await send(form)
      await click(form, '[js-reset-btn]')

      expect(geoInput.clear).toHaveBeenCalled()
      // Remembered contributor: back on the location step
      expect(currentStep(form)).toBe('location')
      expect(geoInput.setCenter).toHaveBeenLastCalledWith(-34.6, -58.4)
      expect(hidden(form, '[js-reset-btn]')).toBe(true)
      expect(hidden(form, '[js-next-btn]')).toBe(false)
    })
  })

  describe('drafts', () => {
    /**
     * Reads the saved draft, once the form's pending saves are done.
     *
     * @param form - The form.
     * @return The draft, or undefined.
     */
    const savedDraft = async (form: AddTreeForm) => {
      await draftSaved(form)
      return Database.get<{ step: string, fields: [string, string][], coordinates: string | null }>(STORE_NAMES.drafts, STORE_KEYS.drafts.addTree)
    }

    /**
     * Reads the saved draft's photos, once the form's pending saves are done.
     *
     * @param form - The form.
     * @return The photos, or undefined.
     */
    const savedPhotos = async (form: AddTreeForm) => {
      await draftSaved(form)
      return Database.get<{ images: File[], speciesImages: { image: File, type: string }[] }>(STORE_NAMES.drafts, STORE_KEYS.drafts.addTreePhotos)
    }

    /**
     * Closes the page and opens it again: the form is replaced by a new one, which finds the draft.
     *
     * @param form - The form on the page.
     * @return The new form, showing the draft notice.
     */
    const reload = async (form: AddTreeForm) => {
      form.remove()
      await draftSaved(form)
      return render({ draft: true })
    }

    /**
     * Fills a contributor's tree up to the data step, with some data.
     *
     * @param rendered - The rendered form.
     */
    const fillTree = async (rendered: Rendered) => {
      await fillContributor(rendered.form)
      await fillLocation(rendered)
      await fillSpecies(rendered.form, 1)
      type(rendered.form, 'height', '4,5')
      check(rendered.form, 'health', 'hongos')
      $(rendered.form, '[name="height"]').dispatchEvent(new Event('change', { bubbles: true }))
    }

    it('saves nothing until something about the tree is filled', async () => {
      const { form } = await render()
      await fillContributor(form)
      expect(await savedDraft(form)).toBeUndefined()
    })

    it('saves the tree as it is filled', async () => {
      const rendered = await render()
      await fillTree(rendered)
      const draft = await savedDraft(rendered.form)
      expect(draft?.step).toBe('data')
      expect(draft?.coordinates).toBe('-34.6,-58.4')
      expect(draft?.fields).toEqual(expect.arrayContaining([['email', 'ana@example.com'], ['height', '4,5'], ['health', 'hongos']]))
    })

    it('saves what is typed when the page is hidden, as it may be closed', async () => {
      const rendered = await render()
      await fillTree(rendered)
      // Typed, but still focused: no change event yet
      type(rendered.form, 'notes', 'Al lado de la parada')
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      expect((await savedDraft(rendered.form))?.fields).toContainEqual(['notes', 'Al lado de la parada'])
    })

    it('offers to continue the tree after closing the page, on the step it was on', async () => {
      const rendered = await render()
      await fillTree(rendered)
      const { form, geoInput } = await reload(rendered.form)

      const notice = $<HTMLElement>(form, '[js-draft-notice]')
      expect(notice.textContent).toContain('Tenés un árbol sin terminar')
      expect(currentStep(form)).toBeUndefined()
      expect(hidden(form, '[js-next-btn]')).toBe(true)
      // Its text describes the buttons, read when they get the focus
      expect(document.activeElement).toBe($(form, '[js-draft-restore]'))
      expect($(form, '[js-draft-restore]').getAttribute('aria-describedby')).toBe($(form, '[js-draft-text]').id)

      await click(form, '[js-draft-restore]')
      expect(hidden(form, '[js-draft-notice]')).toBe(true)
      expect(currentStep(form)).toBe('data')
      expect($(form, '[name="email"]').value).toBe('ana@example.com')
      expect($(form, '[name="height"]').value).toBe('4,5')
      expect($(form, '[name="health"][value="hongos"]').checked).toBe(true)
      expect($<SpeciesSelect>(form, 'arbolado-species-select').value).toEqual(SPECIES[1])
      expect(geoInput.setValue).toHaveBeenCalledWith({ lat: -34.6, lng: -58.4 })

      // It's sent as if it had been filled now
      const fetchMock = mockFetch({ '/aportes': () => ({}) })
      await send(form)
      const body = postedBody(fetchMock, '/aportes')
      expect(body.get('email')).toBe('ana@example.com')
      expect(body.get('speciesUrl')).toBe(SPECIES[1].url)
      expect(body.get('height')).toBe('4.5')
      expect(body.get('coordinates')).toBe('-34.6,-58.4')
    })

    it('leaves out who adds the tree unless remembered, and asks for it again', async () => {
      const rendered = await render()
      $(rendered.form, '[js-input=remember]').checked = false
      await fillTree(rendered)
      const draft = await savedDraft(rendered.form)
      const names = draft?.fields.map(([name]) => name)
      for (const name of ['email', 'name', 'website', 'remember']) expect(names).not.toContain(name)

      const { form } = await reload(rendered.form)
      expect($(form, '[js-draft-text]').textContent).toContain('Vas a tener que volver a ingresar tus datos.')
      await click(form, '[js-draft-restore]')
      expect(currentStep(form)).toBe('id')
      expect($(form, '[name="email"]').value).toBe('')
      expect($(form, '[js-input=remember]').checked).toBe(false)
      expect($(form, '[name="height"]').value).toBe('4,5')
      // Once filled, it goes on where the user left
      await fillContributor(form)
      expect(currentStep(form)).toBe('data')
    })

    it('validates the code asked for again before going on', async () => {
      const rendered = await render()
      $(rendered.form, '[js-input=remember]').checked = false
      await fillCensist(rendered.form, 'cihe')
      await fillLocation(rendered)
      const { form } = await reload(rendered.form)
      await click(form, '[js-draft-restore]')
      expect(currentStep(form)).toBe('id')
      expect($<TabGroup>(form, '[js-tabgroup=personal-data]').currentTab()).toBe('code')
      expect($(form, '[js-input=code]').value).toBe('')

      const fetchMock = mockFetch({ '/especies': () => SPECIES, '/usuarios': () => ({ slug: 'cihe' }) })
      type(form, 'code', 'ABC123')
      await next(form)
      expect(postedBody(fetchMock, '/usuarios').get('code')).toBe('ABC123')
      expect(currentStep(form)).toBe('images')
    })

    it('keeps the empty planter switch on', async () => {
      const rendered = await render()
      const { form } = rendered
      await fillCensist(form, 'cihe')
      await fillLocation(rendered)
      await next(form) // Images
      await click(form, '[name="empty-planter"]')
      await next(form)
      expect(currentStep(form)).toBe('data')
      check(form, 'place', 'plantera')
      $(form, '[name="place"]').dispatchEvent(new Event('change', { bubbles: true }))
      const reloaded = await reload(form)
      await click(reloaded.form, '[js-draft-restore]')
      expect($(reloaded.form, '[name="empty-planter"]').checked).toBe(true)
      expect($<HTMLButtonElement>(reloaded.form, '[js-species-select-btn]').disabled).toBe(true)
      expect(hidden(reloaded.form, '[js-input-wrapper="height"]')).toBe(true)
    })

    it('discarding it starts over and forgets it', async () => {
      const rendered = await render()
      await fillTree(rendered)
      const { form } = await reload(rendered.form)
      await click(form, '[js-draft-discard]')
      expect(hidden(form, '[js-draft-notice]')).toBe(true)
      // The contributor's data was remembered
      expect(currentStep(form)).toBe('location')
      expect($(form, '[name="height"]').value).toBe('')
      expect(await savedDraft(form)).toBeUndefined()
    })

    it('only offers it once per page load', async () => {
      const rendered = await render()
      await fillTree(rendered)
      const { form } = await reload(rendered.form)
      await click(form, '[js-draft-restore]')
      const modal = $<Modal>(form, '[js-modal]')
      modal.hide()
      modal.show()
      await settle()
      expect(hidden(form, '[js-draft-notice]')).toBe(true)
      expect(currentStep(form)).toBe('data')
    })

    it('is forgotten once the tree is sent', async () => {
      const rendered = await render()
      await fillTree(rendered)
      mockFetch({ '/aportes': () => ({}) })
      await send(rendered.form)
      expect(await savedDraft(rendered.form)).toBeUndefined()
      expect(await savedPhotos(rendered.form)).toBeUndefined()
    })

    it('is forgotten once the tree is kept to be sent later', async () => {
      const rendered = await render()
      await fillTree(rendered)
      mockFetch({ '/aportes': () => { throw new TypeError('Failed to fetch') } })
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await send(rendered.form)
      expect(await savedDraft(rendered.form)).toBeUndefined()
      expect(await window.Arbolado.outbox.list()).toHaveLength(1)
    })

    it('keeps it when the API refuses the tree', async () => {
      const rendered = await render()
      await fillTree(rendered)
      mockFetch({ '/aportes': () => new Response('', { status: 422 }) })
      await send(rendered.form)
      expect(await savedDraft(rendered.form)).toBeDefined()
    })

    it('saves the photos and restores them', async () => {
      // fake-indexeddb turns jsdom's Files into plain objects: give back the ones saved, as browsers do
      const put = vi.spyOn(Database, 'put')
      const get = Database.get.bind(Database)
      vi.spyOn(Database, 'get').mockImplementation(async (storeName, key) => {
        if (key !== STORE_KEYS.drafts.addTreePhotos) return get(storeName, key)
        return [...put.mock.calls].reverse().find(([, , putKey]) => putKey === key)?.[1]
      })
      const rendered = await render()
      await fillCensist(rendered.form, 'cihe')
      await fillLocation(rendered)
      selectFiles($(rendered.form, '[js-input="images[]"]'), 2)
      await next(rendered.form)
      await click(rendered.form, '[js-tab-btn="auto"]')
      selectFiles($(rendered.form, '[js-input="species-images[]"]'), 1)
      $(rendered.form, '[js-species-images] [value="leaf"]').click()
      const photos = await savedPhotos(rendered.form)
      expect(photos?.images).toHaveLength(2)
      expect(photos?.speciesImages.map(({ type }) => type)).toEqual(['leaf'])

      const { form } = await reload(rendered.form)
      await click(form, '[js-draft-restore]')
      expect(currentStep(form)).toBe('species')
      expect(form.querySelectorAll('[js-images] [js-image]')).toHaveLength(2)
      expect(form.querySelectorAll('[js-species-images] [js-species-image]')).toHaveLength(1)
      expect($(form, '[js-species-images] [value="leaf"]').checked).toBe(true)
    })
  })
})
