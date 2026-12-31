// The first launch, Extensions: those that come with Forge, what each is for, and turning one on before the app opens. One
// that nobody allowed yet shows its card first, the same as on its own page: nothing of it runs before that was accepted.
import { useEffect, useRef, useState } from 'react'
import { Problem } from '@/components/problem'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import type { CommandRequest } from '@/lib/commands'
import { useSkillPlan } from '@/lib/extension-skill'
import { useInstalledExtensions, type Extension } from '@/lib/extensions'
import { extensionsOff } from '@/lib/extensions-off'
import { useAppStatus } from '@/lib/live'
import { listed } from '@/lib/words'
import { ConsentCard } from '@/panels/extension-consent'
import { ExtensionPlate, StateWord } from '@/panels/extension-parts'
import { TurnOff } from '@/panels/extension-skill'
import { waitsForOk } from '@/panels/extension-words'
import { READ_ONLY } from '@/panels/use-extension'
import { useTurn } from '@/panels/use-extension-skill'
import { Part, Rows, SetupRow, StepHead } from './setup-parts'

const NO_SCOPE = '' // only an extension of a project has one

export function ExtensionStep() {
  const list = useInstalledExtensions()
  const readOnly = !!useAppStatus()?.read_only
  const [read, setRead] = useState<string>() // the key of the one whose card is open: one at a time
  const here = (list?.extensions ?? []).filter((e) => e.source === 'built-in')
  const on = here.filter((e) => e.state === 'on')
  return (
    <>
      <StepHead title="What else should Forge do?" state={here.map((e) => e.state).join()}>
        These extensions come with Forge. Each is an app of its own beside your runs, with tools for your AI. Turn on what you need: the others stay off, and nothing of them runs.
      </StepHead>
      {!list ? (
        <Reading what="the extensions" className="p-0" />
      ) : (
        <Part title="Built in" action={on.length > 0 && <span role="status" className="text-body text-ink-2">{`${on.length} of ${here.length} on`}</span>}>
          <Rows label="Extensions that come with Forge">
            {here.map((e) => (
              <ExtensionRow key={e.key} extension={e} off={readOnly ? READ_ONLY : undefined} open={read === e.key} onOpen={(open) => setRead(open ? e.key : undefined)} />
            ))}
          </Rows>
        </Part>
      )}
      <p className="m-0 text-body text-muted-foreground">
        {readOnly
          ? 'The app is read-only now, so none can be turned on or off.'
          : extensionsOff()
            ? 'This window was started without extensions: one that you turn on here shows in the next.'
            : 'Extensions, on the bar, has them at any time, and the way to more: from the index, from a repository, or one that your AI builds with you.'}
      </p>
    </>
  )
}

interface RowProps {
  extension: Extension
  off?: string // why nothing can be changed now
  open: boolean // its card is shown
  onOpen: (open: boolean) => void
}

function ExtensionRow({ extension: e, off, open, onOpen }: RowProps) {
  const { busy, skillBusy, failure, turn } = useTurn(e, NO_SCOPE)
  const asks = waitsForOk(e)
  const lacks = Object.entries(e.programs ?? {}).flatMap(([program, path]) => (path ? [] : [program]))
  const card = useRef<HTMLDivElement>(null)
  // The card opens under its row, which may be the last that one sees.
  useEffect(() => {
    if (open) card.current?.closest('li')?.scrollIntoView?.({ block: 'nearest' })
  }, [open])
  return (
    <SetupRow
      data-extension={e.id}
      on={open && asks}
      lamp={<ExtensionPlate extension={e} />}
      name={e.name}
      beside={e.state !== 'consent' && <StateWord extension={e} />}
      detail={
        <>
          {e.about && <span className="block text-pretty">{e.about}</span>}
          {lacks.length > 0 && <span className="mt-0.5 block text-warn-ink">{`It uses ${listed(lacks)}, which ${lacks.length === 1 ? 'is' : 'are'} not on this computer.`}</span>}
          {e.state === 'problems' && <span className="mt-0.5 block text-alert-ink">{e.problems[0]?.problem ?? 'It cannot run.'}</span>}
          {skillBusy && <span className="mt-0.5 block text-ink">Its skill is on its way to your agents.</span>}
        </>
      }
      action={
        <>
          {asks && (
            <Button size="sm" variant={open ? 'ghost' : 'outline'} aria-expanded={open} aria-label={open ? `Not now: ${e.name}` : e.state === 'changed' ? `See what changed: ${e.name}` : `Turn on ${e.name}`} onClick={() => onOpen(!open)}>
              {open ? 'Not now' : e.state === 'changed' ? 'See what changed' : 'Turn on'}
            </Button>
          )}
          {e.state === 'off' && (
            <Button size="sm" variant="outline" disabled={busy || !!off} title={off} aria-label={`Turn on ${e.name}`} onClick={() => void turn('enable')}>
              Turn on
            </Button>
          )}
          {e.state === 'on' && (
            <TurnOff extension={e} scope={NO_SCOPE} size="sm" variant="ghost" disabled={busy || !!off} title={off} aria-label={`Turn off ${e.name}`} onOff={(removal) => void turn('disable', removal)}>
              Turn off
            </TurnOff>
          )}
        </>
      }
      below={
        (failure || (open && asks)) && (
          <div ref={card} className="flex flex-col gap-2.5">
            <Problem text={failure} />
            {open && asks && <Asks extension={e} busy={busy} off={off} onAllow={(skill) => void turn('allow', skill)} />}
          </div>
        )
      }
    />
  )
}

// Asks is the card, which is where forge is asked about the skill: not for each row of the list.
function Asks({ extension: e, busy, off, onAllow }: { extension: Extension; busy: boolean; off?: string; onAllow: (skill?: CommandRequest) => void }) {
  return <ConsentCard extension={e} scope={NO_SCOPE} skill={useSkillPlan(e, NO_SCOPE)} busy={busy} off={off} onAllow={onAllow} />
}
