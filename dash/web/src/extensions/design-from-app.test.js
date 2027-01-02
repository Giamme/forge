// What a person sees of bringing in an app: the dialog, what forge answers it, what comes back often, and bringing in again. The
// command is played by a stand-in that writes a capture, as forge does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { bringNew } from '../../../internal/extensions/builtin/design/doc/landing.js'
import { addressIn, captureAt, capturesOf, take, Trouble, troubleOf } from '../../../internal/extensions/builtin/design/view/captures.js'
import { FromApp, replacedIn } from '../../../internal/extensions/builtin/design/view/from-app.js'
import { Again } from '../../../internal/extensions/builtin/design/view/resync.js'
import { Code } from '../../../internal/extensions/builtin/design/view/source.js'
import { captureOf } from './captured.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

const CSS = '.title { font-size: 20px; }'
const appOf = (title = 'Orders', css = CSS) => captureOf([{ id: 'home', title: 'Home', views: [{ body: '<h1 class="title">Home</h1>', css: CSS }] }, { id: 'orders', route: '/orders', title: 'Orders', file: 'src/Orders.tsx', views: [{ body: `<h1 class="title">${title}</h1>`, css }] }], { scrubbed: { names: 2 } })

let project
let studio
let asked // what the command was asked for
let app
const answerOf = (told, more = {}) => ({ stdout: `{"at": 1}\n${JSON.stringify(told)}\n`, stderr: '', code: 0, ...more })
const forge = vi.fn(async (action, fields) => {
  if (action !== 'capture') return { stdout: action === 'head' ? 'b'.repeat(40) : 'src/Orders.tsx\0', code: 0 }
  asked = fields
  for (const [path, text] of [['.gitignore', '*\n'], ...app.files]) project.put(`design/captures/${fields.name}/${path}`, text)
  return answerOf({ status: 'ok', screens: [], problems: [] })
})

beforeEach(() => {
  serveFiles()
  const files = globalThis.fetch
  vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).startsWith('design/') ? new Response(project.text(decodeURIComponent(url))) : files(url))))
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} })
  vi.stubGlobal('createImageBitmap', async () => ({ width: 10, height: 10, close() {} }))
  HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} })
  HTMLCanvasElement.prototype.toBlob = (done) => done({ arrayBuffer: async () => new ArrayBuffer(4) })
  HTMLCanvasElement.prototype.toDataURL = (type) => `data:${type};base64,`
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
  HTMLDialogElement.prototype.close ??= function () { this.open = false; this.dispatchEvent(new Event('close')) }
  project = fakeBridge({}, { rooted: true })
  app = appOf()
  forge.mockClear()
  // As the app does: of a project's files none is deleted for good, and no folder goes that holds a file with a dot before its name.
  const remove = (place) => {
    if (project.paths().some((path) => path.startsWith(`${place.folder}/${place.path}/.`))) throw Object.assign(new Error('it holds a file that an extension does not touch'), { kind: 'invalid' })
    if (place.gone) throw Object.assign(new Error('only the extension\'s own files are deleted for good'), { kind: 'invalid' })
    return project.bridge.files.remove(place)
  }
  const bridge = { ...project.bridge, files: { ...project.bridge.files, remove }, act: forge, ui: { toast: vi.fn(async () => {}), openers: async () => ({ openers: [] }) }, menu: vi.fn() }
  studio = { bridge, own: bridge, project: { id: 'p', name: 'Harbour' }, readOnly: false, boards: [], board: null, scheme: 'light', draw() {}, pick: vi.fn(), canvas: { oncopy() {} }, fail: vi.fn((error) => { throw error }), attempt: async (work) => work() }
})
afterEach(() => document.querySelectorAll('dialog').forEach((one) => one.remove()))

const dialog = () => document.querySelector('dialog')
const press = (words) => {
  const key = [...dialog().querySelectorAll('button')].find((one) => one.textContent.includes(words))
  if (!key) throw new Error(`nothing says ${words}: ${dialog().textContent}`)
  key.type === 'submit' ? dialog().querySelector('form').dispatchEvent(new Event('submit', { cancelable: true })) : key.click()
}
const type = (name, text) => {
  const field = dialog().querySelector(`input[name="${name}"]`)
  field.value = text
  field.dispatchEvent(new Event('input'))
}
const step = (name) => vi.waitFor(() => expect(dialog()?.dataset.step).toBe(name))

describe('Bring in your app', () => {
  it('asks where it runs, shows what came, makes a board of what is ticked and takes the capture away', async () => {
    const go = vi.fn()
    const fromApp = new FromApp(studio, { go })
    await fromApp.open()
    type('address', 'localhost:4000')
    type('routes', '/, orders')
    press('Take the screens')
    await step('pick')
    expect(asked).toEqual({ name: 'harbour', url: 'http://localhost:4000', routes: '/,/orders', widths: '1440,390', schemes: 'light', data: 'json', start: 'json', look: 'json' })
    expect(dialog().textContent).toContain('Made up: 2 names')
    const [home] = dialog().querySelectorAll('.screen input')
    home.checked = false
    home.dispatchEvent(new Event('change'))
    press('Bring in one screen')
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith('harbour'))
    const { frames } = JSON.parse(project.text('design/boards/harbour/board.json'))
    expect(frames.map(({ id }) => id)).toEqual(['orders'])
    expect(project.paths().filter((path) => path.startsWith('design/captures/'))).toEqual(['design/captures/harbour/.gitignore'])
    expect(dialog()).toBe(null)
  })

  it('says so where what was taken cannot be deleted', async () => {
    const { remove } = studio.own.files
    studio.own.files.remove = async (place) => {
      if (place.folder === 'design/captures') throw new Error('it is locked')
      return remove(place)
    }
    await new FromApp(studio, { go() {} }).open()
    type('address', 'localhost:4000')
    press('Take the screens')
    await step('pick')
    press('Bring in 2 screens')
    await vi.waitFor(() => expect(studio.bridge.ui.toast.mock.calls.map(([{ description }]) => description).join()).toContain('it is locked'))
  })

  it('goes back to where it was when the person says no to the command', async () => {
    forge.mockImplementationOnce(async () => { throw Object.assign(new Error('no'), { kind: 'cancelled' }) })
    await new FromApp(studio, { go() {} }).open()
    type('address', '3000')
    press('Take the screens')
    await step('where')
    expect(dialog().querySelector('input[name="address"]').value).toBe('3000')
  })

  it('says what went wrong, and does with a press what helps', async () => {
    forge.mockImplementationOnce(async () => answerOf({ status: 'refused', reason: '/ asks to sign in: open it once with --visible' }, { code: 3 }))
    await new FromApp(studio, { go() {} }).open()
    type('address', 'localhost:3000')
    press('Take the screens')
    await step('trouble')
    press('Open a window to sign in')
    await step('pick')
    expect(asked.look).toBe('visible')
  })

  it('starts the app in a copy, and in the project itself where the copy did not do', async () => {
    forge.mockImplementationOnce(async () => answerOf({ status: 'failed', reason: 'npm run dev ended: DATABASE_URL is not set' }, { code: 1 }))
    await new FromApp(studio, { go() {} }).open()
    press('Start it for me')
    press('Take the screens')
    await step('trouble')
    expect(forge.mock.calls.at(-1)[1].start).toBe('start')
    expect(dialog().textContent).toContain('DATABASE_URL')
    press('Start it in the project')
    await step('pick')
    expect(asked.start).toBe('here')
  })

  it('has the screens of the last time at hand, without the command', async () => {
    for (const [path, text] of app.files) project.put(`design/captures/shop/${path}`, text)
    await new FromApp(studio, { go() {} }).open()
    await vi.waitFor(() => expect(dialog().textContent).toContain('2 screens of localhost:3000 are here already'))
    press('Look at them')
    await step('pick')
    expect(forge).not.toHaveBeenCalled()
  })
})

describe('a picture that is kept', () => {
  it('is of a kind that the browser writes, and called so', async () => {
    for (const [path, text] of app.files) project.put(`design/captures/shop/${path}`, text)
    const kept = async (writes) => {
      vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation((type) => `data:${writes ? type : 'image/png'};base64,`)
      const asked = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
      const { ending, picture, read } = await captureAt(studio.own, 'shop')
      const { screens } = JSON.parse(await read('capture.json'))
      await picture(screens[0].views[0].picture)
      return [ending, asked.mock.lastCall[1]]
    }
    expect([await kept(true), await kept(false)]).toEqual([['.webp', 'image/webp'], ['.jpg', 'image/jpeg']])
    vi.restoreAllMocks()
  })
})

describe('the focus', () => {
  it('stays in the dialog when a step has gone that had it, also where the next has no key to press yet', async () => {
    for (const [path, text] of app.files) project.put(`design/captures/before/${path}`, text)
    await new FromApp(studio, { go() {} }).open()
    press('Look at them')
    await step('pick')
    expect(document.activeElement).toBe(dialog().querySelector('.screen input'))
    press('Take others')
    await step('where')
    expect(document.activeElement.name).toBe('address')
  })
})

describe('what the command answers', () => {
  it('is told apart by what can be done about it', () => {
    const does = (answer) => { const { title, does } = troubleOf(answer, 'http://localhost:3000'); return [title, does] }
    expect(does({ told: { reason: '/ did not load' }, code: 1 })).toEqual(['Nothing answers at localhost:3000', 'start'])
    expect(does({ told: { reason: '/ asks to sign in' }, code: 3 })[1]).toBe('sign-in')
    expect(does({ told: { reason: 'there is no Chrome, Chromium, Edge or Brave on this computer' }, code: 3 })[0]).toBe('There is no browser for it')
    expect(does({ stderr: "forge screens: error: argument command: invalid choice: 'capture'", code: 2 })[0]).toBe('This forge is older than Design')
    expect(does({ stderr: '', code: 127 })[0]).toBe('forge is not to be found')
  })

  it('is an error of its own where the app may not run it', async () => {
    const act = async () => { throw Object.assign(new Error('not allowed'), { kind: 'permission' }) }
    await expect(take({ ...studio.own, act }, { name: 'a', url: 'http://localhost:1' })).rejects.toBeInstanceOf(Trouble)
  })

  it('reads an address as a person types one', () => {
    expect(['localhost:3000/', '3000', ':8080/app', 'https://a.test/x', 'no way'].map(addressIn)).toEqual(['http://localhost:3000', 'http://localhost:3000', 'http://localhost:8080/app', 'https://a.test/x', null])
  })

  it('says what is made up', () => {
    expect(replacedIn({ names: 1, emails: 2, pictures: 0 })).toBe('one name and 2 email addresses')
    expect(replacedIn({})).toBe(null)
  })

  it('leaves out a folder that is no capture', async () => {
    project.put('design/captures/half/a.png', 'x')
    expect(await capturesOf(studio.own)).toEqual([])
  })
})

describe('a board that came from an app', () => {
  beforeEach(async () => {
    const { name } = await bringNew(studio.own, app, { title: 'Shop', how: { url: 'http://localhost:3000', widths: [1280], schemes: 'light', replaces: true } })
    studio.board = await Board.open(studio.own, name)
  })
  const page = () => project.text('design/boards/shop/frames/orders.html')

  it('says which of its frames have code that moved on, and asks git only when that has', async () => {
    const code = new Code(studio, { again() {} })
    await code.look()
    expect([...code.moved]).toEqual([['orders', ['src/Orders.tsx']]])
    const n = forge.mock.calls.length
    await code.look(true)
    expect(forge.mock.calls.slice(n).map(([action]) => action)).toEqual(['head'])
  })

  it('is brought in again: where both changed the same, the person chooses', async () => {
    await studio.board.change('By hand', 'You', (draft) => draft.write('frames/orders.html', draft.text('frames/orders.html').replace('>Orders</h1>', '>Mine</h1>')))
    app = appOf('Theirs', '.title { font-size: 24px; }')
    const again = new Again(studio)
    await again.open(['orders'])
    press('Look at the app')
    await step('choose')
    expect(asked).toMatchObject({ routes: '/orders', widths: '1280', url: 'http://localhost:3000' })
    const [, theirs] = dialog().querySelectorAll('input[name="side"]')
    theirs.checked = true
    theirs.dispatchEvent(new Event('change'))
    press('Go on')
    await step('sum')
    press('Bring them in')
    await vi.waitFor(() => expect(page()).toContain('>Theirs</h1>'))
    await vi.waitFor(() => expect(dialog()).toBe(null))
    expect(project.text('design/boards/shop/shared.css')).toContain('font-size: 24px')
    expect(project.paths().filter((path) => path.startsWith('design/captures/'))).toEqual(['design/captures/again/.gitignore'])
  })
})
