// The talk of a chat, for Start a run's Chat panel, an extension's and a run's: what each side said, what a message
// is about and its pictures, what the model did between the things it said (one line each time, that opens), the answer
// on its way, and a drafted goal as a card to plan at once or to edit, with the runs that were planned from it.
import { Fragment, memo, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { Spec } from '@/components/forge/spec'
import { Icon, type IconName } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useAppPicture } from '@/lib/app-picture'
import type { Doing } from '@/lib/chat-desk'
import { alsoIn, lastGoal, modelBefore, partsOf, pictureUrl, saidIn, type Chat, type ChatItem, type ChatMessage, type ChatStep, type Sending } from '@/lib/chats'
import { handedIn, type Answerer, type Who } from '@/lib/chat-who'
import { copyText } from '@/lib/clipboard'
import { iconOf } from '@/lib/extension-icons'
import { useInstalledExtensions } from '@/lib/extensions'
import { useFollowEnd } from '@/lib/follow-end'
import { useGrows } from '@/lib/grows'
import { useKept } from '@/lib/kept'
import { useAppStatus, useRuns } from '@/lib/live'
import { useOpensAt } from '@/lib/opens-at'
import { useDraft, type Of } from '@/lib/plans'
import { plannedFrom } from '@/lib/run-chat'
import { apart, suggestedIn, written } from '@/lib/suggested'
import { duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { counted } from '@/lib/words'
import { Failed, Stopped } from './chat-ended'
import { ContextKey } from './context-key'
import { MentionText } from './mention-text'
import { PlanKey } from './plan-key'
import { RunsOfGoal } from './run-marks'
import { SuggestedCard } from './suggested'
import { usePlanIt } from './use-next-run'
import { WhoSign } from './who-chip'

// Talk is the box that a talk is in. In a narrow pane (an extension's chat beside its page) it is set closer.
export function Talk({ box, name, children, ...log }: { box: RefObject<HTMLDivElement | null>; name: string; children: ReactNode; onScroll?: () => void; 'data-follows'?: string }) {
  return (
    <div
      ref={box}
      role="log"
      aria-label="The chat"
      tabIndex={0}
      data-scroll-key={name}
      data-moves="aside"
      style={{ '--moves-as': 'talk' } as React.CSSProperties}
      {...log}
      className="@container min-h-0 flex-1 overflow-auto outline-none [overflow-anchor:none] [scrollbar-gutter:stable_both-edges] focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset"
    >
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-3.5 py-4 @min-[512px]:gap-5 @min-[512px]:px-5 @min-[512px]:py-5">{children}</div>
    </div>
  )
}

// Suggests is what comes of an extension that Forge suggests in the talk (lib/suggested.ts).
export interface Suggests {
  declined: readonly string[]
  disabled: boolean
  onTake: (to: Answerer, ask: string) => void
  onLeave: (extension: string) => void
}

// Messages is the talk, scrolled along with the answer while the reader is at its end. onRetry asks the model once more for
// what failed last; doing is what a key asked for that forge does not have yet, which shows as if it had. run is the one
// whose page the talk is on, planned from the goal with that number: there the talk opens. end stands below all that was said.
// Without suggests, what Forge suggested is only told.
export function Messages({
  chat,
  sending = null,
  doing = null,
  onRetry,
  run,
  end,
  suggests,
}: {
  chat: Pick<Chat, 'key' | 'repo' | 'repos' | 'about' | 'messages' | 'turn'>
  sending?: Sending | null
  doing?: Doing | null
  onRetry?: () => void
  run?: { key: string; goal?: number }
  end?: ReactNode
  suggests?: Suggests
}) {
  const box = useRef<HTMLDivElement>(null)
  const last = chat.messages[chat.messages.length - 1]
  const messages = doing === 'again' ? saidIn(chat.messages) : chat.messages
  const working = !!chat.turn || !!sending || doing === 'again' || doing === 'goal'
  const drafting = chat.turn ? chat.turn.kind === 'goal' : doing === 'goal' || (doing === 'again' && last?.asked === 'goal')
  const name = run ? `chat:${chat.key} ${run.key}` : `chat:${chat.key}`
  const opensAt = run?.goal !== undefined && messages.some((message) => message.n === run.goal)
  const { log } = useFollowEnd(box, name, `${messages.length} ${chat.turn?.steps?.length} ${chat.turn?.text?.length} ${working} ${sending?.text.length} ${!!end}`, true, !opensAt)
  useOpensAt(box, name, opensAt, `[data-n="${run?.goal}"]`, '[data-slot="goal"]')
  const goal = lastGoal(chat)
  // The same list as long as it says the same: a message is not drawn anew for each reading of the chat.
  const further = alsoIn(chat).join('\n')
  const also = useMemo(() => further.split('\n').filter(Boolean), [further])
  const extensions = useInstalledExtensions()?.extensions
  const places = handedIn(chat, extensions)
  const declined = suggests?.declined
  const suggested = useMemo(() => suggestedIn({ messages: chat.messages, about: chat.about }, declined ?? []), [chat.messages, chat.about, declined])
  const handed = (before: number | null) => places.flatMap((place) => (place.before === before ? [<HandedOver key={`handed ${before}`} who={place.who} />] : []))
  return (
    <Talk box={box} name={chat.key} {...log}>
      {messages.length === 0 && !working && <p className="m-0 text-body text-muted-foreground">Nothing said yet: write below.</p>}
      {[
        ...messages.flatMap((message, i) => [
          ...handed(message.n),
          <Message
            key={message.n}
            message={message}
            chat={chat.key}
            repo={chat.repo}
            also={also}
            latestGoal={goal?.n === message.n}
            newModel={message.model !== modelBefore(messages, i)}
            onRetry={message === last && !working ? onRetry : undefined}
            run={run?.key}
          />,
          ...suggested.flatMap((one) =>
            one.after === message.n ? [<SuggestedCard key={`suggested ${one.after}`} suggested={one} disabled={suggests?.disabled || working} onTake={suggests?.onTake} onLeave={suggests?.onLeave} />] : [],
          ),
        ]),
        ...handed(null),
        sending && <Said key="sending" text={sending.text} context={sending.context} pictures={sending.pictures} reads={sending.reads} />,
        // It has the number that it will have once it is there, and so stays the same part of the page.
        working && (
          <Message
            key={(messages.at(-1)?.n ?? 0) + (sending ? 2 : 1)}
            turn={chat.turn}
            word={doing === 'stop' ? 'Stopping' : drafting ? 'Drafting the goal' : chat.turn?.text?.trim() ? 'Writing' : 'Thinking'}
            drafts={drafting}
            chat={chat.key}
            repo={chat.repo}
          />
        ),
      ]}
      {!working && end}
    </Talk>
  )
}

// HandedOver is the line in a talk from where somebody else answers.
function HandedOver({ who }: { who: Who }) {
  return (
    <p data-slot="handed" className="m-0 flex items-center gap-2 text-[12.5px] text-muted-foreground before:flex-1 before:border-t before:border-rule after:flex-1 after:border-t after:border-rule">
      <WhoSign who={who} />
      <span>
        <span className="text-ink-2">{who.name}</span> answers from here, and has read all of the above
      </span>
    </p>
  )
}

interface MessageProps {
  message?: ChatMessage // none yet: the model is at work on it
  turn?: Chat['turn']
  n?: number // with turn: the number of the message that it will be, where that is known
  word?: string // what the model does
  drafts?: boolean // it is to be a goal
  chat: string // its key
  repo: string | null
  also?: readonly string[] // further repositories that the talk is about
  latestGoal?: boolean
  newModel?: boolean
  onRetry?: () => void
  marks?: readonly Mark[] // what began while the model was at work on it
  run?: string // the run whose page the talk is on
}

// Mark is what began while a model was at work on an answer (panels/run-marks.tsx), and where: before one of its steps, or,
// without one, after them all.
interface Mark {
  step?: number
  what: ReactNode
}

// Message is drawn once: the talk is drawn anew at each key pressed below it and each second of an answer, and a long
// one holds hundreds of them.
export const Message = memo(function Message({ message, turn, n, word = '', drafts = false, chat, repo, also, latestGoal = false, newModel = false, onRetry, marks, run }: MessageProps) {
  if (!message) {
    const text = (drafts ? unfenced : written)(turn?.text ?? '').trim()
    return (
      <Reply n={n} working writing={!!text} steps={turn?.steps} marks={marks}>
        {drafts && GOAL.test(text) ? (
          <GoalCard working goal={text} model={turn?.model} foot={<AtWork word={word} started={turn?.started} className="min-h-key-small" />} />
        ) : (
          <Answer working text={text} foot={<AtWork word={word} started={turn?.started} model={turn?.model} />} />
        )}
      </Reply>
    )
  }
  if (message.role === 'user') {
    return <Said n={message.n} text={message.text} context={message.context} pictures={message.images?.map((name) => pictureUrl(chat, name))} reads={message.reads} />
  }
  return (
    <Reply
      n={message.n}
      steps={message.steps}
      seconds={message.seconds}
      marks={marks}
      foot={message.kind === 'goal' && <RunsOfGoal chat={chat} goal={message.n} here={run} />}
    >
      {message.kind === 'goal' ? (
        <GoalCard goal={message.text} model={message.model} own={{ of: { key: chat, goal: message.n }, repo: repo ?? '', also, latest: latestGoal }} />
      ) : message.kind === 'error' ? (
        <Failed message={message} name={chat} onRetry={onRetry} />
      ) : message.kind === 'stopped' ? (
        <WroteUntil message={message} onRetry={onRetry} />
      ) : (
        <Answer
          text={apart(message.text).text}
          foot={
            <>
              {message.model && newModel && <Spec spec={message.model} />}
              <Copy text={apart(message.text).text} what="the answer" className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100" />
            </>
          }
        />
      )}
    </Reply>
  )
})

// WroteUntil is how far the model came with an answer, or with a goal, until the user stopped it.
function WroteUntil({ message, onRetry }: { message: ChatMessage; onRetry?: () => void }) {
  const text = (message.asked === 'goal' ? unfenced : String)(message.wrote ?? '').trim()
  const end = <Stopped said={!!text || !!message.steps?.some((step) => step.kind === 'say')} onRetry={onRetry} />
  if (message.asked === 'goal' && GOAL.test(text)) return <GoalCard goal={text} model={message.model} foot={end} />
  return (
    <>
      {text && <Words text={text} className={ANSWER} />}
      {end}
    </>
  )
}

// Some models write a goal in a fence, which forge takes off once it is whole (forge_chat.py clean_goal).
const unfenced = (goal: string) => goal.replace(/^\s*```[A-Za-z]*\n/, '').replace(/\n```\s*$/, '')

// How a goal begins: with its title, as the model is told to write it. What else it says as it drafts one is not the goal.
const GOAL = /^[#`]/

// Reply is what comes of a message: all that the model said and did on the way, in its order, then the answer. It is the same
// part of the page from the first step of the model until all of it is there: so nothing that was said goes, nothing moves as
// the answer lands, and steps that one opened stay open.
function Reply({ n, steps, seconds, working = false, writing = false, marks = [], children, foot }: ReplyProps) {
  const parts = partsOf(steps)
  const last = parts.findLastIndex(({ did }) => did)
  const times = parts.filter(({ did }) => did).length
  const began = (before?: number) => marks.filter(({ step }) => step === before).map(({ what }) => what)
  return (
    <div data-n={n} className="group flex min-w-0 flex-col gap-2">
      {parts.map(({ from, said, did }, i) => (
        <Fragment key={from}>
          {began(from)}
          {did ? (
            <Steps steps={did} took={i === last && seconds ? `${duration(seconds)}${times > 1 ? ' in all' : ''}` : null} now={working && !writing && i === parts.length - 1} />
          ) : (
            <Words text={apart(said).text} className={ANSWER} />
          )}
        </Fragment>
      ))}
      {began()}
      {children}
      {foot}
    </div>
  )
}

interface ReplyProps {
  n?: number
  steps?: ChatStep[]
  seconds?: number // how long all of it took
  working?: boolean
  writing?: boolean // the model is at the words below, and at none of its steps
  marks?: readonly Mark[]
  children: ReactNode
  foot?: ReactNode
}

const ANSWER = 'text-[14px] leading-[1.6]'

// The foot of an answer and of a goal is what the model does until it is there, then its keys.
function Answer({ text, foot, working }: { text: string; foot: ReactNode; working?: boolean }) {
  return (
    <>
      {text && <Words text={text} working={working} className={ANSWER} />}
      <div className="-mt-1 flex h-5 items-center gap-1.5">{foot}</div>
    </>
  )
}

// OwnGoal is where a goal that is there stands: in which chat, and for which repositories.
interface OwnGoal {
  of: Of
  repo: string
  also?: readonly string[]
  latest: boolean
}

interface GoalEdit {
  open: boolean
  setOpen: (open: boolean) => void
  changed: boolean
  undo: () => void
}

// GoalCard is the goal that the model drafts for forge's planner. Once it is there (own) it is changed where it stands: what
// was changed stays while the app is open, and one key puts back what the model wrote.
function GoalCard({ goal, model, foot, working, own }: { goal: string; model?: string | null; foot?: ReactNode; working?: boolean; own?: OwnGoal }) {
  const [changed, setChanged] = useKept<{ from: string; text: string } | null>(own ? `goal:${own.of.key} ${own.of.goal}` : 'goal', null)
  const [open, setOpen] = useState(false)
  const text = own && changed?.from === goal ? changed.text : goal
  const edit: GoalEdit = { open, setOpen, changed: text !== goal, undo: () => setChanged(null) }
  return (
    <div data-slot="goal" className="flex flex-col overflow-hidden rounded-panel border border-rule-2 bg-module">
      <div className="flex items-center gap-2 border-b border-rule px-3 py-1.5">
        <Icon name="target" size={13} className="text-route" />
        <span className="label-small text-ink-2">The goal for the planner</span>
        <span className="flex-1" />
        {model && <Spec spec={model} />}
      </div>
      {own && open ? (
        <GoalText text={text} onChange={(text) => setChanged(text === goal ? null : { from: goal, text })} onDone={() => setOpen(false)} />
      ) : (
        <Words text={text} working={working} className="px-3.5 py-3 text-[13.5px] leading-[1.55]" />
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-rule px-3 py-2">{own ? <GoalKeys goal={text} edit={edit} own={own} /> : foot}</div>
    </div>
  )
}

function GoalText({ text, onChange, onDone }: { text: string; onChange: (text: string) => void; onDone: () => void }) {
  return (
    <textarea
      ref={useGrows(text)}
      autoFocus
      aria-label="The goal"
      value={text}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => event.key === 'Escape' && onDone()}
      className="max-h-[60vh] min-h-24 w-full resize-none border-0 bg-field px-3.5 py-3 text-[13.5px] leading-[1.55] text-ink outline-none focus-visible:ring-2 focus-visible:ring-route/30 focus-visible:ring-inset"
    />
  )
}

// Words are hidden from screen readers while they grow, and new once they are whole: so the chat's log reads them once. What
// was said before is not drawn anew as more of an answer comes.
const Words = memo(function Words({ text, working, className }: { text: string; working?: boolean; className: string }) {
  return (
    <div key={working ? 'on their way' : 'whole'} data-slot={working ? 'chat-writing' : undefined} aria-hidden={working}>
      <Markdown text={text} className={cn('text-ink', className)} />
    </div>
  )
})

// AtWork is what the model does now, and since when.
function AtWork({ word, started, model, className }: { word: string; started?: number | null; model?: string | null; className?: string }) {
  const now = useNow(1000)
  return (
    <div role="status" aria-live="polite" className={cn('flex min-w-0 items-center gap-2', className)}>
      <Lamp state="amber" decorative />
      <span className="text-[13px] text-ink-2">{word}</span>
      <span aria-live="off" className="mono-meta text-muted-foreground">
        {started ? duration(now / 1000 - started) : ''}
      </span>
      {model && <Spec spec={model} />}
    </div>
  )
}

function Copy({ text, what, className }: { text: string; what: string; className?: string }) {
  const [done, setDone] = useState(false)
  const copy = () => {
    void copyText(text).then(
      () => {
        setDone(true)
        setTimeout(() => setDone(false), 1500)
      },
      () => undefined,
    )
  }
  return (
    <Button size="icon-sm" variant="ghost" onClick={copy} aria-label={done ? 'Copied' : `Copy ${what}`} title={done ? 'Copied' : `Copy ${what}`} className={className}>
      <Icon name={done ? 'check' : 'copy'} size={12} />
    </Button>
  )
}

// Said is what the user said, over what it is about and its pictures.
function Said({ n, text, context = [], pictures = [], reads = [] }: { n?: number; text: string; context?: ChatItem[]; pictures?: string[]; reads?: readonly { name: string; path: string }[] }) {
  return (
    <div data-slot="said" data-n={n} className="flex flex-col items-end gap-1.5">
      {(context.length > 0 || pictures.length > 0) && (
        <div className="flex max-w-[90%] flex-wrap items-end justify-end gap-1">
          {context.map((item, i) => (
            <ContextKey
              key={i}
              icon={iconOf(item.icon) ?? 'target'}
              title={item.title}
              text={item.text}
              className="max-w-[200px] rounded-full border border-rule px-2 py-0.5 text-[12px] text-ink-2"
            />
          ))}
          {pictures.map((address, i) => (
            <Picture key={address} address={address} name={`Picture ${i + 1}`} />
          ))}
        </div>
      )}
      <div className="max-w-[90%] rounded-panel bg-ink/[0.07] px-3.5 py-2 text-[14px] leading-[1.5] as-written text-ink">
        <MentionText text={text} names={reads.map(({ name }) => name)} />
      </div>
    </div>
  )
}

// Picture is a small one, that opens whole.
function Picture({ address, name }: { address: string; name: string }) {
  const [open, setOpen] = useState(false)
  const picture = useAppPicture(address)
  return (
    <>
      <button
        type="button"
        aria-label={`Show ${name.toLowerCase()}`}
        disabled={!picture}
        onClick={() => setOpen(true)}
        className="size-16 flex-none overflow-hidden rounded-small border border-rule bg-field p-0 hover:border-rule-2 focus-visible:ring-2 focus-visible:ring-route"
      >
        {picture && <img src={picture} alt={name} className="size-full object-contain" />}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-auto max-w-full p-2">
          <DialogTitle className="sr-only">{name}</DialogTitle>
          {/* The interface size makes 80vh more of the window than that in one engine and not in another: the lesser fits in both. */}
          <img src={picture} alt={name} className="max-h-[min(80vh,calc(80vh/var(--fd-zoom,0.9)))] max-w-full rounded-small object-contain" />
        </DialogContent>
      </Dialog>
    </>
  )
}

// ---- what the model did

const STEP_ICONS: Record<string, IconName> = {
  tool: 'kit:wand-sparkles',
  read: 'kit:file-text',
  search: 'search',
  command: 'term',
  edit: 'pen',
  web: 'kit:globe',
}

// Did is a step in a line: what the model did, and to what.
function Did({ step }: { step: ChatStep }) {
  return (
    <>
      <Icon name={STEP_ICONS[step.kind] ?? 'gear'} size={13} className={cn('flex-none', step.error ? 'text-alert-ink' : 'text-muted-foreground')} />
      {step.title && <span className={cn('max-w-[60%] flex-none truncate', step.error ? 'text-alert-ink' : 'text-ink-2')}>{step.title}</span>}
      <span className={cn('min-w-0 truncate text-muted-foreground', step.kind !== 'tool' && 'font-mono text-[11.5px]')}>{step.text}</span>
      {step.error && <span className="sr-only">, failed</span>}
    </>
  )
}

// Steps is what the model did until it said something again, in one line from its first step on: how much, whether something
// failed, and the newest of it while the model is at it (now). The last one of an answer says how long all of it took. A
// press lists the steps.
function Steps({ steps, took, now }: { steps: ChatStep[]; took: string | null; now: boolean }) {
  const [open, setOpen] = useState(false)
  const failed = steps.filter((s) => s.error).length
  const words = [counted(steps.length, 'step'), failed ? `${failed} failed` : null, took].filter(Boolean)
  return (
    <div data-slot="steps" className="flex min-w-0 flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-ml-1 flex max-w-full items-center gap-2 self-start rounded-small px-1 py-0.5 text-[12.5px] text-muted-foreground hover:bg-key-hover hover:text-ink-2"
      >
        <span className="flex flex-none items-center gap-1">
          <Icon name="chev-r" size={12} className={cn('transition-transform', open && 'rotate-90')} />
          {words.join(' · ')}
        </span>
        {now && !open && <Did step={steps[steps.length - 1]} />}
      </button>
      {open && (
        <ol aria-label="What it did" className="m-0 flex list-none flex-col gap-0.5 rounded-small bg-ink/[0.04] px-2.5 py-1.5">
          {steps.map((step, i) => (
            <li key={i} title={[step.title, step.text].filter(Boolean).join(' ')} className="flex min-w-0 items-center gap-2 text-[12.5px] leading-5">
              <Did step={step} />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

// ---- the goal

// GoalKeys is what one does with a goal: plan it, or change it first. The run knows the chat that it comes from.
function GoalKeys({ goal, edit, own: { of, repo, also = [], latest } }: { goal: string; edit: GoalEdit; own: OwnGoal }) {
  const [draft] = useDraft()
  const planIt = usePlanIt()
  const readOnly = useAppStatus()?.read_only ?? false
  const planned = plannedFrom(useRuns().value?.runs, of.key, of.goal).length > 0 // it can be planned again: that is not what comes next
  return (
    <>
      <PlanKey
        onPlan={() => planIt({ ...draft, goal, repo, also: [...also], after: null, chat: of })}
        disabled={readOnly || !repo || !goal.trim()}
        also={also}
        look={planned ? 'outline' : 'default'}
        goesOn
      />
      <Button size="sm" variant="outline" aria-pressed={edit.open} onClick={() => edit.setOpen(!edit.open)}>
        {edit.open ? 'Done' : 'Edit the goal'}
      </Button>
      {edit.changed && (
        <Button size="sm" variant="ghost" onClick={edit.undo}>
          As it was drafted
        </Button>
      )}
      <span className="flex-1" />
      {!latest && <span className="mono-meta text-muted-foreground">an earlier draft</span>}
      <Copy text={goal} what="the goal" />
    </>
  )
}
