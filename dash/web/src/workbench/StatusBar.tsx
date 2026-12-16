// The status bar: what is true of the whole app, in mono. Left: the connection and the data server,
// runs at work. Right: read-only, the layout, forge's version (its folder on hover; Settings has both).
import { Lamp, type LampState } from '@/components/forge/lamp'
import type { AppStatus, DataServerState } from '@/lib/api'
import type { SocketState } from '@/lib/socket'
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
  workbench?: boolean // false while a page says why there is no workbench: no layout to name
}

export function StatusBar({ connection, status, working, workbench = true }: StatusBarProps) {
  const store = useWorkbench()
  const layout = store.layouts().find((l) => l.id === store.layout)?.name ?? store.layout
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
      <span className="flex-1" />
      {status?.read_only && <span className="label-small text-warn-ink">Read only</span>}
      {workbench && <span>layout: {layout}</span>}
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
