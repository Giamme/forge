// The status bar: what is true of the whole app, quietly. Left: the connection and the data server, in one word
// while both are well (a tip says each), runs at work, how old forge's data is once it is not fresh, and answers from
// forge the app does not understand. Right: read-only, the address shown (a click copies it), the way to the new version
// once forge was updated under this window, and forge's version, or that there is a newer one: a click leads to both.
// Between them, what the extensions have under way: the one long job of a frame (jobs.*), with its Stop, the
// models on their way, and the items extensions set (ui.status), each named by its extension on hover.
import { useEffect, useRef } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Progress } from '@/components/ui/progress'
import type { AppStatus, DataServerState } from '@/lib/api'
import { MODELS_TOPIC, sizeText, timeLeft, useComing, type ModelList, type ModelPhase } from '@/lib/extension-models'
import { useStatusItems } from '@/lib/extension-status'
import { listedAddress } from '@/lib/extensions'
import { newsWord, useForgeUpdate } from '@/lib/forge-update'
import { stopJob, useJob } from '@/lib/jobs'
import { useForgeData, useMismatches, useTopic } from '@/lib/live'
import { UPDATES_ADDRESS } from '@/lib/settings'
import type { SocketState } from '@/lib/socket'
import { agoSaid, useNow } from '@/lib/time'
import { useUpdated } from '@/lib/updated'
import { toast } from '@/components/ui/toast'
import { copyText } from '@/lib/clipboard'
import { cn } from '@/lib/utils'
import { format } from './address'
import { useAddress, useWorkbench } from './context'

const DATA: Record<DataServerState, [LampState, string]> = {
  up: ['green', 'forge data up'],
  starting: ['amber', 'forge data starting'],
  down: ['red', 'forge data down'],
  stopped: ['off', 'forge data stopped'],
  'no-python': ['hollow-red', 'no Python'],
  'no-forge': ['hollow-red', 'forge not found'],
}

export interface StatusBarProps {
  connection: SocketState
  status?: AppStatus
  working?: number // runs at work; undefined while unknown
  waiting?: number // tasks that wait for you; undefined while unknown
  address?: boolean // the address shown, to copy: not over the page that says forge is missing
}

export function StatusBar({ connection, status, working, waiting, address = true }: StatusBarProps) {
  const store = useWorkbench()
  const forge = status?.forge
  // Without a usable forge there is no data server to speak of: the forge item on the right says why.
  const data = status && forge?.state === 'found' ? DATA[status.data_server.state] : undefined
  const well = connection === 'open' && status?.data_server.state === 'up'
  return (
    <footer
      data-slot="status-bar"
      data-quiet="30 .22"
      className="flex min-h-status flex-wrap items-center gap-x-4 gap-y-0.5 bg-desk px-3.5 mono-meta text-muted-foreground box-border"
    >
      <span className="inline-flex items-center gap-1.5" title={well ? 'This window hears the app, and the app reads forge.' : undefined}>
        <Lamp state={connection === 'open' ? 'green' : 'hollow-amber'} decorative />
        {connection === 'open' ? 'Live' : connection === 'connecting' ? 'Connecting' : 'Reconnecting'}
      </span>
      {data && status?.data_server.state !== 'up' && (
        <span className="inline-flex items-center gap-1.5 text-ink-2" title={status?.data_server.error}>
          <Lamp state={data[0]} decorative />
          {data[1]}
          {status?.data_server.state === 'down' && status.data_server.retry_in ? `, retry in ${status.data_server.retry_in} s` : ''}
        </span>
      )}
      {working !== undefined && <span>{working === 1 ? '1 run working' : `${working} runs working`}</span>}
      {!!waiting && (
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 mono-meta text-ink hover:underline"
          onClick={() => store.go('#/home')}
        >
          <Lamp state="hollow-red" decorative />
          {waiting === 1 ? '1 needs you' : `${waiting} need you`}
        </button>
      )}
      {data && <Freshness />}
      <Mismatches />
      <span className="flex-1" />
      <JobItem />
      <ComingItems />
      <ExtensionItems />
      {status?.read_only && <span className="mono-meta text-warn-ink">Read only</span>}
      {address && <AddressItem settled={!!status} />}
      <UpdatedItem />
      {forge && <ForgeItem forge={forge} />}
    </footer>
  )
}

// ForgeItem is forge's version. Once there is a newer Forge it says that instead, and leads to what is known of it either way.
function ForgeItem({ forge }: { forge: AppStatus['forge'] }) {
  const store = useWorkbench()
  const { report, news } = useForgeUpdate()
  const word = newsWord(news, report?.self)
  return (
    <button
      type="button"
      data-slot="status-forge"
      title={word ? undefined : forge.root}
      onClick={() => store.go(UPDATES_ADDRESS)}
      className={cn(
        'inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 mono-meta hover:underline',
        word ? 'text-ink' : 'text-muted-foreground hover:text-ink',
      )}
    >
      {word && <Lamp state="hollow-green" decorative />}
      {word || (forge.state === 'found' ? `forge ${forge.version}` : forge.state === 'too-old' ? `forge ${forge.version} (too old)` : 'forge not found')}
    </button>
  )
}

// UpdatedItem is there while this window runs an older version than the app: a click loads the window again.
function UpdatedItem() {
  if (!useUpdated()) return null
  return (
    <button
      type="button"
      data-slot="status-updated"
      title="Forge was updated while this window was open. The window still runs the version before."
      onClick={() => window.location.reload()}
      className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 mono-meta text-ink hover:underline"
    >
      <Icon name="refresh" size={12} />
      Updated, load again
    </button>
  )
}

// AddressItem is the address shown: every view has one, and a click copies it. It is cut before the bar takes a
// second line. settled: forge's version, which stands after it, is known or will not come.
function AddressItem({ settled }: { settled: boolean }) {
  const here = format(useAddress())
  return (
    <span className={cn('flex max-w-[40ch] min-w-0 flex-[1000_1_14ch] justify-end', !settled && 'stands-by')}>
      <button
        type="button"
        data-slot="status-address"
        title={`Copy this address: ${here}`}
        onClick={() =>
          void copyText(here).then(
            () => toast.add({ title: 'Address copied', description: here }),
            () => toast.add({ title: 'The address was not copied', description: here, data: { lamp: 'hollow-amber' } }),
          )
        }
        className="min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 mono-code text-[11px] text-muted-foreground transition-colors hover:text-ink-strong"
      >
        {here}
      </button>
    </span>
  )
}

// JobItem is the long job an extension's frame runs in this window, how far it is, and its Stop.
function JobItem() {
  const job = useJob()
  if (!job) return null
  return (
    <span data-slot="job" className="inline-flex max-w-[48ch] items-center gap-1.5" title={`${job.name}: ${job.title}${job.text ? `, ${job.text}` : ''}`}>
      <Lamp state="amber" decorative />
      <span className="truncate text-ink-2">{job.title}</span>
      <Progress value={job.done ?? null} aria-label={job.title} className="w-16 flex-none" />
      <span className="flex-none">{job.done === undefined ? job.text : `${Math.floor(job.done * 100)}%`}</span>
      <button
        type="button"
        disabled={job.stopping}
        aria-label={`Stop: ${job.title}`}
        onClick={() => stopJob(job.id)}
        className="cursor-pointer border-0 bg-transparent p-0 mono-meta text-ink hover:underline disabled:cursor-default disabled:text-muted-foreground disabled:no-underline"
      >
        {job.stopping ? 'stopping' : 'Stop'}
      </button>
    </span>
  )
}

// ComingItems are the models the app is fetching; a click opens the extension that brings one. When one is
// here, or did not come, a notice says so: the user is somewhere else by then.
function ComingItems() {
  const store = useWorkbench()
  const coming = useComing()
  useModelNotices((key) => {
    const address = listedAddress(key)
    if (address) store.go(address)
  })
  return coming.map((m) => (
    <button
      key={`${m.extension} ${m.id}`}
      type="button"
      data-slot="model-coming"
      title={`${m.title}: ${sizeText(m.have)} of ${sizeText(m.size)}${timeLeft(m) ? `, ${timeLeft(m)}` : ''}`}
      onClick={() => {
        const address = listedAddress(m.extension)
        if (address) store.go(address)
      }}
      className="inline-flex max-w-[44ch] cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 mono-meta text-muted-foreground hover:text-ink"
    >
      <Lamp state={m.state === 'getting' ? 'amber' : 'hollow-amber'} decorative />
      <span className="truncate text-ink-2">{m.title}</span>
      <Progress value={m.size ? Math.min(1, m.have / m.size) : null} aria-label={`${m.title}, fetched`} className="w-16 flex-none" />
      <span className="flex-none">{m.state === 'waiting' ? 'waits' : `${m.size ? Math.floor((m.have / m.size) * 100) : 0}%`}</span>
    </button>
  ))
}

function useModelNotices(open: (key: string) => void) {
  const models = useTopic<ModelList>(MODELS_TOPIC)?.models
  const were = useRef(new Map<string, ModelPhase>())
  const show = useRef(open)
  useEffect(() => {
    show.current = open
  }, [open])
  useEffect(() => {
    for (const m of models ?? []) {
      const id = `${m.extension} ${m.id}`
      const was = were.current.get(id)
      were.current.set(id, m.state)
      if (was !== 'getting' || (m.state !== 'ready' && m.state !== 'failed')) continue
      toast.add({
        title: m.state === 'ready' ? `${m.title} is here` : `${m.title} was not fetched`,
        description: m.state === 'ready' ? `${sizeText(m.size)}, checked. It runs on this computer.` : m.problem,
        data: { lamp: m.state === 'ready' ? 'green' : 'red' },
        actionProps: { children: 'Show', onClick: () => show.current(m.extension) },
      })
    }
  }, [models])
}

// ExtensionItems are the extensions' status items: text an extension sets, so never more than a line.
function ExtensionItems() {
  const items = useStatusItems()
  return items.map((item) => (
    <span key={item.extension} data-slot="extension-status" title={item.name} className="inline-flex max-w-64 items-center gap-1.5 truncate">
      {item.lamp && <Lamp state={item.lamp} decorative />}
      <span className="truncate">{item.text}</span>
    </span>
  ))
}

// Freshness is when the app last read forge's run list, once that is a while ago: it is read every few seconds, and a
// clock that counts them would only tick.
const STALE = 60_000

function Freshness() {
  const data = useForgeData()
  const now = useNow(5000)
  const at = data.updatedAt('runs')
  if (at === undefined || now - at < STALE) return null
  return <span data-slot="freshness">Read {agoSaid(now - at)}</span>
}

// Mismatches says that forge gave answers which this app cannot read in full, as it can while the two are of different
// versions. The panels show what they can; this says why something may be missing, and names the places for a report.
function Mismatches() {
  const found = useMismatches()
  if (!found.length) return null
  const lines = found.flatMap((m) => m.problems.map((problem) => `${m.source}: ${problem}`))
  return (
    <Tooltip>
      <TooltipTrigger
        data-slot="api-mismatch"
        className="rounded-small text-warn-ink"
      >
        forge and the app differ
      </TooltipTrigger>
      <TooltipContent side="top" align="start" className="block max-w-[448px] font-mono">
        <p className="mb-1 font-sans text-ink">
          This app cannot read all of what forge answers, so something may be missing on a page. Bring both to the same
          version. What it could not read:
        </p>
        <ul>
          {lines.slice(0, 6).map((line) => (
            <li key={line}>{line}</li>
          ))}
          {lines.length > 6 && <li>and {lines.length - 6} more</li>}
        </ul>
      </TooltipContent>
    </Tooltip>
  )
}
