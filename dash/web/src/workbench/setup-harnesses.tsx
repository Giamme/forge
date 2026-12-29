// The first launch, Harnesses: the agent CLIs forge hands the work to. Those on this machine, with what is still
// missing for forge to use them, and the others it works with, each installed from here by its own installer. The
// confirm dialog shows the exact command first.
import { useEffect, useState, type ReactNode } from 'react'
import { PathWords } from '@/components/forge/path-words'
import { Icon } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAsk } from '@/lib/ask'
import { scanHarnesses, skillNeedsLink, useCatalogue, useScanAgain, type Action, type CatalogueEntry, type Found, type Report } from '@/lib/harnesses'
import type { ModelScan } from '@/lib/profile-draft'
import { harnessFor } from '@/lib/profile-words'
import type { Profile } from '@/lib/setup'
import { shortPath } from '@/lib/short-path'
import { listed } from '@/lib/words'
import { harnessLamp, installAsk, linkAsk } from '@/panels/harness-logic'
import { HarnessLamp, ManualNote } from '@/panels/harness-parts'
import { Part, Rows, SetupRow, StepHead } from './setup-parts'

const LATE = 8000 // ms after which a report that did not come is said to be late

export function HarnessStep({ report, profiles, scan, onAdded }: { report: Report | undefined; profiles: Profile[]; scan: ModelScan | null | undefined; onAdded: (id: string) => void }) {
  const ask = useAsk()
  const catalogue = useCatalogue()
  useScanAgain(report, 5000) // one installed by hand meanwhile is there when they come back
  const looking = !report || (report.scanning && !report.harnesses.length)
  if (looking) return <Looking />
  const here = report.harnesses.filter((found) => found.state !== 'missing')
  const others = report.harnesses.filter((found) => found.state === 'missing')
  const ready = here.filter((found) => harnessLamp(found).state === 'green')
  const unlinked = here.filter((found) => skillNeedsLink(found.skill)).map((found) => found.id)
  const canLink = unlinked.length > 0 && !!report.link
  const own = harnessFor(
    profiles.filter((profile) => profile.level === 'builtin'),
    scan,
  )
  const column = others.some((found) => runnable(report.install[found.id] ?? []).length > 1)
  const offers = (
    <Rows label={here.length ? 'Others forge works with' : 'Harnesses forge works with'}>
      {others.map((found) => (
        <Offer
          key={found.id}
          found={found}
          entry={catalogue.value?.harnesses.find((entry) => entry.id === found.id)}
          installs={report.install[found.id] ?? []}
          runsOwn={own === found.id}
          column={column}
          onAdded={onAdded}
        />
      ))}
    </Rows>
  )
  return (
    <>
      <StepHead title={titleOf(here, ready.length === here.length)} state={`${here.map((found) => found.id)} ${unlinked}`}>
        {here.length === 0 ? 'A harness is an agent CLI on this machine that forge hands the work to. One is enough.' : 'A harness is an agent CLI that forge hands the work to.'}
      </StepHead>
      {here.length > 0 && (
        <Part title="On this machine" action={<Scan report={report} />}>
          <Rows label="Harnesses on this machine">
            {here.map((found) => (
              <SetupRow key={found.id} data-harness={found.id} lamp={<HarnessLamp found={found} />} name={found.id} beside={found.version && <span className="mono-meta text-ink-2">{found.version}</span>} detail={stateOf(found)} />
            ))}
            {canLink && (
              <SetupRow
                name={unlinked.length === 1 ? 'Let it call forge' : 'Let them call forge'}
                detail={`With forge's skill in ${listed(unlinked)}, /forge works in ${unlinked.length === 1 ? 'its' : 'their'} own sessions too.`}
                action={
                  <Button size="sm" variant="outline" onClick={() => ask({ ...linkAsk(), closeOnDone: true })}>
                    Link forge
                  </Button>
                }
              />
            )}
          </Rows>
        </Part>
      )}
      {others.length > 0 &&
        (here.length ? (
          <details>
            <summary className="w-fit rounded-small py-1 text-body text-ink-2 hover:text-ink-strong">{others.length === 1 ? 'One more that forge works with' : `${others.length} more that forge works with`}</summary>
            <div className="pt-2.5">{offers}</div>
          </details>
        ) : (
          <Part title="Pick one" action={<Scan report={report} />}>
            {offers}
          </Part>
        ))}
      <p className="m-0 text-body text-muted-foreground">
        {report.read_only ? 'The app is read-only now: a key shows its command, to copy and run yourself.' : 'Nothing is installed or changed before you have seen the command and confirmed it.'}
        {report.doctor && ` forge doctor did not answer: ${report.doctor}`}
      </p>
    </>
  )
}

function titleOf(here: Found[], ready: boolean): string {
  if (!here.length) return 'Add your first harness'
  if (here.length === 1) return `${here[0].id} is ${ready ? 'ready' : 'here'}`
  return `${here.length} harnesses ${ready ? 'are ready' : 'found'}`
}

// stateOf says what stands between a harness and forge, or where the harness is when nothing does.
function stateOf(found: Found): ReactNode {
  const { word } = harnessLamp(found)
  if (word === 'not on PATH') return <span className="text-warn-ink">{`It is at ${shortPath(found.path)}, which is not on PATH. Add that folder, then scan again.`}</span>
  if (found.broken && !found.version) return <span className="text-alert-ink">{found.broken}</span>
  return <span className="mono-code wrap-anywhere"><PathWords text={shortPath(found.path)} /></span>
}

function Scan({ report }: { report: Report }) {
  const [failed, setFailed] = useState<string>()
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Problem text={failed} />
      <Button
        size="sm"
        variant="ghost"
        disabled={report.scanning}
        title={`Looks on PATH${report.looked.length ? ` and in:\n${report.looked.join('\n')}` : ''}`}
        onClick={() => {
          setFailed(undefined)
          scanHarnesses().catch((error: unknown) => setFailed(error instanceof Error ? error.message : String(error)))
        }}
      >
        <Icon name="refresh" size={13} />
        {report.scanning ? 'Looking' : 'Scan again'}
      </Button>
    </span>
  )
}

// Looking is the step until the app has looked for the harnesses. When that takes long it says so, with a key.
function Looking() {
  const [late, setLate] = useState(false)
  const [failed, setFailed] = useState<string>()
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LATE)
    return () => clearTimeout(timer)
  }, [])
  const again = () => {
    setFailed(undefined)
    scanHarnesses().catch((error: unknown) => setFailed(error instanceof Error ? error.message : String(error)))
  }
  return (
    <>
      <StepHead title="Looking for harnesses">A harness is an agent CLI that forge hands the work to.</StepHead>
      <div aria-busy="true" className="flex flex-col items-start gap-2.5">
        {failed ? (
          <Problem text={`The app could not look: ${failed}`} />
        ) : (
          late && <p className="m-0 text-body text-ink-2">This takes longer than it should. You can go on: the Library shows them once they are found.</p>
        )}
        {(late || failed) && (
          <Button size="sm" variant="outline" onClick={again}>
            Scan again
          </Button>
        )}
      </div>
    </>
  )
}

const NAMED = 4 // how many models of a harness are named

// runnable are the ways to install a harness that the app can go itself.
function runnable(installs: Action[]): Action[] {
  return installs.filter((action) => !action.manual)
}

interface OfferProps {
  found: Found
  entry?: CatalogueEntry
  installs: Action[]
  runsOwn: boolean
  column: boolean // a row of the list has a menu beside its key, and the others leave room for one
  onAdded: (id: string) => void
}

function Offer({ found, entry, installs, runsOwn, column, onAdded }: OfferProps) {
  const ask = useAsk()
  const [byHand, setByHand] = useState(false)
  // The newest of each first: an alias with a version in it keeps an older one.
  const models = (found.models ?? []).map((model) => model.alias).sort((a, b) => Number(/-\d/.test(a)) - Number(/-\d/.test(b)))
  const runs = runnable(installs)
  const manual = runs.length ? undefined : installs.find((action) => action.manual)?.manual
  const install = (action: Action) => ask({ ...installAsk(found.id, action, () => onAdded(found.id)), closeOnDone: true })
  const names = models.length > NAMED + 1 ? [...models.slice(0, NAMED), `${models.length - NAMED} more`] : models
  return (
    <SetupRow
      data-harness={found.id}
      lamp={<Lamp state="off" label="not installed" />}
      name={found.id}
      beside={entry && <span className="text-body text-ink-2">{entry.maker.text}</span>}
      detail={`Runs ${listed(names) || 'no model forge knows'}.${runsOwn ? " The profiles forge comes with are made for it." : ''}`}
      action={
        <>
          {runs.length ? (
            <Button size="sm" variant="outline" aria-label={`Install ${found.id}`} onClick={() => install(runs[0])}>
              Install
            </Button>
          ) : manual ? (
            <Button size="sm" variant="outline" aria-label={`How to install ${found.id}`} aria-expanded={byHand} onClick={() => setByHand(!byHand)}>
              How to install
            </Button>
          ) : (
            <span className="text-body text-muted-foreground">No way to install it here</span>
          )}
          {runs.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={`Other ways to install ${found.id}`} title="Other ways to install it" />}>
                <Icon name="more" size={14} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {runs.map((action) => (
                  <DropdownMenuItem key={action.channel} onClick={() => install(action)}>{`With ${action.name}`}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            column && <span className="w-key-small flex-none" />
          )}
        </>
      }
      below={byHand && manual && <ManualNote manual={manual} />}
    />
  )
}
