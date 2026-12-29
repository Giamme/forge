// The page before the app's code runs (index.html), and the script that runs before it paints (public/boot.js): here, what
// that says when the app's code does not run.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const SCRIPT = readFileSync(resolve(process.cwd(), 'public/boot.js'), 'utf8')

beforeAll(() => {
  new Function(SCRIPT)()
})
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>'
  window.sessionStorage.clear()
})

it('is not for a browser to translate, which would take the words away from under the app', () => {
  const page = new DOMParser().parseFromString(readFileSync(resolve(process.cwd(), 'index.html'), 'utf8'), 'text/html')
  expect(page.documentElement.getAttribute('translate')).toBe('no') // the standard's word for it
  expect(page.querySelector('meta[name=google]')?.getAttribute('content')).toBe('notranslate') // Chrome's: it does not even offer to
  expect(page.documentElement.lang).toBe('en') // workbench/AppStopped.tsx goes by it
})

describe('the window of an app whose code does not run', () => {
  it('says why, and can load it again', () => {
    window.dispatchEvent(new ErrorEvent('error', { message: 'SyntaxError: Unexpected token' }))
    const said = document.querySelector('#root [role=alert]')
    expect(said).toHaveTextContent('The app did not start in this window')
    expect(said).toHaveTextContent('SyntaxError: Unexpected token')
    expect(said?.querySelector('button')).toHaveTextContent('Load it again')
    window.dispatchEvent(new ErrorEvent('error', { message: 'another' }))
    expect(document.querySelectorAll('#root [role=alert]')).toHaveLength(1)
  })

  it('loads itself again when a file of it did not come, three times in a minute, and then says which', () => {
    vi.useFakeTimers()
    const reload = vi.fn()
    const start = (target: object) => {
      let listener: ((event: { target: object }) => void) | undefined
      const own = { localStorage, sessionStorage, setTimeout, location: { reload }, addEventListener: (_type: string, heard: typeof listener) => (listener = heard) }
      new Function('window', SCRIPT)(own)
      document.body.innerHTML = '<div id="root"></div>'
      listener!({ target })
      listener!({ target }) // and another: once for all of them
      vi.advanceTimersByTime(5000)
      return document.querySelector('[role=alert]')
    }
    const script = { tagName: 'SCRIPT', src: '/assets/index-1.js' }
    const sheet = { tagName: 'LINK', rel: 'stylesheet', href: '/assets/index-1.css' }
    for (const lost of [script, sheet, script]) expect(start(lost)).toBeNull()
    expect(reload).toHaveBeenCalledTimes(3)
    expect(start(sheet)).toHaveTextContent('A file of it did not come: /assets/index-1.css')
    expect(reload).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(60_000)
    expect(start(script)).toBeNull()
    expect(reload).toHaveBeenCalledTimes(4)
    vi.useRealTimers()
  })

  it('names the file that did not come', () => {
    window.sessionStorage.setItem('forge-dash-loads', JSON.stringify([Date.now(), Date.now(), Date.now()]))
    const script = document.createElement('script')
    script.type = 'module'
    Object.defineProperty(script, 'src', { value: 'http://127.0.0.1:8766/assets/index-1.js' })
    document.body.append(script)
    script.dispatchEvent(new Event('error')) // it does not bubble
    expect(document.querySelector('#root [role=alert]')).toHaveTextContent('A file of it did not come: http://127.0.0.1:8766/assets/index-1.js')
  })

  it('says nothing of a typeface that did not come: the app starts without it', () => {
    const link = document.createElement('link')
    link.href = '/assets/Inter.woff2'
    document.head.append(link)
    link.dispatchEvent(new Event('error'))
    expect(document.querySelector('[role=alert]')).toBeNull()
  })

  it('leaves the app alone once it has drawn anything', () => {
    document.getElementById('root')!.innerHTML = '<div data-slot="page"></div>'
    window.dispatchEvent(new ErrorEvent('error', { message: 'later' }))
    expect(document.querySelector('[role=alert]')).toBeNull()
  })
})
