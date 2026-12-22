// The extensions' kit (#363), as a page gets it at ./~kit/: its elements in the DOM, and its bridge
// client over a port, with the app's part played by the test. The kit is plain JavaScript served as it
// is, so it is loaded here from its folder.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

interface Kit {
  forge: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  ForgeError: new (kind: string, message: string) => Error & { kind: string }
}

let kit: Kit
let app: MessagePort
const calls: { id: number; method: string; params: unknown }[] = []

beforeAll(async () => {
  // The kit asks its parent (here the window itself) for the hello; the test answers with a port.
  const asked = new Promise<string>((resolve) => {
    window.addEventListener('message', function ready(event) {
      if (event.data?.forge === 'ready') {
        window.removeEventListener('message', ready)
        resolve(event.data.nonce)
      }
    })
  })
  kit = (await import('../../../internal/extensions/kit/forge-kit.js')) as unknown as Kit
  const nonce = await asked
  const channel = new MessageChannel()
  app = channel.port1
  app.onmessage = (event) => {
    const data = event.data as { id: number; method: string; params: unknown }
    if (data.id !== undefined) calls.push(data)
  }
  const hello = {
    jsonrpc: '2.0',
    method: 'hello',
    params: { nonce, version: 1, extension: { id: 'x', name: 'X' }, panel: 'p', theme: { mode: 'light', palette: 'slate', tokens: { module: 'white', 'bad name': 'x' } }, permissions: {}, settings: {} },
  }
  window.dispatchEvent(new MessageEvent('message', { data: hello, source: window, ports: [channel.port2] }))
  await kit.forge.hello
})

afterAll(() => app.close())

const answer = (id: number, result: unknown) => app.postMessage({ jsonrpc: '2.0', id, result })

describe("the kit's client", () => {
  it('sets the theme from the hello', () => {
    const root = document.documentElement
    expect(root.style.getPropertyValue('--fd-module')).toBe('white')
    expect(root.style.getPropertyValue('--fd-bad name')).toBe('')
    expect(root.dataset.theme).toBe('light')
    expect(root.dataset.palette).toBe('slate')
  })

  it('has a function per method, in both spellings, and act(name, fields)', async () => {
    expect(typeof kit.forge.runs.list).toBe('function')
    expect(kit.forge.ui.startRun).toBe(kit.forge.ui.start_run)
    const done = kit.forge.act('pr-view', { number: '1' })
    await vi.waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'act', params: { name: 'pr-view', fields: { number: '1' } } }))
    answer(calls.at(-1)!.id, { ok: true })
    expect(await done).toEqual({ ok: true })
  })

  it('sends 8 calls at once and queues the rest', async () => {
    calls.length = 0
    const all = Array.from({ length: 10 }, (_, i) => kit.forge.store.get({ key: `k${i}` }))
    await vi.waitFor(() => expect(calls).toHaveLength(8))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls).toHaveLength(8)
    answer(calls[0].id, { found: false })
    await vi.waitFor(() => expect(calls).toHaveLength(9))
    for (const c of calls.slice(1)) answer(c.id, { found: false })
    await vi.waitFor(() => expect(calls).toHaveLength(10))
    answer(calls[9].id, { found: false })
    expect(await Promise.all(all)).toHaveLength(10)
  })

  it('rejects with the kind of error the app gave', async () => {
    const done = kit.forge.runs.list()
    await vi.waitFor(() => expect(calls.at(-1)?.method).toBe('runs.list'))
    app.postMessage({ jsonrpc: '2.0', id: calls.at(-1)!.id, error: { code: -32003, message: 'no', data: { kind: 'permission' } } })
    await expect(done).rejects.toMatchObject({ name: 'ForgeError', kind: 'permission' })
  })

  it('hands events to their listeners, and the theme to the page', async () => {
    const heard = vi.fn()
    const off = kit.forge.on('visible.changed', heard)
    app.postMessage({ jsonrpc: '2.0', method: 'visible.changed', params: { visible: false } })
    app.postMessage({ jsonrpc: '2.0', method: 'theme.changed', params: { mode: 'dark', palette: 'forge', tokens: { module: 'black' } } })
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith({ visible: false }))
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'))
    off()
  })

  it('starts a section’s page again when what it is about changed, unless the page follows it', async () => {
    const reload = vi.fn()
    const own = Object.getOwnPropertyDescriptor(globalThis, 'location')!
    Object.defineProperty(globalThis, 'location', { configurable: true, value: { reload } })
    const changed = (status: string) => app.postMessage({ jsonrpc: '2.0', method: 'context.changed', params: { context: { run: 'k1', status } } })
    const heard = vi.fn()
    const off = kit.forge.on('context.changed', heard)
    changed('running')
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith({ context: { run: 'k1', status: 'running' } }))
    expect(reload).not.toHaveBeenCalled()
    off()
    changed('done')
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
    Object.defineProperty(globalThis, 'location', own)
  })

  it('answers what the app asks of a piece with its handler, in the rows’ own project', async () => {
    const answers: { id: number; result?: unknown; error?: { message: string } }[] = []
    const was = app.onmessage
    app.onmessage = (event) => {
      const data = event.data as (typeof answers)[number] & { method?: string }
      if (data.method) was?.call(app, event)
      else answers.push(data)
    }
    kit.forge.pieces.handle('out', async (rows: { run: string }[]) => rows.map(({ run }) => (run === 'k1' ? { lamp: 'green', text: 'live' } : null)))
    app.postMessage({ jsonrpc: '2.0', id: 901, method: 'piece.state', params: { piece: 'out', rows: [{ run: 'k1' }, { run: 'k2' }] } })
    await vi.waitFor(() => expect(answers.find((a) => a.id === 901)?.result).toEqual({ states: [{ lamp: 'green', text: 'live' }, null] }))
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    kit.forge.pieces.handle('down', async () => {
      throw new Error('no network')
    })
    app.postMessage({ jsonrpc: '2.0', id: 902, method: 'piece.state', params: { piece: 'down', rows: [{}] } })
    await vi.waitFor(() => expect(answers.find((a) => a.id === 902)?.error?.message).toBe('no network'))
    said.mockRestore()
    app.onmessage = was
  })

  it('sends a chord the page did not use to the app, and leaves typing alone', async () => {
    calls.length = 0
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'ui.key', params: { key: 'k', ctrl: true } }))
    answer(calls.at(-1)!.id, { handled: true })
    const input = document.createElement('input')
    document.body.append(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }))
    // Text picked anywhere on the page can be copied.
    const copy = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true })
    document.body.dispatchEvent(copy)
    expect(copy.defaultPrevented).toBe(false)
    const used = new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true, cancelable: true })
    used.preventDefault()
    document.body.dispatchEvent(used)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls).toHaveLength(1)
    input.remove()
  })

  it('has a field being typed in take its value before a key of the header is pressed', async () => {
    const box = make('<input value="4"><p tabindex="0">Here</p>')
    const input = box.querySelector('input')!
    const said: string[] = []
    input.addEventListener('blur', () => said.push(`typed ${input.value}`))
    const off = kit.forge.on('panel.action', ({ id }: { id: string }) => said.push(`pressed ${id}`))
    input.focus()
    input.value = '40'
    app.postMessage({ jsonrpc: '2.0', method: 'panel.action', params: { id: 'save' } })
    await vi.waitFor(() => expect(said).toEqual(['typed 40', 'pressed save']))
    // What is no field keeps the focus.
    box.querySelector('p')!.focus()
    app.postMessage({ jsonrpc: '2.0', method: 'panel.action', params: { id: 'undo' } })
    await vi.waitFor(() => expect(said.at(-1)).toBe('pressed undo'))
    expect(document.activeElement).toBe(box.querySelector('p'))
    off()
    box.remove()
  })

  it('keeps the browser from opening a file that is let go of where nothing takes it', () => {
    const box = make('<p>Here</p><input type="file"><div>Not here</div>')
    const drop = (selector: string, types = ['Files']) => {
      const event = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { types, dropEffect: 'copy' } })
      box.querySelector(selector)!.dispatchEvent(event)
      return [event.defaultPrevented, event.dataTransfer.dropEffect]
    }
    expect(drop('p')).toEqual([true, 'none'])
    expect(drop('p', ['text/plain'])).toEqual([false, 'copy'])
    expect(drop('input')).toEqual([false, 'copy'])
    box.querySelector('div')!.addEventListener('drop', (event) => event.preventDefault())
    expect(drop('div')).toEqual([true, 'copy'])
    box.remove()
  })
})

function make(html: string): HTMLElement {
  const box = document.createElement('div')
  box.innerHTML = html
  document.body.append(box)
  return box
}

describe("the kit's elements", () => {
  it('say their state in words', () => {
    const box = make('<fd-lamp state="hollow-red"></fd-lamp><fd-strip states="green green amber off"></fd-strip>')
    expect(box.querySelector('fd-lamp')!.getAttribute('aria-label')).toBe('needs you')
    const strip = box.querySelector('fd-strip')!
    expect(strip.getAttribute('aria-label')).toBe('4 tasks: 2 done, 1 running, 1 pending')
    expect(strip.querySelectorAll('i')).toHaveLength(4)
    expect(strip.textContent).toBe('2/4')
    box.remove()
  })

  it('make a key a native button, and a field a labelled control', () => {
    const box = make('<fd-button variant="primary" disabled>Approve</fd-button><fd-field label="Branch" error="Not a branch"><input></fd-field>')
    const button = box.querySelector('fd-button > button') as HTMLButtonElement
    expect(button.textContent).toBe('Approve')
    expect(button.disabled).toBe(true)
    box.querySelector('fd-button')!.removeAttribute('disabled')
    expect(button.disabled).toBe(false)
    const input = box.querySelector('input')!
    expect((box.querySelector('fd-field > label') as HTMLLabelElement).htmlFor).toBe(input.id)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('Not a branch')
    box.remove()
  })

  it('give tabs their roles and arrow keys', () => {
    const box = make('<fd-tabs><section data-tab="Open">a</section><section data-tab="Closed">b</section></fd-tabs>')
    const tabs = [...box.querySelectorAll('[role=tab]')] as HTMLButtonElement[]
    const panels = [...box.querySelectorAll('[role=tabpanel]')] as HTMLElement[]
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false'])
    expect(panels.map((p) => p.hidden)).toEqual([false, true])
    const changed = vi.fn()
    box.querySelector('fd-tabs')!.addEventListener('change', (e) => changed((e as CustomEvent).detail.tab))
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(panels.map((p) => p.hidden)).toEqual([true, false])
    expect(changed).toHaveBeenCalledWith('Closed')
    box.remove()
  })

  it('draw what a page hands them as text, never as HTML', () => {
    const box = make('<fd-table></fd-table><fd-list></fd-list><fd-markdown></fd-markdown><fd-diff></fd-diff>')
    const evil = '<img src=x onerror="window.hit=1">'
    const table = box.querySelector('fd-table') as HTMLElement & { columns: unknown; rows: unknown }
    table.columns = [{ key: 'a', title: evil }]
    table.rows = [{ a: evil }]
    const list = box.querySelector('fd-list') as HTMLElement & { items: unknown }
    const picked = vi.fn()
    list.addEventListener('select', (e) => picked((e as CustomEvent).detail.id))
    list.items = [{ id: 'r1', title: evil, meta: '1/2', lamp: 'green' }]
    ;(box.querySelector('fd-markdown') as HTMLElement & { text: string }).text = `# Hi ${evil}\n\n**b** and [a link](https://example.com/x) and [no](javascript:alert(1))\n\n- one\n- two`
    ;(box.querySelector('fd-diff') as HTMLElement & { text: string }).text = `@@ -1 +1 @@\n-${evil}\n+ok`
    expect(box.querySelectorAll('img')).toHaveLength(0)
    expect(box.querySelector('td')!.textContent).toBe(evil)
    expect(box.querySelector('fd-markdown h2')!.textContent).toBe(`Hi ${evil}`)
    expect([...box.querySelectorAll('fd-markdown a')].map((a) => a.getAttribute('href'))).toEqual(['https://example.com/x'])
    expect(box.querySelectorAll('fd-markdown li')).toHaveLength(2)
    expect([...box.querySelectorAll('fd-diff > div')].map((d) => d.getAttribute('data-line'))).toEqual(['hunk', 'del', 'add'])
    ;(box.querySelector('fd-list button') as HTMLButtonElement).click()
    expect(picked).toHaveBeenCalledWith('r1')
    expect(box.querySelector('fd-list button')!.getAttribute('aria-current')).toBe('true')
    box.remove()
  })

  it('keep a log to its last 2,000 lines', () => {
    const box = make('<fd-log></fd-log>')
    const log = box.querySelector('fd-log') as HTMLElement & { append(text: string): void }
    log.append(Array.from({ length: 2100 }, (_, i) => `line ${i}`).join('\n'))
    expect(log.childElementCount).toBe(2000)
    expect(log.firstElementChild!.textContent).toBe('line 100')
    box.remove()
  })
})

// components.json is what `forge dash ext schema` tells an author about the elements: the tags
// elements.js and controls.js define, each attribute an element watches, and each property it has.
describe("the kit's list of elements", () => {
  it('is the elements as they are', async () => {
    const { components } = (await import('../../../internal/extensions/kit/components.json')).default as {
      components: { tag: string; attributes?: Record<string, string>; properties?: Record<string, string>; methods?: Record<string, string> }[]
    }
    const listed = components.map((c) => c.tag).sort()
    expect(listed).toHaveLength(27)
    for (const c of components) {
      const element = customElements.get(c.tag) as (CustomElementConstructor & { observedAttributes?: string[] }) | undefined
      expect(element, c.tag).toBeDefined()
      for (const name of element!.observedAttributes ?? []) expect(Object.keys(c.attributes ?? {}), `${c.tag} [${name}]`).toContain(name)
      for (const name of Object.keys(c.properties ?? {})) expect(name in element!.prototype, `${c.tag}.${name}`).toBe(true)
      for (const name of Object.keys(c.methods ?? {})) expect(name.replace(/\(.*$/, '') in element!.prototype, `${c.tag}.${name}`).toBe(true)
    }
  })
})
