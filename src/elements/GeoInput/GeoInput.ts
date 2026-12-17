import { Map, Marker, NavigationControl } from 'mapbox-gl'

import GeoBtn from '../GeoBtn/GeoBtn'
import AddressLookup from '../AddressLookup/AddressLookup'
import { MapLayerSwitcher } from '../MapLayerSwitcher/MapLayerSwitcher'
import { elementControl } from '../MapElement/elementControl'

import GeoInputTemplate from './GeoInput.html?raw'
import { styles } from '../MapElement/MapElement'

const SOURCE_ID = "trees"
const CLUSTER_LAYER_ID = "clusters"
const CLUSTER_COUNT_LAYER_ID = "cluster-count"
const ICON_LAYER_ID = "icons"
const CLUSTER_MAX_ZOOM = 16

/** Form input for picking coordinates on a map, by clicking, address search or geolocation. Form-associated. */
export default class GeoInput extends HTMLElement {
  /** Selected coordinates as `"lat,lng"`, or null. */
  _value: string | null = null
  /** Address search box. */
  private addressLookup!: AddressLookup
  /** "Use my location" button. */
  private geoBtn!: GeoBtn
  /** Checkbox to show the existing trees on the map. */
  private treesToggle!: HTMLInputElement
  /** The map. */
  private map!: Map
  /** Marker on the selected coordinates. */
  private marker?: Marker
  /** Resizes the map whenever its container changes size, e.g. when the form step holding it is shown. */
  private resizeObserver?: ResizeObserver
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Attaches the form internals.
   */
  constructor() {
    super()
    this.attachInternals()
  }

  /**
   * Renders the template and creates the map the first time the element is connected.
   * The map needs its container to be in the document.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.innerHTML = GeoInputTemplate

    this.geoBtn = this.querySelector('[js-geo-btn]') as GeoBtn
    this.addressLookup = this.querySelector('[js-address-lookup]') as AddressLookup
    this.treesToggle = this.querySelector('[js-trees-toggle]') as HTMLInputElement

    this.map = new Map({
      container: 'geo-input-map',
      center: [-58.44, -34.618], // BsAs
      zoom: 14,
      maxZoom: 21,
      minZoom: 5,
      accessToken: import.meta.env.VITE_MAPBOX_TOKEN,
      style: styles.streets,
      language: "es-419",
    })

    this.treesToggle.addEventListener('change', this.toggleTrees)

    this.geoBtn.addEventListener('arbolado:geo/searching', () => this.setLoading(true))
    this.geoBtn.addEventListener('arbolado:geo/error', () => this.setLoading(false))
    this.geoBtn.addEventListener('arbolado:geo/success', ({ detail }) => {
      this.setLoading(false)
      this.setValue(detail)
    })

    this.map.on('click', ({ lngLat }) => {
      this.setValue(lngLat)
    })

    this.map.on('move', () => {
      const bounds = this.map.getBounds()
      if (bounds) this.addressLookup.setBounds(bounds)
    })

    this.map.on("style.load", async () => {
      if (this.treesToggle.checked) {
        await this.toggleTrees()
      }
    })

    // Same controls as the main map: navigation, the layer switcher above the logo and the geolocation button above the
    // attribution
    this.map.addControl(new NavigationControl({ showCompass: true }), 'top-left')
    this.map.addControl(new MapLayerSwitcher('streets'), 'bottom-left')
    this.map.addControl(elementControl(this.geoBtn), 'bottom-right')

    // The map is created while hidden (in a closed modal, in a hidden form step), when its container has no size, so
    // Mapbox falls back to a 400x300 canvas. It only tracks window resizes on its own: watch the container instead
    this.resizeObserver = new ResizeObserver(() => this.map.resize())
    this.resizeObserver.observe(this.map.getContainer())

    this.addressLookup.addEventListener('arbolado:address/selected', ({ detail }) => this.setValue(detail))
  }

  formResetCallback = () => {
    this.clear()
  }

  /** Removes the marker from the map and clears the selected coordinates */
  clear = () => {
    this.setValue()
  }

  toggleTrees = async () => {
    if (!this.map.getSource(SOURCE_ID)) {
      // Never show a source's trees on the form map: only trees from the main tree list
      const { ...filters } = window.Arbolado.dataSource.filters
      await window.Arbolado.dataSource.loadTrees(this.map, SOURCE_ID, CLUSTER_MAX_ZOOM, filters)
    }
    if (this.treesToggle.checked) {
      await window.Arbolado.dataSource.addLayers(this.map, SOURCE_ID, CLUSTER_LAYER_ID, CLUSTER_COUNT_LAYER_ID, ICON_LAYER_ID)
    } else {
      this.map.removeLayer(CLUSTER_COUNT_LAYER_ID)
      this.map.removeLayer(CLUSTER_LAYER_ID)
      this.map.removeLayer(ICON_LAYER_ID)
    }
  }

  setCenter = (lat: number, lng: number) => {
    this.map.panTo({ lat, lng })
  }

  static get formAssociated() { return true }
  get value() { return this._value }
  set value(value) {
    this._value = value
    window.Arbolado.emitEvent(this, 'change')
  }

  /**
   * Sets the given coordinates as the value and puts a marker on the map there, or clears both.
   *
   * @param latLng - Latitude and longitude, or nothing to clear the value.
   */
  setValue = (latLng?: { lat: number, lng: number }) => {
    if (!latLng) {
      if (this.marker) this.marker.remove()
      this.value = null
    } else {
      // If there's no marker on the map...
      if (!this.marker) {
        // Create a new marker
        this.marker = new Marker({ draggable: true }).setLngLat([latLng.lng, latLng.lat])
      } else {
        // If a marker already exists, move it
        this.marker.setLngLat([latLng.lng, latLng.lat])
      }
      this.marker.addTo(this.map)
      // Update the selected coordinates
      this.latlngUpdated(latLng)
      // Set the value for the selected coordinates
      this.value = `${latLng.lat},${latLng.lng}`
    }
  }

  private setLoading = (loading: boolean) => {
    if (loading) this.classList.add('loading')
    else this.classList.remove('loading')
  }

  /**
   * Re-centers the map around the given coordinates
   * 
   * @param map - The map object
   * @param latLng - The latlng coordinates
   */
  private latlngUpdated(latLng: { lat: number, lng: number }) {
    // Re-center the map around the given coordinates
    this.map?.panTo(latLng)
    // Set the new coordinates
  }
}