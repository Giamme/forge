// The problems of an extension as a list, on its page (the first few) and in its Problems tab (all of them):
// where each is, what is wrong and how to put it right. While an AI builds it, a key types them into that
// session, for you to send; for an AI elsewhere they can be copied.
import { useState } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { problemsLine, typeInto } from '@/lib/extension-drafts'
import { placeOf, problemsText, type ExtensionProblems } from '@/lib/extension-problems'
import type { Extension } from '@/lib/extensions'
import { showTerminal, type TerminalInfo } from '@/lib/terminals'
import { ago, useNow } from '@/lib/time'
import { useCommands } from '@/workbench/context'
import { Copy } from './library-parts'
import { message } from './use-extension'

// ProblemKeys hand the problems to an AI.
export function ProblemKeys({ extension: e, problems, building, readOnly }: { extension: Extension; problems: ExtensionProblems; building?: TerminalInfo; readOnly: boolean }) {
  const commands = useCommands()
  const [sent, setSent] = useState<{ ok?: boolean; error?: string }>({})
  const send = async () => {
    if (!building) return
    setSent({})
    try {
      await typeInto(building.id, problemsLine(e, problems.notGiven.map((n) => `${n.at}: ${n.problem}`)))
      setSent({ ok: true })
      commands.openPanelBeside('terminals')
      showTerminal(building.id)
    } catch (error) {
      setSent({ error: message(error) })
    }
  }
  return (
    <>
      {sent.ok && (
        <span role="status" className="text-[12px] text-muted-foreground">
          Typed into {building?.title}: press Enter there to send them.
        </span>
      )}
      {sent.error && (
        <span role="alert" className="text-[12px] text-alert-ink">
          {sent.error}
        </span>
      )}
      {building && (
        <Button size="sm" variant="outline" disabled={readOnly} title={`Types them into ${building.title}; you send them`} onClick={() => void send()}>
          Send to the AI
        </Button>
      )}
      <Copy command={problemsText(problems)} title="The problems, for an AI">
        Copy for an AI
      </Copy>
    </>
  )
}

export function ProblemList({ problems: { files, refused, notGiven }, limit = Infinity }: { problems: ExtensionProblems; limit?: number }) {
  const now = useNow(60_000)
  const all = [
    ...files.map((p) => ({ lamp: 'red' as LampState, at: placeOf(p), problem: p.problem, fix: p.fix, times: '' })),
    ...refused.map((p) => ({
      lamp: 'hollow-amber' as LampState,
      at: p.method ?? placeOf(p),
      problem: p.problem,
      fix: p.fix,
      times: `${p.count === 1 ? 'once' : `${p.count} times`}${p.at ? `, last ${ago(now - p.at)}` : ''}`,
    })),
    ...notGiven.map((n) => ({ lamp: 'hollow-amber' as LampState, at: n.at, problem: n.problem, fix: undefined, times: '' })),
  ]
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {all.slice(0, limit).map((p, index) => (
        <li key={index} className="grid grid-cols-[8px_minmax(0,1fr)] gap-x-2.5 border-t border-rule py-2 first:border-t-0 first:pt-0">
          <Lamp state={p.lamp} decorative className="mt-1.5" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-body text-pretty text-ink">{p.problem}</span>
            {p.fix && <span className="text-body text-pretty text-ink-2">To fix it: {p.fix}</span>}
            <span className="mono-code wrap-anywhere text-muted-foreground">
              {p.at}
              {p.times && ` · ${p.times}`}
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}
