import AddTreeFormTemplate from './AddTreeForm.html?raw'
import SpeciesImageTemplate from './SpeciesImage.html?raw'
import ImagePreviewTemplate from './ImagePreview.html?raw'

import PlantNetResponse from '../../types/PlantNetResponse'
import { Source } from '../../types/Source'

import { EMPTY_PLANTER_URL } from '../../constants/emptyPlanter'

import SpeciesSelect from '../SpeciesSelect/SpeciesSelect'
import Captcha from '../Captcha'
import GeoInput from '../GeoInput/GeoInput'
import Modal from '../Modal'
import TabGroup from '../TabGroup'

const STEP_LABELS = ['id', 'location', 'images', 'species', 'data', 'end'] as const
type StepLabel = typeof STEP_LABELS[number]
export type Step = { label: StepLabel, index: number }

declare type ImageType = 'leaf' | 'flower' | 'fruit' | 'bark' | 'auto'

/** A field of a step, as marked for assistive technology when the step is validated. */
type Field = {
  /** Whether the field's value is invalid. */
  invalid: boolean
  /** Element that gets the focus, `aria-invalid` and the error message as description. */
  target: HTMLElement
  /** The field's error message, if it has one. */
  feedback?: HTMLElement | null
}

/** Multi-step form for adding a tree, shown in a modal. */
export default class AddTreeForm extends HTMLElement {
  private static readonly defaultMapCenter = { lat: -34.618, lng: -58.44 } // BsAs
  /** Error shown when the species could not be identified automatically. */
  private static readonly autoSpeciesErrorText = 'No se pudo identificar la especie de forma automática. Intentá nuevamente con otras fotos o seleccioná la especie de forma manual.'
  /** Alert shown when the captcha fails. */
  private static readonly captchaErrorText = 'No se pudo verificar que no seas un robot. Recargá la página e intentá de nuevo.'
  /** Alert shown when the API can't be reached. */
  private static readonly connectionErrorText = 'No se pudo conectar con el servidor. Revisá tu conexión a internet e intentá de nuevo.'
  /** Alert shown when the API fails to validate a census code. */
  private static readonly codeServerErrorText = 'No se pudo validar tu código por un error del servidor. Intentá de nuevo en unos minutos.'
  private step: Step = { index: 0, label: 'id' }
  /** Form for each step. */
  private steps!: Record<StepLabel, HTMLFormElement>
  /** "Next step" button. */
  private nextBtn!: HTMLButtonElement
  /** "Previous step" button. */
  private prevBtn!: HTMLButtonElement
  /** Submit button. */
  private submitBtn!: HTMLButtonElement
  /** Close button, shown once the tree is submitted. */
  private closeBtn!: HTMLButtonElement
  /** Cancel button, shown until the tree is submitted. */
  private cancelBtn!: HTMLButtonElement
  /** "Add another tree" button. */
  private resetBtn!: HTMLButtonElement
  /** Progress bar and its wrapper. */
  private progress!: { wrapper: HTMLElement, bar: HTMLElement }
  /** Button that identifies the species from the photos. */
  private identifyBtn!: HTMLButtonElement
  /** Species dropdown. */
  private speciesSelect!: SpeciesSelect
  /** Wrapper of the free-text species input. */
  private speciesManualWrapper!: HTMLElement
  /** Free-text species input, for species not in the list. */
  private speciesManualInput!: HTMLInputElement
  /** Tree location input. */
  private geoInput!: GeoInput
  /** Captchas, by the request they protect: validating the census code, identifying the species and sending the tree. */
  private captchas!: Record<'code' | 'species' | 'submit', Captcha>
  /** Contributor email input. */
  private emailInput!: HTMLInputElement
  /** Contributor name input. */
  private nameInput!: HTMLInputElement
  /** Contributor website input. */
  private websiteInput!: HTMLInputElement
  /** Census code input. */
  private codeInput!: HTMLInputElement
  /** Error shown when a census source's email is used instead of its code. */
  private censusEmailError!: HTMLDivElement
  /** "Remember my data" checkbox. */
  private rememberInput!: HTMLInputElement
  /** Species photos input, for identification. */
  private speciesImagesInput!: HTMLInputElement
  /** Species photos camera input, for identification. */
  private speciesImagesCameraInput!: HTMLInputElement
  /** Previews of the species photos. */
  private speciesImagesPreviews!: HTMLUListElement
  /** Tree photos input. */
  private imagesInput!: HTMLInputElement
  /** Tree photos camera input. */
  private imagesCameraInput!: HTMLInputElement
  /** Previews of the tree photos. */
  private imagesPreviews!: HTMLUListElement
  private selectedSpeciesImages: { image: File, type: ImageType }[] = []
  private selectedImages: File[] = []
  private selectedSpecies?: string
  private autoSpecies: boolean = false
  /** Read-only input showing the automatically identified species. */
  private speciesAutoInput!: HTMLInputElement
  /** Error shown when the species could not be identified. */
  private speciesAutoError!: HTMLDivElement
  /** Modal the form is shown in. */
  private modal!: Modal
  /** Tabs to switch between email and census code. */
  private personalDataTabGroup!: TabGroup
  private mapCenter = AddTreeForm.defaultMapCenter
  private censusSlug: string | undefined
  /** Coordinates of the last tree successfully submitted, used to center the map on the next submission */
  private lastTreeCenter?: { lat: number, lng: number }

  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Binds the handlers.
   */
  constructor() {
    super()
    this.reset = this.reset.bind(this)
    this.submit = this.submit.bind(this)
    this.identifySpecies = this.identifySpecies.bind(this)
    this.goToFirstStep = this.goToFirstStep.bind(this)
  }

  /**
   * Renders the form and wires it up the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = AddTreeFormTemplate

    this.captchas = {
      code: this.querySelector('[js-captcha=code]') as Captcha,
      species: this.querySelector('[js-captcha=species]') as Captcha,
      submit: this.querySelector('[js-captcha=submit]') as Captcha,
    }
    this.submitBtn = this.querySelector('[js-submit-btn]') as HTMLButtonElement
    this.nextBtn = this.querySelector('[js-next-btn]') as HTMLButtonElement
    this.prevBtn = this.querySelector('[js-prev-btn]') as HTMLButtonElement
    this.cancelBtn = this.querySelector('[js-cancel-btn]') as HTMLButtonElement
    this.closeBtn = this.querySelector('[js-close-btn]') as HTMLButtonElement
    this.resetBtn = this.querySelector('[js-reset-btn]') as HTMLButtonElement
    this.identifyBtn = this.querySelector('[js-identify-btn]') as HTMLButtonElement
    this.geoInput = this.querySelector('[js-geo-input]') as GeoInput
    this.speciesSelect = this.querySelector('[js-input=species]') as SpeciesSelect
    this.speciesManualWrapper = this.querySelector('[js-species-manual]') as HTMLElement
    this.speciesManualInput = this.querySelector('[js-input=species-manual]') as HTMLInputElement
    this.speciesImagesPreviews = this.querySelector('[js-species-images]') as HTMLUListElement
    this.speciesImagesInput = this.querySelector('[js-input="species-images[]"]') as HTMLInputElement
    this.speciesImagesCameraInput = this.querySelector('[js-input="species-images-camera"]') as HTMLInputElement
    this.imagesInput = this.querySelector('[js-input="images[]"]') as HTMLInputElement
    this.imagesCameraInput = this.querySelector('[js-input="images-camera"]') as HTMLInputElement
    this.imagesPreviews = this.querySelector('[js-images]') as HTMLUListElement
    this.emailInput = this.querySelector('[js-input=email]') as HTMLInputElement
    this.nameInput = this.querySelector('[js-input=name]') as HTMLInputElement
    this.websiteInput = this.querySelector('[js-input=website]') as HTMLInputElement
    this.codeInput = this.querySelector('[js-input=code]') as HTMLInputElement
    this.censusEmailError = this.querySelector('[js-census-email-error]') as HTMLDivElement
    this.rememberInput = this.querySelector('[js-input=remember]') as HTMLInputElement
    this.speciesAutoInput = this.querySelector('[js-auto-species-input]') as HTMLInputElement
    this.speciesAutoError = this.querySelector('[js-auto-species-error]') as HTMLDivElement
    this.steps = {
      id: this.querySelector('[js-step=id]') as HTMLFormElement,
      data: this.querySelector('[js-step=data]') as HTMLFormElement,
      end: this.querySelector('[js-step=end]') as HTMLFormElement,
      images: this.querySelector('[js-step=images]') as HTMLFormElement,
      location: this.querySelector('[js-step=location]') as HTMLFormElement,
      species: this.querySelector('[js-step=species]') as HTMLFormElement,
    }
    this.progress = { wrapper: this.querySelector('[js-progress]') as HTMLElement, bar: this.querySelector('[js-progress-bar]') as HTMLElement }
    // Error messages get an id, so fields can point to them with aria-describedby
    this.querySelectorAll('.invalid-feedback:not([id])').forEach((feedback, index) => { feedback.id = `add-tree-error-${index}` })
    this.personalDataTabGroup = this.querySelector('[js-tabgroup=personal-data]') as TabGroup
    this.modal = this.querySelector('[js-modal]') as Modal

    this.nextBtn.addEventListener('click', async () => await this.goStep(this.step.index + 1))
    this.prevBtn.addEventListener('click', async () => await this.goStep(this.step.index - 1))
    this.resetBtn.addEventListener('click', async () => await this.reset())
    this.identifyBtn.addEventListener('click', this.identifySpecies)

    // Display the manual species text input when no speices is selected on the species selection dropdown
    this.speciesSelect.addEventListener('arbolado:species/change', (event) => {
      if (event.detail.species === undefined) {
        this.speciesManualInput.setAttribute('required', 'true')
        this.speciesManualWrapper.classList.remove('d-none')
      } else {
        this.speciesManualInput.removeAttribute('required')
        this.speciesManualWrapper.classList.add('d-none')
      }
    })

    // Alternate between automatic and manual speceies selection inputs
    this.querySelector('[js-tab=auto]')?.addEventListener('arbolado:tab/open', () => {
      this.speciesImagesInput.setAttribute('required', 'true')
      this.speciesSelect.removeAttribute('required')
      this.autoSpecies = true
    })
    this.querySelector('[js-tab=auto]')?.addEventListener('arbolado:tab/close', () => {
      this.speciesImagesInput.removeAttribute('required')
      this.speciesSelect.setAttribute('required', 'true')
      this.autoSpecies = false
    })

    // Alternate between email and code inputs
    this.querySelector('[js-tab=email]')?.addEventListener('arbolado:tab/open', () => {
      this.emailInput.setAttribute('required', 'true')
      this.nameInput.setAttribute('required', 'true')
      this.codeInput.removeAttribute('required')
    })
    this.querySelector('[js-tab=code]')?.addEventListener('arbolado:tab/open', () => {
      this.emailInput.removeAttribute('required')
      this.nameInput.removeAttribute('required')
      this.codeInput.setAttribute('required', 'true')
    })

    this.speciesImagesInput.addEventListener('change', () => this.processSpeciesImages(this.speciesImagesInput))
    this.speciesImagesCameraInput.addEventListener('change', () => this.processSpeciesImages(this.speciesImagesCameraInput))
    this.imagesInput.addEventListener('change', () => this.processImages(this.imagesInput))
    this.imagesCameraInput.addEventListener('change', () => this.processImages(this.imagesCameraInput))

    this.submitBtn.addEventListener('click', () => this.submit())

    // Once a step was validated, keep its fields' aria-invalid in step with what's shown while they're corrected.
    // Deferred: the custom inputs' own listeners, which clear their .is-invalid, may run after this one
    const refreshInvalid = () => queueMicrotask(() => {
      const stepForm = this.steps[this.step.label]
      if (stepForm.classList.contains('was-validated')) this.markFields(stepForm)
    })
    for (const stepForm of Object.values(this.steps)) {
      stepForm.addEventListener('input', refreshInvalid)
      stepForm.addEventListener('change', refreshInvalid)
    }
    this.geoInput.addEventListener('change', refreshInvalid)
    this.speciesSelect.addEventListener('arbolado:species/change', refreshInvalid)

    this.modal.addEventListener('arbolado:modal/open', async () => {
      if (this.step.index === 0) await this.goToFirstStep()
    })
    // Tab events don't bubble: listen in the capture phase
    this.addEventListener('arbolado:tab/open', () => this.startVisibleCaptchas(), { capture: true })

    this.addEventListener('arbolado:form/step', (event) => {
      const stepLabel = event.detail.current.label
      if (stepLabel === 'location') {
        this.querySelector('[js-input-wrapper=block]')?.classList.add('d-none')
        this.querySelector('[js-input-wrapper=street]')?.classList.add('d-none')
        this.querySelector('[js-input-wrapper=street-number]')?.classList.add('d-none')
        this.querySelector('[js-input=block]')?.removeAttribute('required')
        this.querySelector('[js-input=street]')?.removeAttribute('required')
        this.querySelector('[js-input=street-number]')?.removeAttribute('required')
        // Display or hide additional location inputs if the users is a censist
        if (this.isCensus('municip-colon')) { // Colón
          this.querySelector('[js-input-wrapper=street]')?.classList.remove('d-none')
          this.querySelector('[js-input-wrapper=block]')?.classList.remove('d-none')
          this.querySelector('[js-input=street]')?.setAttribute('required', 'true')
          this.querySelector('[js-input=block]')?.setAttribute('required', 'true')
        } else if (this.isCensus('25demayo')) { // 25 de mayo
          this.querySelector('[js-input-wrapper=street]')?.classList.remove('d-none')
          this.querySelector('[js-input-wrapper=street-number]')?.classList.remove('d-none')
          this.querySelector('[js-input=street]')?.setAttribute('required', 'true')
          this.querySelector('[js-input=street-number]')?.setAttribute('required', 'true')
        }
      } else if (stepLabel === 'data') {
        // Display or hide additional data inputs based on whether the species is the "emtpy planter" or not
        const isEmptyPlanter = this.speciesSelect.value?.url === EMPTY_PLANTER_URL
        // Additional data inputs for CIHE censists
        const isCihe = this.isCensus('cihe')
        for (const wrapper of ['development', 'height', 'diameter']) {
          this.querySelector(`[js-input-wrapper=${wrapper}]`)?.classList.toggle('d-none', isEmptyPlanter)
        }
        // CIHE census doesn't record inclination nor health
        for (const wrapper of ['inclination', 'health']) {
          this.querySelector(`[js-input-wrapper=${wrapper}]`)?.classList.toggle('d-none', isEmptyPlanter || isCihe)
        }
        this.querySelector('[js-input-wrapper=place]')?.classList.toggle('d-none', !isCihe)
        for (const wrapper of ['diameter-canopy', 'canopy-height', 'trunk-height', 'coverage', 'vitality']) {
          this.querySelector(`[js-input-wrapper=${wrapper}]`)?.classList.toggle('d-none', !isCihe || isEmptyPlanter)
        }
      }
      // Center the map input on the last submitted tree if any, otherwise on the default/census center
      const center = this.lastTreeCenter ?? this.mapCenter
      this.geoInput.setCenter(center.lat, center.lng)
    })
  }

  private async goToFirstStep() {
    // Skip first step if data was saved to localstorage
    const code = localStorage.getItem('code')
    if (code) {
      this.codeInput.value = code
      this.personalDataTabGroup.show('code')
      const latlng = localStorage.getItem('latlng')
      if (latlng) {
        const [lat, lng] = latlng.split(',').map(Number)
        this.mapCenter = { lat, lng }
      }
      const census = localStorage.getItem('census')
      if (census) this.censusSlug = census
      await this.goStep(1, true)
      this.rememberInput.checked = true
    } else {
      const email = localStorage.getItem('email')
      const name = localStorage.getItem('name')
      if (email && name) {
        const website = localStorage.getItem('website')
        this.emailInput.value = email
        this.nameInput.value = name
        this.websiteInput.value = website ?? ''
        this.personalDataTabGroup.show('email')
        await this.goStep(1)
        this.rememberInput.checked = true
      } else {
        await this.goStep(0)
      }
    }
  }

  /**
   * Moves to a step, validating the current one when moving forward and the census code when leaving the ID step.
   * @param index - Index of the step to go to.
   * @param skipCodeValidation - Skip validating the census code against the API.
   */
  private async goStep(index: number, skipCodeValidation?: boolean) {
    if ((index >= STEP_LABELS.length) || (index < 0)) return
    if ((index > this.step.index) && (!this.isValidCurrentStep())) return
    if (this.step.label === 'id') {
      if (this.personalDataTabGroup.currentTab() === 'code') {
        // If we're moving on from the ID step and the user used a code => validate it
        if (!skipCodeValidation) {
          const token = await this.captchaToken(this.captchas.code)
          if (!token) return
          const body = new FormData()
          body.set('captcha', token)
          body.set('code', this.codeInput.value)
          let response
          try {
            response = await window.Arbolado.fetchAPI('/usuarios', { method: 'POST', body })
          } catch (error) {
            console.error(error)
            window.Arbolado.alert('danger', AddTreeForm.connectionErrorText)
            return
          }
          if (!response.ok) {
            if (response.status === 404) {
              window.Arbolado.alert('danger', 'No encontramos ese código. Revisalo o pedile ayuda a quien coordina el censo.')
              this.codeInput.classList.add('is-invalid')
              this.markFields(this.steps.id)
              this.codeInput.focus()
            } else if (response.status === 422) {
              // The code is required in the form, so a validation error means the captcha failed
              window.Arbolado.alert('danger', AddTreeForm.captchaErrorText)
            } else {
              window.Arbolado.alert('danger', AddTreeForm.codeServerErrorText)
            }
            return
          }
          try {
            const { lat, lng, slug }: Source = await response.json()
            this.censusSlug = slug
            if (lat && lng) this.mapCenter = { lat, lng }
          } catch (error) {
            console.error(error)
            window.Arbolado.alert('danger', AddTreeForm.codeServerErrorText)
            return
          }
          this.codeInput.classList.remove('is-invalid')
        }
      } else {
        this.mapCenter = AddTreeForm.defaultMapCenter // Restore to default just in case
      }
      this.censusEmailError.classList.add('d-none')
      this.rememberData()
    }
    // If the user is not a censist then the images step will be skipped
    if (index === STEP_LABELS.indexOf('images') && this.personalDataTabGroup.currentTab() !== 'code') {
      if (index > this.step.index) index += 1
      else index -= 1
    }
    STEP_LABELS.forEach((stepId) => this.steps[stepId].classList.add('d-none'))
    this.steps[STEP_LABELS[index]]?.classList.remove('d-none')
    if (index > 0) {
      this.prevBtn.classList.remove('d-none')
    } else {
      this.prevBtn.classList.add('d-none')
    }
    if (index === STEP_LABELS.length - 2) {
      this.nextBtn.classList.add('d-none')
      this.submitBtn.classList.remove('d-none')
    } else {
      this.submitBtn.classList.add('d-none')
      if (index === STEP_LABELS.length - 1) {
        this.prevBtn.classList.add('d-none')
        this.cancelBtn.classList.add('d-none')
        this.closeBtn.classList.remove('d-none')
        this.resetBtn.classList.remove('d-none')
      } else {
        this.nextBtn.classList.remove('d-none')
      }
    }
    const previous = { ...this.step }
    this.step = { index, label: this.steps[STEP_LABELS[index]].getAttribute('js-step') as StepLabel }
    window.Arbolado.emitEvent(this, 'arbolado:form/step', { current: this.step, previous })
    this.updateProgress()
    this.startVisibleCaptchas()
  }

  /**
   * Starts the captchas the user can see while the form is open, so that their tokens are ready when needed. The
   * hidden ones wait until shown: they would run for requests that may never be made.
   */
  private startVisibleCaptchas() {
    if (!this.modal.open) return
    for (const captcha of Object.values(this.captchas)) {
      if (!captcha.closest('.d-none')) captcha.start()
    }
  }

  /**
   * Gets a token from a captcha, alerting the user if it fails.
   *
   * @param captcha - The captcha protecting the request.
   * @return The token, or null if the captcha failed or the user has to solve it first.
   */
  private async captchaToken(captcha: Captcha) {
    try {
      return await captcha.getToken()
    } catch (error) {
      console.error(error)
      window.Arbolado.alert('danger', AddTreeForm.captchaErrorText)
      return null
    }
  }

  /** Whether the user is a censist (logged in with a code) of the census with the given slug */
  private isCensus(slug: string) {
    return this.personalDataTabGroup.currentTab() === 'code' && this.censusSlug === slug
  }

  private updateProgress() {
    const currentProgress = ((this.step.index / (STEP_LABELS.length - 1)) * 100).toString()
    this.progress.wrapper.setAttribute('aria-valuenow', currentProgress)
    this.progress.bar.style.width = `${currentProgress}%`
  }

  /**
   * Validates the current step, marks its fields for assistive technology and focuses the first invalid one.
   *
   * @return Whether the step is valid.
   */
  private isValidCurrentStep() {
    const stepForm = this.steps[STEP_LABELS[this.step.index]]
    const valid = this.checkCurrentStep()
    const invalid = this.markFields(stepForm)
    // Focusing it reads out its error message, the field's description
    if (!valid) invalid[0]?.focus()
    return valid
  }

  /**
   * Fields of a step, with whether they're invalid. The custom inputs are represented by their focusable part.
   *
   * @param stepForm - The step's form.
   * @return The fields, in document order.
   */
  private stepFields(stepForm: HTMLFormElement): Field[] {
    const fields: Field[] = []
    // Native fields. File inputs and disabled inputs are covered by the automatic species field below
    const inputs = stepForm.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')
    for (const input of inputs) {
      if (input.disabled || input.type === 'file' || input.closest('arbolado-geo-input, arbolado-species-select')) continue
      fields.push({
        invalid: !input.validity.valid || input.classList.contains('is-invalid'),
        target: input,
        feedback: input.parentElement?.querySelector<HTMLElement>(':scope > .invalid-feedback'),
      })
    }
    // The identified species can't be typed: its error goes to the photos input, or to the "identify" button once there are photos
    const autoInvalid = this.speciesAutoInput.classList.contains('is-invalid')
    const identifyNext = !!this.selectedSpeciesImages.length || this.speciesImagesInput.disabled
    const customFields: [HTMLElement, HTMLElement | null, boolean][] = [
      [this.geoInput, this.geoInput.querySelector('[js-address-lookup-input]'), this.geoInput.classList.contains('is-invalid')],
      [this.speciesSelect, this.speciesSelect.querySelector('[js-species-select-btn]'), this.speciesSelect.classList.contains('is-invalid')],
      [this.speciesAutoInput, this.speciesImagesInput, autoInvalid && !identifyNext],
      [this.speciesAutoInput, this.identifyBtn, autoInvalid && identifyNext],
    ]
    for (const [control, target, invalid] of customFields) {
      if (!target || !stepForm.contains(control)) continue
      fields.push({
        invalid,
        target,
        feedback: control.parentElement?.querySelector<HTMLElement>(':scope > .invalid-feedback'),
      })
    }
    return fields.sort((a, b) => a.target.compareDocumentPosition(b.target) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
  }

  /**
   * Sets aria-invalid on a step's fields and links the invalid ones to their error message.
   *
   * @param stepForm - The step's form.
   * @param clear - Whether to mark every field as valid, e.g. when the form is reset.
   * @return The invalid fields' focus targets that are shown, in document order.
   */
  private markFields(stepForm: HTMLFormElement, clear: boolean = false) {
    const invalidTargets: HTMLElement[] = []
    for (const { invalid, target, feedback } of this.stepFields(stepForm)) {
      const isInvalid = invalid && !clear
      if (isInvalid) target.setAttribute('aria-invalid', 'true')
      else target.removeAttribute('aria-invalid')
      if (feedback) {
        const describedBy = new Set(target.getAttribute('aria-describedby')?.split(' ').filter(Boolean))
        if (isInvalid) describedBy.add(feedback.id)
        else describedBy.delete(feedback.id)
        if (describedBy.size) target.setAttribute('aria-describedby', [...describedBy].join(' '))
        else target.removeAttribute('aria-describedby')
      }
      if (isInvalid && !target.closest('.d-none')) invalidTargets.push(target)
    }
    return invalidTargets
  }

  /**
   * Validates the current step, showing the errors.
   *
   * @return Whether the step is valid.
   */
  private checkCurrentStep() {
    const stepForm = this.steps[STEP_LABELS[this.step.index]]
    stepForm.classList.add('was-validated')
    if (this.step.label === 'location') {
      if (this.geoInput.value !== null) {
        this.geoInput.classList.remove('is-invalid')
        return stepForm.checkValidity()
      } else {
        this.geoInput.classList.add('is-invalid')
        this.geoInput.addEventListener('change', () => this.geoInput.classList.remove('is-invalid'), { once: true })
        return false
      }
    } else if (this.step.label === 'species') {
      if (!this.autoSpecies) {
        // If no auto species check if the user selected a species
        if (this.speciesSelect.value === undefined) {
          // If manual input has been selected check if something was typed there
          return !!this.speciesManualInput.value
        } else {
          // If manual input was not selected check if a species was selected
          if (!this.speciesSelect.value) {
            this.speciesSelect.classList.add('is-invalid')
            this.speciesSelect.addEventListener('arbolado:species/change', () => this.speciesSelect.classList.remove('is-invalid'), { once: true })
            return false
          } else {
            this.speciesSelect.classList.remove('is-invalid')
            return true
          }
        }
      } else {
        if (this.speciesAutoInput.value === '') {
          this.speciesAutoInput.classList.add('is-invalid')
          return false
        } else {
          this.speciesAutoInput.classList.remove('is-invalid')
          return true
        }
      }
    }
    return stepForm.checkValidity()
  }

  private async reset() {
    this.prevBtn.classList.remove('d-none')
    this.nextBtn.classList.remove('d-none')
    this.cancelBtn.classList.remove('d-none')
    this.closeBtn.classList.add('d-none')
    this.resetBtn.classList.add('d-none')
    this.speciesImagesPreviews.innerHTML = ''
    this.imagesPreviews.innerHTML = ''
    this.selectedSpeciesImages = []
    this.selectedImages = []
    this.setSpeciesImagesDisabled(false)
    STEP_LABELS.forEach((stepId, index) => {
      this.steps[stepId].classList.remove('was-validated')
      this.markFields(this.steps[stepId], true)
      if (index === 0) { return }
      this.steps[stepId].reset()
    })
    // Remove the previous tree's pin (the map is still centered on it through lastTreeCenter)
    this.geoInput.clear()
    await this.goToFirstStep()
  }

  /** Adds the images selected on the given input (gallery or camera) to the species identification images */
  private processSpeciesImages(input: HTMLInputElement) {
    // Remove the is-invalid class for the image input when an image is selected in case it's there
    if (input.value) this.speciesImagesInput.classList.remove('is-invalid')
    const imageFiles = input.files
    if (!imageFiles) return
    for (let index = 0; index < imageFiles.length; index++) {
      if (this.selectedSpeciesImages.length >= 5) break
      const imageFile = imageFiles[index]
      this.selectedSpeciesImages.push({ image: imageFile, type: 'auto' })
    }
    input.value = ''
    if (this.selectedSpeciesImages.length >= 5) this.setSpeciesImagesDisabled(true)
    this.renderSpeciesImages()
    // With photos, a pending "choose photos" error now belongs to the "identify" button
    this.markFields(this.steps.species)
  }

  /** Enables or disables the species images buttons and inputs (used to enforce the max number of images) */
  private setSpeciesImagesDisabled(disabled: boolean) {
    this.querySelectorAll('[js-species-image-btn]').forEach((btn) => {
      btn.toggleAttribute('disabled', disabled)
      btn.classList.toggle('disabled', disabled)
    })
    this.speciesImagesInput.toggleAttribute('disabled', disabled)
    this.speciesImagesCameraInput.toggleAttribute('disabled', disabled)
  }

  private renderSpeciesImages() {
    this.speciesImagesPreviews.innerHTML = ''
    for (let index = 0; index < this.selectedSpeciesImages.length; index++) {
      const selectedImage = this.selectedSpeciesImages[index]
      const imageFile = selectedImage.image
      const speciesImageWrapper = window.Arbolado.loadTemplate(SpeciesImageTemplate) as HTMLLIElement
      const speciesImage = speciesImageWrapper.querySelector('[js-species-image]') as HTMLImageElement
      speciesImage.src = URL.createObjectURL(imageFile)
      speciesImageWrapper.querySelector(`[id='image-type-${selectedImage.type}']`)?.setAttribute('checked', 'checked')
      for (const type of ['leaf', 'flower', 'fruit', 'bark', 'auto']) {
        const imageTypeInput = speciesImageWrapper.querySelector(`[id='image-type-${type}']`)
        imageTypeInput?.setAttribute('name', `image-type-${index}`)
        imageTypeInput?.setAttribute('id', `image-type-${type}-${index}`)
        speciesImageWrapper.querySelector(`[for='image-type-${type}']`)?.setAttribute('for', `image-type-${type}-${index}`)
        speciesImageWrapper.querySelectorAll('input').forEach((typeInput) => typeInput.addEventListener('change', () => {
          const selectedType = document.querySelector(`[js-input='image-type-${index}']:checked`) as HTMLInputElement
          selectedImage.type = selectedType.value as ImageType
        }))
      }
      speciesImageWrapper.querySelector('[js-remove]')?.addEventListener('click', () => {
        this.selectedSpeciesImages.splice(index, 1)
        this.setSpeciesImagesDisabled(false)
        this.renderSpeciesImages()
      })
      this.speciesImagesPreviews.append(speciesImageWrapper)
    }
  }

  /** Adds the images selected on the given input (gallery or camera) to the tree images */
  private processImages(input: HTMLInputElement) {
    const imageFiles = input.files
    if (imageFiles) this.selectedImages.push(...imageFiles)
    // Clear the input so the same file can be selected again and new selections add to the existing ones
    input.value = ''
    this.renderImages()
  }

  private renderImages() {
    this.imagesPreviews.innerHTML = ''
    for (let index = 0; index < this.selectedImages.length; index++) {
      const imageWrapper = window.Arbolado.loadTemplate(ImagePreviewTemplate) as HTMLLIElement
      const image = imageWrapper.querySelector('[js-image]') as HTMLImageElement
      image.src = URL.createObjectURL(this.selectedImages[index])
      image.addEventListener('load', () => URL.revokeObjectURL(image.src), { once: true })
      imageWrapper.querySelector('[js-remove]')?.addEventListener('click', () => {
        this.selectedImages.splice(index, 1)
        this.renderImages()
      })
      this.imagesPreviews.append(imageWrapper)
    }
  }

  /**
   * Identifies the species from the chosen photos with the API, showing an error if there are none or it fails.
   */
  private async identifySpecies() {
    this.speciesAutoError.classList.remove('d-block')
    if (!this.selectedSpeciesImages.length) {
      this.speciesImagesInput.classList.add('is-invalid')
      // Shows the "choose photos and press Identificar" message, and sends the focus to the photos
      this.speciesAutoInput.classList.add('is-invalid')
      this.markFields(this.steps.species)[0]?.focus()
      return
    }
    const token = await this.captchaToken(this.captchas.species)
    if (!token) return
    const body = new FormData()
    for (const selectedImage of this.selectedSpeciesImages) {
      body.append('images[]', selectedImage.image)
      body.append('types[]', selectedImage.type)
    }
    // Add captcha token to body
    body.set('captcha', token)
    try {
      const response = await window.Arbolado.fetchAPI('/identificar', { method: 'POST', body })
      const responseData: PlantNetResponse | undefined = await response.json()
      if (responseData) {
        const bestMatchSpecies = responseData.results[0]?.species
        this.selectedSpecies = bestMatchSpecies.scientificNameWithoutAuthor
        this.speciesAutoInput.value = `${bestMatchSpecies?.scientificName} (${bestMatchSpecies?.commonNames.join(', ')})`
        this.speciesAutoInput.classList.remove('is-invalid')
        this.markFields(this.steps.species)
      } else {
        throw new Error('No JSON response from PlantNet')
      }
    } catch (error) {
      console.error(error)
      this.speciesAutoError.classList.add('d-block')
      // Set again so the live region announces it
      this.speciesAutoError.textContent = AddTreeForm.autoSpeciesErrorText
    }
  }

  private rememberData() {
    const idFormData = new FormData(this.steps.id)
    if (idFormData.get('remember') === 'on') {
      if (idFormData.has('code')) localStorage.setItem('code', idFormData.get('code')!.toString())
      localStorage.setItem('latlng', `${this.mapCenter.lat},${this.mapCenter.lng}`)
      if (this.censusSlug) localStorage.setItem('census', this.censusSlug)
      if (idFormData.has('email')) localStorage.setItem('email', idFormData.get('email')!.toString())
      if (idFormData.has('name')) localStorage.setItem('name', idFormData.get('name')!.toString())
      if (idFormData.has('website')) localStorage.setItem('website', idFormData.get('website')!.toString())
    } else {
      localStorage.removeItem('census')
      localStorage.removeItem('latlng')
      localStorage.removeItem('code')
      localStorage.removeItem('email')
      localStorage.removeItem('name')
      localStorage.removeItem('website')
    }
  }

  private toDecimal = (value: FormDataEntryValue) => value.toString().replace(',', '.')

  /**
   * Explains why the API refused to save the tree.
   * @param status - HTTP status of the API's response.
   * @return Text for the alert.
   */
  private static submitErrorText(status: number) {
    switch (status) {
      case 404:
        // The species chosen from the list doesn't exist anymore
        return 'No se pudo guardar el árbol porque la especie elegida ya no está en el listado. Elegí otra o escribila a mano.'
      case 413:
        return 'No se pudo guardar el árbol porque las fotos pesan demasiado. Sacá algunas o usá fotos más livianas e intentá de nuevo.'
      case 422:
        return 'No se pudo guardar el árbol porque algunos datos no son válidos. Revisalos e intentá de nuevo.'
      default:
        return 'No se pudo guardar el árbol por un error del servidor. Intentá de nuevo en unos minutos: los datos que cargaste siguen en el formulario.'
    }
  }

  /** Sends the tree to the API: to `/arboles` for censists, to `/aportes` for contributors. */
  private async submit() {
    const token = await this.captchaToken(this.captchas.submit)
    if (!token) return

    // Species is used in case of automatic or manual input
    let species: string | undefined = undefined
    // SpeciesUrl is used in case of a selection from the species dropdown
    let speciesUrl: string | undefined = undefined
    if (this.autoSpecies) {
      species = this.selectedSpecies ?? ''
    } else if (this.speciesSelect.value === undefined) {
      species = this.speciesManualInput.value
    } else if (this.speciesSelect.value?.url) {
      speciesUrl = this.speciesSelect.value.url
    } else {
      // Species added by users don't have a URL, send their name instead
      species = this.speciesSelect.value?.nombre_cientifico
    }

    const idFormData = new FormData(this.steps.id)
    const locationFormData = new FormData(this.steps.location)
    const dataFormData = new FormData(this.steps.data)

    const body = new FormData()
    if (idFormData.has('code')) body.set('code', idFormData.get('code')!)
    if (idFormData.has('email')) body.set('email', idFormData.get('email')!)
    if (idFormData.has('name')) body.set('name', idFormData.get('name')!)
    if (idFormData.has('website')) body.set('website', idFormData.get('website')!)
    if (locationFormData.has('block')) body.set('block', locationFormData.get('block')!)
    if (locationFormData.has('street')) body.set('street', locationFormData.get('street')!)
    if (locationFormData.has('street-number')) body.set('streetNumber', locationFormData.get('street-number')!)
    if (this.geoInput.value) body.set('coordinates', this.geoInput.value)
    if (species) body.set('species', species)
    if (speciesUrl) body.set('speciesUrl', speciesUrl)
    if (dataFormData.has('height')) body.set('height', this.toDecimal(dataFormData.get('height')!))
    if (dataFormData.has('inclination')) body.set('inclination', dataFormData.get('inclination')!)
    if (dataFormData.has('diameter-trunk')) body.set('diameterTrunk', this.toDecimal(dataFormData.get('diameter-trunk')!))
    if (dataFormData.has('notes')) body.set('notes', dataFormData.get('notes')!)
    if (dataFormData.has('development')) body.set('development', dataFormData.get('development')!)
    if (dataFormData.has('health')) body.set('health', dataFormData.get('health')!)
    if (this.isCensus('cihe')) {
      if (dataFormData.has('place')) body.set('place', dataFormData.get('place')!)
      if (dataFormData.get('diameter-canopy')) body.set('diameterCanopy', this.toDecimal(dataFormData.get('diameter-canopy')!))
      if (dataFormData.get('canopy-height')) body.set('canopyHeight', this.toDecimal(dataFormData.get('canopy-height')!))
      if (dataFormData.get('trunk-height')) body.set('trunkHeight', this.toDecimal(dataFormData.get('trunk-height')!))
      if (dataFormData.has('coverage')) body.set('coverage', dataFormData.get('coverage')!)
      if (dataFormData.has('vitality')) body.set('vitality', dataFormData.get('vitality')!)
    }
    body.set('captcha', token)
    for (const image of this.selectedSpeciesImages) {
      body.append('species-images[]', image.image)
    }
    for (const image of this.selectedImages) {
      body.append('images[]', image)
    }

    // Submit
    const requestUrl = `/${this.personalDataTabGroup.currentTab() === 'code' ? 'arboles' : 'aportes'}`
    let response
    try {
      response = await window.Arbolado.fetchAPI(requestUrl, { method: 'POST', body })
    } catch (error) {
      console.error(error)
      window.Arbolado.alert('danger', `${AddTreeForm.connectionErrorText} Los datos que cargaste siguen en el formulario.`)
      return
    }
    if (response.status === 409) {
      // The email belongs to a census source: they must use their code instead
      await this.goStep(0)
      this.personalDataTabGroup.show('code')
      this.censusEmailError.classList.remove('d-none')
    } else if (response.status === 401) {
      // The census code is no longer valid
      window.Arbolado.alert('danger', 'No se pudo guardar el árbol porque tu código de censista ya no es válido. Revisalo o pedile ayuda a quien coordina el censo.', 0)
      await this.goStep(0)
      this.personalDataTabGroup.show('code')
      this.codeInput.classList.add('is-invalid')
      this.codeInput.focus()
    } else if (!response.ok) {
      window.Arbolado.alert('danger', AddTreeForm.submitErrorText(response.status), 0)
    } else {
      if (this.geoInput.value) {
        const [lat, lng] = this.geoInput.value.split(',').map(Number)
        this.lastTreeCenter = { lat, lng }
      }
      await this.goStep(this.step.index + 1)
      window.Arbolado.dataSource.syncNewTrees()
    }
  }
}
