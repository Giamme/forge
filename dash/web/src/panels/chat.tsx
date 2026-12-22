// Chat: talk a new run over with a model you pick before forge plans it. Each answer is one read-only
// model call in the repository (`forge run chat say`): the model can read the code and run read-only
// commands, and changes nothing. While it works, what it reads and runs shows under the talk. When the
// talk is done, "Draft the goal" has the model write the goal for forge's planner from it; the goal shows
// as a card to plan at once (the confirm dialog shows `forge run plan` first), or to edit in Plan settings.
import { useState } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { RequestError } from '@/lib/api'
import { chatApi, chatTitle, specWithEffort, useChat, useChatModels, useChats, type Chat } from '@/lib/chats'
import { repoName } from '@/lib/forge'
import { useAppStatus } from '@/lib/live'
import { useDraft } from '@/lib/plans'
import { ago, useNow } from '@/lib/time'
import { useChatPick, useCommands } from '@/workbench/context'
import { Messages, Problem } from './chat-messages'
import { Composer, ModelChip, RepoChip } from './chat-parts'
import { Note } from './controls-parts'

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
  const [text, setText] = useState('')
  const [model, setModel] = useState<string | null>(null) // picked here for the next message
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
