/**
 * Modal window: a `<dialog js-dialog>` child covering the viewport, whose `[js-modal-content]` holds the actual content.
 * Opened by `[js-modal-open="<name>"]` buttons anywhere in the page and closed by its `[js-modal-close]` buttons,
 * by clicking outside the content or with Escape.
 *
 * The dialog is modal: it goes to the top layer and the rest of the page is inert. Whatever has to show on top of it
 * goes in the top layer too, after it (the loader, captcha and alerts are popovers). To be usable it must also be
 * inside it, as Arbolado's raiseAlerts does with the alerts.
 *
 * Opening it adds a history entry with the same URL, so that going back closes it. Closing it any other way goes back
 * to remove that entry. Navigating from an open modal replaces its entry (see Arbolado's pushHistory).
 */
export default class Modal extends HTMLElement {
  /** Counter for the history entries' IDs. */
  private static historyCount = 0
  /** Dialogs of the open modals, in the order they opened. */
  private static openDialogs: HTMLDialogElement[] = []
  /** Name of the modal, from the `js-modal` attribute. Matches its open buttons. */
  private label!: string
  /** The dialog element. */
  private dialog!: HTMLDialogElement
  /** Element holding the content: clicks outside of it close the modal. */
  private contentElement!: HTMLElement
  /** Whether the modal is open (or opening). The dialog stays open until the hide transition ends. */
  private isOpen = false
  /** Whether the last pointer press started outside the content, so that drags out of it don't close the modal. */
  private pressedOutside = true
  /** ID of the history entry added when the modal was last opened. */
  private historyId = ''
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Binds the handlers.
   */
  constructor() {
    super()
    this.hide = this.hide.bind(this)
    this.show = this.show.bind(this)
    this.handleOpenClick = this.handleOpenClick.bind(this)
    this.handlePointerDown = this.handlePointerDown.bind(this)
    this.handleClick = this.handleClick.bind(this)
    this.handleCancel = this.handleCancel.bind(this)
    this.handleClose = this.handleClose.bind(this)
    this.handlePopState = this.handlePopState.bind(this)
  }

  /**
   * Listens to the open buttons and the history and, the first time the element is connected, finds the dialog and
   * wires up its buttons.
   */
  connectedCallback() {
    // Delegated, so open buttons rendered later (e.g. by other elements) work too. Removed on disconnect
    document.addEventListener('click', this.handleOpenClick)
    window.addEventListener('popstate', this.handlePopState)
    if (this.initialized) return
    this.initialized = true
    this.dialog = this.querySelector('[js-dialog]') as HTMLDialogElement
    this.contentElement = this.querySelector('[js-modal-content]') as HTMLElement
    this.label = this.getAttribute('js-modal') ?? ''
    this.querySelectorAll('[js-modal-close]').forEach((closeBtn) => closeBtn.addEventListener('click', () => this.hide()))
    this.dialog.addEventListener('pointerdown', this.handlePointerDown)
    this.dialog.addEventListener('click', this.handleClick)
    this.dialog.addEventListener('cancel', this.handleCancel)
    this.dialog.addEventListener('close', this.handleClose)
  }

  /**
   * Stops listening to the open buttons and the history and closes the modal when the element leaves the page.
   */
  disconnectedCallback() {
    document.removeEventListener('click', this.handleOpenClick)
    window.removeEventListener('popstate', this.handlePopState)
    this.hide()
  }

  /**
   * The dialog of the modal on top, the only part of the page that isn't inert.
   *
   * @return The dialog, or undefined if no modal is open.
   */
  static get topDialog() {
    return Modal.openDialogs.filter((dialog) => dialog.open && dialog.isConnected).pop()
  }

  /**
   * Whether the modal is open.
   *
   * @return True from the moment it starts opening until it starts closing.
   */
  get open() {
    return this.isOpen
  }

  /**
   * Opens the modal, adding a history entry, and emits `arbolado:modal/open` once the dialog is displayed (and has a
   * size).
   */
  show() {
    if (this.isOpen) return
    this.isOpen = true
    this.historyId = `${this.label}-${++Modal.historyCount}`
    history.pushState({ modal: this.historyId }, '', window.location.href)
    this.dialog.classList.remove('hiding')
    this.dialog.showModal()
    Modal.openDialogs.push(this.dialog)
    // Alerts stay on top, usable, rather than inert behind the modal
    window.Arbolado.raiseAlerts()
    // Force a reflow so the transition runs from the hidden state
    void this.dialog.offsetHeight
    this.dialog.classList.add('show')
    // Focus the dialog itself rather than its first control (what showModal() does)
    this.dialog.focus()
    window.Arbolado.hideBodyScroll()
    window.Arbolado.callOnEscPush(this.hide)
    window.Arbolado.emitEvent(this, 'arbolado:modal/open')
  }

  /**
   * Closes the modal, emitting `arbolado:modal/close`, and goes back if its history entry is still the current one.
   * The dialog itself closes when the hide transition ends.
   */
  hide() {
    if (!this.isOpen) return
    this.isOpen = false
    window.Arbolado.showBodyScroll()
    window.Arbolado.callOnEscRemove(this.hide)
    this.dialog.classList.add('hiding')
    this.dialog.classList.remove('show')
    // Already closed if the browser closed it on its own (see handleClose)
    if (this.dialog.open && this.hasTransition()) {
      const handleTransitionEnd = (event: TransitionEvent) => {
        // Ignore transitions bubbling up from the content
        if (event.target !== this.dialog) return
        this.dialog.removeEventListener('transitionend', handleTransitionEnd)
        this.finishHiding()
      }
      this.dialog.addEventListener('transitionend', handleTransitionEnd)
    } else {
      this.finishHiding()
    }
    if (history.state?.modal === this.historyId) history.back()
    window.Arbolado.emitEvent(this, 'arbolado:modal/close')
  }

  /**
   * Closes the dialog once hidden, unless the modal was opened again in the meantime.
   */
  private finishHiding() {
    if (this.isOpen) return
    this.dialog.classList.remove('hiding')
    if (this.dialog.open) this.dialog.close()
    Modal.openDialogs = Modal.openDialogs.filter((dialog) => dialog !== this.dialog)
    // Out of the closed dialog, where they'd be hidden
    window.Arbolado.raiseAlerts()
  }

  /**
   * Whether the dialog animates when shown or hidden.
   *
   * @return True if it has a transition with a duration.
   */
  private hasTransition() {
    const durations = getComputedStyle(this.dialog).transitionDuration.split(',')
    return durations.some((duration) => parseFloat(duration) > 0)
  }

  /**
   * Opens the modal when one of its open buttons is clicked.
   *
   * @param event - Click anywhere in the document.
   */
  private handleOpenClick(event: MouseEvent) {
    const target = event.target as Element | null
    if (target?.closest?.(`[js-modal-open="${this.label}"]`)) this.show()
  }

  /**
   * Records whether a press started outside the content.
   *
   * @param event - Pointer press inside the dialog.
   */
  private handlePointerDown(event: PointerEvent) {
    this.pressedOutside = this.isOutside(event.target)
  }

  /**
   * Whether an event happened on the backdrop: outside the content and outside the popovers shown over it from inside
   * the dialog (alerts, captcha).
   *
   * @param target - The event's target.
   * @return True if it's on the backdrop.
   */
  private isOutside(target: EventTarget | null) {
    const element = target as Element
    return !this.contentElement.contains(element) && !element.closest?.('[popover]')
  }

  /**
   * Closes the modal on clicks outside the content (on the backdrop).
   *
   * @param event - Click inside the dialog.
   */
  private handleClick(event: MouseEvent) {
    if (this.isOutside(event.target) && this.pressedOutside) this.hide()
    this.pressedOutside = true
  }

  /**
   * Closes the modal with its transition when the browser asks to (e.g. Android's back gesture), instead of letting
   * the dialog close at once. Escape doesn't get here: Arbolado's Escape handler takes it first.
   *
   * @param event - The dialog's cancel event.
   */
  private handleCancel(event: Event) {
    event.preventDefault()
    this.hide()
  }

  /**
   * Closes the modal when going back (or forth) leaves its history entry.
   */
  private handlePopState() {
    if (this.isOpen && history.state?.modal !== this.historyId) this.hide()
  }

  /**
   * Keeps the modal in sync if the dialog closes without it, as browsers do when a page cancels close requests
   * too often.
   */
  private handleClose() {
    this.hide()
  }
}
