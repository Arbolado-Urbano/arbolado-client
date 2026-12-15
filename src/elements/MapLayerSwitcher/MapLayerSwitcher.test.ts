import { type Map } from 'mapbox-gl'
import { describe, expect, it, vi } from 'vitest'

import { MapLayerSwitcher } from './MapLayerSwitcher'
import { styles } from '../MapElement/MapElement'

/**
 * Adds a switcher to a fake map, which only needs `setStyle`.
 *
 * @return The switcher, its container, the fake `setStyle` and a helper to click a style's button.
 */
const render = () => {
  const setStyle = vi.fn()
  const switcher = new MapLayerSwitcher()
  const container = switcher.onAdd({ setStyle } as unknown as Map)
  document.body.append(container)
  return {
    switcher,
    container,
    setStyle,
    /** Clicks the button for the given style. */
    click: (style: string) => container.querySelector<HTMLButtonElement>(`[data-style="${style}"]`)!.click(),
    /** Styles whose button is marked active. */
    active: () => [...container.querySelectorAll<HTMLButtonElement>('button.active')].map(btn => btn.dataset.style),
  }
}

describe('MapLayerSwitcher', () => {
  it('renders a control group with streets active', () => {
    const { container, active } = render()
    expect(container.classList).toContain('mapboxgl-ctrl-group')
    expect(container.getAttribute('role')).toBe('group')
    expect(active()).toEqual(['streets'])
  })

  it('switches the map style and the active button', () => {
    const { click, setStyle, active } = render()
    click('satellite')
    expect(setStyle).toHaveBeenCalledExactlyOnceWith(styles.satellite)
    expect(active()).toEqual(['satellite'])
    click('streets')
    expect(setStyle).toHaveBeenLastCalledWith(styles.streets)
    expect(active()).toEqual(['streets'])
  })

  it('does nothing when the active style is clicked', () => {
    const { click, setStyle } = render()
    click('streets')
    expect(setStyle).not.toHaveBeenCalled()
  })

  it('removes its container and stops switching once removed', () => {
    const { switcher, container, click, setStyle } = render()
    switcher.onRemove()
    expect(container.isConnected).toBe(false)
    click('satellite')
    expect(setStyle).not.toHaveBeenCalled()
  })
})
