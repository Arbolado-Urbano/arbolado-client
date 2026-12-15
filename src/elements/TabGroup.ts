/** Shows one of its `[js-tab]` children at a time, switched by the matching `[js-tab-btn]` buttons. */
export default class TabGroup extends HTMLElement {
  /** The tab panels. */
  private tabs!: NodeListOf<Element>
  /** The buttons that open each tab. */
  private tabBtns!: NodeListOf<Element>
  /** Name of the open tab. */
  private current?: string | null
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Finds the tabs and their buttons the first time the element is connected.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.tabs = this.querySelectorAll('[js-tab]')
    this.tabBtns = this.querySelectorAll('[js-tab-btn]')
    this.tabBtns.forEach((tabBtn) => tabBtn.addEventListener('click', () => this.show(tabBtn.getAttribute("js-tab-btn") ?? "")))
    this.current = this.querySelector('[aria-current]')?.getAttribute('js-tab-btn')
  }

  public currentTab() {
    return this.current
  }

  public show(tabName: string) {
    if (!tabName) return
    const currentOpenTab = this.querySelector(`[js-tab="${this.current}"]`)
    this.current = tabName
    const tabBtn = this.querySelector(`[js-tab-btn="${tabName}"]`)
    const tab = this.querySelector(`[js-tab="${tabName}"]`)
    if (!tabBtn || !tab) return
    this.tabs.forEach((tab) => tab.classList.add('d-none'))
    tab.classList.remove('d-none')
    this.tabBtns.forEach((tabBtn) => {
      tabBtn.classList.remove('active')
      tabBtn.removeAttribute('aria-current')
    })
    tabBtn.classList.add('active')
    tabBtn.setAttribute('aria-current', 'page')
    window.Arbolado.emitEvent(tab, 'arbolado:tab/open')
    if (currentOpenTab) window.Arbolado.emitEvent(currentOpenTab, 'arbolado:tab/close')
  }
}