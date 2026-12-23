import AddTreeFormTemplate from './AddTreeForm.html?raw'
import SpeciesImageTemplate from './SpeciesImage.html?raw'
import ImagePreviewTemplate from './ImagePreview.html?raw'

import Arbolado from '../../Arbolado'
import { Database, STORE_KEYS, STORE_NAMES } from '../../Database'
import { type PendingTree } from '../../Outbox'
import PlantNetResponse from '../../types/PlantNetResponse'
import { Source } from '../../types/Source'
import { type Species } from '../../types/Species'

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

/**
 * A tree left unfinished, saved as it's filled so it can be continued if the page is closed (or the browser kills it,
 * as phones do with tabs in the background). Its photos are saved apart, in a `DraftPhotos`.
 */
type Draft = {
  /** When it was last saved, in milliseconds since the epoch. */
  savedAt: number
  /** Step the user was on. */
  step: StepLabel
  /** Tab of the ID step: email or census code. */
  personalTab: string
  /** Whether the ID step's data was kept: only if the user chose to remember it, otherwise it's asked for again. */
  personalData: boolean
  /** Slug of the census code's census. */
  censusSlug?: string
  /** Where the location map starts. */
  mapCenter: { lat: number, lng: number }
  /** The steps' fields, as `[name, value]` pairs like FormData's: checkboxes and radio buttons only when checked. */
  fields: [string, string][]
  /** Chosen location, as "lat,lng". */
  coordinates: string | null
  /** Tab of the species step: manual or automatic. */
  speciesTab: string
  /** Species chosen from the list: null if none, undefined for one that isn't on it. */
  species: Species | null | undefined
  /** Automatically identified species: what the field shows, and its scientific name. */
  autoSpecies: { label: string, name?: string }
}

/** Photos of a draft. */
type DraftPhotos = {
  /** Photos of the tree. */
  images: File[]
  /** Photos for identifying the species, with what each shows. */
  speciesImages: { image: File, type: ImageType }[]
}

/** Multi-step form for adding a tree, shown in a modal. */
export default class AddTreeForm extends HTMLElement {
  private static readonly defaultMapCenter = { lat: -34.618, lng: -58.44 } // BsAs
  /** Error shown when the species could not be identified automatically. */
  private static readonly autoSpeciesErrorText = 'No se pudo identificar la especie de forma automática. Intentá nuevamente con otras fotos o seleccioná la especie de forma manual.'
  /** Error shown when trying to identify the species without a connection. */
  private static readonly identifyOfflineText = 'Sin conexión no se puede identificar la especie. Elegila en "Manual" o esperá a tener conexión para identificarla.'
  /** Alert shown when the captcha fails. */
  private static readonly captchaErrorText = 'No se pudo verificar que no seas un robot. Recargá la página e intentá de nuevo.'
  /** Alert shown when the API can't be reached. */
  private static readonly connectionErrorText = 'No se pudo conectar con el servidor. Revisá tu conexión a internet e intentá de nuevo.'
  /** Alert shown when a request to the API times out. */
  private static readonly timeoutErrorText = 'La conexión está muy lenta y no se pudo completar el envío. Intentá de nuevo cuando tengas mejor señal.'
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
  /** Note telling that the species can't be identified without a connection. */
  private identifyOfflineNote!: HTMLElement
  /** Species dropdown. */
  private speciesSelect!: SpeciesSelect
  /** Wrapper of the free-text species input. */
  private speciesManualWrapper!: HTMLElement
  /** Free-text species input, for species not in the list. */
  private speciesManualInput!: HTMLInputElement
  /** Tree location input. */
  private geoInput!: GeoInput
  /** Captchas, by the request they protect: validating the census code, identifying the species and sending the tree. */
  private captchas!: Record<'code' | 'species' | 'submit' | 'outbox', Captcha>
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
  /** End step's text when the tree was sent. */
  private endSentText!: HTMLElement
  /** End step's text when the tree was kept to be sent later. */
  private endQueuedText!: HTMLElement
  /** UUID of the tree the end step says was kept to be sent later, if any: it says it was sent once it is. */
  private queuedTree?: string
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
  /** Tabs to switch between choosing the species and identifying it. */
  private speciesTabGroup!: TabGroup
  /** Notice offering to continue a tree left unfinished, shown instead of the steps. */
  private draftNotice!: HTMLElement
  /** The notice's text. */
  private draftText!: HTMLElement
  /** The notice's "continue" button. */
  private draftRestoreBtn!: HTMLButtonElement
  /** Whether the saved draft was looked for: only once per page load, as later it's the one being filled. */
  private draftChecked = false
  /** The submission in progress, if any: a second tap on "send" would add the tree twice. */
  private submission?: Promise<void>
  /** Pending draft saves and deletions, run in order so that an old save can't land after a newer one. */
  private draftQueue: Promise<unknown> = Promise.resolve()
  /** Saved draft offered by the notice, until the user chooses. */
  private offeredDraft?: { draft: Draft, photos?: DraftPhotos }
  /** Step of a continued draft to go to once the ID step, shown to ask for the data left out of it, is done. */
  private resumeStep?: number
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
    this.updateIdentifyAvailability = this.updateIdentifyAvailability.bind(this)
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
      outbox: this.querySelector('[js-captcha=outbox]') as Captcha,
    }
    // The outbox sends trees in the background too: it uses the captcha in view, if any
    window.Arbolado.outbox.captchaToken = (loadingIndicator) => this.captchaInView().getToken(loadingIndicator)
    this.endSentText = this.querySelector('[js-end-sent]') as HTMLElement
    this.endQueuedText = this.querySelector('[js-end-queued]') as HTMLElement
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
    this.identifyOfflineNote = this.querySelector('[js-identify-offline]') as HTMLElement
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
    this.speciesTabGroup = this.querySelector('[js-tabgroup=species]') as TabGroup
    this.draftNotice = this.querySelector('[js-draft-notice]') as HTMLElement
    this.draftText = this.querySelector('[js-draft-text]') as HTMLElement
    this.draftRestoreBtn = this.querySelector('[js-draft-restore]') as HTMLButtonElement
    this.modal = this.querySelector('[js-modal]') as Modal

    this.nextBtn.addEventListener('click', async () => await this.goStep(this.step.index + 1))
    this.prevBtn.addEventListener('click', async () => await this.goStep(this.step.index - 1))
    this.resetBtn.addEventListener('click', async () => await this.reset())
    this.identifyBtn.addEventListener('click', this.identifySpecies)
    // Identifying needs the API: tell so while offline
    window.addEventListener('online', this.updateIdentifyAvailability)
    window.addEventListener('offline', this.updateIdentifyAvailability)
    this.updateIdentifyAvailability()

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

    // Phone keyboards and autocorrect can add spaces around the code
    this.codeInput.addEventListener('change', () => { this.codeInput.value = this.codeInput.value.trim() })
    this.speciesImagesInput.addEventListener('change', () => this.processSpeciesImages(this.speciesImagesInput))
    this.speciesImagesCameraInput.addEventListener('change', () => this.processSpeciesImages(this.speciesImagesCameraInput))
    this.imagesInput.addEventListener('change', () => this.processImages(this.imagesInput))
    this.imagesCameraInput.addEventListener('change', () => this.processImages(this.imagesCameraInput))

    this.submitBtn.addEventListener('click', () => {
      if (this.submission) return
      this.submission = this.submit().finally(() => { this.submission = undefined })
    })

    // Once a step was validated, keep its fields' aria-invalid in step with what's shown while they're corrected.
    // Deferred: the custom inputs' own listeners, which clear their .is-invalid, may run after this one
    const refreshInvalid = () => queueMicrotask(() => {
      const stepForm = this.steps[this.step.label]
      if (stepForm.classList.contains('was-validated')) this.markFields(stepForm)
    })
    for (const stepForm of Object.values(this.steps)) {
      stepForm.addEventListener('input', refreshInvalid)
      stepForm.addEventListener('change', refreshInvalid)
      stepForm.addEventListener('change', () => this.saveDraft())
    }
    this.geoInput.addEventListener('change', refreshInvalid)
    this.speciesSelect.addEventListener('arbolado:species/change', refreshInvalid)
    this.geoInput.addEventListener('change', () => this.saveDraft())
    this.speciesSelect.addEventListener('arbolado:species/change', () => this.saveDraft())
    // Text fields only change when they lose the focus: save what's typed when the page is hidden too, as it may be
    // closed then (e.g. switching apps, or opening the camera)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.saveDraft()
    })
    this.modal.addEventListener('arbolado:modal/close', () => this.saveDraft())
    // The tree kept to be sent later was sent in the background: the end step says so instead
    document.addEventListener('arbolado:outbox/sent', ({ detail }) => {
      if (!this.queuedTree || !detail.uuids.includes(this.queuedTree)) return
      this.queuedTree = undefined
      this.endSentText.classList.remove('d-none')
      this.endQueuedText.classList.add('d-none')
    })

    this.modal.addEventListener('arbolado:modal/open', async () => {
      if (this.step.index !== 0 || !this.draftNotice.classList.contains('d-none')) return
      if (!this.draftChecked) {
        this.draftChecked = true
        const saved = await this.loadDraft()
        if (saved) {
          this.offerDraft(saved.draft, saved.photos)
          return
        }
      }
      await this.goToFirstStep()
    })
    this.draftRestoreBtn.addEventListener('click', () => this.closeDraftNotice(true))
    this.querySelector('[js-draft-discard]')!.addEventListener('click', () => this.closeDraftNotice(false))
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
    if (this.step.label === 'id' && index > this.step.index) {
      if (this.personalDataTabGroup.currentTab() === 'code') {
        // If we're moving on from the ID step and the user used a code => validate it
        if (!skipCodeValidation) {
          const token = await this.captchaToken(this.captchas.code)
          if (!token) return
          let response
          try {
            // Opens the census session the trees are sent with
            response = await window.Arbolado.outbox.validateCode(this.codeInput.value, token, this.rememberInput.checked)
          } catch (error) {
            window.Arbolado.logError(error)
            window.Arbolado.alert('danger', AddTreeForm.requestErrorText(error))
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
            window.Arbolado.logError(error)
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
      if (this.resumeStep !== undefined && index > this.step.index) index = this.resumeStep
      this.resumeStep = undefined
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
    this.saveDraft()
  }

  /**
   * Values of the fields of some steps, as `[name, value]` pairs. Photos are left out: they're kept apart.
   *
   * @param stepForms - The steps' forms.
   * @return The fields' names and values.
   */
  private fieldValues(stepForms: HTMLFormElement[]) {
    const fields: [string, string][] = []
    for (const stepForm of stepForms) {
      for (const [name, value] of new FormData(stepForm)) {
        if (typeof value === 'string') fields.push([name, value])
      }
    }
    return fields
  }

  /**
   * Whether anything about the tree was filled in, beyond who adds it: otherwise there's nothing worth continuing.
   *
   * @return Whether there's something to save.
   */
  private hasProgress() {
    if (this.geoInput.value || this.selectedImages.length || this.selectedSpeciesImages.length) return true
    if (this.speciesSelect.value !== null || this.speciesAutoInput.value) return true
    const treeSteps = STEP_LABELS.filter((label) => label !== 'id').map((label) => this.steps[label])
    return this.fieldValues(treeSteps).some(([, value]) => value !== '')
  }

  /**
   * Queues an operation on the saved draft, after the ones pending. Failures are only logged: the draft is a backup,
   * and the form works without it.
   *
   * @param operation - The operation.
   * @return Promise that resolves when it's done.
   */
  private queueDraftOperation(operation: () => Promise<unknown>) {
    this.draftQueue = this.draftQueue.then(operation).catch((error) => window.Arbolado.logError(error))
    return this.draftQueue
  }

  /**
   * Saves the tree being added, if there's anything to save, so it can be continued later. Not while on the ID step
   * or once sent.
   *
   * @param photos - Whether to save the photos too: they only need it when they change.
   */
  private saveDraft(photos = false) {
    if (this.step.index === 0 || this.step.label === 'end' || !this.draftNotice.classList.contains('d-none')) return
    if (!this.hasProgress()) {
      this.deleteDraft()
      return
    }
    // Who adds the tree is only kept if the user chose to remember it: the device may be shared
    const personalData = this.rememberInput.checked
    const stepForms = STEP_LABELS.filter((label) => personalData || label !== 'id').map((label) => this.steps[label])
    const draft: Draft = {
      savedAt: Date.now(),
      step: this.step.label,
      personalTab: this.personalDataTabGroup.currentTab() ?? 'email',
      personalData,
      censusSlug: personalData ? this.censusSlug : undefined,
      mapCenter: this.mapCenter,
      fields: this.fieldValues(stepForms),
      coordinates: this.geoInput.value,
      speciesTab: this.speciesTabGroup.currentTab() ?? 'manual',
      species: this.speciesSelect.value,
      autoSpecies: { label: this.speciesAutoInput.value, name: this.selectedSpecies },
    }
    const draftPhotos: DraftPhotos = {
      images: [...this.selectedImages],
      speciesImages: this.selectedSpeciesImages.map((speciesImage) => ({ ...speciesImage })),
    }
    this.queueDraftOperation(async () => {
      await Database.put(STORE_NAMES.drafts, draft, STORE_KEYS.drafts.addTree)
      if (photos) await Database.put(STORE_NAMES.drafts, draftPhotos, STORE_KEYS.drafts.addTreePhotos)
    })
  }

  /**
   * Deletes the saved draft, if any.
   *
   * @return Promise that resolves when it's deleted.
   */
  private deleteDraft() {
    return this.queueDraftOperation(() => Promise.all([
      Database.delete(STORE_NAMES.drafts, STORE_KEYS.drafts.addTree),
      Database.delete(STORE_NAMES.drafts, STORE_KEYS.drafts.addTreePhotos),
    ]))
  }

  /**
   * Reads the saved draft, if any.
   *
   * @return The draft and its photos, or undefined if there's none or it can't be read.
   */
  private async loadDraft() {
    try {
      await this.draftQueue
      const draft = await Database.get<Draft>(STORE_NAMES.drafts, STORE_KEYS.drafts.addTree)
      if (!draft) return
      const photos = await Database.get<DraftPhotos>(STORE_NAMES.drafts, STORE_KEYS.drafts.addTreePhotos)
      return { draft, photos }
    } catch (error) {
      window.Arbolado.logError(error)
    }
  }

  /**
   * Offers to continue a saved draft, showing the notice instead of the steps.
   *
   * @param draft - The draft.
   * @param photos - Its photos.
   */
  private offerDraft(draft: Draft, photos?: DraftPhotos) {
    this.offeredDraft = { draft, photos }
    const savedAt = new Date(draft.savedAt)
    const date = savedAt.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })
    const time = savedAt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    const personalDataText = draft.personalData ? '' : ' Vas a tener que volver a ingresar tus datos.'
    this.draftText.textContent = `Tenés un árbol sin terminar, guardado el ${date} a las ${time}.${personalDataText} ¿Querés continuarlo?`
    STEP_LABELS.forEach((label) => this.steps[label].classList.add('d-none'))
    this.nextBtn.classList.add('d-none')
    this.prevBtn.classList.add('d-none')
    this.draftNotice.classList.remove('d-none')
    this.draftRestoreBtn.focus()
  }

  /**
   * Hides the draft notice, continuing the draft or discarding it, and moves the focus to the step then shown.
   *
   * @param restore - Whether to continue the draft (true) or discard it (false).
   */
  private async closeDraftNotice(restore: boolean) {
    const offered = this.offeredDraft
    this.offeredDraft = undefined
    this.draftNotice.classList.add('d-none')
    // The button pressed is gone: keep the focus in the dialog
    this.querySelector<HTMLElement>('[js-dialog]')?.focus()
    if (restore && offered) {
      await this.restoreDraft(offered.draft, offered.photos)
    } else {
      // Queued before anything the new start saves: no need to wait for it
      this.deleteDraft()
      await this.goToFirstStep()
    }
  }

  /**
   * Fills the form with a saved draft and goes to the step it was on.
   *
   * @param draft - The draft.
   * @param photos - Its photos.
   */
  private async restoreDraft(draft: Draft, photos?: DraftPhotos) {
    this.personalDataTabGroup.show(draft.personalTab)
    this.speciesTabGroup.show(draft.speciesTab)
    this.restoreFields(draft.fields)
    this.censusSlug = draft.censusSlug
    this.mapCenter = draft.mapCenter
    this.speciesSelect.setValue(draft.species)
    this.speciesAutoInput.value = draft.autoSpecies.label
    this.selectedSpecies = draft.autoSpecies.name
    if (draft.coordinates) {
      const [lat, lng] = draft.coordinates.split(',').map(Number)
      this.geoInput.setValue({ lat, lng })
    }
    if (photos) {
      this.selectedImages = photos.images
      this.selectedSpeciesImages = photos.speciesImages
      this.setSpeciesImagesDisabled(this.selectedSpeciesImages.length >= 5)
      this.renderImages()
      this.renderSpeciesImages()
    }
    if (draft.personalData) {
      // The code was validated when the draft was started
      await this.goStep(STEP_LABELS.indexOf(draft.step), true)
    } else {
      // Ask again for who adds the tree, then go on where the user left
      this.resumeStep = STEP_LABELS.indexOf(draft.step)
      await this.goStep(0)
    }
  }

  /**
   * Sets the steps' fields to saved values, leaving empty those without one. Checkboxes are clicked, so that their listeners run (e.g. the empty planter
   * switch disables the species list).
   *
   * @param fields - The fields' names and values, as `[name, value]` pairs.
   */
  private restoreFields(fields: [string, string][]) {
    for (const stepForm of Object.values(this.steps)) {
      const inputs = stepForm.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input[name], textarea[name], select[name]')
      for (const input of inputs) {
        if (input.type === 'file' || input.disabled) continue
        if (input instanceof HTMLInputElement && (input.type === 'checkbox' || input.type === 'radio')) {
          const checked = fields.some(([name, value]) => name === input.name && value === input.value)
          if (input.type === 'checkbox' && input.checked !== checked) input.click()
          else input.checked = checked
        } else {
          input.value = fields.find(([name]) => name === input.name)?.[1] ?? ''
        }
      }
    }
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
   * The captcha the user can see, where they can solve a challenge: one in the open form's current step or in its
   * pending trees. With the form closed, the submit one: it runs, but a challenge waits until the form is opened.
   *
   * @return The captcha.
   */
  private captchaInView() {
    const inView = this.modal.open ? Object.values(this.captchas).find((captcha) => !captcha.closest('.d-none')) : undefined
    return inView ?? this.captchas.submit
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
      window.Arbolado.logError(error)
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
   * Adds or removes one of the ids an element's aria-describedby points to, keeping the others.
   *
   * @param target - The described element.
   * @param id - The describing element's id.
   * @param add - Whether to add it (true) or remove it (false).
   */
  private static toggleDescription(target: HTMLElement, id: string, add: boolean) {
    const describedBy = new Set(target.getAttribute('aria-describedby')?.split(' ').filter(Boolean))
    if (add) describedBy.add(id)
    else describedBy.delete(id)
    if (describedBy.size) target.setAttribute('aria-describedby', [...describedBy].join(' '))
    else target.removeAttribute('aria-describedby')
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
      if (feedback) AddTreeForm.toggleDescription(target, feedback.id, isInvalid)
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
    this.saveDraft(true)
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

  /** Shows the species photos, each with what it shows and a button to remove it. */
  private renderSpeciesImages() {
    this.speciesImagesPreviews.innerHTML = ''
    for (let index = 0; index < this.selectedSpeciesImages.length; index++) {
      const selectedImage = this.selectedSpeciesImages[index]
      const imageFile = selectedImage.image
      const speciesImageWrapper = window.Arbolado.loadTemplate(SpeciesImageTemplate) as HTMLLIElement
      const speciesImage = speciesImageWrapper.querySelector('[js-species-image]') as HTMLImageElement
      speciesImage.src = URL.createObjectURL(imageFile)
      speciesImageWrapper.querySelector('[js-image-types]')?.setAttribute('aria-label', `Qué muestra la foto ${index + 1}`)
      // Each photo gets its own radio group, and IDs for the labels
      for (const typeInput of speciesImageWrapper.querySelectorAll<HTMLInputElement>('input[type=radio]')) {
        const id = `image-type-${typeInput.value}-${index}`
        speciesImageWrapper.querySelector(`[for='${typeInput.id}']`)?.setAttribute('for', id)
        typeInput.id = id
        typeInput.name = `image-type-${index}`
        typeInput.checked = typeInput.value === selectedImage.type
        typeInput.addEventListener('change', () => {
          if (!typeInput.checked) return
          selectedImage.type = typeInput.value as ImageType
          this.saveDraft(true)
        })
      }
      speciesImageWrapper.querySelector('[js-remove]')?.addEventListener('click', () => {
        this.selectedSpeciesImages.splice(index, 1)
        this.setSpeciesImagesDisabled(false)
        this.renderSpeciesImages()
        this.saveDraft(true)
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
    this.saveDraft(true)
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
        this.saveDraft(true)
      })
      this.imagesPreviews.append(imageWrapper)
    }
  }

  /**
   * Identifies the species from the chosen photos with the API, showing an error if there are none or it fails.
   */
  private async identifySpecies() {
    this.speciesAutoError.classList.remove('d-block')
    if (!navigator.onLine) {
      this.showSpeciesAutoError(AddTreeForm.identifyOfflineText)
      return
    }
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
    let response
    try {
      response = await window.Arbolado.uploadAPI('/identificar', body, { loadingText: 'Identificando la especie' })
    } catch (error) {
      window.Arbolado.logError(error)
      this.showSpeciesAutoError(AddTreeForm.requestErrorText(error))
      return
    }
    try {
      const responseData: PlantNetResponse | undefined = await response.json()
      if (responseData) {
        const bestMatchSpecies = responseData.results[0]?.species
        this.selectedSpecies = bestMatchSpecies.scientificNameWithoutAuthor
        this.speciesAutoInput.value = `${bestMatchSpecies?.scientificName} (${bestMatchSpecies?.commonNames.join(', ')})`
        this.speciesAutoInput.classList.remove('is-invalid')
        this.markFields(this.steps.species)
        this.saveDraft()
      } else {
        throw new Error('No JSON response from PlantNet')
      }
    } catch (error) {
      window.Arbolado.logError(error)
      this.showSpeciesAutoError(AddTreeForm.autoSpeciesErrorText)
    }
  }

  /**
   * Marks the "identify" button as unavailable while offline, with a note telling why. It stays focusable, so that
   * validation can still send the focus to it, and pressing it explains the reason again.
   */
  private updateIdentifyAvailability() {
    const offline = !navigator.onLine
    this.identifyOfflineNote.classList.toggle('d-none', !offline)
    AddTreeForm.toggleDescription(this.identifyBtn, this.identifyOfflineNote.id, offline)
    if (offline) {
      this.identifyBtn.setAttribute('aria-disabled', 'true')
    } else {
      this.identifyBtn.removeAttribute('aria-disabled')
      // The reason it failed is no longer true
      if (this.speciesAutoError.textContent === AddTreeForm.identifyOfflineText) this.speciesAutoError.classList.remove('d-block')
    }
  }

  /**
   * Shows why the species couldn't be identified automatically.
   *
   * @param text - The error message.
   */
  private showSpeciesAutoError(text: string) {
    this.speciesAutoError.classList.add('d-block')
    // Set again so the live region announces it
    this.speciesAutoError.textContent = text
  }

  /**
   * Explains why a request to the API failed before getting a response.
   *
   * @param error - Error thrown by the request.
   * @return Text for the alert.
   */
  private static requestErrorText(error: unknown) {
    return Arbolado.isTimeout(error) ? AddTreeForm.timeoutErrorText : AddTreeForm.connectionErrorText
  }

  /**
   * Remembers the ID step's data on the device, or forgets it, as the user chose with "Recordar datos".
   */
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
      // A remembered code had a long session open: close it, on a shared device the next person could use it
      if (localStorage.getItem('code')) window.Arbolado.outbox.closeSession()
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
      case 401:
        // The session opened for the code didn't let it send the tree
        return 'No se pudo guardar el árbol porque el servidor no aceptó tu código de censista. Pedile ayuda a quien coordina el censo.'
      case 404:
        // The species chosen from the list doesn't exist anymore
        return 'No se pudo guardar el árbol porque la especie elegida ya no está en el listado. Elegí otra o escribila a mano.'
      case 409:
        // Another censist already sent a tree with the same UUID: sending it again gives it a new one
        return 'No se pudo guardar el árbol por un error al identificarlo. Intentá de nuevo: los datos que cargaste siguen en el formulario.'
      case 413:
        return 'No se pudo guardar el árbol porque las fotos pesan demasiado. Sacá algunas o usá fotos más livianas e intentá de nuevo.'
      case 422:
        return 'No se pudo guardar el árbol porque algunos datos no son válidos. Revisalos e intentá de nuevo.'
      default:
        return 'No se pudo guardar el árbol por un error del servidor. Intentá de nuevo en unos minutos: los datos que cargaste siguen en el formulario.'
    }
  }

  /**
   * Sends the tree to the API: to `/arboles` for censists, to `/aportes` for contributors. It's kept on the device
   * first (see Outbox): if it can't be sent now, it's sent later on its own. If the API refuses it, it's not kept, and
   * the form shows why, so that the user can fix it.
   */
  private async submit() {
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
    const censist = this.personalDataTabGroup.currentTab() === 'code'
    const files: [string, File][] = [
      ...this.selectedSpeciesImages.map(({ image }): [string, File] => ['species-images[]', image]),
      ...this.selectedImages.map((image): [string, File] => ['images[]', image]),
    ]
    const tree: PendingTree = {
      uuid: crypto.randomUUID(),
      path: censist ? '/arboles' : '/aportes',
      fields: [...body].filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
      files,
      code: censist ? this.codeInput.value : undefined,
      remember: this.rememberInput.checked,
      savedAt: Date.now(),
      summary: this.treeSummary(files.length),
    }
    const outbox = window.Arbolado.outbox
    try {
      await outbox.add(tree)
    } catch (error) {
      window.Arbolado.logError(error)
      window.Arbolado.alert('danger', 'No se pudo guardar el árbol en este dispositivo. Intentá de nuevo: los datos que cargaste siguen en el formulario.', 0)
      return
    }
    const results = await outbox.flush({ loadingIndicator: true, loadingText: 'Enviando el árbol' })
    const result = results.get(tree.uuid) ?? { status: 'queued' }
    // Trees kept from before go in the same run: the end step only tells about this one
    const othersSent = [...results].filter(([uuid, { status }]) => uuid !== tree.uuid && status === 'sent').length
    if (othersSent) {
      window.Arbolado.alert('success', othersSent === 1
        ? 'También se envió 1 árbol que estaba pendiente.'
        : `También se enviaron ${othersSent} árboles que estaban pendientes.`)
    }

    if (result.status === 'sent' || result.status === 'queued') {
      if (this.geoInput.value) {
        const [lat, lng] = this.geoInput.value.split(',').map(Number)
        this.lastTreeCenter = { lat, lng }
      }
      this.endSentText.classList.toggle('d-none', result.status !== 'sent')
      this.endQueuedText.classList.toggle('d-none', result.status === 'sent')
      this.queuedTree = result.status === 'queued' ? tree.uuid : undefined
      this.deleteDraft()
      await this.goStep(this.step.index + 1)
      return
    }

    // It wasn't sent and won't be as it is: the user fixes it in the form and sends it again
    await outbox.remove(tree.uuid)
    if (result.status === 'captcha') {
      // A challenge for the user prompts them on its own
      if (result.failed) window.Arbolado.alert('danger', AddTreeForm.captchaErrorText)
    } else if (result.reason === 409 && tree.path === '/aportes') {
      // The email belongs to a census source: they must use their code instead
      await this.goStep(0)
      this.personalDataTabGroup.show('code')
      this.censusEmailError.classList.remove('d-none')
    } else if (result.reason === 'code') {
      // The census code is no longer valid
      window.Arbolado.alert('danger', 'No se pudo guardar el árbol porque tu código de censista ya no es válido. Revisalo o pedile ayuda a quien coordina el censo.', 0)
      await this.goStep(0)
      this.personalDataTabGroup.show('code')
      this.codeInput.classList.add('is-invalid')
      this.codeInput.focus()
    } else {
      window.Arbolado.alert('danger', AddTreeForm.submitErrorText(result.reason), 0)
    }
  }

  /**
   * Describes the tree being sent, for the list of trees waiting to be sent.
   *
   * @param photos - Number of photos sent with it.
   * @return The description, as `[label, value]` pairs.
   */
  private treeSummary(photos: number) {
    const summary: [string, string][] = []
    let species: string | undefined
    if (this.autoSpecies) species = this.speciesAutoInput.value
    else if (this.speciesSelect.value === undefined) species = this.speciesManualInput.value
    else if (this.speciesSelect.value) {
      const { nombre_comun: common, nombre_cientifico: scientific } = this.speciesSelect.value
      species = common ? `${common} (${scientific})` : scientific
    }
    if (species) summary.push(['Especie', species])
    const location = new FormData(this.steps.location)
    const address = [location.get('street'), location.get('street-number')].filter(Boolean).join(' ')
    if (address) summary.push(['Dirección', address])
    if (location.get('block')) summary.push(['Manzana', location.get('block')!.toString()])
    if (this.geoInput.value) summary.push(['Coordenadas', this.geoInput.value.replace(',', ', ')])
    if (photos) summary.push(['Fotos', photos.toString()])
    return summary
  }
}
