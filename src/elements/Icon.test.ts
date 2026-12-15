import { beforeAll, describe, expect, it, vi } from 'vitest'

import Icon from './Icon'

/**
 * Creates an icon element with the given name and adds it to the page.
 *
 * @param name - The icon's name attribute.
 * @return The connected element.
 */
function renderIcon(name: string) {
  document.body.insertAdjacentHTML('beforeend', `<arbolado-icon name="${name}"></arbolado-icon>`)
  return document.body.lastElementChild as Icon
}

describe('Icon', () => {
  beforeAll(() => {
    if (!customElements.get('arbolado-icon')) customElements.define('arbolado-icon', Icon)
  })

  it('renders the named Lucide icon, hidden from screen readers', () => {
    const svg = renderIcon('trash').querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(svg?.getAttribute('stroke')).toBe('currentColor')
    expect(svg?.querySelectorAll('path').length).toBeGreaterThan(0)
  })

  it('renders brand logos filled', () => {
    const path = renderIcon('brand-github').querySelector('svg path')
    expect(path?.getAttribute('fill')).toBe('currentColor')
    expect(path?.getAttribute('stroke')).toBe('none')
  })

  it('renders nothing and logs an error for an unknown name', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const icon = renderIcon('not-an-icon')
    expect(icon.childElementCount).toBe(0)
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
  })

  it('does not render twice when moved', () => {
    const icon = renderIcon('x')
    const svg = icon.querySelector('svg')
    const wrapper = document.createElement('div')
    document.body.append(wrapper)
    wrapper.append(icon)
    expect(icon.querySelectorAll('svg')).toHaveLength(1)
    expect(icon.querySelector('svg')).toBe(svg)
  })
})
