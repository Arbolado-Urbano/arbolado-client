import { describe, expect, it } from 'vitest'

import { describePosition, nearbyTrees } from './nearbyTrees'
import { type GeoJSONTrees } from './types/Tree'

/**
 * Builds a tree feature.
 *
 * @param id - The tree's ID.
 * @param lng - Longitude.
 * @param lat - Latitude.
 * @return The feature.
 */
const tree = (id: number, lng: number, lat: number): GeoJSONTrees['features'][number] => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lng, lat] },
  properties: { id, species: 1 },
})

const center = { lng: -58.44, lat: -34.6 }
const bounds = { west: -58.45, south: -34.61, east: -58.43, north: -34.59 }

describe('nearbyTrees', () => {
  it('lists the trees in the area, the closest to the center first, up to the limit', () => {
    const features = [
      tree(1, -58.44, -34.595),
      tree(2, -58.44, -34.5999),
      tree(3, -58.46, -34.6), // West of the area
      tree(4, -58.435, -34.6),
      tree(5, -58.44, -34.58), // North of the area
    ]
    const { trees, total } = nearbyTrees(features, bounds, center, 2)
    expect(total).toBe(3)
    expect(trees.map(({ id }) => id)).toEqual([2, 4])
  })

  it('measures distances in meters and directions clockwise from north', () => {
    const { trees } = nearbyTrees([tree(1, -58.44, -34.599), tree(2, -58.439, -34.6)], bounds, center, 10)
    const [east, north] = trees
    // A thousandth of a degree of latitude is about 111 m, of longitude a bit less this far south
    expect(north.distance).toBeCloseTo(111, 0)
    expect(north.bearing).toBeCloseTo(0)
    expect(east.distance).toBeCloseTo(91.5, 0)
    expect(east.bearing).toBeCloseTo(90)
  })
})

describe('describePosition', () => {
  it('gives the distance and the closest compass direction', () => {
    expect(describePosition({ id: 1, species: 1, distance: 35.4, bearing: 10 })).toBe('35 m al norte')
    expect(describePosition({ id: 1, species: 1, distance: 120, bearing: 230 })).toBe('120 m al suroeste')
    expect(describePosition({ id: 1, species: 1, distance: 80, bearing: 350 })).toBe('80 m al norte')
  })

  it('switches to kilometers from 1 km on', () => {
    expect(describePosition({ id: 1, species: 1, distance: 1234, bearing: 135 })).toBe('1,2 km al sureste')
  })

  it('gives no direction for trees at the center', () => {
    expect(describePosition({ id: 1, species: 1, distance: 2, bearing: 90 })).toBe('En el centro')
  })
})
