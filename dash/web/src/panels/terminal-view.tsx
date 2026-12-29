// One terminal on glass: xterm.js draws it, and a TerminalStream (lib/terminals.ts) brings its bytes
// from the app and takes the keys back. Glass stays dark in the light theme; the sixteen ANSI colours
// are the term-* tokens. The view lives as long as its session has a tab, shown or not, so switching
// tabs keeps its screen and scrollback; while it is not on screen the app does not wait for it.
//
// Keys go to the terminal, except the app's global ones (workbench/keys.ts), and copy, paste, find and the text
// size: Cmd C, Cmd V, Cmd F and Cmd + − 0 on a Mac; elsewhere Ctrl Shift C (or Ctrl C with text selected), Ctrl
// Shift V (Ctrl V too on Windows), Ctrl Shift F and Ctrl + − 0. In a harness Shift Enter starts a new line. A link
// opens with Ctrl or Cmd and a click; a right click opens the terminal's menu. A file dropped on it is typed as its path.
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { copyFromProgram, copyText, pastedText } from '@/lib/clipboard'
import { tellWindow } from '@/lib/desktop'
import { openOutside } from '@/lib/outside'
import { turns } from '@/lib/terminal-turns'
import { TerminalStream, type StreamState, type TerminalInfo } from '@/lib/terminals'
import { useDroppedPaths } from '@/lib/use-dropped-paths'
import { onSystemMode } from '@/theme/theme'
import { platform } from '@/workbench/keys'
import { PointMenu } from '@/workbench/PieceMenu'
import { takesTyped } from '@/workbench/type-ahead'
import { pointOf, type Point } from '@/workbench/use-pieces'
import { followBox, hasRoom, noteDrawn, watchSight } from './terminal-box'
import {
  binaryBytes,
  copiedText,
  holdAnswers,
  keyAction,
  letGo,
  KEYS_HERE,
  monoFont,
  MOST_MATCHES,
  NEW_LINE,
  openLink,
  readTheme,
  searchDecorations,
  typedPaths,
  wordIn,
  type Matches,
  type Search,
} from './terminal-parts'
import { TerminalSearch } from './terminal-search'

export interface TerminalHandle {
  focus(): boolean // whether it has the keys now: not while its tab is only coming to the front
  size(): { cols: number; rows: number }
  element(): HTMLElement | null
  find(): void // opens the search in its text, as its key does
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
  menu?: ReactNode // what its panel adds to the terminal's menu
  onFocus(): void
  onSearch(): void // the find keys: the panel opens the search
  onSearchClose(): void
  onZoom(by: -1 | 0 | 1): void // the text a step smaller or bigger, or its usual size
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
  menu,
  onFocus,
  onSearch,
  onSearchClose,
  onZoom,
  onRestart,
  onClose,
}: TerminalViewProps) {
  const host = useRef<HTMLDivElement>(null)
  const parts = useRef<{ term: Terminal; fit: FitAddon; search: SearchAddon; stream: TerminalStream } | null>(null)
  const [exit, setExit] = useState<number | null>(null)
  const [connection, setConnection] = useState<StreamState>('connecting')
  const [gone, setGone] = useState(false) // closed, here or in another window
  const [notice, setNotice] = useState<string | null>(null)
  const [sought, setSought] = useState<Search>({ text: '', matchCase: false }) // kept while the terminal is, for the next search
  const [matches, setMatches] = useState<Matches | null>(null)
  const field = useRef<HTMLInputElement>(null) // the search's
  const [asked, setAsked] = useState<{ point: Point; selected: boolean; link: string | null } | null>(null) // its menu, at a right click
  const link = useRef<string | null>(null) // the one under the pointer

  // look looks for a word: from the match shown, up to an older one or down to a newer one, or, when it is another
  // word, for the newest that is not below that.
  const look = (search: Search, to: 'older' | 'newer' = 'older') => {
    const { search: addon, term } = parts.current ?? {}
    if (!addon || !term) return
    if (!search.text) {
      addon.clearDecorations()
      term.clearSelection()
      return setMatches(null)
    }
    const options = { caseSensitive: search.matchCase, decorations: searchDecorations() }
    if (to === 'older') addon.findPrevious(search.text, options)
    else addon.findNext(search.text, options)
  }
  const change = (search: Search) => {
    if (search.matchCase !== sought.matchCase) {
      // From the newest again. The add-on counts anew only for another word, or for one it has forgotten.
      parts.current?.term.clearSelection()
      parts.current?.search.clearDecorations()
    }
    setSought(search)
    look(search)
  }
  // The word selected is the one to look for. A search that is open has the keys again.
  const openSearch = () => {
    const word = wordIn(parts.current?.term.getSelection() ?? '')
    const next = word ? { ...sought, text: word } : sought
    if (!searching) {
      setSought(next)
      return onSearch()
    }
    if (word) change(next)
    field.current?.focus()
    field.current?.select()
  }

  const focused = useEffectEvent(onFocus)
  const find = useEffectEvent(openSearch)
  const zoomed = useEffectEvent(onZoom)
  const theme = useEffectEvent(() => readTheme(searching))
  const inHarness = useEffectEvent(() => !!session.harness)
  const initial = useEffectEvent(() => ({ fontSize, scrollback, screenReaderMode: screenReader }))

  useEffect(() => {
    const element = host.current!
    // Where a link leads shows as one rests on it: what a program writes for it can say anything.
    const links = {
      // xterm tells of every button. A press alone can be for a program that takes the mouse, or have marked words.
      activate: (event: MouseEvent, uri: string) => {
        if (event.button !== 0) return
        const meant = event.ctrlKey || event.metaKey || (term.modes.mouseTrackingMode === 'none' && !term.hasSelection())
        if (meant) openLink(event, uri)
      },
      hover: (_: MouseEvent, uri: string) => {
        link.current = uri
        element.title = `${uri}\n${KEYS_HERE().link} opens it`
      },
      leave: () => {
        link.current = null
        element.removeAttribute('title')
      },
    }
    const term = new Terminal({
      ...initial(),
      allowProposedApi: true, // the search add-on's match highlights
      fontFamily: monoFont(),
      // The face's own line, so that the boxes and blocks a program draws meet from line to line.
      lineHeight: 1,
      cursorBlink: true,
      cursorInactiveStyle: 'outline',
      theme: readTheme(),
      linkHandler: { ...links, allowNonHttpProtocols: false },
    })
    const fit = new FitAddon()
    const search = new SearchAddon({ highlightLimit: MOST_MATCHES })
    term.loadAddon(fit)
    term.loadAddon(search)
    term.loadAddon(new WebLinksAddon(links.activate, links))
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    term.open(element)
    // The program's questions are answered once the stream says this page answers them. What it copies for the
    // user is taken when it says so now, not in output drawn again, and while they are in the terminal.
    let answering = false
    let live = false
    let held = false
    const handlers = [
      ...holdAnswers(term.parser, () => answering),
      term.parser.registerOscHandler(52, (data) => {
        const text = live && held ? copiedText(data) : null
        if (text) void copyFromProgram(text).catch(() => undefined)
        return true
      }),
    ]

    const out = turns.join(term, () => held)
    const stream = new TerminalStream(session.id, {
      write: (data, done) => out.write(data, done),
      // In xterm's order, after the output it still has to draw: a sequence that broke off there ends (CAN), and
      // the cursor, which xterm's own reset leaves hidden, shows.
      reset: (state) => {
        out.write('\x18', () => term.reset())
        out.write(`\x1b[?25h${state}`)
      },
      exited: (code) => setExit(code),
      closed: () => setGone(true),
      notice: (text) => setNotice(text),
      state: (state) => setConnection(state),
      // After the output written before it, in xterm's order.
      answer: (on, now) => out.write('', () => {
        answering = on
        live = now
      }),
    })
    parts.current = { term, fit, search, stream }

    const copy = () => {
      const text = term.getSelection()
      if (text) void copyText(text).catch(() => undefined)
    }
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown') return true
      const action = keyAction(event, { selected: term.hasSelection(), harness: inHarness() })
      switch (action) {
        case 'app':
          return false // it goes on to the workbench
        case 'new-line':
          event.preventDefault()
          stream.input(NEW_LINE)
          return false
        case 'bigger':
        case 'smaller':
        case 'usual':
          event.preventDefault()
          zoomed(action === 'bigger' ? 1 : action === 'smaller' ? -1 : 0)
          return false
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
      search.onDidChangeResults(({ resultIndex, resultCount }) => setMatches({ index: resultIndex, count: resultCount })),
    ]

    const leaveBox = followBox(element, () => {
      fit.fit()
      noteDrawn(element, term.cols, term.rows)
    })
    const leaveSight = watchSight(element, (sight) => {
      held = sight.held
      stream.see(sight)
      if (!held) letGo(term)
    })

    // A right press is for the terminal's menu, not for a program that listens to the mouse.
    const pressed = (event: MouseEvent) => {
      if (event.button === 2 || (event.ctrlKey && platform() === 'mac')) event.stopPropagation()
    }
    element.addEventListener('mousedown', pressed, true)
    element.addEventListener('mouseup', pressed, true)
    // Two fingers that pinch come as a wheel with Ctrl, and scroll nothing: xterm would send a program the arrow keys for it.
    const pinched = (event: WheelEvent) => {
      if (event.ctrlKey && term.modes.mouseTrackingMode === 'none') event.stopPropagation()
    }
    element.addEventListener('wheel', pinched, true)

    // The theme: glass changes a shade between dark and light.
    const retheme = () => {
      term.options.theme = theme()
    }
    const themes = new MutationObserver(retheme)
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette-rev'] })
    const unwatch = onSystemMode(retheme)

    // What is selected has a quieter shade while the keys are elsewhere, as in the terminal's own menu. When they come
    // back, xterm draws no line again but the cursor's, and the words would keep it.
    const shaded = () => {
      if (term.hasSelection()) term.refresh(0, term.rows - 1)
    }
    element.addEventListener('focusin', focused)
    element.addEventListener('focusin', shaded)
    stream.start()
    const leaveTyped = takesTyped(session.id, element, (text, pasted) => (pasted ? term.paste(text) : stream.input(text)))

    return () => {
      leaveTyped()
      element.removeEventListener('focusin', focused)
      element.removeEventListener('focusin', shaded)
      element.removeEventListener('mousedown', pressed, true)
      element.removeEventListener('mouseup', pressed, true)
      element.removeEventListener('wheel', pinched, true)
      unwatch()
      themes.disconnect()
      leaveSight()
      leaveBox()
      for (const subscription of [...subscriptions, ...handlers]) subscription.dispose()
      stream.stop()
      out.leave()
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
    if (host.current && hasRoom(host.current)) current.fit.fit()
  }, [fontSize, scrollback, screenReader])

  useEffect(() => {
    if (parts.current) parts.current.term.options.theme = readTheme(searching)
  }, [searching])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  useImperativeHandle(ref, () => ({
    focus: () => {
      const term = parts.current?.term
      term?.focus()
      return !!term?.textarea && term.textarea.ownerDocument.activeElement === term.textarea
    },
    size: () => ({ cols: parts.current?.term.cols ?? 80, rows: parts.current?.term.rows ?? 24 }),
    element: () => host.current,
    find: openSearch,
  }))
  const copied = (text: string | undefined) => {
    if (text) void copyText(text).catch(() => setNotice('The clipboard refused the text'))
  }
  // As with its key: outside a Mac nothing is selected afterwards, so that the next Ctrl C stops the program.
  const copy = () => {
    const term = parts.current?.term
    copied(term?.getSelection())
    if (platform() !== 'mac') term?.clearSelection()
  }
  const paste = () => {
    pastedText(parts.current?.term.element?.ownerDocument.defaultView).then(
      (text) => parts.current?.term.paste(text),
      () => setNotice(`This window may not read the clipboard: press ${KEYS_HERE().paste} to paste`),
    )
  }

  const code = exit ?? session.exit_code ?? null
  const ended = !session.running || exit !== null
  const { over, place } = useDroppedPaths(
    (paths) => {
      const { text, left } = typedPaths(paths, session.command[0])
      if (text) parts.current?.term.paste(text)
      parts.current?.term.focus()
      tellWindow('front') // the files came from another program's window, and what is typed next is for this one
      if (left) setNotice('A name with a line break in it was left out')
      else if (!text) setNotice('That is no file on this computer yet: save it, then drop it here')
    },
    () => setNotice('Where the file is could not be read: drop it again'),
    ended || gone,
  )
  return (
    <div data-slot="terminal-view" className="relative flex h-full min-h-0 flex-col bg-glass" {...place}>
      {searching && (
        <TerminalSearch
          field={field}
          search={sought}
          matches={matches}
          onChange={change}
          onStep={(to) => look(sought, to)}
          onClose={() => {
            parts.current?.search.clearDecorations()
            setMatches(null)
            onSearchClose()
            parts.current?.term.focus()
          }}
        />
      )}
      {/* The padding is outside the terminal's box: xterm's fit takes the box's whole height. */}
      <div
        className="min-h-0 flex-1 py-1.5 pr-1 pl-2.5"
        onContextMenu={(event) => {
          event.preventDefault()
          parts.current?.term.focus() // which has the keys again once the menu has closed
          setAsked({ point: pointOf(event), selected: !!parts.current?.term.hasSelection(), link: link.current })
        }}
      >
        <div ref={host} data-terminal="" className="h-full w-full overflow-hidden" style={zoom === 1 ? undefined : { zoom: 1 / zoom }} />
      </div>
      {asked && (
        <PointMenu point={asked.point} onClose={() => setAsked(null)}>
          {asked.link && (
            <>
              <DropdownMenuItem onClick={() => openOutside(asked.link!)}>
                Open the link
                <DropdownMenuShortcut>{KEYS_HERE().link}</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => copied(asked.link!)}>Copy the link</DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem disabled={!asked.selected} onClick={copy}>
            Copy
            <DropdownMenuShortcut>{KEYS_HERE().copy}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={ended} onClick={paste}>
            Paste
            <DropdownMenuShortcut>{KEYS_HERE().paste}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => parts.current?.term.selectAll()}>Select all</DropdownMenuItem>
          <DropdownMenuItem onClick={openSearch}>
            Find…
            <DropdownMenuShortcut>{KEYS_HERE().find}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => parts.current?.term.clear()}>Clear</DropdownMenuItem>
          {menu && <DropdownMenuSeparator />}
          {menu}
        </PointMenu>
      )}
      {/* Over everything, so that a drag stays on one thing while the lines under it are drawn anew. */}
      {over && <div data-slot="terminal-drop" className="absolute inset-1 z-10 rounded-key bg-glass-ink/5 ring-2 ring-glass-ink/70 ring-inset" />}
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
