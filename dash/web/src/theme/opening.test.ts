// Forge's mark while the app starts. The app's own window has it on a page of its own before the app is there
// (dash/window/opening.html), and the app's page goes on with it until its desk is drawn: nobody sees where one ends and the
// other begins as long as the two draw the same.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Mark } from '@/components/forge/mark'
import tokens from './tokens.json'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
const WINDOW = read('../window/opening.html')
const PAGE = read('index.html')
const SHEET = read('src/index.css')

// The rules of the mark and its words, in either file. The window's page has the app's colours under their names without fd.
function rules(text: string): string {
  const from = text.indexOf('#opening {\n', text.indexOf('--since')) // the app's page has more to say of it before
  const own = text.slice(text.indexOf('position: fixed', from), text.indexOf('}\n', text.indexOf('}\n', text.indexOf('@keyframes fd-glows', from)) + 1))
  return own.replaceAll('--fd-', '--').replace(/^ +/gm, '')
}

const paths = (text: string) => [...text.matchAll(/<path d="([^"]+)" fill="([^"]+)"/g)].slice(-3).map(([, d, fill]) => [d, fill!.replaceAll('--fd-', '--')])

describe('the mark while the app starts', () => {
  it('stands and moves in the page as in the window before it', () => {
    expect(rules(SHEET)).toContain('grid-template-rows: 1fr auto 1fr;')
    expect(rules(SHEET)).toContain('animation: fd-glows')
    expect(rules(SHEET)).toBe(rules(WINDOW))
  })

  it('is the drawing that the bar has', () => {
    const bar = paths(renderToStaticMarkup(createElement(Mark)))
    expect(bar).toHaveLength(3)
    expect(paths(PAGE)).toEqual(bar)
    expect(paths(WINDOW)).toEqual(bar)
    for (const text of [PAGE, WINDOW]) {
      expect(text).toMatch(/<svg [^>]*width="60" height="60" viewBox="0 0 24 24">/)
      expect(text).toMatch(/<p[^>]*>Starting Forge<\/p>/)
    }
  })

  it('has the colours of the theme in the window too', () => {
    const [light, dark] = WINDOW.split(":root[data-dark='true'] {")
    for (const name of ['ink-strong', 'ink-2', 'mark', 'lamp-red']) {
      const { value } = tokens.color.tokens.find((token) => token.name === name)!
      expect(light, name).toContain(`--${name}: ${value.light};`)
      expect(dark, name).toContain(`--${name}: ${value.dark};`)
    }
  })

  it('goes once the desk is there, or whatever says why it is not', () => {
    const [, gone] = /\n(#root[^{]+#opening) \{\n {2}opacity: 0;\n {2}display: none;/.exec(SHEET)!
    const shows = (root: string) => {
      document.body.innerHTML = `<div id="root">${root}</div><div id="opening"></div>`
      return !document.querySelector(gone!)
    }
    expect(shows('')).toBe(true)
    expect(shows('<div data-window-drag="" aria-busy="true"></div>')).toBe(true)
    expect(shows('<div data-slot="desk"><p aria-busy="true">Reading</p></div>')).toBe(false)
    expect(shows('<div role="alert">The app did not start in this window</div>')).toBe(false)
  })
})

describe('since when it is there', () => {
  const root = document.documentElement
  const start = () => new Function(read('public/boot.js'))()
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_766_660_005_000 })
    root.style.removeProperty('--since')
    delete window._wails
    window.history.replaceState(null, '', '/')
    return () => vi.useRealTimers()
  })

  it('is what the window says, and the address is only the app’s again', () => {
    window.history.replaceState(null, '', '/?extensions=off&opening=1766660003200#/runs/7')
    start()
    expect(root.style.getPropertyValue('--since')).toBe('-1800ms')
    expect(window.location.search + window.location.hash).toBe('?extensions=off#/runs/7')
  })

  it('is never later than now', () => {
    window.history.replaceState(null, '', '/?opening=1766660009000')
    start()
    expect(root.style.getPropertyValue('--since')).toBe('0ms')
    expect(window.location.href).not.toContain('?')
  })

  it('is now in the window that opens on the app, and in a browser a moment later', () => {
    start()
    expect(root.style.getPropertyValue('--since')).toBe('')
    window._wails = {}
    start()
    expect(root.style.getPropertyValue('--since')).toBe('0ms')
  })
})
