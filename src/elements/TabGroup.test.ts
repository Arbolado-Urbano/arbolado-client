import { beforeEach, describe, expect, it, vi } from 'vitest'

import TabGroup from './TabGroup'
import { setupArbolado } from '../test/helpers'

customElements.define('arbolado-tab-group', TabGroup)

/**
 * Renders a tab group with two tabs, "a" open.
 *
 * @return The tab group element.
 */
const render = () => {
  document.body.insertAdjacentHTML('beforeend', `
    <arbolado-tab-group>
      <button js-tab-btn="a" class="active" aria-current="page"></button>
      <button js-tab-btn="b"></button>
      <div js-tab="a"></div>
      <div js-tab="b" class="d-none"></div>
    </arbolado-tab-group>
  `)
  return document.querySelector('arbolado-tab-group') as TabGroup
}

describe('TabGroup', () => {
  beforeEach(async () => {
    await setupArbolado()
  })

  it('reads the initial tab from aria-current', () => {
    expect(render().currentTab()).toBe('a')
  })

  it('clicking a tab button shows its tab and hides the rest', () => {
    const group = render()
    group.querySelector<HTMLButtonElement>('[js-tab-btn="b"]')!.click()
    expect(group.currentTab()).toBe('b')
    expect(group.querySelector('[js-tab="a"]')!.classList).toContain('d-none')
    expect(group.querySelector('[js-tab="b"]')!.classList).not.toContain('d-none')
    expect(group.querySelector('[js-tab-btn="a"]')!.hasAttribute('aria-current')).toBe(false)
    expect(group.querySelector('[js-tab-btn="b"]')!.getAttribute('aria-current')).toBe('page')
  })

  it('emits open on the new tab and close on the previous one', () => {
    const group = render()
    const opened = vi.fn()
    const closed = vi.fn()
    group.querySelector('[js-tab="b"]')!.addEventListener('arbolado:tab/open', opened)
    group.querySelector('[js-tab="a"]')!.addEventListener('arbolado:tab/close', closed)
    group.show('b')
    expect(opened).toHaveBeenCalledOnce()
    expect(closed).toHaveBeenCalledOnce()
  })

  it('ignores empty tab names', () => {
    const group = render()
    group.show('')
    expect(group.currentTab()).toBe('a')
  })
})
