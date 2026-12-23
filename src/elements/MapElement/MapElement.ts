import { GeoJSONSource, LngLatBounds, LngLatLike, Map, NavigationControl } from "mapbox-gl"

import GeoBtn from "../GeoBtn/GeoBtn"
import { nearbyTrees } from "../../nearbyTrees"

import { MapLayerSwitcher } from "../MapLayerSwitcher/MapLayerSwitcher"
import { elementControl } from "./elementControl"

import { type GeoJSONTrees } from "../../types/Tree"

export const styles = {
  streets: "mapbox://styles/mapbox/light-v11",
  satellite: "mapbox://styles/mapbox/satellite-streets-v12",
}

const SOURCE_ID = "trees"
const CLUSTER_LAYER_ID = "clusters"
const CLUSTER_COUNT_LAYER_ID = "cluster-count"
const ICON_LAYER_ID = "icons"
const CLUSTER_MAX_ZOOM = 16
const BEARING = 0

export type StyleOption = keyof typeof styles


/** The main tree map. */
export default class MapElement extends HTMLElement {
  /** Whether to fit the map to the next search's results. */
  private zoomOnResults: boolean = true
  /** The map. */
  private map!: Map
  /** Trees shown on the map, matching the current filters. */
  private trees: GeoJSONTrees["features"] = []
  /** Whether the element has been set up: connectedCallback runs again every time it's moved. */
  private initialized = false

  /**
   * Creates the map and wires it up the first time the element is connected.
   * The map needs its container to be in the document.
   */
  connectedCallback() {
    if (this.initialized) return
    this.initialized = true
    this.map = new Map({
      accessToken: import.meta.env.VITE_MAPBOX_TOKEN,
      container: "map",
      style: styles.streets,
      center: [-58.44, -34.618], // BsAs
      language: "es-419",
      zoom: 2,
      maxZoom: 21,
      minZoom: 2,
      bearing: BEARING,
    })

    this.map.addControl(new NavigationControl({ showCompass: true }), "top-left")

    // Layer switcher, above the Mapbox logo
    this.map.addControl(new MapLayerSwitcher("streets"), "bottom-left")

    // Add a tree above the attribution, and the geolocation button above it: Mapbox stacks each new control in a
    // bottom corner above the earlier ones
    this.map.addControl(elementControl(document.querySelector("[js-map-add-tree]") as HTMLElement), "bottom-right")
    const geoBtn = document.querySelector("[js-map-geo-btn]") as GeoBtn
    this.map.addControl(elementControl(geoBtn), "bottom-right")
    geoBtn.addEventListener("arbolado:geo/searching", () => window.Arbolado.setLoading(true))
    geoBtn.addEventListener("arbolado:geo/error", () => window.Arbolado.setLoading(false))
    geoBtn.addEventListener("arbolado:geo/success", (event) => {
      const { lat, lng } = event.detail
      this.center({ lng, lat })
      window.Arbolado.setLoading(false)
    })

    // Update map bounds on move
    this.map.on("move", () => {
      const bounds = this.map.getBounds()
      if (bounds) {
        window.Arbolado.emitEvent(this, "arbolado:map/move", { bounds })
      }
    })

    this.map.once("load", () => {
      if (window.Arbolado.species !== undefined) {
        this.init()
      } else {
        document.addEventListener("arbolado:species/loaded", this.init)
      }
      // Switching styles drops the source and layers: add them back
      this.map.on("style.load", () => {
        this.whileLoading(async () => {
          await this.showTrees(false)
          await this.addLayers()
        }).catch(window.Arbolado.logError)
      })
    })

    // Icon click -> popup with tree data
    this.map.on("click", ICON_LAYER_ID, (event) => {
      const { id } = event.features![0].toJSON().properties
      window.Arbolado.emitEvent(this, "arbolado:tree/selected", { id })
    })

    // Cluster click -> zoom in
    this.map.on("click", CLUSTER_LAYER_ID, (event) => {
      const features = this.map.queryRenderedFeatures(event.point, { layers: [CLUSTER_LAYER_ID] })
      const clusterId = features[0].toJSON().properties.cluster_id
      this.map.getSource<GeoJSONSource>(SOURCE_ID)?.getClusterExpansionZoom(clusterId, (error, zoom) => {
        if (error) {
          window.Arbolado.logError(error)
          return
        }
        const zoomLevel = zoom ? zoom + 2 : undefined
        this.map.easeTo({ center: features[0].toJSON().geometry.coordinates, zoom: zoomLevel, bearing: BEARING })
      })
    })

    this.map.on("mouseenter", ICON_LAYER_ID, () => this.map.getCanvas().style.cursor = "pointer")
    this.map.on("mouseleave", ICON_LAYER_ID, () => this.map.getCanvas().style.cursor = "")
    this.map.on("mouseenter", CLUSTER_LAYER_ID, () => this.map.getCanvas().style.cursor = "pointer")
    this.map.on("mouseleave", CLUSTER_LAYER_ID, () => this.map.getCanvas().style.cursor = "")
  }

  center = (center: LngLatLike, zoom: number = 15, tree: boolean = false) => {
    this.zoomOnResults = !tree
    this.map.flyTo({ center, zoom, bearing: BEARING })
  }

  /**
   * Finds the trees in the visible area, the closest to the center first.
   *
   * @param limit - How many trees to return at most.
   * @return The closest trees, up to the limit, and how many trees are in the area in total.
   */
  visibleTrees = (limit: number) => {
    const bounds = this.map.getBounds()
    if (!bounds) return { trees: [], total: 0 }
    const { lng, lat } = this.map.getCenter()
    const area = { west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth() }
    return nearbyTrees(this.trees, area, { lng, lat }, limit)
  }

  /**
   * Loads the trees matching the current filters, showing the loader until they're rendered.
   *
   * @param reCenter - Whether to fit the map to the results.
   * @return Promise that resolves once the trees are rendered.
   */
  loadTrees = (reCenter: boolean = true) => this.whileLoading(() => this.showTrees(reCenter))

  /**
   * Loads the trees matching the current filters into the map source.
   *
   * @param reCenter - Whether to fit the map to the results once they're rendered.
   */
  private showTrees = async (reCenter: boolean = true) => {
    const trees = await window.Arbolado.dataSource.loadTrees(this.map, SOURCE_ID, CLUSTER_MAX_ZOOM)
    this.trees = trees.features
    if (reCenter) {
      this.map.once("idle", () => this.zoomToFilteredResults(trees.features))
    }
  }

  /**
   * Adds the tree layers (clusters, counts and icons) to the map.
   */
  private addLayers = () => window.Arbolado.dataSource.addLayers(this.map, SOURCE_ID, CLUSTER_LAYER_ID, CLUSTER_COUNT_LAYER_ID, ICON_LAYER_ID)

  /**
   * Shows the loader while a task runs and until the map has rendered its result.
   *
   * @param task - Task that changes what the map shows.
   * @return Promise that resolves once the map is done rendering, or rejects if the task fails.
   */
  private whileLoading = async (task: () => Promise<void>) => {
    window.Arbolado.setLoading(true)
    try {
      await task()
      await this.rendered()
    } finally {
      window.Arbolado.setLoading(false)
    }
  }

  /**
   * Waits for the map to finish loading and rendering everything it has pending.
   *
   * @return Promise that resolves on the map's next "idle" event.
   */
  private rendered = () => new Promise<void>(resolve => {
    this.map.once("idle", () => resolve())
    // Make sure a frame gets rendered, so "idle" fires even if there was nothing pending
    this.map.triggerRepaint()
  })

  private zoomToFilteredResults = (features: any[]) => {
    if (!this.zoomOnResults) {
      this.zoomOnResults = true
      return
    }
    if (!features.length) return
    const bounds = new LngLatBounds()
    for (const feature of features) {
      bounds.extend(feature.geometry.coordinates as [number, number])
    }

    this.map.fitBounds(bounds, {
      padding: 60,
      maxZoom: CLUSTER_MAX_ZOOM,
      duration: 800,
      bearing: BEARING,
    })
  }

  /**
   * Loads the trees and their layers for the first time.
   */
  private init = async () => {
    try {
      this.map.once("idle", () => window.Arbolado.emitEvent(this, "arbolado:map/loaded"))
      await this.whileLoading(async () => {
        await this.showTrees()
        await this.addLayers()
      })
    } catch (err) {
      window.Arbolado.logError(err)
    }
  }
}