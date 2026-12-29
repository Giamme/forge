// What the page shows when forge cannot serve it (#300, #301; board 21). When there is nothing to read
// runs with (forge missing or too old, no Python), a page takes the workbench's place and says what to
// do. While forge's data server is down or starting again for longer than a moment, a banner sits over the
// workbench; it goes once the server answers.
import { useEffect, useState, type ReactNode } from 'react'
import { Banner } from '@/components/banner'
import { CommandLine } from '@/components/command-line'
import { Lamp } from '@/components/forge/lamp'
import { PathWords } from '@/components/forge/path-words'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { EmptyIcon } from '@/components/ui/empty'
import type { AppStatus } from '@/lib/api'
import { useDesktop } from '@/lib/desktop'
import { extensionsOff, start } from '@/lib/extensions-off'
import { startAgain } from '@/lib/start-again'
import { sentence } from '@/lib/words'
import { FOUND_BY, type Blocker } from './blockers'
import { useWorkbench } from './context'

// The app looks for forge and for Python as it starts.
const REOPEN = ['forge dash stop', 'forge dash open']

interface Page {
  title: string
  lead: ReactNode
  details?: ReactNode
  fix?: { title: string; ways: { label?: string; command: string | string[] }[] }
}

// pythonBy is what puts a Python on the computer, by the system's own means.
function pythonBy(os?: string): { label: string; command: string }[] {
  if (os === 'windows') {
    return [
      { label: "Python's install manager, if you have none yet", command: 'winget install 9NQ7512CXL7T -e' },
      { label: 'The newest Python, with it', command: 'py install default' },
    ]
  }
  if (os === 'darwin') {
    return [
      { label: "Apple's command line tools, with git", command: 'xcode-select --install' },
      { label: 'Or Homebrew', command: 'brew install python' },
    ]
  }
  return [
    { label: 'Debian, Ubuntu', command: 'sudo apt install python3' },
    { label: 'Fedora', command: 'sudo dnf install python3' },
  ]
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
            <span id="blocked-looked" className="text-body text-muted-foreground">
              It looked in
            </span>
            <ul aria-labelledby="blocked-looked" className="m-0 flex list-none flex-col gap-0.5 p-0 mono-code text-ink-2">
              {forge.searched.map((dir) => (
                <li key={dir} className="wrap-anywhere">
                  <PathWords text={dir} />
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="m-0 text-body text-muted-foreground">
            It looked on PATH and in the usual install folders, and found none.
          </p>
        ),
        fix: { title: 'Install forge', ways: [{ command: ['npm install -g @giamme/forge', 'forge install'] }] },
      }
    case 'forge-too-old':
      return {
        title: `forge ${forge.version} is too old`,
        lead: `This app needs forge ${forge.min_version} or later.`,
        details: (
          <p className="m-0 text-body text-muted-foreground">
            It uses the forge at <span className="mono-code wrap-anywhere text-ink-2"><PathWords text={forge.root} /></span>
            {forge.source && FOUND_BY[forge.source] ? `, ${FOUND_BY[forge.source]}.` : '.'}
          </p>
        ),
        fix: {
          title: 'Update forge',
          ways: [
            { label: 'Installed with npm', command: ['npm install -g @giamme/forge@latest', 'forge install'] },
            { label: 'A git checkout', command: 'forge update' },
          ],
        },
      }
    case 'no-python':
      return {
        title: 'Python was not found',
        lead: `forge reads its runs with Python ${status.min_python} or later, and the app found none on this computer.`,
        fix: { title: 'Install Python', ways: pythonBy(status.os) },
      }
    case 'no-data':
      return {
        title: "forge's runs cannot be read",
        lead: sentence(status.data_server.error ?? 'The app cannot find where forge keeps its runs.'),
      }
  }
}

// Step is one thing to do, with its number when another comes after it or before.
function Step({ number, title, children }: { number?: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      {number && (
        <span aria-hidden="true" className="mt-px inline-flex size-[22px] flex-none items-center justify-center rounded-key bg-module-2 mono-meta text-ink-2">
          {number}
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h2 className="m-0 text-item leading-6 text-ink-strong">{title}</h2>
        {children}
      </div>
    </li>
  )
}

// StartAgain has the app's own window start it again. A window that a terminal opened has what was on PATH in there at the time, so
// the command stays below for what was installed since.
function StartAgain() {
  const [starting, setStarting] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const go = async () => {
    setStarting(true)
    setFailed(null)
    try {
      await startAgain('Forge')
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error))
    } finally {
      setStarting(false)
    }
  }
  return (
    <>
      <Button className="self-start" disabled={starting} aria-busy={starting || undefined} onClick={() => void go()}>
        Start Forge again
      </Button>
      <Problem text={failed && `The app did not end: ${failed}`} />
      <p className="m-0 text-body text-muted-foreground">Or in a new terminal:</p>
    </>
  )
}

export function BlockedPage({ status, blocker }: { status: AppStatus; blocker: Blocker }) {
  const { title, lead, details, fix } = page(blocker, status)
  const canStart = !!useDesktop()?.canStart
  const again = canStart ? 'start Forge again' : 'open the app again'
  return (
    <section data-slot="blocked-page" aria-labelledby="blocked-title" className="flex h-full overflow-auto">
      <div className="m-auto flex w-full max-w-[600px] flex-col gap-6 px-6 py-10">
        <div className="flex flex-col gap-2">
          <EmptyIcon name="kit:alert" />
          <h1 id="blocked-title" className="m-0 text-screen text-ink-strong">
            {title}
          </h1>
          <p className="m-0 text-body text-ink-2">{lead}</p>
          {details}
        </div>
        <ol aria-label="What to do" className="m-0 flex list-none flex-col gap-5 p-0">
          {fix && (
            <Step number={1} title={fix.title}>
              {fix.ways.map(({ label, command }) => (
                <div key={String(command)} className="flex flex-col gap-1">
                  {label && <span className="text-body text-ink-2">{label}</span>}
                  <CommandLine command={command} />
                </div>
              ))}
            </Step>
          )}
          <Step number={fix ? 2 : undefined} title={`${fix ? 'Then' : 'Fix it, then'} ${again}`}>
            {canStart && <StartAgain />}
            <CommandLine command={REOPEN} />
          </Step>
        </ol>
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

// A banner above the docks is one more sheet on the ground: as wide as they are, as round, and as far from them as they
// are from each other.
const ABOVE_THE_DOCKS = 'px-(--fd-gutter) pb-(--fd-gutter)'

// SOON_BACK is how long the data server may be away before the banner says so. It is back within a second or two when it
// starts again, as after an update of forge, and the status bar tells that. The banner moves every page down, under the
// pointer of whoever draws there, so it comes only for what lasts.
const SOON_BACK = 4000

export function DataBanner({ status }: { status?: AppStatus }) {
  const data = status?.data_server
  const away = data && (data.state === 'down' || (data.state === 'starting' && data.restarts > 0))
  // The live region stays in the page, so a banner that appears in it is read out.
  return (
    <div role="status" data-slot="data-banner">
      {away && <DataAway data={data} />}
    </div>
  )
}

// DataAway is there from the first that this page hears of a data server that is away until that is up again, through
// every start that fails.
function DataAway({ data }: { data: AppStatus['data_server'] }) {
  const [wait] = useState(() => SOON_BACK - Math.max(0, Date.now() - Date.parse(data.since)))
  const [lasts, setLasts] = useState(!(wait > 0))
  useEffect(() => {
    const timer = window.setTimeout(() => setLasts(true), wait)
    return () => window.clearTimeout(timer)
  }, [wait])
  if (!lasts) return null
  const deadline = data.retry_in ? Date.parse(data.since) + data.retry_in * 1000 : NaN
  return (
    <div className={ABOVE_THE_DOCKS}>
      {data.state === 'down' ? (
        <Banner className="rounded-panel" lamp={<Lamp state="red" decorative />} title="forge's data server stopped.">
          {data.error && <span className="text-ink-2">{sentence(data.error)} </span>}
          {Number.isFinite(deadline) && <Countdown key={deadline} deadline={deadline} />}
        </Banner>
      ) : (
        <Banner className="rounded-panel" lamp={<Lamp state="amber" decorative />} title="Starting forge's data server again.">
          {data.error && <span className="text-ink-2">{sentence(data.error)}</span>}
        </Banner>
      )}
    </div>
  )
}

// NoExtensionsBanner says that this window was opened with its extensions turned off (lib/extensions-off.ts), so that
// nobody looks for what they add.
export function NoExtensionsBanner() {
  if (!extensionsOff()) return null
  return (
    <div data-slot="no-extensions-banner" className={ABOVE_THE_DOCKS}>
      <Banner
        className="rounded-panel"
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
    <div data-slot="read-only-banner" className={ABOVE_THE_DOCKS}>
      <Banner
        className="rounded-panel"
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
