// Chat: talk a new run over with a model you pick before forge plans it. Each answer is one read-only
// model call in the repository (`forge run chat say`): the model can read the code and run read-only
// commands, and changes nothing. While it works, what it reads and runs shows under the talk. When the
// talk is done, "Draft the goal" has the model write the goal for forge's planner from it; the goal shows
// as a card to plan at once (the confirm dialog shows `forge run plan` first), or to edit in Plan settings.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Markdown } from '@/components/forge/markdown'
import { Spec } from '@/components/forge/spec'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { RequestError } from '@/lib/api'
import { useAsk } from '@/lib/ask'
import { chatApi, chatTitle, lastGoal, specWithEffort, useChat, useChatModels, useChats, type Chat, type ChatMessage } from '@/lib/chats'
import { repoName } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { useAppStatus } from '@/lib/live'
import { planRequest, useDraft } from '@/lib/plans'
import { duration, useNow, ago } from '@/lib/time'
import { eventLines } from '@/lib/transcript'
import { useChatPick, useCommands } from '@/workbench/context'
import { Composer, ModelChip, RepoChip } from './chat-parts'
import { Note } from './controls-parts'
import { copyText } from '@/lib/clipboard'

export default function ChatPanel() {
  const [key] = useChatPick()
  return key ? <ChatView key={key} chatKey={key} /> : <NewChat />
}

function failed(error: unknown): string {
  return error instanceof RequestError || error instanceof Error ? error.message : String(error)
}

// ---- a new chat

// NewChat is the empty chat: a composer in the middle, and the latest chats below it.
function NewChat() {
  const [draft, change] = useDraft()
  const store = useCommands()
  const status = useAppStatus()
  const { models, model, choose } = useChatModels()
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const chats = useChats()
  const now = useNow(60_000)
  const readOnly = status?.read_only ?? false
  const send = async () => {
    if (!draft.repo.trim()) {
      setProblem('Pick the repository to talk about first.')
      return
    }
    setProblem(null)
    setSending(true)
    try {
      const chat = await chatApi.create(draft.repo.trim(), model, draft.goal.trim())
      change({ goal: '' })
      store.openChat(chat.key)
    } catch (error) {
      setProblem(`The chat could not start: ${failed(error)}`)
    } finally {
      setSending(false)
    }
  }
  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col justify-center gap-4 px-5 py-8">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-[22px] leading-tight font-semibold text-ink-strong">What should the next run do?</h2>
          <p className="m-0 text-body text-muted-foreground">Talk it over with a model first: it reads the repository, asks what is unclear, and drafts the goal when you are ready.</p>
        </div>
        <Composer
          label="Your message"
          placeholder={readOnly ? 'The app is read-only: turn it off in Settings to chat.' : 'Describe the change, or ask about the code…'}
          value={draft.goal}
          onChange={(goal) => change({ goal })}
          onSend={() => void send()}
          disabled={readOnly || sending || !model}
          autoFocus
          minRows={3}
          chips={
            <>
              <RepoChip repo={draft.repo} onPick={(repo) => change({ repo })} />
              <ModelChip model={model} models={models} onPick={choose} />
            </>
          }
        />
        <Problem text={problem} />
        <p className="m-0 -mt-2 px-1 text-[12px] text-muted-foreground">
          Read-only: the model may read the repository and changes nothing. Enter sends, Shift+Enter starts a new line.
        </p>
        {(chats.value?.length ?? 0) > 0 && (
          <div className="flex flex-col gap-1">
            <span className="label-small px-1 text-muted-foreground">Recent chats</span>
            {chats.value!.slice(0, 5).map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => store.openChat(c.key)}
                className="flex items-center gap-2 rounded-small px-2 py-1.5 text-left hover:bg-key-hover"
              >
                <Icon name="chat" size={13} className="text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{chatTitle(c)}</span>
                <span className="mono-meta text-muted-foreground">{c.repo ? repoName(c.repo) : ''}</span>
                <span className="mono-meta w-20 text-right text-muted-foreground">{c.updated ? ago(now - c.updated * 1000) : ''}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ---- a chat

function ChatView({ chatKey }: { chatKey: string }) {
  const live = useChat(chatKey)
  const chat = live.value
  if (live.error === 'not found') return <Gone />
  if (!chat) return <Note busy={live.loading}>{live.error ? `forge could not read the chat: ${live.error}.` : 'Reading the chat.'}</Note>
  return <Talk chat={chat} />
}

function Gone() {
  const store = useCommands()
  return (
    <div className="flex flex-col items-start gap-2 px-3 py-3">
      <Note>This chat is gone: it was removed, or forge&apos;s data folder moved.</Note>
      <Button variant="outline" size="sm" className="ml-3" onClick={() => store.openChat(null)}>
        New chat
      </Button>
    </div>
  )
}

function Talk({ chat }: { chat: Chat }) {
  const store = useCommands()
  const status = useAppStatus()
  const { models, choose } = useChatModels()
  const [text, setText] = useKept(`chat:${chat.key}`, '')
  const [model, setModel] = useKept<string | null>(`chat:${chat.key}:model`, null) // picked here for the next message
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const busy = chat.state !== 'idle'
  const readOnly = status?.read_only ?? false
  const shown = model ?? chat.model ?? ''
  const spoke = chat.messages.some((m) => m.role === 'user')
  const changedModel = model && model !== chat.model ? model : undefined

  const act = async (what: () => Promise<unknown>, word: string) => {
    setSending(true)
    setProblem(null)
    try {
      await what()
      setModel(null)
      return true
    } catch (error) {
      setProblem(`${word}: ${failed(error)}`)
      return false
    } finally {
      setSending(false)
    }
  }
  const send = async () => {
    const message = text
    setText('')
    if (!(await act(() => chatApi.say(chat.key, message, changedModel), 'The message was not sent'))) setText(message)
  }
  const draftGoal = () => void act(() => chatApi.goal(chat.key, changedModel), 'No goal was drafted')
  const stop = () => void act(() => chatApi.stop(chat.key), 'It could not be stopped')

  return (
    <div data-slot="chat" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 items-center gap-2 border-b border-rule px-3 py-1.5">
        <span className="min-w-0 truncate text-[13px] font-medium text-ink-strong">{chatTitle(chat)}</span>
        {chat.repo && <span className="mono-meta shrink-0 text-muted-foreground" title={chat.repo}>{repoName(chat.repo)}</span>}
        <span className="flex-1" />
        <Button
          size="sm"
          variant="outline"
          disabled={!spoke || busy || sending || readOnly}
          onClick={draftGoal}
          title="The model writes the goal for forge's planner from this talk"
        >
          <Icon name="sparkle" size={12} />
          Draft the goal
        </Button>
        <Button size="sm" variant="ghost" onClick={() => store.openChat(null)}>
          <Icon name="plus" size={12} />
          New chat
        </Button>
      </div>
      <Messages chat={chat} />
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-1.5 px-4 pt-1 pb-3">
        <Problem text={problem} />
        <Composer
          label="Your message"
          placeholder={readOnly ? 'The app is read-only: turn it off in Settings to chat.' : busy ? 'The model is answering…' : 'Reply…'}
          value={text}
          onChange={setText}
          onSend={() => void send()}
          onStop={stop}
          busy={busy}
          disabled={readOnly || sending}
          chips={
            <>
              <RepoChip repo={chat.repo ?? ''} fixed />
              <ModelChip
                model={shown}
                models={models.map(specWithEffort).includes(shown) || !shown ? models : [shown, ...models]}
                disabled={busy}
                onPick={(spec) => {
                  setModel(specWithEffort(spec))
                  choose(spec)
                }}
              />
            </>
          }
        />
      </div>
    </div>
  )
}

function Problem({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <p role="alert" className="m-0 px-1 text-[12px] text-alert-ink">
      {text}
    </p>
  )
}

// ---- the messages

function Messages({ chat }: { chat: Chat }) {
  const box = useRef<HTMLDivElement>(null)
  const [follow, setFollow] = useState(true)
  const events = chat.turn?.events.length ?? 0
  const writing = chat.turn?.text?.length ?? 0
  useLayoutEffect(() => {
    const element = box.current
    if (follow && element) element.scrollTop = element.scrollHeight
  }, [chat.messages.length, events, writing, chat.state, follow])
  const scrolled = () => {
    const element = box.current
    if (element) setFollow(element.scrollHeight - element.scrollTop - element.clientHeight < 32)
  }
  const goal = lastGoal(chat)
  return (
    <div ref={box} role="log" aria-label="The chat" tabIndex={0} onScroll={scrolled} className="min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-5 py-5">
        {chat.messages.length === 0 && !chat.turn && <p className="m-0 text-body text-muted-foreground">Nothing said yet: write below.</p>}
        {chat.messages.map((message, i) => (
          <Message key={message.n} message={message} chat={chat} latestGoal={goal?.n === message.n} newModel={message.model !== modelBefore(chat.messages, i)} />
        ))}
        {chat.turn && <Working chat={chat} />}
      </div>
    </div>
  )
}

// modelBefore is the model of the answer before message i: an answer names its model only when it changed.
function modelBefore(messages: ChatMessage[], i: number): string | undefined {
  for (let j = i - 1; j >= 0; j--) if (messages[j].role === 'assistant' && messages[j].model) return messages[j].model
  return undefined
}

function Message({ message, chat, latestGoal, newModel }: { message: ChatMessage; chat: Chat; latestGoal: boolean; newModel: boolean }) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-panel bg-ink/[0.07] px-3.5 py-2 text-[14px] leading-[1.5] whitespace-pre-wrap text-ink">{message.text}</div>
      </div>
    )
  }
  switch (message.kind) {
    case 'goal':
      return <GoalCard message={message} chat={chat} latest={latestGoal} />
    case 'error':
      return (
        <div className="flex gap-2.5 rounded-panel border border-lamp-red/50 px-3 py-2.5 text-[13px]">
          <Lamp state="red" decorative className="mt-1.5" />
          <Markdown text={message.text} className="text-ink-2" />
        </div>
      )
    case 'stopped':
      return <p className="m-0 text-[13px] text-muted-foreground italic">{message.text}</p>
    default:
      return (
        <div className="flex flex-col gap-1.5">
          <Markdown text={message.text} className="text-[14px] leading-[1.6] text-ink" />
          {message.model && newModel && (
            <span className="flex items-center gap-1.5 opacity-70">
              <Spec spec={message.model} />
            </span>
          )}
        </div>
      )
  }
}

// GoalCard is the goal the model drafted for forge's planner: plan it, or edit it first in Plan settings.
function GoalCard({ message, chat, latest }: { message: ChatMessage; chat: Chat; latest: boolean }) {
  const ask = useAsk()
  const store = useCommands()
  const [draft, change] = useDraft()
  const status = useAppStatus()
  const repo = chat.repo ?? ''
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
        <Button size="sm" variant="ghost" onClick={() => void copyText(message.text).catch(() => undefined)} aria-label="Copy the goal">
          <Icon name="copy" size={12} />
        </Button>
      </div>
    </div>
  )
}

// Working is the answer on its way: the text the model is writing now (claude and openclaude stream it,
// other harnesses show each message once it is whole), how long it has taken, and the last things it read
// and ran. The text is hidden from screen readers while it grows: the chat's log reads the answer once,
// whole, when it lands.
function Working({ chat }: { chat: Chat }) {
  const now = useNow(1000)
  const turn = chat.turn!
  const text = turn.text?.trim() ?? ''
  const lines = useMemo(
    () =>
      turn.events
        // What the model says is the text above, not a line here.
        .filter((event) => !text || event.kind !== 'message')
        .flatMap((event, i) => eventLines(event, i, 'model'))
        .filter((line) => line.label && line.label !== 'prompt' && line.text.trim())
        .slice(-4),
    [turn.events, text],
  )
  const word = turn.kind === 'goal' ? 'Drafting the goal' : text ? 'Writing' : 'Thinking'
  return (
    <div className="flex flex-col gap-2">
      {text && (
        <div data-slot="chat-writing" aria-hidden="true">
          <Markdown text={text} className="text-[14px] leading-[1.6] text-ink" />
        </div>
      )}
      <div role="status" aria-live="polite" className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <Lamp state="amber" decorative />
          <span className="text-[13px] text-ink-2">{word}</span>
          <span className="mono-meta text-muted-foreground">{turn.started ? duration(now / 1000 - turn.started) : ''}</span>
          {turn.model && <Spec spec={turn.model} />}
        </div>
        {lines.length > 0 && (
          <div className="flex flex-col gap-0.5 border-l border-rule pl-3">
            {lines.map((line) => (
              <span key={line.key} className="truncate font-mono text-[12px] text-muted-foreground">
                <span className="mr-2 text-ink-2">{line.label}</span>
                {line.text.split('\n')[0]}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
