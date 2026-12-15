import { type GeoJSONTrees } from './types/Tree'

/** A tree in the map's visible area, with where it is from the map's center. */
export type NearbyTree = {
  /** The tree's ID. */
  id: number
  /** The tree's species ID. */
  species: number
  /** Distance from the map's center, in meters. */
  distance: number
  /** Direction from the map's center, in degrees clockwise from north (0 to 360). */
  bearing: number
}

/** Edges of the map's visible area, in degrees. */
export type Bounds = { west: number, south: number, east: number, north: number }

/** A point, in degrees. */
export type Point = { lng: number, lat: number }

/** Earth's mean radius, in meters. */
const EARTH_RADIUS = 6371000

/** Names of the 8 compass directions, starting at north and going clockwise. */
const DIRECTIONS = ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste']

/** Closer than this to the center (in meters), a tree has no direction worth giving. */
const AT_CENTER_DISTANCE = 5

/**
 * Finds the trees inside the visible area, the closest to its center first.
 *
 * @param features - Trees shown on the map.
 * @param bounds - Edges of the visible area.
 * @param center - Center of the map.
 * @param limit - How many trees to return at most.
 * @return The closest trees, up to the limit, and how many trees are in the area in total.
 */
export const nearbyTrees = (features: GeoJSONTrees['features'], bounds: Bounds, center: Point, limit: number) => {
  const { west, south, east, north } = bounds
  // Equirectangular projection: precise enough for the distances on a city map
  const lngScale = Math.cos(center.lat * Math.PI / 180)
  const trees: NearbyTree[] = []
  for (const { geometry: { coordinates: [lng, lat] }, properties } of features) {
    if (lng < west || lng > east || lat < south || lat > north) continue
    const x = (lng - center.lng) * lngScale
    const y = lat - center.lat
    trees.push({
      id: properties.id,
      species: properties.species,
      distance: Math.hypot(x, y) * Math.PI / 180 * EARTH_RADIUS,
      bearing: (Math.atan2(x, y) * 180 / Math.PI + 360) % 360,
    })
  }
  trees.sort((a, b) => a.distance - b.distance)
  return { trees: trees.slice(0, limit), total: trees.length }
}

/**
 * Describes where a tree is from the map's center, in words.
 *
 * @param tree - The tree.
 * @return Distance and direction, e.g. "35 m al norte" or "1,2 km al sureste".
 */
export const describePosition = ({ distance, bearing }: NearbyTree) => {
  if (distance < AT_CENTER_DISTANCE) return 'En el centro'
  const direction = DIRECTIONS[Math.round(bearing / 45) % DIRECTIONS.length]
  const formatted = distance < 1000
    ? `${Math.round(distance)} m`
    : `${(distance / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} km`
  return `${formatted} al ${direction}`
}
