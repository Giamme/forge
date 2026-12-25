// The confirm dialog (D3): every change the app makes asks here first. It says in one sentence what
// will happen, shows under "Will run" the exact command the server prepared (internal/command), runs
// it on confirm and shows its output as it comes, then how it ended. A change that removes something
// runs its dry run first, shows what that reported, and asks again before the real command. Escape and
// Cancel run nothing; the action key works once. In read-only mode the dialog only offers to copy.
//
// Panels ask with useAsk()(…) (lib/ask.ts), and so do AIs and extensions, whenever they like (unasked): theirs come
// one at a time, once the person does not type, and none takes the place of a question that is open.
//
// A dialog closed while its command runs leaves it running; a notice says
// how it ended, with a key to what it made. A command of several steps (a harness update: the update, the harness started once,
// forge doctor) shows one line per step and marks the one running. An update that waits for the sessions
// and agents using its harness says which, and can stop waiting before it ran.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CommandWords } from '@/components/command-line'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Problem } from '@/components/problem'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ScrollPre } from '@/components/scroll-pre'
import { Button } from '@/components/ui/button'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { toast } from '@/components/ui/toast'
import {
  cancelCommand,
  ended,
  linesOf,
  outcome,
  prepareCommand,
  runCommand,
  succeeded,
  useCommand,
  whyFailed,
  type CommandRequest,
  type CommandState,
} from '@/lib/commands'
import { AskContext, type Ask, type AskFunction } from '@/lib/ask'
import { lookAgain } from '@/lib/fresh'
import { spelled } from '@/lib/hidden'
import { useAppStatus, useShown } from '@/lib/live'
import { useOnceQuiet, watchTyping } from '@/lib/unasked'
import { useCopied } from '@/lib/use-copied'
import { cn } from '@/lib/utils'
import { upper } from '@/lib/words'

interface Watched {
  id: string
  ask: Ask
}

interface Question {
  key: number
  ask: Ask
}

export function CommandDialogProvider({ children }: { children: ReactNode }) {
  const status = useAppStatus()
  const readOnly = status?.read_only ?? false
  const [asked, setAsked] = useState<Question[]>([]) // the oldest first
  const [watched, setWatched] = useState<Watched[]>([])
  const count = useRef(0)
  const shown = useOnceQuiet(asked[0], !!asked[0]?.ask.unasked && !asked[0].ask.pressed)
  // The question that is up, and how far it is: the user confirmed it, so it is not taken back any more; its change
  // ended, so the next one may take its place.
  const up = useRef({ key: 0, confirmed: false, over: false })
  useEffect(() => {
    up.current = { key: shown?.key ?? 0, confirmed: false, over: false }
  }, [shown?.key])
  useEffect(() => watchTyping(), [])

  const drop = useCallback((key: number) => setAsked((list) => list.filter((question) => question.key !== key)), [])
  const ask = useCallback<AskFunction>(
    (asks) => {
      if (asks.until?.aborted) return
      const question = { key: ++count.current, ask: asks }
      const { key, over } = up.current
      setAsked((list) => {
        if (asks.unasked) return [...list, question]
        const open = list.findIndex((other) => other.key === key)
        if (open < 0) return [question, ...list]
        return over ? list.with(open, question) : list.toSpliced(open + 1, 0, question)
      })
      asks.until?.addEventListener('abort', () => (up.current.key === question.key && up.current.confirmed) || drop(question.key), { once: true })
    },
    [drop],
  )
  const watch = useCallback((id: string, asked: Ask) => setWatched((list) => [...list, { id, ask: asked }]), [])
  const unwatch = useCallback((id: string) => setWatched((list) => list.filter((item) => item.id !== id)), [])
  return (
    <AskContext.Provider value={ask}>
      {children}
      {shown && (
        <CommandDialog
          key={shown.key}
          ask={shown.ask}
          readOnly={readOnly}
          onConfirm={(yes) => (up.current.confirmed = yes)}
          onOver={() => (up.current.over = true)}
          onClose={() => drop(shown.key)}
          onLeave={watch}
        />
      )}
      {watched.map((item) => (
        <Watcher key={item.id} id={item.id} ask={item.ask} onEnd={unwatch} />
      ))}
    </AskContext.Provider>
  )
}

// Watcher follows a command whose dialog was closed while it ran, and says how it ended.
function Watcher({ id, ask, onEnd }: { id: string; ask: Ask; onEnd: (id: string) => void }) {
  const state = useCommand(id)
  useEffect(() => {
    if (!state || !ended(state)) return
    const { goOn } = ask
    toast.add({
      title: `${ask.title.replace(/\?$/, '')}: ${outcome(state)}`, // the question names what "Send" or "Apply" was about
      description: upper(whyFailed(state) ?? '') || linesOf(state)[0],
      data: { lamp: lampOf(state) },
      actionProps: goOn && succeeded(state) ? { children: 'Show', onClick: () => goOn(state) } : undefined,
    })
    if (succeeded(state)) ask.onDone?.(state)
    ask.onEnd?.(state)
    lookAgain()
    onEnd(id)
  }, [state, ask, id, onEnd])
  return null
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// newest is a command's state: the topic's, which follows it, or what an answer said before that.
function newest(answer: CommandState | undefined, topic: CommandState | undefined): CommandState | undefined {
  if (!answer) return undefined
  if (topic && topic.id === answer.id) return topic
  return answer
}

function lampOf(state: CommandState): LampState {
  switch (state.state) {
    case 'done':
      return 'green'
    case 'running':
      return 'amber'
    case 'waiting':
    case 'timeout':
    case 'stopped':
      return 'hollow-amber'
    case 'failed':
    case 'error':
      return 'red'
  }
  return 'off'
}

function CommandDialog({
  ask,
  readOnly,
  onConfirm,
  onOver,
  onClose,
  onLeave,
}: {
  ask: Ask
  readOnly: boolean
  onConfirm: (yes: boolean) => void // the user pressed the action key; false when the change did not start after all
  onOver: () => void // the change ended
  onClose: () => void
  onLeave: (id: string, ask: Ask) => void
}) {
  const [dry, setDry] = useState<CommandState>()
  const [real, setReal] = useState<CommandState>()
  const [refusal, setRefusal] = useState<string>()
  const [confirming, setConfirming] = useState<string>()
  const [cancelling, setCancelling] = useState(false)
  const [chosen, setChosen] = useState(ask.choice?.checked ?? false)
  const [picked, setPicked] = useState(ask.pick?.value ?? '')
  const request = useMemo(() => {
    const asked = ask.choice ? ask.choice.apply(ask.request, chosen) : ask.request
    return ask.pick ? ask.pick.apply(asked, picked) : asked
  }, [ask, chosen, picked])

  // The first command: the dry run, or the change itself. A choice changed before it ran prepares it again.
  useEffect(() => {
    let current = true
    const first = ask.dryRun ? { ...request, dry_run: true } : request
    prepareCommand(first as CommandRequest).then(
      (state) => current && (ask.dryRun ? setDry(state) : setReal(state)),
      (error: unknown) => current && setRefusal(errorText(error)),
    )
    return () => {
      current = false
    }
  }, [ask, request])

  const dryState = newest(dry, useCommand(dry?.id))
  const ran = newest(real, useCommand(real?.id))
  // A dialog that closes at the end of its command does so once the page behind it has the change too: else that says for a
  // moment what was before, that a plan waits for the approval just given or that a run stopped.
  const closes = !!ask.closeOnDone && !!ran && succeeded(ran)
  const shows = useShown(ran?.run ?? ran?.plan, closes ? ran.ended : undefined)
  const realState = useMemo<CommandState | undefined>(() => (ran && closes && !shows ? { ...ran, state: 'running' } : ran), [ran, closes, shows])

  // After a dry run that ended well, the change it previewed (in read-only mode at once, to be copied).
  const wantReal = !!ask.dryRun && !!dry && !real && (readOnly || succeeded(dryState))
  useEffect(() => {
    if (!wantReal) return
    let current = true
    prepareCommand(request).then(
      (state) => current && setReal(state),
      (error: unknown) => current && setRefusal(errorText(error)),
    )
    return () => {
      current = false
    }
  }, [wantReal, request])

  // Before the panel hears of the end below: what it asks next then takes this one's place.
  const isOver = !!realState && ended(realState)
  useEffect(() => {
    if (isOver) onOver()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it ends
  }, [isOver])

  const told = useRef<string | null>(null)
  useEffect(() => {
    if (realState && succeeded(realState) && told.current !== realState.id) {
      told.current = realState.id
      ask.onDone?.(realState)
      ask.goOn?.(realState)
      if (ask.closeOnDone) onClose()
    }
  }, [realState, ask, onClose])
  // onEnd hears once how the change ended, here or, once the dialog closed while it ran, from its watcher.
  const endTold = useRef(false)
  useEffect(() => {
    if (!realState || !ended(realState) || endTold.current) return
    endTold.current = true
    ask.onEnd?.(realState)
    lookAgain()
  }, [realState, ask])

  // The command the action key runs now: the dry run until it ran, then the change.
  const step = ask.dryRun && (!dryState || !ended(dryState)) ? dryState : realState
  const isDryStep = !!step && step === dryState
  // What goes on after the dialog closed: a command that runs, or an update that waits to run.
  const running = [dryState, realState].find((state) => state?.state === 'running' || state?.state === 'waiting')
  const waiting = realState?.state === 'waiting' ? realState : undefined
  const canRun = !readOnly && step?.state === 'prepared' && confirming !== step.id

  const confirm = () => {
    if (!step || !canRun) return
    const id = step.id
    setConfirming(id)
    setRefusal(undefined)
    onConfirm(true)
    const started = ask.run && !isDryStep ? ask.run(id) : runCommand(id, !!ask.wait && !isDryStep)
    started.catch((error: unknown) => {
      setRefusal(errorText(error))
      setConfirming(undefined)
      onConfirm(false)
    })
  }

  // A dry run that was just asked for by its own key needs no second press: it changes nothing.
  const goes = ask.dryRun === 'now' && isDryStep && canRun
  const go = useRef(confirm)
  useEffect(() => {
    go.current = confirm
  })
  useEffect(() => {
    if (goes) go.current()
  }, [goes])

  // stopWaiting cancels an update that waits, before it ran: the topic then says it did not run.
  const stopWaiting = () => {
    if (!waiting || cancelling) return
    setCancelling(true)
    cancelCommand(waiting.id).then(
      () => setCancelling(false),
      (error: unknown) => {
        setRefusal(errorText(error))
        setCancelling(false)
      },
    )
  }

  const onOpenChange = (open: boolean) => {
    if (open) return
    const left = running === realState ? ask : { ...ask, onEnd: undefined }
    if (running) onLeave(running.id, left) // it goes on; a notice will say how it ended
    if (!endTold.current && (!running || running !== realState)) {
      endTold.current = true
      ask.onEnd?.(undefined) // the change never ran
    }
    onClose()
  }

  // Back and Forward lead away from what it asked about: it goes too, as with Escape. One that nobody asked for stays, as it
  // is about no page.
  const leave = useRef(onOpenChange)
  useEffect(() => {
    leave.current = onOpenChange
  })
  useEffect(() => {
    if (ask.unasked) return
    const left = () => leave.current(false)
    window.addEventListener('popstate', left)
    return () => window.removeEventListener('popstate', left)
  }, [ask.unasked])

  // What has the focus as it opens: Cancel for what removes something, else the key that does what was asked, once its
  // command is there. Somebody who sent a message with Enter confirms it with Enter, and closes the dialog with it once
  // the change has run, nothing more can, or what comes next removes something. While a command runs no key has it, and
  // a key held down does nothing. One that nobody asked for has it on none of its keys until one was pressed (guarded).
  const cancel = useRef<HTMLButtonElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const box = () => cancel.current?.closest<HTMLElement>('[role="alertdialog"]') ?? null
  const started = [dryState, realState].some((state) => state && state.state !== 'prepared')
  const ready = canRun && !ask.destructive && !ask.unasked
  const noMore = !canRun && (refusal !== undefined || (!!dryState && ended(dryState) && !succeeded(dryState)))
  const rests = (started || !ask.unasked) && (isOver || noMore || (canRun && !!ask.destructive))
  useEffect(() => {
    const doc = cancel.current?.ownerDocument
    if (!doc || (doc.activeElement !== box() && doc.activeElement !== doc.body)) return
    if (rests) cancel.current?.focus()
    else if (ready) action.current?.focus()
  }, [ready, rests])

  // change changes the choice or the pick while nothing ran or was asked to run: the commands are prepared again with it.
  const fixed = started || confirming !== undefined
  const change = (set: () => void) => {
    if (fixed) return
    set()
    setDry(undefined)
    setReal(undefined)
    setRefusal(undefined)
  }
  const toneLabel = readOnly ? 'Read-only: copy the command' : ask.dryRun ? 'Dry run first' : 'Asks first'

  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent guarded={ask.unasked} initialFocus={ask.destructive || readOnly ? cancel : box}>
        <AlertDialogBody>
          <div>
            <div className={cn('label-small', readOnly ? 'text-muted-foreground' : 'text-warn-ink')}>{toneLabel}</div>
            <AlertDialogTitle className="mt-0.5">{ask.title}</AlertDialogTitle>
          </div>
          {ask.text && <AlertDialogDescription render={<div />}>{ask.text}</AlertDialogDescription>}
          {ask.pick && (
            <label className="flex items-center gap-2 text-[13px] text-ink">
              {ask.pick.label}
              <NativeSelect value={picked} disabled={fixed} onChange={(event) => change(() => setPicked(event.target.value))}>
                {ask.pick.options.map(({ value, text }) => (
                  <NativeSelectOption key={value} value={value}>
                    {text}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          )}
          {ask.choice && (
            <label className="flex items-start gap-2 text-[13px] text-ink">
              <input
                type="checkbox"
                checked={chosen}
                disabled={fixed}
                onChange={(event) => change(() => setChosen(event.target.checked))}
                className="mt-0.5 accent-[var(--fd-route)]"
              />
              <span>
                {ask.choice.label}
                {ask.choice.hint && <span className="block mono-meta text-muted-foreground">{ask.choice.hint}</span>}
              </span>
            </label>
          )}

          {readOnly && ask.dryRun && dryState && <Command state={dryState} label="First the dry run" copy />}
          {readOnly && ask.dryRun && realState && <Command state={realState} label="Then the change" copy />}
          {!readOnly && dryState && (dryState.state === 'prepared' ? <Command state={dryState} label="Will run" /> : <Ran state={dryState} label="The dry run" summary={ask.summary} />)}
          {(!readOnly || !ask.dryRun) && realState &&
            (realState.state === 'prepared' ? (
              <Command state={realState} label={ask.dryRun ? 'Will run, if you confirm again' : 'Will run'} />
            ) : (
              <Ran
                state={realState}
                label={realState.state === 'running' ? 'Running' : realState.state === 'waiting' ? 'Waits to run' : 'Ran'}
                summary={ask.summary}
              />
            ))}
          {!dryState && !realState && !refusal && (
            <p className="m-0 text-[12px] text-muted-foreground" aria-busy="true">
              Preparing the command.
            </p>
          )}
          <Problem text={refusal} />
        </AlertDialogBody>
        <AlertDialogFooter>
          {!readOnly && (!step || step.state === 'prepared') && (
            <Button
              ref={action}
              variant={ask.destructive && !isDryStep ? 'destructive' : 'default'}
              disabled={!canRun}
              onClick={confirm}
              data-slot="command-dialog-action"
            >
              {isDryStep ? 'Dry run' : ask.action}
            </Button>
          )}
          {waiting && !readOnly && (
            <Button variant="outline" disabled={cancelling} onClick={stopWaiting}>
              Stop waiting
            </Button>
          )}
          <Button ref={cancel} variant="outline" onClick={() => onOpenChange(false)}>
            {started ? 'Close' : 'Cancel'}
          </Button>
          <span className="flex-1" />
          {step && !(readOnly && ask.dryRun) && <CopyCommand text={step.copy} />}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// Command is a command as it will run: the exact line on glass, and what it reads on its input.
function Command({ state, label, copy = false }: { state: CommandState; label: string; copy?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span className="label-small flex-1 text-[11px] text-muted-foreground">{label}</span>
        {copy && <CopyCommand text={state.copy} small />}
      </div>
      <Lines state={state} />
      {state.input && (
        <>
          <div className="label-small mt-1 text-[11px] text-muted-foreground">With this on its input</div>
          <ScrollPre label="Its input" className="m-0 max-h-32 overflow-auto rounded-md border border-rule bg-field px-3 py-2 font-mono text-[12px] whitespace-pre-wrap text-ink-strong">
            {spelled(state.input)}
          </ScrollPre>
        </>
      )}
    </div>
  )
}

function Line({ text }: { text: string }) {
  return (
    <div data-glass="" data-slot="command-line" className="flex gap-2 rounded-md px-3 py-2 font-mono text-[12px] leading-[1.45]">
      <span aria-hidden="true" className="text-glass-dim">
        $
      </span>
      <code className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
        <CommandWords text={text} />
      </code>
    </div>
  )
}

// Lines is what a command runs: its line, or one line per step, each with its own prompt. While it runs,
// the steps done are dim and the one running is marked.
function Lines({ state }: { state: CommandState }) {
  const lines = linesOf(state)
  if (lines.length < 2) return <Line text={state.line} />
  const at = state.step ?? 0
  const going = state.state === 'running'
  return (
    <ol data-glass="" data-slot="command-line" aria-label="Steps" className="m-0 flex list-none flex-col gap-0.5 rounded-md px-3 py-2 font-mono text-[12px] leading-[1.45]">
      {lines.map((line, index) => {
        const now = going && index === at
        return (
          <li key={index} aria-current={now ? 'step' : undefined} className={cn('flex gap-2', going && index < at && 'text-glass-dim')}>
            <span aria-hidden="true" className={now ? 'text-glass-amber' : 'text-glass-dim'}>
              {now ? '›' : '$'}
            </span>
            <code className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
              <CommandWords text={line} />
            </code>
          </li>
        )
      })}
    </ol>
  )
}

// Ran is a command that runs or ran: its line, its output as it comes, and how it ended. What it printed folds away once
// a sentence says the same.
function Ran({ label, state, summary }: { label: string; state: CommandState; summary?: Ask['summary'] }) {
  const said = summary && ended(state) ? summary(state) : null
  const why = said ? null : whyFailed(state)
  return (
    <div className="flex flex-col gap-1">
      <div className="label-small text-muted-foreground">{label}</div>
      <Lines state={state} />
      {state.state === 'waiting' && <WaitsFor state={state} />}
      {said && (
        <div data-slot="command-summary" className="rounded-md border border-rule bg-field px-3 py-2 text-body text-ink">
          {said}
        </div>
      )}
      {said || why ? (
        <details className="text-[12px] text-muted-foreground">
          <summary className="cursor-pointer select-none">What forge printed{why && `, exit ${state.exit ?? '?'}`}</summary>
          <Output state={state} />
        </details>
      ) : (
        <Output state={state} />
      )}
      <Outcome state={state} why={why} />
    </div>
  )
}

function Outcome({ state, why }: { state: CommandState; why?: string | null }) {
  const failed = state.state === 'failed' || state.state === 'error'
  return (
    <div role={failed ? 'alert' : 'status'} className="flex items-start gap-2 text-[13px]">
      <Lamp state={lampOf(state)} decorative className="mt-[5px]" />
      <span className={cn('min-w-0 wrap-anywhere', failed ? 'text-alert-ink' : 'text-ink-strong')}>{why ? `Failed: ${why}` : outcome(state)}</span>
      {state.detail && <span className="text-[12px] text-ink-2">{state.detail}</span>}
    </div>
  )
}

// WaitsFor names what an update waits for: the sessions and forge agents using its harness now.
function WaitsFor({ state }: { state: CommandState }) {
  const uses = state.waits_for ?? []
  return (
    <div role="status" className="flex items-start gap-2 rounded-md border border-warn-rule bg-warn-wash px-3 py-2 text-body text-ink">
      <Lamp state="hollow-amber" decorative className="mt-[5px]" />
      <div className="min-w-0 flex-1">
        <span className="font-semibold text-ink-strong">
          {uses.length === 1 ? 'Waits for 1 use to end.' : `Waits for ${uses.length} uses to end.`}
        </span>{' '}
        It starts by itself once nothing uses {state.harness ?? 'it'}.
        <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0 mono-meta text-ink-2">
          {uses.map((use) => (
            <li key={use}>{use}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

// Output is a command's output on glass, the newest line in view.
function Output({ state }: { state: CommandState }) {
  const box = useRef<HTMLPreElement>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (element) element.scrollTop = element.scrollHeight
  }, [state.output])
  if (state.output.length === 0 && state.state !== 'running') return null
  const steps = (state.steps?.length ?? 0) > 1
  return (
    <ScrollPre
      boxRef={box}
      data-glass=""
      label="Output"
      className="m-0 max-h-56 min-h-10 overflow-auto rounded-md px-3 py-2 font-mono text-[12px] leading-[1.45] whitespace-pre-wrap"
    >
      {!!state.dropped && <span className="text-glass-dim">{`… ${state.dropped} bytes before this are not shown\n`}</span>}
      {steps && !state.dropped && <StepMark line={state.steps![0]} first />}
      {state.output.map((segment, index) =>
        segment.stream === 'step' ? (
          <StepMark key={index} line={segment.text} first={index === 0 && !steps} />
        ) : (
          <span key={index} className={segment.stream === 'err' ? 'text-glass-red' : undefined}>
            {segment.text}
          </span>
        ),
      )}
    </ScrollPre>
  )
}

// StepMark starts the output of the next step: its line, dim, on a line of its own.
function StepMark({ line, first = false }: { line: string; first?: boolean }) {
  return <span data-slot="step-mark" className="text-glass-dim">{`${first ? '' : '\n'}$ ${line}\n`}</span>
}

function CopyCommand({ text, small = false }: { text: string; small?: boolean }) {
  const { copied, copy } = useCopied()
  return (
    <Button variant="outline" size={small ? 'sm' : 'default'} onClick={() => copy(text)}>
      {copied ? 'Copied' : 'Copy command'}
    </Button>
  )
}
