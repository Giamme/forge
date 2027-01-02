// The pages of extensions nobody sees: the background page of each one that is on and has one, and, for a
// moment, every page of one that is being checked (forge dash ext check --live).
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react'
import type { DockviewPanelApi } from 'dockview-react'
import { allowUnseen, brokenOf, sandboxOf } from '@/lib/bridge'
import { useExtensions, type Extension } from '@/lib/extensions'
import { usePageAddress } from '@/lib/frame-names'
import { useSocket, useTopic } from '@/lib/live'
import { cn } from '@/lib/utils'
import { BACKGROUND } from './extension-frames'
import { reportStopped, useFrameBridge } from './frame-bridge'
import { frameOfItsSize } from './frame-size'
import { Renewed } from './Renewed'

function Unseen({ entry, ...frame }: { entry: Extension } & ComponentProps<'iframe'>) {
  return (
    <iframe
      data-extension={entry.id}
      sandbox={sandboxOf(entry.manifest?.capabilities)}
      allow={allowUnseen(entry.manifest?.capabilities)}
      referrerPolicy="no-referrer"
      tabIndex={-1}
      className={cn('absolute top-0 left-0 block h-[900px] w-[1440px] border-0', frameOfItsSize())}
      {...frame}
    />
  )
}

// BackgroundFrame is an extension's one page nobody sees (manifest background): it watches and tells,
// through the same bridge as a panel's page, with no panel and no panel state, and answers the extension's
// live tools (LiveTools.tsx) and what its pieces show (lib/piece-states.ts). It runs while the extension is
// on.
function BackgroundFrame({ entry }: { entry: Extension }) {
  const src = usePageAddress(entry.host, `${entry.frame}${entry.manifest?.background ?? ''}`)
  const { frame, listen } = useFrameBridge({ extension: entry, key: entry.key, id: entry.id, panel: BACKGROUND, src })
  return <Unseen ref={frame} entry={entry} data-slot="extension-background" title={`${entry.name}, background`} src={src} onLoad={listen} />
}

// ProbeFrame is a panel's page while it is checked. It has a panel as any other, which nobody sees: its title and keys
// are kept apart from the ones of the same panel on screen, and its state goes with it.
function ProbeFrame({ entry, page, panel }: { entry: Extension; page: string; panel: string }) {
  const [{ api, params }] = useState(() => {
    let kept: Record<string, unknown> = {}
    const updateParameters = (next: Record<string, unknown>) => void (kept = next)
    return { api: { isVisible: false, updateParameters } as unknown as DockviewPanelApi, params: () => kept }
  })
  const src = usePageAddress(entry.host, `${entry.frame}${page}`)
  const { frame, listen } = useFrameBridge({ extension: entry, key: entry.key, id: entry.id, panel, src, api, params, face: `probe ${entry.key} ${panel}` })
  return <Unseen ref={frame} entry={entry} data-slot="extension-probe" title={`${entry.name}, ${panel} (a check)`} src={src} onLoad={listen} />
}

// PieceProbe is the page of a piece while it is checked. A piece is about a run, a change or what somebody writes, and
// there is none here, so it gets no hello, and only what kept it from starting is told.
function PieceProbe({ entry, page }: { entry: Extension; page: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const { key } = entry
  const src = usePageAddress(entry.host, `${entry.frame}${page}`)
  useEffect(() => {
    const hear = ({ source, data }: MessageEvent) => {
      const problem = source === frame.current?.contentWindow ? brokenOf(data) : null
      if (problem?.stopped) reportStopped(key, src, problem.text)
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [key, src])
  return <Unseen ref={frame} entry={entry} data-slot="extension-probe" title={`${entry.name}, ${page} (a check)`} src={src} />
}

// UNSEEN holds the pages nobody sees. They are laid out as a page on screen is, at a desktop's size, so
// one can measure what it lays out and draw a picture of it for an AI (a hidden page has no layout at
// all); they show nothing, take no click and no focus. They stand in a hole of one pixel in the window's corner, which
// is enough for a browser to take them for pages in sight: as large as the window, and behind it, they had all of
// the app lie in layers of its own over them, which are put together anew for each picture.
const UNSEEN = 'pointer-events-none fixed right-0 bottom-0 size-px overflow-hidden opacity-0'

// RUNNER_TOPIC says whether this page runs the background pages: of the app's open pages (windows, tabs)
// the server names one, so each background page runs once (internal/server/hub.go).
const RUNNER_TOPIC = 'background-runner'

// BackgroundFrames holds the background page of each extension that is on and has one, in the one page
// the app names their runner. A check of an extension loads its page anew.
export function BackgroundFrames() {
  const list = useExtensions()
  const runner = useTopic<{ on?: boolean }>(RUNNER_TOPIC)?.on === true
  const [checked, setChecked] = useState<Record<string, number>>({})
  useProbes(useCallback(({ key, at }) => setChecked((all) => ({ ...all, [key]: at })), []))
  const pages = (list?.extensions ?? []).filter((e) => e.state === 'on' && e.frame && e.manifest?.background)
  if (!runner || pages.length === 0) return null
  return (
    <div inert aria-hidden data-slot="extension-backgrounds" className={UNSEEN}>
      {pages.map((e) => (
        <Renewed key={`${e.frame} ${checked[e.key] ?? ''}`}>
          <BackgroundFrame entry={e} />
        </Renewed>
      ))}
    </div>
  )
}

const PROBE_TOPIC = 'extensions-probe'

// useProbes hears when forge dash ext check --live asks for the pages of an extension (POST /app/extensions/probe):
// its key, the number of the probe, and for how many seconds.
function useProbes(asked: (probe: { key: string; at: number; seconds: number }) => void) {
  const socket = useSocket()
  useEffect(() => {
    let seen: number | null = null
    return socket.subscribe(PROBE_TOPIC, (message) => {
      const { last, key, seconds } = (message ?? {}) as { last?: number; key?: unknown; seconds?: unknown }
      if (seen === null || typeof key !== 'string') {
        if (typeof last === 'number') seen = last
        return
      }
      if (typeof last !== 'number' || last <= seen) return
      seen = last
      asked({ key, at: last, seconds: Math.min(30, typeof seconds === 'number' ? seconds : 6) })
    })
  }, [socket, asked])
}

// ProbeFrames loads every page of an extension in frames nobody sees while it is checked: the pages' script errors and
// refusals reach the extension's Problems list, which the command then reads.
export function ProbeFrames() {
  const list = useExtensions()
  const [probe, setProbe] = useState<{ key: string; at: number; seconds: number } | null>(null)
  useProbes(setProbe)
  useEffect(() => {
    if (!probe) return
    const timer = setTimeout(() => setProbe(null), probe.seconds * 1000)
    return () => clearTimeout(timer)
  }, [probe])
  const entry = probe ? (list?.extensions ?? []).find((e) => e.key === probe.key && e.state === 'on' && e.frame) : undefined
  if (!probe || !entry) return null
  const panels = entry.manifest?.panels ?? []
  const pieces = new Set((entry.manifest?.pieces ?? []).flatMap((p) => p.page ?? []))
  for (const { page } of panels) pieces.delete(page)
  return (
    <div inert aria-hidden data-slot="extension-probes" className={UNSEEN}>
      {panels.map((p) => (
        <Renewed key={`${probe.at}:${p.id}`}>
          <ProbeFrame entry={entry} page={p.page} panel={p.id} />
        </Renewed>
      ))}
      {[...pieces].map((page) => (
        <Renewed key={`${probe.at}:${page}`}>
          <PieceProbe entry={entry} page={page} />
        </Renewed>
      ))}
    </div>
  )
}
