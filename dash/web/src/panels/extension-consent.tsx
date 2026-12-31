// An extension's consent card: what it asks for, all of it, with the skill it brings for the person's agents and the key that
// allows it. It is the same on the extension's page and in the first launch: nothing of an extension runs before its card was
// accepted here.
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { CommandRequest } from '@/lib/commands'
import { asksElse, cardDiff, cardLines } from '@/lib/extension-card'
import { wishOf, type SkillPlan } from '@/lib/extension-skill'
import type { Extension } from '@/lib/extensions'
import type { Live } from '@/lib/forgedata'
import { AskGroups, ChangedLines } from './extension-asks'
import { SkillOffer } from './extension-skill'

interface ConsentCardProps {
  extension: Extension
  scope: string
  skill: Live<SkillPlan>
  busy: boolean
  off?: string // why nothing can be allowed now
  onAllow: (skill?: CommandRequest) => void // with what the person wants of its skill
}

// The key stays in sight while a long card scrolls.
export function ConsentCard({ extension: e, scope, skill, busy, off, onAllow }: ConsentCardProps) {
  const id = useId()
  const [wanted, setWanted] = useState(true)
  const changed = e.state === 'changed'
  const panels = e.manifest?.panels
  const diff = changed ? cardDiff(e.allowed, e.asks, e.programs, e.unsure, panels) : []
  const moved = diff.filter((line) => line.change)
  const same = diff.filter((line) => !line.change)
  // One that asks for no more and no less, but has changed the words of a tool, say, is told as that.
  const more = moved.some(asksElse)
  return (
    <section aria-labelledby={id} data-slot="consent-card" className="rounded-panel border border-rule-2 bg-module-2">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-t-panel border-b border-rule bg-module-2 px-3.5 py-2.5">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
          <h3 id={id} className="m-0 text-item text-ink-strong">
            {!changed ? `${e.name} asks to` : more ? `${e.name} now asks for something else` : `${e.name} changed some of what you allowed`}
          </h3>
          {!changed && <p className="m-0 text-body text-muted-foreground">You can turn it off{e.source === 'built-in' ? '' : ' or remove it'} at any time.</p>}
        </div>
        <Button disabled={busy || !!off} title={off} onClick={() => onAllow(wanted ? wishOf(e, scope, skill.value) : undefined)}>
          {changed ? 'Allow the change' : 'Allow and turn on'}
        </Button>
      </div>
      <div className="flex flex-col gap-4 px-3.5 py-3">
        <SkillOffer extension={e} plan={skill} scope={scope} wanted={wanted} onWant={setWanted} off={off} />
        {changed ? (
          <>
            {moved.length ? (
              <ChangedLines lines={moved} />
            ) : (
              <p className="m-0 text-body text-ink">It asks for the same as before. Only the order in which its file says so changed.</p>
            )}
            {same.length > 0 && (
              <details>
                <summary className="text-body text-ink-2 hover:text-ink-strong">
                  What stays as you allowed it <span className="mono-meta text-muted-foreground">{same.length}</span>
                </summary>
                <div className="pt-3">
                  <AskGroups lines={same} open empty="" />
                </div>
              </details>
            )}
          </>
        ) : (
          <AskGroups lines={cardLines(e.asks, e.programs, e.unsure, panels)} open empty="It asks for nothing: it shows its panels and nothing else." />
        )}
      </div>
    </section>
  )
}
