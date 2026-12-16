import { beforeEach, describe, expect, it, vi } from 'vitest'

import AddTreeForm from './AddTreeForm'
import Modal from '../Modal'
import SpeciesSelect from '../SpeciesSelect/SpeciesSelect'
import TabGroup from '../TabGroup'
import { jsonResponse, mockFetch, setupArbolado, SPECIES } from '../../test/helpers'

/** Stand-in for the map location input, which needs WebGL. */
class FakeGeoInput extends HTMLElement {
  /** Selected coordinates, as "lat,lng". */
  value: string | null = null
  /** Centers the map. */
  setCenter = vi.fn()
  /** Clears the selected coordinates. */
  clear = vi.fn(() => { this.value = null })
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

/**
 * Adds the form to the page, fakes its captcha and opens its modal.
 *
 * @return The form and its fakes.
 */
const render = async (): Promise<Rendered> => {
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
  form.querySelector<Modal>('[js-modal]')!.show()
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
      await click(form, '[js-submit-btn]')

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
      await click(form, '[js-submit-btn]')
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
      await click(form, '[js-submit-btn]')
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
      await click(form, '[js-submit-btn]')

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
      await click(form, '[js-submit-btn]')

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
      await click(form, '[js-submit-btn]')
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
      await click(form, '[js-submit-btn]')
      expect(alert).toHaveBeenCalledWith('danger', expect.stringContaining('tu código de censista ya no es válido'), 0)
      expect(currentStep(form)).toBe('id')
      expect($(form, '[js-input=code]').classList.contains('is-invalid')).toBe(true)
    })

    it.each([
      ['the API answers with an error', () => new Response('', { status: 500 }), 'por un error del servidor'],
      ['a chosen species is gone', () => new Response('', { status: 404 }), 'la especie elegida ya no está'],
      ['the photos are too large', () => new Response('', { status: 413 }), 'las fotos pesan demasiado'],
      ['some data is invalid', () => new Response('', { status: 422 }), 'algunos datos no son válidos'],
      ['the request fails', () => { throw new TypeError('Failed to fetch') }, 'No se pudo conectar con el servidor'],
    ])('alerts and stays on the data step when %s', async (_case, handler, message) => {
      const rendered = await render()
      const { form } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      mockFetch({ '/aportes': handler })
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const alert = vi.spyOn(window.Arbolado, 'alert')
      await click(form, '[js-submit-btn]')
      expect(alert.mock.lastCall?.slice(0, 2)).toEqual(['danger', expect.stringContaining(message)])
      expect(currentStep(form)).toBe('data')
      expect(window.Arbolado.dataSource.syncNewTrees).not.toHaveBeenCalled()
    })

    it('"add another" starts over centered on the last tree', async () => {
      const rendered = await render()
      const { form, geoInput } = rendered
      await fillContributor(form)
      await fillLocation(rendered)
      await fillSpecies(form)
      mockFetch({ '/aportes': () => ({}) })
      await click(form, '[js-submit-btn]')
      await click(form, '[js-reset-btn]')

      expect(geoInput.clear).toHaveBeenCalled()
      // Remembered contributor: back on the location step
      expect(currentStep(form)).toBe('location')
      expect(geoInput.setCenter).toHaveBeenLastCalledWith(-34.6, -58.4)
      expect(hidden(form, '[js-reset-btn]')).toBe(true)
      expect(hidden(form, '[js-next-btn]')).toBe(false)
    })
  })
})
