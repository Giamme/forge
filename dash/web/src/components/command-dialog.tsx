// The confirm dialog (D3): every change the app makes asks here first. It says in one sentence what
// will happen, shows under "Will run" the exact command the server prepared (internal/command), runs
// it on confirm and shows its output as it comes, then how it ended. A change that removes something
// runs its dry run first, shows what that reported, and asks again before the real command. Escape and
// Cancel run nothing; the action key works once. In read-only mode the dialog only offers to copy.
//
// The dialog stands still while its command runs, for most are over in less than a second: "Will run" becomes "Running" and
// then how it ended, and the action key stays where it is, off. What the command answers the app in JSON never shows
// meanwhile, and its words wait a moment where nobody could read them (QUICK_MS, GOES_MS).
//
// Panels ask with useAsk()(…) (lib/ask.ts), and so do AIs and extensions, whenever they like (unasked): theirs come
// one at a time, once the person does not type, and none takes the place of a question that is open.
//
// A dialog closed while its command runs leaves it running; a notice says
// how it ended, with a key to what it made. A command of several steps (a harness update: the update, the harness started once,
// forge doctor) shows one line per step and marks the one running. An update that waits for the sessions
// and agents using its harness says which, and can stop waiting before it ran.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode } from 'react'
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
  outputJSON,
  prepareCommand,
  runCommand,
  succeeded,
  useCommand,
  whyFailed,
  wordsOf,
  type CommandRequest,
  type CommandState,
  type OutputSegment,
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
      description: upper(whyFailed(state) ?? state.detail ?? '') || linesOf(state)[0],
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

// How long a command runs, in ms, before what it prints shows: in a dialog that has better words for it at its end, and in one
// that goes with its end, which would grow for its last moment.
const QUICK_MS = 1000
const GOES_MS = 3000

// useSlow is whether it has run for longer than that. It stays so once it ended.
function useSlow(runs: boolean, after: number): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!runs) return
    const timer = setTimeout(() => setSlow(true), after)
    return () => clearTimeout(timer)
  }, [runs, after])
  return slow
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

  // After a dry run that ended well and found something to do, the change it previewed (in read-only mode at once, to be
  // copied).
  const nothing = !!ask.dryRun && !!dryState && succeeded(dryState) && !!ask.nothing?.(dryState)
  const wantReal = !!ask.dryRun && !!dry && !real && (readOnly || (succeeded(dryState) && !nothing))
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
    if (ask.closeOnDone && !succeeded(realState) && ask.answered?.(realState)) onClose()
  }, [realState, ask, onClose])

  // The command the action key runs now: the dry run until it ran, then the change.
  const step = ask.dryRun && (!dryState || !ended(dryState)) ? dryState : realState
  const isDryStep = !!step && step === dryState
  // What goes on after the dialog closed: a command that runs, or an update that waits to run.
  const running = [dryState, realState].find((state) => state?.state === 'running' || state?.state === 'waiting')
  const waiting = realState?.state === 'waiting' ? realState : undefined
  const canRun = !readOnly && step?.state === 'prepared' && confirming !== step.id
  const atWork = !!step && !canRun && (step.state === 'running' || (step.state === 'prepared' && confirming === step.id))
  const dryIsSlow = useSlow(dryState?.state === 'running', QUICK_MS)
  const isSlow = useSlow(ran?.state === 'running', ask.closeOnDone ? GOES_MS : QUICK_MS)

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
  // the change has run, nothing more can, or what comes next removes something. While a command runs the key that started
  // it keeps it, and does nothing, nor does one held down. One that nobody asked for has it on none of its keys until one
  // was pressed (guarded).
  const cancel = useRef<HTMLButtonElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const box = () => cancel.current?.closest<HTMLElement>('[role="alertdialog"]') ?? null
  const started = [dryState, realState].some((state) => state && state.state !== 'prepared')
  const ready = canRun && !ask.destructive && !ask.unasked
  const noMore = !canRun && (refusal !== undefined || nothing || (!!dryState && ended(dryState) && !succeeded(dryState)))
  const rests = (started || !ask.unasked) && (isOver || noMore || (canRun && !!ask.destructive))
  useEffect(() => {
    const doc = cancel.current?.ownerDocument
    if (!doc || ![box(), doc.body, action.current].includes(doc.activeElement as HTMLElement)) return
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
  const first = ask.dryRun ? dryState : realState
  const held = !isSlow && (!!ask.closeOnDone || !!ask.summary)
  const text = typeof ask.text === 'function' ? ask.text(first) : ask.text

  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent guarded={ask.unasked} initialFocus={ask.destructive || readOnly ? cancel : box}>
        <AlertDialogBody>
          <div>
            <div className={cn('label-small', readOnly ? 'text-muted-foreground' : 'text-warn-ink')}>{toneLabel}</div>
            <AlertDialogTitle className="mt-0.5">{ask.title}</AlertDialogTitle>
          </div>
          {text && <AlertDialogDescription render={<div />}>{text}</AlertDialogDescription>}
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

          {(first || !refusal) && (
            <Command
              state={first}
              label={readOnly && ask.dryRun ? 'First the dry run' : 'Will run'}
              copy={readOnly && !!ask.dryRun}
              summary={ask.summary}
              held={ask.dryRun ? !dryIsSlow && !!ask.summary : held}
            />
          )}
          {ask.dryRun && realState && (
            <Command
              state={realState}
              label={readOnly ? 'Then the change' : 'Will run, if you confirm again'}
              copy={readOnly}
              summary={ask.summary}
              held={held}
            />
          )}
          <Problem text={refusal} />
        </AlertDialogBody>
        <AlertDialogFooter>
          {!readOnly && !nothing && (!step || step.state === 'prepared' || atWork) && (
            <Button
              ref={action}
              variant={ask.destructive && !isDryStep ? 'destructive' : 'default'}
              disabled={!canRun && !atWork}
              aria-disabled={atWork || undefined}
              onClick={once(confirm)}
              data-slot="command-dialog-action"
              className="transition-[scale] aria-disabled:pointer-events-none aria-disabled:opacity-50" // its fill comes with its command, at once
            >
              {isDryStep ? 'Dry run' : ask.action}
            </Button>
          )}
          {waiting && !readOnly && (
            <Button variant="outline" disabled={cancelling} onClick={once(stopWaiting)}>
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

// once leaves the second click of a double one alone: by then the key may do something else, or be a key of the dialog that
// the first one opened.
const once = (press: () => void) => (event: MouseEvent) => event.detail < 2 && press()

const size = (output: OutputSegment[]) => output.reduce((all, { stream, text }) => all + (stream === 'step' ? 0 : text.trim().length), 0)

interface CommandProps {
  state?: CommandState // none yet: the server prepares it
  label: string // over a command that did not run yet
  copy?: boolean
  summary?: Ask['summary']
  held?: boolean // what it prints does not show yet
}

// Command is a command on glass, in one place from the question to its end. Over it stands whether it will run, runs, or how
// it ended; under it what it reads on its input, until there is something to read of what it printed. That folds away
// once a sentence says the same.
function Command({ state, label, copy = false, summary, held = false }: CommandProps) {
  const words = useMemo(() => (state ? wordsOf(state) : []), [state])
  const over = !!state && ended(state)
  // A summary is of what forge answered. A command that failed before it did so says itself why.
  const answered = over && (succeeded(state) || outputJSON(state).some((answer) => answer !== undefined))
  const said = answered && summary ? summary(state) : null
  const why = over && !said ? whyFailed(state) : null
  const reads = words.length > 0 && (over ? !said && !why : !held)
  const folds = over && size(state.output) > (reads ? size(words) : 0)
  const failed = state?.state === 'failed' || state?.state === 'error'
  return (
    <div className="flex flex-col gap-1" aria-busy={!state || undefined}>
      <div className="flex min-h-5 items-start gap-2">
        <div role={failed ? 'alert' : 'status'} data-slot="command-state" className="flex min-w-0 flex-1 items-start gap-2 text-body">
          {!state || state.state === 'prepared' ? (
            <span className="label-small self-center text-muted-foreground">{label}</span>
          ) : (
            <Outcome state={state} why={why} />
          )}
        </div>
        {copy && state && <CopyCommand text={state.copy} small />}
      </div>
      {state ? <Lines state={state} /> : <Glass className="text-glass-dim">Preparing the command.</Glass>}
      {state?.input && !over && !reads && (
        <>
          <div className="label-small mt-1 text-muted-foreground">With this on its input</div>
          <ScrollPre label="Its input" className="m-0 max-h-32 overflow-auto rounded-md border border-rule bg-field px-3 py-2 font-mono text-[12px] whitespace-pre-wrap text-ink-strong">
            {spelled(state.input)}
          </ScrollPre>
        </>
      )}
      {state?.state === 'waiting' && <WaitsFor state={state} />}
      {said && (
        <div data-slot="command-summary" className="rounded-md border border-rule bg-field px-3 py-2 text-body text-ink">
          {said}
        </div>
      )}
      {state && reads && <Output state={state} segments={words} />}
      {folds && (
        <details className="text-[12px] text-muted-foreground">
          <summary className="cursor-pointer select-none">What it printed{why && `, exit ${state.exit ?? '?'}`}</summary>
          <Output state={state} segments={state.output} />
        </details>
      )}
    </div>
  )
}

function Glass({ className, ...props }: ComponentProps<'div'>) {
  return <div data-glass="" className={cn('flex gap-2 rounded-md px-3 py-2 font-mono text-[12px] leading-[1.45]', className)} {...props} />
}

function Line({ text }: { text: string }) {
  return (
    <Glass data-slot="command-line">
      <span aria-hidden="true" className="text-glass-dim">
        $
      </span>
      <code className="min-w-0 flex-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
        <CommandWords text={text} />
      </code>
    </Glass>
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

// Outcome is that a command runs, or how it ended, in a line: the lamp and the words.
function Outcome({ state, why }: { state: CommandState; why: string | null }) {
  const failed = state.state === 'failed' || state.state === 'error'
  return (
    <>
      <Lamp state={lampOf(state)} decorative className="mt-[6px]" />
      <span className="min-w-0 wrap-anywhere">
        <span className={failed ? 'text-alert-ink' : 'text-ink-strong'}>{why ? `Failed: ${why}` : outcome(state)}</span>
        {state.detail && <span className="ml-2 text-ink-2">{state.detail}</span>}
      </span>
    </>
  )
}

// WaitsFor names what an update waits for: the sessions and forge agents using its harness now. The lamp is over the command.
function WaitsFor({ state }: { state: CommandState }) {
  const uses = state.waits_for ?? []
  return (
    <div role="status" className="rounded-md border border-warn-rule bg-warn-wash px-3 py-2 text-body text-ink">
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
  )
}

// Output is what a command printed, on glass, the newest line in view.
function Output({ state, segments }: { state: CommandState; segments: OutputSegment[] }) {
  const box = useRef<HTMLPreElement>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (element) element.scrollTop = element.scrollHeight
  }, [segments])
  const first = (state.steps?.length ?? 0) > 1 && !state.dropped && segments[0]?.stream !== 'step' ? state.steps![0] : undefined
  return (
    <ScrollPre
      boxRef={box}
      data-glass=""
      label="Output"
      className="m-0 max-h-56 min-h-10 overflow-auto rounded-md px-3 py-2 font-mono text-[12px] leading-[1.45] whitespace-pre-wrap"
    >
      {!!state.dropped && <span className="text-glass-dim">{`… ${state.dropped} bytes before this are not shown\n`}</span>}
      {first && <StepMark line={first} first />}
      {segments.map((segment, index) =>
        segment.stream === 'step' ? (
          <StepMark key={index} line={segment.text} first={index === 0} />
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
