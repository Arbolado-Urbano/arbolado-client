import OutboxListTemplate from './OutboxList.html?raw'
import OutboxTreeTemplate from './OutboxTree.html?raw'

import { type PendingTree, type SendResult } from '../../Outbox'

/**
 * Trees waiting to be sent, read-only, in a section that opens and closes. Each one can be discarded, or sent again
 * if the API refused it. Its buttons are unavailable while the trees are being sent. Hidden while there are none. A captcha inside it (`arbolado-captcha`) is moved into the
 * section: the outbox uses it to open the census session when sending from here.
 */
export default class OutboxList extends HTMLElement {
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false
  /** The section that opens and closes. */
  private details!: HTMLDetailsElement
  /** Its title, with the number of trees. */
  private heading!: HTMLElement
  /** Text telling when the trees are sent. */
  private status!: HTMLElement
  /** The trees. */
  private list!: HTMLUListElement
  /** Renders in progress, to drop a render that finishes after a newer one. */
  private renders = 0

  /**
   * Binds the handlers.
   */
  constructor() {
    super()
    this.render = this.render.bind(this)
    this.renderStatus = this.renderStatus.bind(this)
  }

  /** The buttons that send or discard trees. */
  private get buttons() {
    return this.querySelectorAll<HTMLButtonElement>('[js-outbox-send], [js-tree-retry], [js-tree-discard]')
  }

  /**
   * Renders the template and follows the outbox the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    const captcha = this.querySelector('arbolado-captcha')
    this.innerHTML = OutboxListTemplate
    if (captcha) this.querySelector('[js-outbox-captcha]')?.append(captcha)
    this.details = this.querySelector('[js-outbox-details]') as HTMLDetailsElement
    this.heading = this.querySelector('[js-outbox-title]') as HTMLElement
    this.status = this.querySelector('[js-outbox-status]') as HTMLElement
    this.list = this.querySelector('[js-outbox-list]') as HTMLUListElement
    this.querySelector('[js-outbox-send]')?.addEventListener('click', async () => {
      if (window.Arbolado.outbox.sending) return
      OutboxList.report(await window.Arbolado.outbox.flush({ loadingIndicator: true, loadingText: 'Enviando los árboles' }))
    })
    document.addEventListener('arbolado:outbox/change', this.render)
    document.addEventListener('arbolado:outbox/sending', this.renderStatus)
    window.addEventListener('online', this.renderStatus)
    window.addEventListener('offline', this.renderStatus)
    this.render()
  }

  /**
   * Shows the trees waiting to be sent, or hides the element if there are none.
   *
   * @return Promise that resolves once rendered.
   */
  async render() {
    const render = ++this.renders
    let trees: PendingTree[]
    try {
      trees = await window.Arbolado.outbox.list()
    } catch (error) {
      window.Arbolado.logError(error)
      return
    }
    if (render !== this.renders) return
    this.classList.toggle('d-none', !trees.length)
    this.heading.textContent = trees.length === 1 ? '1 árbol sin enviar' : `${trees.length} árboles sin enviar`
    this.list.replaceChildren(...trees.map((tree) => this.renderTree(tree)))
    this.renderStatus()
  }

  /**
   * Tells whether the trees are being sent, or when they will be: depends on the connection. Makes the buttons
   * unavailable while they're being sent. They stay focusable, so that the focus isn't lost.
   */
  private renderStatus() {
    const sending = window.Arbolado.outbox.sending
    let text = 'No hay conexión: se van a enviar solos cuando vuelva, mientras tengas el mapa abierto.'
    if (sending) text = 'Enviando los árboles…'
    else if (navigator.onLine) text = 'Se envían solos mientras tengas el mapa abierto con conexión.'
    // It's announced: only when it changes
    if (this.status.textContent !== text) this.status.textContent = text
    for (const button of this.buttons) {
      if (sending) button.setAttribute('aria-disabled', 'true')
      else button.removeAttribute('aria-disabled')
    }
  }

  /**
   * Renders a tree.
   *
   * @param tree - The tree.
   * @return Its list item.
   */
  private renderTree(tree: PendingTree) {
    const item = (window.Arbolado.loadTemplate(OutboxTreeTemplate) as DocumentFragment).firstElementChild as HTMLLIElement
    const title = item.querySelector('[js-tree-title]') as HTMLElement
    const savedAt = new Date(tree.savedAt)
    const date = savedAt.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' })
    const time = savedAt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    title.id = `outbox-tree-${tree.uuid}`
    title.textContent = `Cargado el ${date} a las ${time}`
    const data = item.querySelector('[js-tree-data]') as HTMLDListElement
    for (const [label, value] of tree.summary) {
      const term = document.createElement('dt')
      term.textContent = label
      const description = document.createElement('dd')
      description.textContent = value
      data.append(term, description)
    }
    const error = item.querySelector('[js-tree-error]') as HTMLElement
    const retryBtn = item.querySelector('[js-tree-retry]') as HTMLButtonElement
    const discardBtn = item.querySelector('[js-tree-discard]') as HTMLButtonElement
    // The buttons say which tree they act on, and why it wasn't sent
    const describedBy = [title.id]
    if (tree.error) {
      error.id = `outbox-tree-error-${tree.uuid}`
      error.textContent = `No se envió: ${tree.error}`
      error.classList.remove('d-none')
      retryBtn.classList.remove('d-none')
      describedBy.push(error.id)
    }
    retryBtn.setAttribute('aria-describedby', describedBy.join(' '))
    discardBtn.setAttribute('aria-describedby', describedBy.join(' '))
    retryBtn.addEventListener('click', async () => {
      if (window.Arbolado.outbox.sending) return
      this.keepFocus()
      OutboxList.report(await window.Arbolado.outbox.retry(tree.uuid))
    })
    discardBtn.addEventListener('click', async () => {
      // It might be sent while it's discarded
      if (window.Arbolado.outbox.sending) return
      if (!window.confirm('¿Descartás este árbol? No se va a enviar y se borra de este dispositivo.')) return
      this.keepFocus()
      try {
        await window.Arbolado.outbox.remove(tree.uuid)
      } catch (error) {
        window.Arbolado.logError(error)
        window.Arbolado.alert('danger', 'No se pudo descartar el árbol. Intentá de nuevo.')
      }
    })
    return item
  }

  /** Moves the focus to the section's title, as the button pressed is about to go away. */
  private keepFocus() {
    this.details.querySelector('summary')?.focus()
  }

  /**
   * Tells the user how sending the trees went, when they asked for it.
   *
   * @param results - What happened to each tree.
   */
  private static report(results: Map<string, SendResult>) {
    const statuses = [...results.values()]
    if (!statuses.length) return
    if (statuses.every(({ status }) => status === 'sent')) {
      window.Arbolado.alert('success', statuses.length === 1 ? 'Se envió el árbol.' : 'Se enviaron los árboles.')
    } else if (statuses.some((result) => result.status === 'captcha' && !result.failed)) {
      // The captcha prompts the user on its own
    } else if (statuses.some((result) => result.status === 'captcha')) {
      window.Arbolado.alert('danger', 'No se pudo verificar que no seas un robot. Recargá la página e intentá de nuevo.')
    } else if (statuses.some(({ status }) => status === 'queued')) {
      window.Arbolado.alert('danger', 'No se pudieron enviar los árboles ahora. Se van a volver a intentar solos.')
    } else {
      window.Arbolado.alert('danger', 'El servidor no aceptó algunos árboles: el motivo está en cada uno.')
    }
  }
}
