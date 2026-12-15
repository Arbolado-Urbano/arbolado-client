import type { IControl } from 'mapbox-gl'

/**
 * Shows an element of the page as a map control, so Mapbox stacks it with the others in its corner instead of the
 * element covering them.
 *
 * @param element - The control's element, with the `mapboxgl-ctrl` class.
 * @return The control, to add to a map.
 */
export const elementControl = (element: HTMLElement): IControl => ({
  onAdd: () => element,
  onRemove: () => element.remove(),
})
