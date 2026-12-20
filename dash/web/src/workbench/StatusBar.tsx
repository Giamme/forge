// The status bar: what is true of the whole app, in mono. Left: the connection and the data server,
// runs at work, how fresh forge's data is, and answers from forge the app does not understand. Right:
// read-only, the layout when the header's bank does not show it, forge's version (its folder on hover; Settings has both).
// Between them, the items extensions set (ui.status), each named by its extension on hover.
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { AppStatus, DataServerState } from '@/lib/api'
import { useStatusItems } from '@/lib/extension-status'
import { useForgeData, useMismatches } from '@/lib/live'
import type { SocketState } from '@/lib/socket'
import { ago, useNow } from '@/lib/time'
import { useWorkbench } from './context'

const DATA: Record<DataServerState, [LampState, string]> = {
  up: ['green', 'forge data'],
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
  workbench?: boolean // false while a page says why there is no workbench: no layout to name
}

export function StatusBar({ connection, status, working, waiting, workbench = true }: StatusBarProps) {
  const store = useWorkbench()
  const layout = store.layoutName(store.layout)
  // The header's bank shows the layout when it is one of its keys; a screen or a tenth layout is named here.
  const onBank = store.layouts().slice(0, 9).some((l) => l.id === store.layout)
  const forge = status?.forge
  // Without a usable forge there is no data server to speak of: the forge item on the right says why.
  const data = status && forge?.state === 'found' ? DATA[status.data_server.state] : undefined
  return (
    <footer
      data-slot="status-bar"
      className="flex min-h-status flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-rule bg-desk px-2.5 font-mono text-[12px] text-muted-foreground box-border"
    >
      <span className="inline-flex items-center gap-1.5">
        {connection === 'open' ? (
          <>
            <Lamp state="green" decorative />
            live
          </>
        ) : (
          <>
            <Lamp state="hollow-amber" decorative />
            {connection === 'connecting' ? 'connecting' : 'reconnecting'}
          </>
        )}
      </span>
      {data && (
        <span className="inline-flex items-center gap-1.5" title={status?.data_server.error}>
          <Lamp state={data[0]} decorative />
          {data[1]}
          {status?.data_server.state === 'down' && status.data_server.retry_in ? `, retry in ${status.data_server.retry_in}s` : ''}
        </span>
      )}
      {working !== undefined && <span>{working === 1 ? '1 run working' : `${working} runs working`}</span>}
      {!!waiting && (
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 font-mono text-[12px] text-ink hover:underline"
          onClick={() => store.openPanel('needs-you')}
        >
          <Lamp state="hollow-red" decorative />
          {waiting === 1 ? '1 needs you' : `${waiting} need you`}
        </button>
      )}
      {data && <Freshness />}
      <Mismatches />
      <span className="flex-1" />
      <ExtensionItems />
      {status?.read_only && <span className="label-small text-warn-ink">Read only</span>}
      {workbench && !onBank && <span>layout: {layout}</span>}
      {forge && (
        <span title={forge.root}>
          {forge.state === 'found'
            ? `forge ${forge.version}`
            : forge.state === 'too-old'
              ? `forge ${forge.version} (too old)`
              : 'forge not found'}
        </span>
      )}
    </footer>
  )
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

// Freshness is when the app last read forge's run list, counted every second.
function Freshness() {
  const data = useForgeData()
  const now = useNow()
  const at = data.updatedAt('runs')
  if (at === undefined) return null
  return <span data-slot="freshness">updated {ago(now - at)}</span>
}

// Mismatches names the answers from forge that do not have the shape this app expects: a forge newer
// or older than the app. The panels show what they can; this says why something may be missing.
function Mismatches() {
  const found = useMismatches()
  if (!found.length) return null
  const lines = found.flatMap((m) => m.problems.map((problem) => `${m.source}: ${problem}`))
  return (
    <Tooltip>
      <TooltipTrigger
        data-slot="api-mismatch"
        className="inline-flex items-center gap-1.5 rounded-small text-warn-ink"
      >
        <Lamp state="hollow-red" decorative />
        forge API mismatch
      </TooltipTrigger>
      <TooltipContent side="top" align="start" className="block max-w-md font-mono">
        <p className="mb-1 font-sans text-ink">forge answered in a shape this app does not expect:</p>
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
