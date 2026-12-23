// The script that runs before the page paints (public/boot.js): here, what it says when the app's code does not run.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

beforeAll(() => {
  new Function(readFileSync(resolve(process.cwd(), 'public/boot.js'), 'utf8'))()
})
beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>'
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

  it('names the file that did not come', () => {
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
