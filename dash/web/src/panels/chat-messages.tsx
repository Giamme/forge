// The talk of a chat, for Start a run's Chat panel and an extension's: what each side said, what a message
// is about and its pictures, what the model did on the way to each answer (folded to a line once it is
// there), the answer on its way, and a drafted goal as a card to plan at once or to edit in Plan settings.
import { useLayoutEffect, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { Spec } from '@/components/forge/spec'
import { Icon, type IconName } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useAsk } from '@/lib/ask'
import { lastGoal, pictureUrl, type Chat, type ChatItem, type ChatMessage, type ChatStep, type Sending } from '@/lib/chats'
import { copyText } from '@/lib/clipboard'
import { iconOf } from '@/lib/extension-icons'
import { useAppStatus } from '@/lib/live'
import { planRequest, useDraft } from '@/lib/plans'
import { duration, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'

export function Problem({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <p role="alert" className="m-0 px-1 text-[12px] text-alert-ink">
      {text}
    </p>
  )
}

// Messages is the talk, scrolled along with the answer while the reader is at its end. In a narrow pane
// (an extension's chat beside its page) it is set closer.
export function Messages({ chat, sending = null }: { chat: Pick<Chat, 'key' | 'repo' | 'messages' | 'turn'>; sending?: Sending | null }) {
  const box = useRef<HTMLDivElement>(null)
  const [follow, setFollow] = useState(true)
  const steps = chat.turn?.steps?.length ?? 0
  const writing = chat.turn?.text?.length ?? 0
  const working = !!chat.turn
  useLayoutEffect(() => {
    const element = box.current
    if (follow && element) element.scrollTop = element.scrollHeight
  }, [chat.messages.length, steps, writing, working, sending, follow])
  const scrolled = () => {
    const element = box.current
    if (element) setFollow(element.scrollHeight - element.scrollTop - element.clientHeight < 32)
  }
  const goal = lastGoal(chat)
  return (
    <div
      ref={box}
      role="log"
      aria-label="The chat"
      tabIndex={0}
      onScroll={scrolled}
      className="@container min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset"
    >
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-3.5 py-4 @lg:gap-5 @lg:px-5 @lg:py-5">
        {chat.messages.length === 0 && !chat.turn && !sending && <p className="m-0 text-body text-muted-foreground">Nothing said yet: write below.</p>}
        {chat.messages.map((message, i) => (
          <Message key={message.n} message={message} chat={chat} latestGoal={goal?.n === message.n} newModel={message.model !== modelBefore(chat.messages, i)} />
        ))}
        {sending && <Said text={sending.text} context={sending.context} pictures={sending.pictures} />}
        {(working || sending) && <Working turn={chat.turn} />}
      </div>
    </div>
  )
}

// modelBefore is the model of the answer before message i: an answer names its model only when it changed.
function modelBefore(messages: ChatMessage[], i: number): string | undefined {
  for (let j = i - 1; j >= 0; j--) if (messages[j].role === 'assistant' && messages[j].model) return messages[j].model
  return undefined
}

function Message({ message, chat, latestGoal, newModel }: { message: ChatMessage; chat: Pick<Chat, 'key' | 'repo'>; latestGoal: boolean; newModel: boolean }) {
  if (message.role === 'user') {
    return <Said text={message.text} context={message.context} pictures={message.images?.map((name) => pictureUrl(chat.key, name))} />
  }
  switch (message.kind) {
    case 'goal':
      return <GoalCard message={message} repo={chat.repo ?? ''} latest={latestGoal} />
    case 'error':
      return (
        <div className="flex flex-col gap-2">
          <Steps steps={message.steps} seconds={message.seconds} />
          <div className="flex gap-2.5 rounded-panel border border-lamp-red/50 px-3 py-2.5 text-[13px]">
            <Lamp state="red" decorative className="mt-1.5" />
            <Markdown text={message.text} className="text-ink-2" />
          </div>
        </div>
      )
    case 'stopped':
      return (
        <div className="flex flex-col gap-2">
          <Steps steps={message.steps} seconds={message.seconds} />
          <p className="m-0 text-[13px] text-muted-foreground italic">{message.text}</p>
        </div>
      )
    default:
      return (
        <div data-slot="answer" className="group flex flex-col gap-2">
          <Steps steps={message.steps} seconds={message.seconds} />
          <Markdown text={message.text} className="text-[14px] leading-[1.6] text-ink" />
          <div className="-mt-1 flex h-5 items-center gap-1.5">
            {message.model && newModel && (
              <span className="flex items-center opacity-70">
                <Spec spec={message.model} />
              </span>
            )}
            <Copy text={message.text} what="the answer" className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100" />
          </div>
        </div>
      )
  }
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
function Said({ text, context = [], pictures = [] }: { text: string; context?: ChatItem[]; pictures?: string[] }) {
  return (
    <div data-slot="said" className="flex flex-col items-end gap-1.5">
      {(context.length > 0 || pictures.length > 0) && (
        <div className="flex max-w-[90%] flex-wrap justify-end gap-1">
          {context.map((item, i) => (
            <span key={i} title={item.text} className="inline-flex max-w-[200px] items-center gap-1 rounded-full border border-rule px-2 py-0.5 text-[12px] text-ink-2">
              <Icon name={iconOf(item.icon) ?? 'target'} size={12} className="flex-none text-muted-foreground" />
              <span className="truncate">{item.title}</span>
            </span>
          ))}
          {pictures.map((address, i) => (
            <Picture key={address} address={address} name={`Picture ${i + 1}`} />
          ))}
        </div>
      )}
      <div className="max-w-[90%] rounded-panel bg-ink/[0.07] px-3.5 py-2 text-[14px] leading-[1.5] break-words whitespace-pre-wrap text-ink">{text}</div>
    </div>
  )
}

// Picture is a small one, that opens whole.
function Picture({ address, name }: { address: string; name: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-label={`Show ${name.toLowerCase()}`}
        onClick={() => setOpen(true)}
        className="size-16 flex-none overflow-hidden rounded-small border border-rule bg-field p-0 hover:border-rule-2 focus-visible:ring-2 focus-visible:ring-route"
      >
        <img src={address} alt={name} className="size-full object-cover" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-auto max-w-full p-2">
          <DialogTitle className="sr-only">{name}</DialogTitle>
          <img src={address} alt={name} className="max-h-[80vh] max-w-full rounded-small object-contain" />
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
  say: 'chat',
}

function Step({ step }: { step: ChatStep }) {
  return (
    <li className="flex min-w-0 items-center gap-2 text-[12.5px] leading-5" title={[step.title, step.text].filter(Boolean).join(' ')}>
      {step.running ? (
        <Lamp state="amber" decorative className="mx-[2.5px] size-[8px] flex-none" />
      ) : (
        <Icon name={STEP_ICONS[step.kind] ?? 'gear'} size={13} className={cn('flex-none', step.error ? 'text-alert-ink' : 'text-muted-foreground')} />
      )}
      {step.title && <span className={cn('max-w-[60%] flex-none truncate', step.error ? 'text-alert-ink' : 'text-ink-2')}>{step.title}</span>}
      <span className={cn('min-w-0 truncate text-muted-foreground', step.kind !== 'say' && step.kind !== 'tool' && 'font-mono text-[11.5px]')}>{step.text}</span>
      {step.error && <span className="sr-only">, failed</span>}
    </li>
  )
}

// Steps folds what the model did to one line: how much, how long, and whether something failed.
function Steps({ steps, seconds }: { steps?: ChatStep[]; seconds?: number }) {
  const [open, setOpen] = useState(false)
  if (!steps?.length) return null
  const failed = steps.filter((s) => s.error).length
  const words = [
    `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`,
    failed ? `${failed} failed` : null,
    seconds ? duration(seconds) : null,
  ].filter(Boolean)
  return (
    <div data-slot="steps" className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-ml-1 flex items-center gap-1 self-start rounded-small px-1 py-0.5 text-[12.5px] text-muted-foreground hover:bg-key-hover hover:text-ink-2"
      >
        <Icon name="chev-r" size={12} className={cn('transition-transform', open && 'rotate-90')} />
        {words.join(' · ')}
      </button>
      {open && (
        <ol aria-label="What it did" className="m-0 flex list-none flex-col gap-0.5 rounded-small bg-ink/[0.04] px-2.5 py-1.5">
          {steps.map((step, i) => (
            <Step key={i} step={step} />
          ))}
        </ol>
      )}
    </div>
  )
}

const LATEST = 5

// Working is the answer on its way: the text the model is writing now (claude and openclaude stream it,
// other harnesses show each message once it is whole), how long it has taken, and the last things it did.
// The text is hidden from screen readers while it grows: the chat's log reads the answer once, whole, when
// it lands.
function Working({ turn }: { turn: Chat['turn'] }) {
  const now = useNow(1000)
  const text = turn?.text?.trim() ?? ''
  // What the model writes now is the text above, not a line here.
  const steps = (turn?.steps ?? []).filter((s, i, all) => !(text && s.kind === 'say' && i === all.length - 1))
  const word = turn?.kind === 'goal' ? 'Drafting the goal' : text ? 'Writing' : 'Thinking'
  return (
    <div className="flex flex-col gap-2">
      {steps.length > 0 && (
        <ol aria-label="What it does" className="m-0 flex list-none flex-col gap-0.5 p-0">
          {steps.slice(-LATEST).map((step, i) => (
            <Step key={Math.max(0, steps.length - LATEST) + i} step={step} />
          ))}
        </ol>
      )}
      {text && (
        <div data-slot="chat-writing" aria-hidden="true">
          <Markdown text={text} className="text-[14px] leading-[1.6] text-ink" />
        </div>
      )}
      <div role="status" aria-live="polite" className="flex items-center gap-2">
        <Lamp state="amber" decorative />
        <span className="text-[13px] text-ink-2">{word}</span>
        <span className="mono-meta text-muted-foreground">{turn?.started ? duration(now / 1000 - turn.started) : ''}</span>
        {turn?.model && <Spec spec={turn.model} />}
      </div>
    </div>
  )
}

// ---- the goal

// GoalCard is the goal the model drafted for forge's planner: plan it, or edit it first in Plan settings.
function GoalCard({ message, repo, latest }: { message: ChatMessage; repo: string; latest: boolean }) {
  const ask = useAsk()
  const store = useCommands()
  const [draft, change] = useDraft()
  const status = useAppStatus()
  const plan = () => {
    const next = { ...draft, goal: message.text, repo }
    change({ goal: message.text, repo })
    ask({
      title: 'Plan this run?',
      text: 'forge calls the planner alone, in the background, and stops at the plan for you to approve: nothing else runs before you do.',
      action: 'Plan it',
      closeOnDone: true,
      request: planRequest(next),
      onDone: (state) => {
        if (state.plan) store.openPlan(state.plan)
      },
    })
  }
  const edit = () => {
    change({ goal: message.text, repo })
    store.openPlan(null)
  }
  return (
    <div data-slot="goal" className="flex flex-col overflow-hidden rounded-panel border border-rule-2 bg-module">
      <div className="flex items-center gap-2 border-b border-rule px-3 py-1.5">
        <Icon name="target" size={13} className="text-route" />
        <span className="label-small text-ink-2">The goal for the planner</span>
        <span className="flex-1" />
        {message.model && <Spec spec={message.model} />}
      </div>
      <Markdown text={message.text} className="px-3.5 py-3 text-[13.5px] leading-[1.55] text-ink" />
      <div className="flex flex-wrap items-center gap-2 border-t border-rule px-3 py-2">
        <Button size="sm" onClick={plan} disabled={status?.read_only || !repo}>
          Plan it
          <Icon name="arrow" size={12} />
        </Button>
        <Button size="sm" variant="outline" onClick={edit}>
          Edit in Plan settings
        </Button>
        <span className="flex-1" />
        {!latest && <span className="mono-meta text-muted-foreground">an earlier draft</span>}
        <Copy text={message.text} what="the goal" />
      </div>
    </div>
  )
}
