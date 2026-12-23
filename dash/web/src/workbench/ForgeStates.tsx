// What the page shows when forge cannot serve it (#300, #301; board 21). When there is nothing to read
// runs with (forge missing or too old, no Python), a page takes the workbench's place and says what to
// do. While forge's data server is down or starting again, a banner sits over the workbench; it goes
// once the server answers.
import { useEffect, useState, type ReactNode } from 'react'
import { Banner } from '@/components/banner'
import { CommandLine } from '@/components/command-line'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import type { AppStatus } from '@/lib/api'
import { extensionsOff, start } from '@/lib/extensions-off'
import { FOUND_BY, sentence, type Blocker } from './blockers'
import { useWorkbench } from './context'

const REOPEN = 'forge dash stop && forge dash open'

interface Page {
  title: string
  lead: ReactNode
  details?: ReactNode
  steps: { label?: string; command: string }[]
  after: string
}

function page(blocker: Blocker, status: AppStatus): Page {
  const forge = status.forge
  switch (blocker) {
    case 'forge-missing':
      return {
        title: 'forge was not found',
        lead: 'The app reads runs and makes every change through forge, so it needs forge on this machine.',
        details: forge.searched?.length ? (
          <div className="flex flex-col gap-1">
            <span className="label-small text-muted-foreground">Looked in</span>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 mono-code text-ink-2">
              {forge.searched.map((dir) => (
                <li key={dir} className="wrap-anywhere">
                  {dir}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="m-0 text-body text-ink-2">
            It looked on PATH and in the usual install folders, and found none.
          </p>
        ),
        steps: [{ command: 'npm install -g @giamme/forge && forge install' }],
        // `forge dash stop` needs forge; the app's own program stops itself.
        after: 'forge-dash stop && forge dash open',
      }
    case 'forge-too-old':
      return {
        title: `forge ${forge.version} is too old`,
        lead: `This app needs forge ${forge.min_version} or later.`,
        details: (
          <p className="m-0 text-body text-ink-2">
            It uses the forge at <span className="mono-code wrap-anywhere text-ink">{forge.root}</span>
            {forge.source && FOUND_BY[forge.source] ? `, ${FOUND_BY[forge.source]}.` : '.'}
          </p>
        ),
        steps: [
          { label: 'Installed with npm', command: 'npm install -g @giamme/forge@latest && forge install' },
          { label: 'A git checkout', command: 'forge update' },
        ],
        after: REOPEN,
      }
    case 'no-python':
      return {
        title: 'Python was not found',
        lead: `forge reads its runs with Python ${status.min_python} or later, and the app found none on PATH.`,
        steps: [],
        after: REOPEN,
      }
    case 'no-data':
      return {
        title: "forge's runs cannot be read",
        lead: sentence(status.data_server.error ?? 'The app cannot find where forge keeps its runs.'),
        steps: [],
        after: REOPEN,
      }
  }
}

export function BlockedPage({ status, blocker }: { status: AppStatus; blocker: Blocker }) {
  const { title, lead, details, steps, after } = page(blocker, status)
  return (
    <section data-slot="blocked-page" aria-labelledby="blocked-title" className="h-full overflow-auto">
      <div className="flex max-w-[640px] flex-col gap-4 px-10 py-12">
        <div className="flex flex-col gap-2">
          <h1 id="blocked-title" className="m-0 flex items-center gap-2 text-screen text-ink-strong">
            <Lamp state="hollow-red" decorative />
            {title}
          </h1>
          <p className="m-0 text-body text-ink">{lead}</p>
        </div>
        {details}
        {steps.length > 0 && (
          <div className="flex flex-col gap-2">
            <h2 className="m-0 label-small text-muted-foreground">
              {blocker === 'forge-missing' ? 'Install forge' : 'Update forge'}
            </h2>
            {steps.map(({ label, command }) => (
              <div key={command} className="flex flex-col gap-1">
                {label && <span className="text-body text-ink-2">{label}</span>}
                <CommandLine command={command} />
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-col gap-2">
          <h2 className="m-0 label-small text-muted-foreground">
            {steps.length > 0 ? 'Then open the app again' : 'Fix it, then open the app again'}
          </h2>
          <CommandLine command={after} />
        </div>
      </div>
    </section>
  )
}

// Countdown counts down to the data server's next start. Give it a key per deadline: it reads the
// clock when it mounts.
function Countdown({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const left = Math.ceil((deadline - now) / 1000)
  return <>{left > 0 ? `Trying again in ${left} s.` : 'Trying again now.'}</>
}

export function DataBanner({ status }: { status?: AppStatus }) {
  const data = status?.data_server
  let banner: ReactNode = null
  if (data?.state === 'down') {
    const deadline = data.retry_in ? Date.parse(data.since) + data.retry_in * 1000 : NaN
    banner = (
      <Banner lamp={<Lamp state="red" decorative />} title="forge's data server stopped.">
        {data.error && <span className="text-ink-2">{sentence(data.error)} </span>}
        {Number.isFinite(deadline) && <Countdown key={deadline} deadline={deadline} />}
      </Banner>
    )
  } else if (data?.state === 'starting' && data.restarts > 0) {
    banner = (
      <Banner lamp={<Lamp state="amber" decorative />} title="Starting forge's data server again.">
        {data.error && <span className="text-ink-2">{sentence(data.error)}</span>}
      </Banner>
    )
  }
  // The live region stays in the page, so a banner that appears in it is read out.
  return (
    <div role="status" data-slot="data-banner" className={banner ? 'px-1.5 pt-1.5' : undefined}>
      {banner}
    </div>
  )
}

// NoExtensionsBanner says that this window was opened with its extensions turned off (lib/extensions-off.ts), so that
// nobody looks for what they add.
export function NoExtensionsBanner() {
  if (!extensionsOff()) return null
  return (
    <div data-slot="no-extensions-banner" className="px-1.5 pt-1.5">
      <Banner
        lamp={<Lamp state="off" decorative />}
        title="This window runs without extensions."
        action={
          <Button size="sm" variant="outline" onClick={() => start({ extensions: true })}>
            Start with them
          </Button>
        }
      >
        <span className="text-ink-2">
          One that breaks the app can be turned off in <a href="#/extensions/manage">Manage</a>.
        </span>
      </Banner>
    </div>
  )
}

// ReadOnlyBanner (board 21): while the app is read-only, every panel's action is a command to copy. Read
// only by the setting, the banner's key opens Permissions; by the launch flag, it has no key.
export function ReadOnlyBanner({ status }: { status?: AppStatus }) {
  const store = useWorkbench()
  if (!status?.read_only) return null
  const flag = status.read_only_flag ?? false
  return (
    <div data-slot="read-only-banner" className="px-1.5 pt-1.5">
      <Banner
        lamp={<Lamp state="off" decorative />}
        title="Read only."
        action={
          flag ? undefined : (
            <Button size="sm" variant="outline" onClick={() => store.openSettings('permissions')}>
              Settings
            </Button>
          )
        }
      >
        <span className="text-ink-2">
          {flag ? 'Started with --read-only: the app shows each command to copy and runs nothing.' : 'The app shows each command to copy and runs nothing.'}
        </span>
      </Banner>
    </div>
  )
}
