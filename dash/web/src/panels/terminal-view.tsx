// One terminal on glass: xterm.js draws it, and a TerminalStream (lib/terminals.ts) brings its bytes
// from the app and takes the keys back. Glass stays dark in the light theme; the sixteen ANSI colours
// are the term-* tokens. The view lives as long as its session has a tab, shown or not, so switching
// tabs keeps its screen and scrollback; while it is not on screen the app does not wait for it.
//
// Keys go to the terminal, except the app's global ones (workbench/keys.ts), and copy, paste and find:
// Cmd C, Cmd V and Cmd F on a Mac; elsewhere Ctrl Shift C (or Ctrl C with text selected), Ctrl Shift V
// (Ctrl V too on Windows) and Ctrl Shift F. A link opens with Ctrl or Cmd and a click.
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Icon } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { saidTitle } from '@/lib/terminal-names'
import { TerminalStream, type StreamState, type TerminalInfo } from '@/lib/terminals'
import { cn } from '@/lib/utils'
import { platform } from '@/workbench/keys'
import { binaryBytes, holdAnswers, keyAction, monoFont, openLink, readTheme, searchDecorations } from './terminal-parts'
import { copyText } from '@/lib/clipboard'

export interface TerminalHandle {
  focus(): void
  size(): { cols: number; rows: number }
  copy(): void
  paste(): void
  selectAll(): void
  clear(): void
}

export interface TerminalViewProps {
  ref?: Ref<TerminalHandle>
  session: TerminalInfo
  fontSize: number
  // zoom is the page's zoom (the app's text size), which the terminal undoes: it has its own text size.
  zoom?: number
  scrollback: number
  screenReader?: boolean // a screen reader reads what the terminal prints (Settings › Terminals)
  searching: boolean
  onFocus(): void
  onSearch(): void // the find keys: the panel opens the search
  onSearchClose(): void
  onRestart(): void
  onClose(): void
}

export function TerminalView({
  ref,
  session,
  fontSize,
  zoom = 1,
  scrollback,
  screenReader = false,
  searching,
  onFocus,
  onSearch,
  onSearchClose,
  onRestart,
  onClose,
}: TerminalViewProps) {
  const host = useRef<HTMLDivElement>(null)
  const parts = useRef<{ term: Terminal; fit: FitAddon; search: SearchAddon; stream: TerminalStream } | null>(null)
  const [exit, setExit] = useState<number | null>(null)
  const [connection, setConnection] = useState<StreamState>('connecting')
  const [gone, setGone] = useState(false) // closed, here or in another window
  const [notice, setNotice] = useState<string | null>(null)
  const [results, setResults] = useState<{ index: number; count: number } | null>(null)

  const focused = useEffectEvent(onFocus)
  const find = useEffectEvent(onSearch)
  const initial = useEffectEvent(() => ({ fontSize, scrollback, screenReaderMode: screenReader }))

  useEffect(() => {
    const element = host.current!
    const term = new Terminal({
      ...initial(),
      allowProposedApi: true, // the search add-on's match highlights
      fontFamily: monoFont(),
      // The face's own line, so that the boxes and blocks a program draws meet from line to line.
      lineHeight: 1,
      cursorBlink: true,
      cursorInactiveStyle: 'outline',
      theme: readTheme(),
      linkHandler: { activate: (event, uri) => openLink(event, uri), allowNonHttpProtocols: false },
    })
    const fit = new FitAddon()
    const search = new SearchAddon()
    term.loadAddon(fit)
    term.loadAddon(search)
    term.loadAddon(new WebLinksAddon(openLink))
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    term.open(element)
    // The program's questions are answered once the stream says this page answers them.
    let answering = false
    const held = holdAnswers(term.parser, () => answering)

    const stream = new TerminalStream(session.id, {
      write: (data, done) => term.write(data, done),
      reset: () => term.reset(),
      exited: (code) => setExit(code),
      closed: () => setGone(true),
      notice: (text) => setNotice(text),
      state: (state) => setConnection(state),
      // After the output written before it, in xterm's order.
      answer: (on) => term.write('', () => {
        answering = on
      }),
    })
    parts.current = { term, fit, search, stream }

    const copy = () => {
      const text = term.getSelection()
      if (text) void copyText(text).catch(() => undefined)
    }
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true
      switch (keyAction(event, term.hasSelection())) {
        case 'app':
          return false // it goes on to the workbench
        case 'copy':
          event.preventDefault()
          copy()
          if (platform() !== 'mac') term.clearSelection()
          return false
        case 'paste':
          return false // the browser pastes into the terminal
        case 'find':
          event.preventDefault()
          find()
          return false
        case 'select-all':
          event.preventDefault()
          term.selectAll()
          return false
      }
      return true
    })
    const subscriptions = [
      term.onData((data) => stream.input(data)),
      term.onBinary((data) => stream.input(binaryBytes(data))),
      term.onResize(({ cols, rows }) => stream.resize(cols, rows)),
      term.onTitleChange((title) => saidTitle(session.id, title)),
      search.onDidChangeResults(({ resultIndex, resultCount }) => setResults({ index: resultIndex, count: resultCount })),
    ]

    // The terminal fills its box; the box has no size while it is hidden.
    let frame = 0
    const refit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (element.clientWidth > 0 && element.clientHeight > 0) fit.fit()
      })
    }
    const resizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(refit)
    resizes?.observe(element)

    // On screen: shown in its pane, its panel's tab in front, and the page's tab too.
    let intersecting = typeof IntersectionObserver === 'undefined'
    const tell = () => stream.setHidden(!intersecting || document.visibilityState === 'hidden')
    const sight =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            intersecting = entries.some((entry) => entry.isIntersecting)
            tell()
          })
    sight?.observe(element)
    document.addEventListener('visibilitychange', tell)

    // The theme: glass changes a shade between dark and light.
    const retheme = () => {
      term.options.theme = readTheme()
    }
    const themes = new MutationObserver(retheme)
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette-rev'] })
    const scheme = window.matchMedia?.('(prefers-color-scheme: light)')
    scheme?.addEventListener('change', retheme)

    element.addEventListener('focusin', focused)
    tell()
    stream.start()
    refit()

    return () => {
      cancelAnimationFrame(frame)
      element.removeEventListener('focusin', focused)
      document.removeEventListener('visibilitychange', tell)
      scheme?.removeEventListener('change', retheme)
      themes.disconnect()
      sight?.disconnect()
      resizes?.disconnect()
      for (const subscription of [...subscriptions, ...held]) subscription.dispose()
      stream.stop()
      parts.current = null
      term.dispose()
    }
  }, [session.id])

  useEffect(() => {
    const current = parts.current
    if (!current) return
    current.term.options.fontSize = fontSize
    current.term.options.scrollback = scrollback
    current.term.options.screenReaderMode = screenReader
    if ((host.current?.clientWidth ?? 0) > 0) current.fit.fit()
  }, [fontSize, scrollback, screenReader])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  useImperativeHandle(
    ref,
    () => ({
      focus: () => parts.current?.term.focus(),
      size: () => ({ cols: parts.current?.term.cols ?? 80, rows: parts.current?.term.rows ?? 24 }),
      copy: () => {
        const text = parts.current?.term.getSelection()
        if (text) void copyText(text).catch(() => undefined)
      },
      paste: () => {
        void navigator.clipboard?.readText().then((text) => parts.current?.term.paste(text))
      },
      selectAll: () => parts.current?.term.selectAll(),
      clear: () => parts.current?.term.clear(),
    }),
    [],
  )

  const code = exit ?? session.exit_code ?? null
  const ended = !session.running || exit !== null
  return (
    <div data-slot="terminal-view" className="relative flex h-full min-h-0 flex-col bg-glass">
      {searching && (
        <SearchBar
          results={results}
          onFind={(text, backwards) => {
            const search = parts.current?.search
            if (!search) return
            const options = { decorations: searchDecorations(), incremental: !backwards }
            if (backwards) search.findPrevious(text, options)
            else search.findNext(text, options)
          }}
          onClose={() => {
            parts.current?.search.clearDecorations()
            setResults(null)
            onSearchClose()
            parts.current?.term.focus()
          }}
        />
      )}
      {/* The padding is outside the terminal's box: xterm's fit takes the box's whole height. */}
      <div className="min-h-0 flex-1 py-1.5 pr-1 pl-2.5">
        <div ref={host} data-terminal="" className="h-full w-full overflow-hidden" style={zoom === 1 ? undefined : { zoom: 1 / zoom }} />
      </div>
      {connection !== 'open' && !ended && !gone && (
        <span data-slot="terminal-connection" className="absolute top-2 right-3 mono-meta text-glass-dim">
          {connection === 'closed' ? 'reconnecting…' : 'connecting…'}
        </span>
      )}
      {notice && (
        <p role="status" className="m-0 border-t border-glass-off px-3 py-1 mono-meta text-glass-amber">
          {notice}
        </p>
      )}
      {ended && (
        <div data-slot="terminal-ended" className="flex items-center gap-3 border-t border-glass-off px-3 py-1.5">
          <Lamp state={code === 0 ? 'green' : 'red'} decorative />
          <span className="text-body text-glass-ink">
            Ended{code !== null && <span className="mono-meta text-glass-dim"> · exit {code}</span>}
          </span>
          <span className="flex-1" />
          <Button variant="outline" size="sm" onClick={onRestart}>
            Start again
          </Button>
          <Button variant="glass" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      )}
    </div>
  )
}

function SearchBar({ results, onFind, onClose }: { results: { index: number; count: number } | null; onFind(text: string, backwards: boolean): void; onClose(): void }) {
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  const counted = results && text ? (results.count === 0 ? 'no match' : `${results.index + 1} of ${results.count}`) : ''
  return (
    <div data-slot="terminal-search" role="search" className="flex items-center gap-1.5 border-b border-glass-off px-2 py-1">
      <Icon name="search" size={14} className="text-glass-dim" />
      <input
        ref={input}
        aria-label="Find in the terminal"
        value={text}
        placeholder="Find"
        className={cn('h-6 min-w-0 flex-1 rounded-small border border-glass-off bg-transparent px-1.5 font-mono text-[12px] text-glass-ink outline-offset-0', 'focus-visible:border-glass-dim')}
        onChange={(event) => {
          setText(event.target.value)
          if (event.target.value) onFind(event.target.value, false)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && text) {
            event.preventDefault()
            onFind(text, event.shiftKey)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
        }}
      />
      <span className="min-w-16 text-right mono-meta text-glass-dim" aria-live="polite">
        {counted}
      </span>
      <Tip label="Previous match" shortcut="Shift Enter">
        <Button variant="glass" size="icon-sm" aria-label="Previous match" disabled={!text} onClick={() => onFind(text, true)}>
          <Icon name="arrow" size={14} className="-rotate-90" />
        </Button>
      </Tip>
      <Tip label="Next match" shortcut="Enter">
        <Button variant="glass" size="icon-sm" aria-label="Next match" disabled={!text} onClick={() => onFind(text, false)}>
          <Icon name="arrow" size={14} className="rotate-90" />
        </Button>
      </Tip>
      <Tip label="Close the search" shortcut="Esc">
        <Button variant="glass" size="icon-sm" aria-label="Close the search" onClick={onClose}>
          <Icon name="close" size={14} />
        </Button>
      </Tip>
    </div>
  )
}
