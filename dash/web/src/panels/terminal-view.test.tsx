// One terminal view (F2) with xterm.js stood in for: output from the app is drawn and acknowledged,
// typing goes back, the app-wide keys go on to the workbench, an exit shows the ended bar, and the
// view leaves nothing behind when it goes.
import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSaidTitles } from '@/lib/terminal-names'
import type { TerminalInfo } from '@/lib/terminals'
import { TerminalView, type TerminalViewProps } from './terminal-view'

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
    titles: Handler<string>[] = []
    unicode = { activeVersion: '' }
    constructor(options: Record<string, unknown>) {
      this.options = { ...options }
      FakeTerminal.all.push(this)
    }
    loadAddon() {}
    open(element: HTMLElement) {
      element.append(document.createElement('textarea'))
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
      registerOscHandler: () => ({ dispose() {} }),
    }
    reset() {
      this.resets++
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
    onTitleChange(handler: Handler<string>) {
      this.titles.push(handler)
      return { dispose() {} }
    }
    hasSelection() {
      return false
    }
    getSelection() {
      return ''
    }
    clearSelection() {}
    selectAll() {}
    focus() {}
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
      onDidChangeResults = disposable
      findNext() {}
      findPrevious() {}
      clearDecorations() {}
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
  vi.stubGlobal('WebSocket', Wire)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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
  const handlers = { onFocus: vi.fn(), onSearch: vi.fn(), onSearchClose: vi.fn(), onRestart: vi.fn(), onClose: vi.fn() }
  const result = render(<TerminalView session={SESSION} fontSize={13} scrollback={5000} searching={false} {...handlers} {...props} />)
  const wire = Wire.all[0]
  act(() => {
    wire.readyState = 1
  })
  wire.receive(JSON.stringify({ type: 'hello', session: 't1', offset: 0, answered: 0, answer }))
  return { ...result, ...handlers, wire, term: xterm.FakeTerminal.all[0] }
}

describe('a terminal view', () => {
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

  // A line taller than the face's own leaves a gap in every upright line, box and bar a program draws.
  it('leaves nothing between two lines, so that the boxes and blocks a program draws join', () => {
    expect(view().term.options.lineHeight).toBe(1)
  })

  it('turns the screen reader mode on and off as the setting says', () => {
    const { term, rerender, onFocus, onSearch, onSearchClose, onRestart, onClose } = view({ screenReader: true })
    expect(term.options.screenReaderMode).toBe(true)
    const handlers = { onFocus, onSearch, onSearchClose, onRestart, onClose }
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

  it('hears what its program calls its window', () => {
    const { term } = view()
    const { result } = renderHook(() => useSaidTitles())
    act(() => term.titles.forEach((tell) => tell('✳ Fix the login tests')))
    expect(result.current.get('t1')).toBe('Fix the login tests')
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

  it('leaves nothing behind when it goes', () => {
    const { wire, term, unmount } = view()
    unmount()
    expect(term.disposed).toBe(true)
    expect(wire.closed).toBe(true)
  })
})
