import LoaderTemplate from './Loader.html?raw'

/** Global loading indicator, shown while `arbolado:loading` says something is loading. */
export default class Loader extends HTMLElement {
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Renders the template and starts listening for loading changes the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = LoaderTemplate
    document.addEventListener('arbolado:loading', (event) => {
      if (event.detail.loading) this.show()
      else this.hide()
    })
  }

  show() {
    this.classList.add('active')
    this.setAttribute('aria-hidden', 'false')
  }

  hide() {
    this.classList.remove('active')
    this.setAttribute('aria-hidden', 'true')
  }
}