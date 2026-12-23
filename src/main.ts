import { ArboladoEventMap } from './types/Events'

import Arbolado from './Arbolado'

import Loader from './elements/Loader/Loader'
import MapElement from './elements/MapElement/MapElement'
import SearchForm from './elements/SearchForm/SearchForm'
import TreeDrawer from './elements/TreeDrawer/TreeDrawer'
import TreeList from './elements/TreeList/TreeList'
import SpeciesSelect from './elements/SpeciesSelect/SpeciesSelect'
import AddressLookup from './elements/AddressLookup/AddressLookup'
import GeoInput from './elements/GeoInput/GeoInput'
import AddTreeForm from './elements/AddTreeForm/AddTreeForm'
import Captcha from './elements/Captcha'
import Alert from './elements/Alert/Alert'
import TabGroup from './elements/TabGroup'
import GeoBtn from './elements/GeoBtn/GeoBtn'
import Modal from './elements/Modal'
import Icon from './elements/Icon'
import ConnectionStatus from './elements/ConnectionStatus/ConnectionStatus'
import OutboxList from './elements/OutboxList/OutboxList'
import OutboxBadge from './elements/OutboxBadge/OutboxBadge'
import { showActiveFilters } from './filtersIndicator'

declare global {
  interface Window {
    Arbolado: Arbolado,
    turnstile: Turnstile.Turnstile,
    ios?: { getCurrentPosition: () => void }
  }
  interface HTMLElementEventMap extends ArboladoEventMap { }
  interface DocumentEventMap extends ArboladoEventMap { }
}

window.Arbolado = new Arbolado()
// Report uncaught errors to the API, and send the ones kept from before
window.Arbolado.errors.start()

// Define custom elements. Icon, Modal and Captcha go first: other elements render them in their templates
customElements.define('arbolado-icon', Icon)
customElements.define('arbolado-modal', Modal)
customElements.define('arbolado-captcha', Captcha)
customElements.define('arbolado-loader', Loader)
customElements.define('arbolado-outbox', OutboxList)
customElements.define('arbolado-outbox-badge', OutboxBadge)
customElements.define('arbolado-form', SearchForm)
customElements.define('arbolado-species-select', SpeciesSelect)
customElements.define('arbolado-geo-input', GeoInput)
customElements.define('arbolado-add-tree-form', AddTreeForm)
customElements.define('arbolado-alert', Alert)
customElements.define('arbolado-tab-group', TabGroup)
customElements.define('arbolado-tree-list', TreeList)
customElements.define('arbolado-connection-status', ConnectionStatus)

// Send the trees left waiting, now that the form that gets their captchas is defined
window.Arbolado.outbox.start()

// Keep the app's files on the device, so it opens without a connection (see src/serviceWorker/sw.ts). Once the page
// has loaded, not to compete with it on slow connections. Not in development, where Vite serves the files
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(window.Arbolado.logError))
}

window.Arbolado.ready(() => {
  // Mark the filters button while there are filters applied. Before loading the source from the URL, which filters
  const filtersBtn = document.querySelector('[js-filters-btn]') as HTMLButtonElement
  document.addEventListener('arbolado:search', ({ detail }) => showActiveFilters(filtersBtn, detail.filters))

  // Check to see if a source is selected on the URL
  window.Arbolado.loadSourceFromURL()
  const mapElement = document.querySelector('[js-arbolado-map]') as MapElement
  const treeDrawer = document.querySelector('[js-tree-drawer]') as TreeDrawer
  const addressLookup = document.querySelector('[js-address-lookup]') as AddressLookup
  const treeList = document.querySelector('[js-tree-list]') as TreeList
  const treeListModal = document.querySelector('[js-modal="tree-list"]') as Modal
  customElements.define('arbolado-map', MapElement)
  mapElement.addEventListener('arbolado:map/loaded', () => {
    mapElement.addEventListener('arbolado:tree/selected', ({ detail }) => treeDrawer.displayTree(detail.id))
    // The list of trees, the way to them without pointing at the map: filled each time it opens, with what's in view
    treeListModal.addEventListener('arbolado:modal/open', () => {
      const { trees, total } = mapElement.visibleTrees(TreeList.limit)
      treeList.render(trees, total)
    })
    treeList.addEventListener('arbolado:tree/selected', ({ detail }) => treeDrawer.displayTree(detail.id))
    document.querySelector('[js-tree-list-btn]')?.classList.remove('d-none')
    mapElement.addEventListener('arbolado:map/move', ({ detail }) => addressLookup.setBounds(detail.bounds))
    treeDrawer.addEventListener('arbolado:tree/displayed', ({ detail: { tree } }) => mapElement.center({ lat: tree.lat, lng: tree.lng }, 20, true))
    addressLookup.addEventListener('arbolado:address/selected', ({ detail }) => mapElement.center({ lng: detail.lng, lat: detail.lat }))
    document.addEventListener('arbolado:search', () => mapElement.loadTrees())
    document.addEventListener('arbolado:trees/update', () => mapElement.loadTrees(false))
    // Wait for the map to be fully loaded before initializing these components
    customElements.define('arbolado-tree-drawer', TreeDrawer)
    customElements.define('arbolado-address-lookup', AddressLookup)
    customElements.define('arbolado-geo-btn', GeoBtn)
  })

  // Open the privacy policy or the instructions if the URL asks for them
  const queryParams = new URLSearchParams(window.location.search)
  if (queryParams.has('privacidad')) (document.querySelector('[js-modal=privacy]') as Modal | null)?.show()
  if (queryParams.has('ayuda')) (document.querySelector('[js-modal=instructions]') as Modal | null)?.show()

  // Show or hide the main menu on small screens
  const mainMenuToggle = document.querySelector('[js-main-menu-toggle]') as HTMLButtonElement
  const mainMenu = document.getElementById(mainMenuToggle.getAttribute('aria-controls') ?? '') as HTMLElement
  mainMenuToggle.addEventListener('click', () => {
    const expanded = mainMenu.classList.toggle('show')
    mainMenuToggle.setAttribute('aria-expanded', expanded.toString())
  })

  // Show donations button if we're not inside the iOS app
  if (!window.ios) {
    document.querySelector('[js-donaciones]')?.classList.remove('d-none')
  }
})
