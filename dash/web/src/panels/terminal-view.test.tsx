// One terminal view (F2) with xterm.js stood in for: output from the app is drawn and acknowledged,
// typing goes back, the app-wide keys go on to the workbench, an exit shows the ended bar, and the
// view leaves nothing behind when it goes.
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { TerminalInfo } from '@/lib/terminals'
import { appWindow } from '@/test/app-window'
import { startToType } from '@/workbench/type-ahead'
import { TerminalView, type TerminalHandle, type TerminalViewProps } from './terminal-view'

const xterm = vi.hoisted(() => {
  type Handler<T> = (value: T) => void
  class FakeTerminal {
    static all: FakeTerminal[] = []
    options: Record<string, unknown>
    cols = 80
    rows = 24
    written: string[] = []
    resets = 0
    disposed = false
    keys: ((event: KeyboardEvent) => boolean) | null = null
    data: Handler<string>[] = []
    selected = ''
    pasted: string[] = []
    clears = 0
    redrawn: [from: number, to: number][] = []
    textarea = document.createElement('textarea')
    unicode = { activeVersion: '' }
    modes = { mouseTrackingMode: 'none' }
    constructor(options: Record<string, unknown>) {
      this.options = { ...options }
      FakeTerminal.all.push(this)
    }
    loadAddon() {}
    open(element: HTMLElement) {
      element.append(this.textarea)
    }
    write(data: Uint8Array | string, done?: () => void) {
      if (data.length) this.written.push(typeof data === 'string' ? data : new TextDecoder().decode(data))
      done?.()
    }
    // The parser keeps the handlers the view adds, by kind and final character.
    handlers = new Map<string, (...args: unknown[]) => boolean>()
    parser = {
      registerCsiHandler: (id: { prefix?: string; final: string }, handler: (...args: unknown[]) => boolean) => {
        this.handlers.set(`CSI ${id.prefix ?? ''}${id.final}`, handler)
        return { dispose() {} }
      },
      registerDcsHandler: () => ({ dispose() {} }),
      registerOscHandler: (id: number, handler: (...args: unknown[]) => boolean) => {
        this.handlers.set(`OSC ${id}`, handler)
        return { dispose() {} }
      },
    }
    reset() {
      this.resets++
      this.written.push('[reset]')
    }
    clear() {
      this.clears++
    }
    refresh(from: number, to: number) {
      this.redrawn.push([from, to])
    }
    paste(text: string) {
      this.pasted.push(text)
    }
    attachCustomKeyEventHandler(handler: (event: KeyboardEvent) => boolean) {
      this.keys = handler
    }
    onData(handler: Handler<string>) {
      this.data.push(handler)
      return { dispose() {} }
    }
    onBinary() {
      return { dispose() {} }
    }
    onResize() {
      return { dispose() {} }
    }
    hasSelection() {
      return !!this.selected
    }
    getSelection() {
      return this.selected
    }
    clearSelection() {
      this.selected = ''
    }
    selectAll() {
      this.selected = 'all of it'
    }
    focus() {
      this.textarea.focus()
    }
    dispose() {
      this.disposed = true
    }
  }
  const disposable = () => ({ dispose() {} })
  return {
    FakeTerminal,
    FitAddon: class {
      fit() {}
      activate() {}
      dispose() {}
    },
    SearchAddon: class {
      static asked: unknown[] = []
      static tell: ((found: { resultIndex: number; resultCount: number }) => void) | null = null
      static note(...what: unknown[]) {
        this.asked.push(what)
      }
      onDidChangeResults = (listener: (found: { resultIndex: number; resultCount: number }) => void) => {
        xterm.SearchAddon.tell = listener
        return disposable()
      }
      findNext(text: string, options: { caseSensitive: boolean }) {
        xterm.SearchAddon.note('newer', text, options.caseSensitive)
      }
      findPrevious(text: string, options: { caseSensitive: boolean }) {
        xterm.SearchAddon.note('older', text, options.caseSensitive)
      }
      clearDecorations() {
        xterm.SearchAddon.note('clear')
      }
      activate() {}
      dispose() {}
    },
    Addon: class {
      activate() {}
      dispose() {}
    },
  }
})

vi.mock('@xterm/xterm', () => ({ Terminal: xterm.FakeTerminal }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: xterm.FitAddon }))
vi.mock('@xterm/addon-search', () => ({ SearchAddon: xterm.SearchAddon }))
vi.mock('@xterm/addon-web-links', () => ({ WebLinksAddon: xterm.Addon }))
vi.mock('@xterm/addon-unicode11', () => ({ Unicode11Addon: xterm.Addon }))

class Wire {
  static OPEN = 1
  static all: Wire[] = []
  readyState = 0
  binaryType = 'blob'
  sent: unknown[] = []
  closed = false
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  constructor(readonly url: string) {
    Wire.all.push(this)
  }
  send(data: string | Uint8Array) {
    this.sent.push(typeof data === 'string' ? JSON.parse(data) : new TextDecoder().decode(data))
  }
  close() {
    this.closed = true
  }
  receive(data: unknown) {
    act(() => this.onmessage?.({ data }))
  }
}

beforeEach(() => {
  Wire.all = []
  xterm.FakeTerminal.all = []
  xterm.SearchAddon.asked = []
  vi.stubGlobal('WebSocket', Wire)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'clipboard')
})

const SESSION: TerminalInfo = {
  id: 't1',
  title: 'bash',
  command: ['/bin/bash'],
  dir: '/home/me',
  opener: 'you',
  cols: 80,
  rows: 24,
  pid: 42,
  started: '2026-12-16T22:00:00Z',
  running: true,
  attached: 0,
}

function view({ answer = true, ...props }: Partial<TerminalViewProps> & { answer?: boolean } = {}) {
  const handlers = { onFocus: vi.fn(), onSearch: vi.fn(), onSearchClose: vi.fn(), onZoom: vi.fn(), onRestart: vi.fn(), onClose: vi.fn() }
  const result = render(<TerminalView session={SESSION} fontSize={13} scrollback={5000} searching={false} {...handlers} {...props} />)
  const wire = Wire.all[0]
  act(() => {
    wire.readyState = 1
  })
  wire.receive(JSON.stringify({ type: 'hello', session: 't1', offset: 0, answered: 0, answer }))
  return { ...result, ...handlers, wire, term: xterm.FakeTerminal.all[0] }
}

describe('a terminal view', () => {
  it('takes no size where its panel has no height, as in a drawer that is closed', () => {
    const fit = vi.spyOn(xterm.FitAddon.prototype, 'fit')
    let height = 0
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1368)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => height)
    const { rerender } = view()
    const drawn = (fontSize: number) => rerender(<TerminalView session={SESSION} fontSize={fontSize} scrollback={5000} searching={false} onFocus={vi.fn()} onSearch={vi.fn()} onSearchClose={vi.fn()} onZoom={vi.fn()} onRestart={vi.fn()} onClose={vi.fn()} />)
    drawn(14)
    expect(fit).not.toHaveBeenCalled()
    height = 300
    drawn(15)
    expect(fit).toHaveBeenCalledOnce()
  })

  it('draws what the app sends, acknowledges it, and sends typing back', () => {
    const { wire, term } = view()
    expect(wire.url).toMatch(/\/app\/terminals\/t1\/stream\?from=0$/)
    expect(term.options).toMatchObject({ fontSize: 13, scrollback: 5000, screenReaderMode: false })
    wire.receive(new TextEncoder().encode('$ ').buffer)
    expect(term.written).toEqual(['$ '])
    expect(wire.sent).toContainEqual({ type: 'ack', offset: 2 })
    act(() => term.data.forEach((handler) => handler('ls\r')))
    expect(wire.sent).toContain('ls\r')
  })

  it('takes what was typed for it while it started, in order, a paste as one', async () => {
    vi.stubGlobal('fetch', async () => Response.json(SESSION))
    const started = startToType({})
    fireEvent.keyDown(document.body, { key: 'l' })
    fireEvent.paste(document.body, { clipboardData: { getData: () => 'some words' } })
    await started
    const { wire, term } = view()
    fireEvent.keyDown(document.body, { key: 's' })
    expect(wire.sent.filter((sent) => typeof sent === 'string')).toEqual(['l', 's'])
    expect(term.pasted).toEqual(['some words'])
    fireEvent.pointerDown(document.body)
  })

  // A line taller than the face's own leaves a gap in every upright line, box and bar a program draws.
  it('leaves nothing between two lines, so that the boxes and blocks a program draws join', () => {
    expect(view().term.options.lineHeight).toBe(1)
  })

  it('turns the screen reader mode on and off as the setting says', () => {
    const { term, rerender, onFocus, onSearch, onSearchClose, onZoom, onRestart, onClose } = view({ screenReader: true })
    expect(term.options.screenReaderMode).toBe(true)
    const handlers = { onFocus, onSearch, onSearchClose, onZoom, onRestart, onClose }
    rerender(<TerminalView session={SESSION} fontSize={13} scrollback={5000} searching={false} screenReader={false} {...handlers} />)
    expect(term.options.screenReaderMode).toBe(false)
  })

  it("answers the program's questions only when the app says this page does", () => {
    const { wire, term } = view({ answer: false })
    const asks = () => term.handlers.get('CSI c')!([0]) // true: held, xterm.js does not answer
    expect(asks()).toBe(true)
    wire.receive(JSON.stringify({ type: 'answer', on: true }))
    expect(asks()).toBe(false)
  })

  it('hands the app-wide keys on, keeps the rest, and opens the search with its keys', () => {
    const { term, onSearch } = view()
    // Keys reach xterm in its textarea, inside the view's [data-terminal] box.
    const textarea = document.querySelector('[data-terminal] textarea')
    expect(textarea).not.toBeNull()
    const key = (code: string, mods: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { code, ...mods })
      Object.defineProperty(event, 'target', { value: textarea })
      return event
    }
    expect(term.keys!(key('KeyM', { altKey: true, shiftKey: true }))).toBe(false)
    expect(term.keys!(key('KeyL', { ctrlKey: true }))).toBe(true)
    expect(term.keys!(key('KeyK', { ctrlKey: true }))).toBe(true) // the palette's key is the shell's here
    expect(term.keys!(new KeyboardEvent('keyup', { code: 'KeyM', altKey: true, shiftKey: true }))).toBe(true)
    const find = navigator.platform.includes('Mac') ? key('KeyF', { metaKey: true }) : key('KeyF', { ctrlKey: true, shiftKey: true })
    expect(term.keys!(find)).toBe(false)
    expect(onSearch).toHaveBeenCalledOnce()
  })

  it('says how it ended, and offers to start again or close', async () => {
    const { wire, onRestart, onClose } = view()
    expect(screen.queryByText('Ended')).not.toBeInTheDocument()
    wire.receive(JSON.stringify({ type: 'exit', code: 3 }))
    expect(screen.getByText(/Ended/)).toHaveTextContent('Ended · exit 3')
    await userEvent.click(screen.getByRole('button', { name: 'Start again' }))
    expect(onRestart).toHaveBeenCalledOnce()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('starts afresh after output it missed, and has again what the program had set', () => {
    const { wire, term } = view()
    wire.receive(new TextEncoder().encode('a sequence that breaks o').buffer)
    wire.receive(JSON.stringify({ type: 'reset', offset: 9000, state: '\x1b[?2004h' }))
    wire.receive(new TextEncoder().encode('$ ').buffer)
    // What broke off ends first (CAN); the cursor shows, and the modes are back, before the output goes on.
    expect(term.written).toEqual(['a sequence that breaks o', '\x18', '[reset]', '\x1b[?25h\x1b[?2004h', '$ '])
  })

  const clipboard = () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    return writeText
  }

  // press gives xterm's own handler a key, as pressed in its textarea.
  const press = (term: InstanceType<typeof xterm.FakeTerminal>, init: KeyboardEventInit) => {
    const event = createEvent.keyDown(term.textarea, init) as KeyboardEvent
    Object.defineProperty(event, 'target', { value: term.textarea })
    return term.keys!(event)
  }

  it('starts a new line in a harness with Shift Enter, and leaves the key to a shell', () => {
    const harness = view({ session: { ...SESSION, harness: 'claude' } })
    expect(press(harness.term, { key: 'Enter', code: 'Enter', shiftKey: true })).toBe(false)
    expect(harness.wire.sent).toContain('\x1b\r')
    cleanup()
    Wire.all = []
    xterm.FakeTerminal.all = []
    const shell = view()
    expect(press(shell.term, { key: 'Enter', code: 'Enter', shiftKey: true })).toBe(true)
    expect(shell.wire.sent).not.toContain('\x1b\r')
  })

  it('has its text bigger, smaller and as usual by its own keys', () => {
    const { term, onZoom } = view()
    for (const key of ['+', '-', '0']) expect(press(term, { key, code: 'Slash', ctrlKey: true })).toBe(false)
    expect(onZoom.mock.calls).toEqual([[1], [-1], [0]])
  })

  it('copies what is selected, and then has nothing selected, so that the next Ctrl C stops the program', async () => {
    const copied = clipboard()
    const { term } = view()
    expect(press(term, { key: 'c', code: 'KeyC', ctrlKey: true })).toBe(true)
    term.selected = 'npm test'
    expect(press(term, { key: 'c', code: 'KeyC', ctrlKey: true })).toBe(false)
    await waitFor(() => expect(copied).toHaveBeenCalledWith('npm test'))
    expect(term.selected).toBe('')
  })

  it('takes what a program copies for the person, only while they are in it and only from what it says now', async () => {
    const copied = clipboard()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const { term, wire } = view()
    const copies = (text: string) => term.handlers.get('OSC 52')!(`c;${btoa(text)}`)
    expect(copies('not here')).toBe(true) // taken by the page, and dropped
    act(() => term.focus())
    await act(async () => {})
    copies('from the program')
    await waitFor(() => expect(copied.mock.calls).toEqual([['from the program']]))
    // Output drawn again after a reload copies nothing again.
    wire.receive(JSON.stringify({ type: 'hello', session: 't1', offset: 0, answered: 50, answer: true }))
    copies('an hour ago')
    await act(async () => {})
    expect(copied).toHaveBeenCalledOnce()
  })

  it('has a menu at a right click, with what its panel adds', async () => {
    const user = userEvent.setup()
    const { term, onSearch } = view({ menu: <span>Split right</span> })
    const box = document.querySelector('[data-terminal]')!
    fireEvent.contextMenu(box)
    expect(await screen.findByRole('menuitem', { name: /Copy/ })).toHaveAttribute('aria-disabled', 'true') // nothing selected
    expect(screen.getByText('Split right')).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Select all' }))
    expect(term.selected).toBe('all of it')
    fireEvent.contextMenu(box)
    expect(await screen.findByRole('menuitem', { name: /Copy/ })).not.toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('menuitem', { name: 'Clear' }))
    expect(term.clears).toBe(1)
    // A copy leaves nothing selected, as with its key.
    const copied = clipboard()
    fireEvent.contextMenu(box)
    await user.click(await screen.findByRole('menuitem', { name: /Copy/ }))
    expect(copied).toHaveBeenCalledWith('all of it')
    expect(term.selected).toBe('')
    fireEvent.contextMenu(box)
    await user.click(await screen.findByRole('menuitem', { name: /Find/ }))
    expect(onSearch).toHaveBeenCalledOnce()
  })

  it('says where a link leads as one rests on it, and opens or copies it from its menu', async () => {
    const user = userEvent.setup()
    const open = vi.fn()
    vi.stubGlobal('open', open)
    const said = vi.spyOn(toast, 'add').mockReturnValue('')
    const { term } = view()
    const box = document.querySelector<HTMLElement>('[data-terminal]')!
    const { activate, hover, leave } = term.options.linkHandler as Record<string, (event: MouseEvent, uri: string) => void>
    const uri = 'https://example.com/pull/7'
    hover(new MouseEvent('mousemove'), uri)
    expect(box.title).toBe(`${uri}\nCtrl click opens it`)
    fireEvent.contextMenu(box)
    leave(new MouseEvent('mousemove'), uri) // the pointer goes on to the menu
    expect(box.title).toBe('')
    await user.click(await screen.findByRole('menuitem', { name: /Open the link/ }))
    expect(open).toHaveBeenCalledWith(uri, '_blank', 'noopener,noreferrer')
    hover(new MouseEvent('mousemove'), uri)
    fireEvent.contextMenu(box)
    await user.click(await screen.findByRole('menuitem', { name: 'Copy the link' }))
    expect(await navigator.clipboard.readText()).toBe(uri)
    leave(new MouseEvent('mousemove'), uri)
    fireEvent.contextMenu(box)
    expect(await screen.findByRole('menuitem', { name: 'Select all' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /link/ })).toBeNull()
    // A press says how, unless it was another button's, to mark words, or for a program that takes the mouse.
    open.mockClear()
    activate(new MouseEvent('mouseup'), uri)
    expect(said).toHaveBeenCalledTimes(1)
    activate(new MouseEvent('mouseup', { button: 2 }), uri)
    activate(new MouseEvent('mouseup', { button: 2, ctrlKey: true }), uri)
    term.selected = 'example'
    activate(new MouseEvent('mouseup'), uri)
    term.selected = ''
    term.modes.mouseTrackingMode = 'any'
    activate(new MouseEvent('mouseup'), uri)
    expect(said).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    activate(new MouseEvent('mouseup', { ctrlKey: true }), uri)
    expect(open).toHaveBeenCalledOnce()
  })

  it('sends a program nothing for two fingers that pinch, unless it takes the mouse', () => {
    const { term } = view()
    const heard = vi.fn()
    term.textarea.addEventListener('wheel', heard)
    fireEvent.wheel(term.textarea, { deltaY: -4, ctrlKey: true })
    expect(heard).not.toHaveBeenCalled()
    fireEvent.wheel(term.textarea, { deltaY: -4 })
    term.modes.mouseTrackingMode = 'any'
    fireEvent.wheel(term.textarea, { deltaY: -4, ctrlKey: true })
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('draws what is selected again when it has the keys back, for it has another shade meanwhile', () => {
    const { term } = view()
    act(() => term.focus())
    expect(term.redrawn).toEqual([])
    term.selected = 'npm test'
    act(() => term.textarea.blur())
    act(() => term.focus())
    expect(term.redrawn).toEqual([[0, 23]])
  })

  it('says whether it has the keys', () => {
    const ref = { current: null as TerminalHandle | null }
    const { term } = view({ ref })
    expect(ref.current!.focus()).toBe(true)
    term.textarea.remove() // as when its tab is still behind
    expect(ref.current!.focus()).toBe(false)
  })

  it('shows a notice from the app for a while', () => {
    vi.useFakeTimers()
    try {
      const { wire } = view()
      wire.receive(JSON.stringify({ type: 'notice', detail: 'Output came too fast: part of it was skipped' }))
      expect(screen.getByRole('status')).toHaveTextContent('Output came too fast')
      act(() => vi.advanceTimersByTime(5000))
      expect(screen.queryByRole('status')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  describe('with a file dropped on it', () => {
    // carries has a file over the terminal, or lets go of it there, and says whether the terminal takes it.
    function carries(name: 'dragEnter' | 'dragOver' | 'dragLeave' | 'drop', types = ['Files'], at: Element = xterm.FakeTerminal.all[0].textarea) {
      const event = createEvent[name](at, { dataTransfer: { types, files: [], dropEffect: 'none' } })
      fireEvent(at, event)
      return event.defaultPrevented
    }
    const ring = () => document.querySelector('[data-slot="terminal-drop"]')

    it('writes its path, in the app’s own window', async () => {
      const own = appWindow('linux')
      const { term } = view()
      expect(carries('dragOver', ['text/plain'])).toBe(false)
      carries('dragEnter')
      expect(carries('dragOver')).toBe(true)
      carries('dragEnter', ['Files'], ring()!) // it comes between the pointer and the terminal
      carries('dragLeave')
      expect(ring()).toBeInTheDocument()
      carries('dragLeave', ['Files'], ring()!)
      expect(ring()).not.toBeInTheDocument()
      carries('dragEnter')
      expect(carries('drop')).toBe(true)
      expect(ring()).not.toBeInTheDocument()
      const [asked] = own.said('forge:files:KEY7:')
      own.asks({ kind: 'files', id: asked.split(':')[3], paths: ['/home/me/a b.txt'] })
      await waitFor(() => expect(term.pasted).toEqual(['/home/me/a\\ b.txt ']))
      expect(document.activeElement).toBe(term.textarea)
      expect(own.said('forge:front')).toHaveLength(1) // in front of the program that they came from
    })

    it('says what it left out, and what is no file yet', async () => {
      const own = appWindow('linux')
      const { term } = view()
      const drop = async (paths: string[]) => {
        carries('drop')
        const [asked] = own.said('forge:files:KEY7:')
        own.asks({ kind: 'files', id: asked.split(':')[3], paths })
        await act(async () => {})
      }
      await drop(['/tmp/a\nb', '/tmp/c'])
      expect(screen.getByRole('status')).toHaveTextContent('A name with a line break in it was left out')
      await drop([])
      expect(screen.getByRole('status')).toHaveTextContent('That is no file on this computer yet')
      expect(term.pasted).toEqual(['/tmp/c '])
    })

    it('leaves it to the page in a browser, which does not say where it is, and when the terminal has ended', () => {
      const { wire } = view()
      expect(carries('dragOver')).toBe(false)
      appWindow('linux')
      expect(carries('dragOver')).toBe(true)
      wire.receive(JSON.stringify({ type: 'exit', code: 0 }))
      expect(carries('drop')).toBe(false)
    })
  })

  it('leaves nothing behind when it goes', () => {
    const { wire, term, unmount } = view()
    unmount()
    expect(term.disposed).toBe(true)
    expect(wire.closed).toBe(true)
  })

  describe('its search', () => {
    // The panel around it says whether the search is open.
    function Around() {
      const [searching, setSearching] = useState(false)
      return (
        <TooltipProvider delay={0}>
          <TerminalView session={SESSION} fontSize={13} scrollback={5000} searching={searching} onFocus={() => {}} onSearch={() => setSearching(true)} onSearchClose={() => setSearching(false)} onZoom={() => {}} onRestart={() => {}} onClose={() => {}} />
        </TooltipProvider>
      )
    }
    const press = (key: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key, code: `Key${key.toUpperCase()}`, cancelable: true, ...init })
    const found = (index: number, count: number) => act(() => xterm.SearchAddon.tell?.({ resultIndex: index, resultCount: count }))
    function open(selected = '') {
      render(<Around />)
      const term = xterm.FakeTerminal.all[0]
      term.selected = selected
      act(() => void term.keys?.(press('f', { ctrlKey: true, shiftKey: true })))
      return { term, field: screen.getByRole<HTMLInputElement>('textbox', { name: 'Find in the terminal' }), asked: xterm.SearchAddon.asked }
    }

    it('starts from the newest match, goes up with Enter and back down with Shift Enter, and says which one shows', () => {
      const { field, asked } = open()
      expect(field).toHaveFocus()
      expect(asked).toEqual([])
      fireEvent.change(field, { target: { value: 'error' } })
      found(11, 12)
      expect(screen.getByRole('search')).toHaveTextContent('12 of 12')
      fireEvent.keyDown(field, { key: 'Enter' })
      fireEvent.keyDown(field, { key: 'Enter', shiftKey: true })
      fireEvent.keyDown(field, { key: 'ArrowUp' })
      fireEvent.keyDown(field, { key: 'ArrowDown' })
      fireEvent.click(screen.getByRole('button', { name: 'Older match' }))
      expect(asked).toEqual([['older', 'error', false], ['older', 'error', false], ['newer', 'error', false], ['older', 'error', false], ['newer', 'error', false], ['older', 'error', false]])
      found(-1, 1000) // more than are counted
      expect(screen.getByRole('search')).toHaveTextContent('1000+')
      found(-1, 0)
      expect(screen.getByRole('search')).toHaveTextContent('No match')
    })

    it('matches the case when asked, counting anew, and marks nothing once its field is empty', () => {
      const { field, asked } = open()
      fireEvent.change(field, { target: { value: 'Error' } })
      const matchCase = screen.getByRole('button', { name: 'Match case' })
      expect(matchCase).toHaveAttribute('aria-pressed', 'false')
      fireEvent.click(matchCase)
      expect(matchCase).toHaveAttribute('aria-pressed', 'true')
      expect(asked).toEqual([['older', 'Error', false], ['clear'], ['older', 'Error', true]])
      found(0, 3)
      fireEvent.change(field, { target: { value: '' } })
      expect(asked.at(-1)).toEqual(['clear'])
      expect(screen.getByRole('search')).not.toHaveTextContent('3') // no count of nothing
    })

    it('looks for the word selected, keeps it for the next time, and has the keys again when it is open', () => {
      const { term, field, asked } = open('fix-the-login')
      expect(field).toHaveValue('fix-the-login')
      expect([field.selectionStart, field.selectionEnd]).toEqual([0, 13]) // typing replaces it
      expect(asked).toEqual([['older', 'fix-the-login', false]])
      act(() => term.focus())
      term.selected = 'two\nlines' // no word to look for
      act(() => void term.keys?.(press('f', { ctrlKey: true, shiftKey: true })))
      expect(field).toHaveFocus()
      expect(field).toHaveValue('fix-the-login')
      fireEvent.keyDown(field, { key: 'Escape' })
      expect(screen.queryByRole('search')).toBeNull()
      expect(term.textarea).toHaveFocus()
      act(() => void term.keys?.(press('f', { ctrlKey: true, shiftKey: true })))
      expect(screen.getByRole('textbox', { name: 'Find in the terminal' })).toHaveValue('fix-the-login')
    })

    it('closes at once at Escape from its keys too', async () => {
      const { term } = open()
      const user = userEvent.setup()
      await user.tab()
      expect(screen.getByRole('button', { name: 'Match case' })).toHaveFocus()
      expect(await screen.findByText('Match case', undefined, { timeout: 2000 })).toBeVisible() // the tip, which closes at Escape too
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('search')).toBeNull()
      expect(term.textarea).toHaveFocus()
    })
  })
})
