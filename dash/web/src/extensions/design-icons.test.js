import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { findIcons, iconHtml } from '../../../internal/extensions/builtin/design/view/icons.js'

const all = new Map(Object.entries(JSON.parse(readFileSync('../internal/extensions/builtin/design/icons.json', 'utf8'))))

it('has every icon it shows first', () => {
  const first = findIcons(all)
  expect(first.length).toBeGreaterThan(80)
  expect(first).toContain('triangle-exclamation-point')
  expect(new Set(first).size).toBe(first.length)
})

it('finds an icon by its name, or by what people call it', () => {
  expect(findIcons(all, 'x')[0]).toBe('x')
  expect(findIcons(all, 'cart').slice(0, 3)).toContain('shopping-cart')
  expect(findIcons(all, 'home').slice(0, 2)).toContain('house')
  expect(findIcons(all, 'Email').slice(0, 3)).toContain('mail')
  expect(findIcons(all, 'close').slice(0, 3)).toContain('x')
  expect(findIcons(all, 'no such thing anywhere')).toEqual([])
})

it('writes an icon as a drawing in the page’s own colour', () => {
  expect(iconHtml(all.get('check')[1])).toMatch(/^<svg viewBox="0 0 24 24"[^>]* stroke="currentColor"[^>]*><path d="[^"]+"\/><\/svg>$/)
})
