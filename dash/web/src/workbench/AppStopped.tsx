// What a window shows when the app itself stopped in it. A panel that fails says so in its own place (PanelBoundary);
// a fault around the panels, in the bar, the sidebar or what an extension adds to them, takes the whole page with it,
// and a window with nothing in it says nothing, for ever when the cause comes back with each load. The same goes for a
// page that ends by itself each time (lib/page-ended.ts). This page says what happened, and has the ways on: load it
// again, or start without extensions, at Manage, where the one that did it can be turned off. It uses nothing that could
// have failed: no live data, no settings, no store.
import { Component, useState, type ErrorInfo, type ReactNode } from 'react'
import { Brand } from '@/components/forge/mark'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon } from '@/components/ui/empty'
import type { AppStatus } from '@/lib/api'
import { listedExtensions } from '@/lib/extensions'
import { extensionsOff, start } from '@/lib/extensions-off'
import type { Socket } from '@/lib/socket'
import { useCopied } from '@/lib/use-copied'
import { PlainWindowControls } from './WindowControls'

interface State {
  error: Error | null
  details: string
}

const ENDED = 'Its page ended by itself, twice in a row. It may have needed more memory than there is.'

interface Props {
  socket: Socket
  ended?: number // how many pages before this one ended by themselves in this window
  children: ReactNode
}

export class AppBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    const ended = (props.ended ?? 0) > 1
    this.state = { error: ended ? new Error(ENDED) : null, details: ended ? detailsOf(ENDED, null, undefined) : '' }
  }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('The app stopped in this window.', error, info.componentStack)
    this.setState({ details: detailsOf(error, info.componentStack, this.props.socket.lastEvent('status') as AppStatus | undefined) })
  }

  override render() {
    const { error, details } = this.state
    return error ? <AppStopped message={error.message} details={details} /> : this.props.children
  }
}

// detailsOf is what "Copy the details" copies, for whoever looks for the cause.
function detailsOf(error: unknown, parts: string | null | undefined, status: AppStatus | undefined): string {
  const on = listedExtensions().filter((e) => e.state === 'on')
  return [
    'The app stopped in this window.',
    '',
    `App: ${status?.version ?? 'unknown'}, forge ${status?.forge?.version ?? 'unknown'}`,
    `Page: ${window.location.hash || '#/'}`,
    `Extensions: ${extensionsOff() ? 'turned off in this window' : on.map((e) => [e.id, e.version].filter(Boolean).join(' ')).join(', ') || 'none on'}`,
    `Browser: ${navigator.userAgent}`,
    '',
    error instanceof Error ? (error.stack ?? String(error)) : String(error),
    ...(parts ? ['', `In:${parts}`] : []),
  ].join('\n')
}

// translated tells that the browser, or something added to it, has put the page into another language all the same
// (index.html asks it not to). Its words then stand in elements of its own, and the app finds none of those it wrote.
const translated = () => !!document.querySelector('font') || !/^(en)?$/.test(document.documentElement.lang)

function AppStopped({ message, details }: { message: string; details: string }) {
  const { copied, copy } = useCopied()
  const without = extensionsOff()
  const [foreign] = useState(translated)
  return (
    <div data-slot="app-stopped" className="flex h-full flex-col bg-desk">
      <header data-window-drag className="flex min-h-header flex-none items-center pr-[max(14px,var(--window-keys))] pl-[max(14px,var(--corner))] box-border">
        <Brand />
        <PlainWindowControls />
      </header>
      <main className="flex min-h-0 flex-1 flex-col overflow-auto">
        <Empty role="alert">
          <EmptyIcon name="kit:alert" />
          <h1 className="m-0 text-screen text-ink-strong">This window stopped</h1>
          <EmptyDescription>
            {foreign
              ? 'The browser translated the page, and the app cannot go on in a translated one. Turn the translation off, then load it again. Your runs and terminals go on without it.'
              : 'Something in it went wrong. Your runs and terminals go on without it.'}
          </EmptyDescription>
          <code className="max-w-[72ch] rounded-key bg-groove px-2.5 py-1.5 mono-code wrap-anywhere text-ink-2">{message || 'It gave no reason.'}</code>
          <EmptyContent>
            <Button onClick={() => window.location.reload()}>Load it again</Button>
            {!without && !foreign && (
              <Button variant="outline" onClick={() => start({ extensions: false, page: '#/extensions/manage' })}>
                Start without extensions
              </Button>
            )}
            <Button variant="ghost" onClick={() => copy(details || message)}>
              {copied ? 'Copied' : 'Copy the details'}
            </Button>
          </EmptyContent>
          {!foreign && (
            <p className="m-0 mt-1.5 max-w-[56ch] text-body text-balance text-muted-foreground">
              {without
                ? 'It was started without extensions, so none of them is the cause.'
                : 'If it stops again, an extension may be the cause. Start without them, turn that one off, then start with the others.'}
            </p>
          )}
        </Empty>
      </main>
    </div>
  )
}
