// PagesRow is how the reviews of a repository see its web pages, among the settings of that repository: who opens them, the
// command that starts the project's own server for it, and a look at them now, with the pictures a reviewer would get and
// what stands out on them.
import { useId, useState } from 'react'
import { CommandLine } from '@/components/command-line'
import { Icon } from '@/components/icons'
import { Say } from '@/components/say'
import { Said } from '@/components/said'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useAsk } from '@/lib/ask'
import { PAGES_SETTING } from '@/lib/config'
import { useKept } from '@/lib/kept'
import { useAppStatus } from '@/lib/live'
import { howSeen, letStart, lookNoMore, lookNow, pagesOf, serverSaid, startNothing, triedIn, type ProjectScreens, type Tried } from '@/lib/project-screens'
import type { ProjectRow } from '@/lib/projects'
import { ask as fetchOwn } from '@/lib/token'
import { cn, shellWord } from '@/lib/utils'
import { ended } from '@/lib/words'
import { LookTiles } from './looks'
import { SettingRow } from './setting-parts'

interface PagesRowProps {
  project: ProjectRow
  now: ProjectScreens
  onChanged: () => void
}

interface Look {
  command: string // the id of the command that took it
  at: number
  tried: Tried
}

export function PagesRow({ project, now, onChanged }: PagesRowProps) {
  const ask = useAsk()
  const readOnly = useAppStatus()?.read_only ?? false
  const [open, setOpen] = useKept(`config.open:${project.id}:screens`, false)
  const [look, setLook] = useKept<Look | null>(`screens.look:${project.id}`, null)
  const { by, start, offer, setting, off, browser } = now
  const way = off ? 'off' : setting === 'auto' ? 'auto' : 'server'
  const command = start ?? offer
  const hook = by === 'hook' // it takes the pictures whatever else is said here, but for off
  const serves = !hook && !off && (!!command || open)
  const looks = !hook && !off && !!browser && (by === 'files' || !!command)
  const pick = (next: string | undefined) => {
    if (!next || next === way) return
    if (next === 'off') ask(lookNoMore(project, onChanged))
    else if (next === 'auto') ask(startNothing(project, off, onChanged))
    else if (command) ask(letStart(project, command, onChanged))
    else setOpen(true)
  }
  const tryIt = () =>
    ask(
      lookNow(project, by === 'files' ? null : command, (state) => {
        const tried = triedIn(state)
        if (tried) setLook({ command: state.id, at: Date.now(), tried })
      }),
    )
  return (
    <div data-slot="pages-row" className="border-b border-rule last:border-b-0">
      <SettingRow
        id="config-screens"
        label={PAGES_SETTING}
        about={
          <>
            When a task changes a web page, its reviewer gets pictures of it, with the change and without. <Said text={howSeen(now)} />
          </>
        }
        code="forge.screens"
        from="for you alone"
        state={way === 'auto' ? undefined : { changed: true, reset: () => pick('auto') }}
        was="what forge does by default"
        keys={
          (serves || looks) && (
            <>
              {looks && (
                <Button variant="outline" size="sm" disabled={readOnly} onClick={tryIt}>
                  Look now
                </Button>
              )}
              {serves && (
                <Button variant="ghost" size="sm" aria-expanded={open} aria-label={`The command that starts its server${command ? `: ${command}` : ''}`} onClick={() => setOpen(!open)}>
                  <span className="max-w-[260px] truncate font-mono">{command ?? 'Its server'}</span>
                  <Icon name="chev-d" size={12} className={cn('transition-transform', open && 'rotate-180')} />
                </Button>
              )}
            </>
          )
        }
      >
        <ToggleGroup aria-labelledby="config-screens" value={[way]} onValueChange={(next) => pick(next[0])}>
          <ToggleGroupItem value="off">Off</ToggleGroupItem>
          <ToggleGroupItem value="auto">{hook ? 'On' : 'Files'}</ToggleGroupItem>
          {!hook && <ToggleGroupItem value="server">Server</ToggleGroupItem>}
        </ToggleGroup>
      </SettingRow>
      {open && !hook && !off && (
        <StartEdit
          project={project}
          now={start}
          first={command ?? ''}
          onSet={(next, forget) =>
            ask(
              letStart(project, next, () => {
                forget()
                setOpen(false)
                onChanged()
              }),
            )
          }
        />
      )}
      {look && !off && <Seen key={look.command} project={project} look={look} onClose={() => setLook(null)} />}
    </div>
  )
}

interface StartEditProps {
  project: ProjectRow
  now: string | null
  first: string
  onSet: (command: string, forget: () => void) => void // forget: it is no draft any more
}

// StartEdit is the command written out, with the line that it will run.
function StartEdit({ project, now, first, onSet }: StartEditProps) {
  const id = useId()
  const [typed, setTyped] = useKept(`screens.start:${project.id}`, first)
  const command = typed.trim()
  const news = !!command && command !== now
  return (
    <form
      aria-label="The command that starts its server"
      className="mb-3 flex min-w-0 flex-col gap-2 rounded-key bg-module-2 px-3.5 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (news) onSet(command, () => setTyped(first))
      }}
    >
      <Input code size="sm" autoFocus={!first} aria-label="Command" aria-describedby={`${id}-says`} placeholder="npm run dev" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <span id={`${id}-says`} className="text-[12px] text-muted-foreground">
        It gets a free port in <code className="mono-code">$PORT</code>, and forge opens the address that it prints, or that port.
      </span>
      {news && <CommandLine command={`forge screens on --repo ${shellWord(project.root)} --start ${shellWord(command)}`} />}
      <Button type="submit" size="sm" className="self-start" disabled={!news}>
        Let forge start it
      </Button>
    </form>
  )
}

// Seen is what the last look found.
function Seen({ project, look: { command, at, tried }, onClose }: { project: ProjectRow; look: Look; onClose: () => void }) {
  const screens = pagesOf(project.id, command, tried)
  const well = tried.images.every(({ notes }) => !notes?.length)
  return (
    <div role="region" aria-label="What a reviewer would get" className="mb-3 flex flex-col gap-2.5 rounded-key bg-module-2 px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-ink">
          What a reviewer would get <span className="mono-meta text-muted-foreground">{new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="Put the pictures away" onClick={onClose}>
          <Icon name="close" size={14} />
        </Button>
      </div>
      {screens.length > 0 && <LookTiles screens={screens} />}
      {tried.status === 'ok' ? (
        well && <Say className="p-0">Nothing stands out: a click reaches every button, link and field that forge tried.</Say>
      ) : (
        <>
          <p className="m-0 text-body wrap-anywhere text-alert-ink">
            <Said text={`No page opened: ${ended(tried.reason ?? 'nothing says why')}`} />
          </p>
          <ServerSaid address={serverSaid(project.id, command)} />
        </>
      )}
    </div>
  )
}

const END = 6000 // bytes of it, from its end

// ServerSaid is the end of what the project's server printed, once it is asked for.
function ServerSaid({ address }: { address: string }) {
  const [said, setSaid] = useState<string | null>(null)
  const read = async () => {
    const answer = await fetchOwn(address, { headers: { Range: `bytes=-${END}` } }).catch(() => null)
    setSaid((answer?.ok && (await answer.text()).trim()) || 'It printed nothing.')
  }
  if (said === null)
    return (
      <Button variant="outline" size="sm" className="self-start" onClick={() => void read()}>
        What its server said
      </Button>
    )
  return (
    <pre tabIndex={0} aria-label="What its server said" className="m-0 max-h-[240px] overflow-auto rounded-small bg-field p-2.5 mono-code whitespace-pre-wrap text-ink-2">
      {said}
    </pre>
  )
}
