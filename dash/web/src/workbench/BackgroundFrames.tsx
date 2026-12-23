// The pages of extensions nobody sees: the background page of each one that is on and has one, and, for a
// moment, every panel of one that is being checked (forge dash ext check --live).
import { useEffect, useState } from 'react'
import { allowUnseen, sandboxOf } from '@/lib/bridge'
import { useExtensions, type Extension } from '@/lib/extensions'
import { useSocket, useTopic } from '@/lib/live'
import { cn } from '@/lib/utils'
import { BACKGROUND } from './extension-frames'
import { useFrameBridge } from './frame-bridge'
import { frameOfItsSize } from './frame-size'

// BackgroundFrame is an extension's one page nobody sees (manifest background): it watches and tells,
// through the same bridge as a panel's page, with no panel and no panel state, and answers the extension's
// live tools (LiveTools.tsx) and what its pieces show (lib/piece-states.ts). It runs while the extension is
// on. A probe loads each panel's page the same way, with its panel's name, for a few seconds.
function BackgroundFrame({ entry, page, panel = BACKGROUND }: { entry: Extension; page?: string; panel?: string }) {
  const src = `${entry.frame}${page ?? entry.manifest?.background ?? ''}`
  const { frame, listen } = useFrameBridge({ extension: entry, key: entry.key, id: entry.id, panel, src })
  return (
    <iframe
      ref={frame}
      data-slot={panel === BACKGROUND ? 'extension-background' : 'extension-probe'}
      data-extension={entry.id}
      title={panel === BACKGROUND ? `${entry.name}, background` : `${entry.name}, ${panel} (a check)`}
      src={src}
      sandbox={sandboxOf(entry.manifest?.capabilities)}
      allow={allowUnseen(entry.manifest?.capabilities)}
      referrerPolicy="no-referrer"
      tabIndex={-1}
      onLoad={listen}
      className={cn('absolute top-0 left-0 block h-[900px] w-[1440px] border-0', frameOfItsSize())}
    />
  )
}

// UNSEEN holds the pages nobody sees. They are laid out as a page on screen is, at a desktop's size, so
// one can measure what it lays out and draw a picture of it for an AI (a hidden page has no layout at
// all); they show nothing, take no click and no focus.
const UNSEEN = 'pointer-events-none fixed inset-0 -z-10 overflow-hidden opacity-0'

// RUNNER_TOPIC says whether this page runs the background pages: of the app's open pages (windows, tabs)
// the server names one, so each background page runs once (internal/server/hub.go).
const RUNNER_TOPIC = 'background-runner'

// BackgroundFrames holds the background page of each extension that is on and has one, in the one page
// the app names their runner.
export function BackgroundFrames() {
  const list = useExtensions()
  const runner = useTopic<{ on?: boolean }>(RUNNER_TOPIC)?.on === true
  const pages = (list?.extensions ?? []).filter((e) => e.state === 'on' && e.frame && e.manifest?.background)
  if (!runner || pages.length === 0) return null
  return (
    <div inert aria-hidden data-slot="extension-backgrounds" className={UNSEEN}>
      {pages.map((e) => (
        <BackgroundFrame key={e.key} entry={e} />
      ))}
    </div>
  )
}

const PROBE_TOPIC = 'extensions-probe'

// ProbeFrames loads every panel of an extension in frames nobody sees when forge dash ext check --live asks
// (POST /app/extensions/probe), for the seconds it names: the pages' script errors and refusals reach
// the extension's Problems list, which the command then reads.
export function ProbeFrames() {
  const socket = useSocket()
  const list = useExtensions()
  const [probe, setProbe] = useState<{ key: string; at: number } | null>(null)
  useEffect(() => {
    let seen: number | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = socket.subscribe(PROBE_TOPIC, (message) => {
      const { last, key, seconds } = (message ?? {}) as { last?: number; key?: unknown; seconds?: unknown }
      if (seen === null || typeof key !== 'string') {
        if (typeof last === 'number') seen = last
        return
      }
      if (typeof last !== 'number' || last <= seen) return
      seen = last
      setProbe({ key, at: last })
      clearTimeout(timer)
      timer = setTimeout(() => setProbe(null), Math.min(30, typeof seconds === 'number' ? seconds : 6) * 1000)
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [socket])
  const entry = probe ? (list?.extensions ?? []).find((e) => e.key === probe.key && e.state === 'on' && e.frame) : undefined
  if (!probe || !entry) return null
  return (
    <div inert aria-hidden data-slot="extension-probes" className={UNSEEN}>
      {(entry.manifest?.panels ?? []).map((p) => (
        <BackgroundFrame key={`${probe.at}:${p.id}`} entry={entry} page={p.page} panel={p.id} />
      ))}
    </div>
  )
}
