// Chat: talk a new run over with a model you pick before forge plans it. Each answer is one read-only
// model call in the repository (`forge run chat say`): the model can read the code and run read-only
// commands, and changes nothing. While it works, what it reads and runs shows under the talk. When the
// talk is done, "Draft the goal" has the model write the goal for forge's planner from it; the goal shows
// as a card to plan at once (the confirm dialog shows `forge run plan` first), or to edit on Describe.
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { actIn, changeDesk, NEW_RUN, sendFrom, useDesk, useDeskChat } from '@/lib/chat-desk'
import { alsoIn, chatApi, chatRepos, chatTitle, others, specWithEffort, useChatModels, useChats, type Chat } from '@/lib/chats'
import { useAppStatus } from '@/lib/live'
import { useLookedAt } from '@/lib/looked-at'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useChatPick, useCommands } from '@/workbench/context'
import { ChatComposer } from './chat-composer'
import { Messages } from './chat-messages'
import { ModelChip } from './chat-parts'
import { useGoesOn, useKeysInField, useKeysInNext } from './keys-in-field'
import { RepoChips } from './repo-chips'
import { useNextRun } from './use-next-run'

export default function ChatPanel() {
  const [key] = useChatPick()
  useKeysInNext(key)
  return key ? <ChatView key={key} chatKey={key} /> : <NewChat />
}

// ---- a new chat

// NewChat is the empty chat: a composer in the middle, and the latest chats below it.
function NewChat() {
  const { draft, change, desk, talk } = useNextRun()
  const store = useCommands()
  const status = useAppStatus()
  const { models, model, choose } = useChatModels()
  const chats = useChats()
  const now = useNow(60_000)
  const readOnly = status?.read_only ?? false
  const off = readOnly || !!desk.sending || !model
  const field = useKeysInField('chat', !off)
  return (
    <div ref={field} className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col justify-center gap-4 px-5 py-8">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-[22px] leading-tight font-semibold text-ink-strong">What should the next run do?</h2>
          <p className="m-0 text-body text-muted-foreground">Talk it over with a model first: it reads the repository, asks what is unclear, and drafts the goal when you are ready.</p>
        </div>
        <ChatComposer
          place={NEW_RUN}
          project={draft.repo.trim()}
          label="Your message"
          placeholder={readOnly ? 'The app is read-only: turn it off in Settings to chat.' : 'Describe the change, or ask about the code…'}
          value={draft.goal}
          onChange={(goal) => change({ goal })}
          onSend={() => void talk()}
          disabled={off}
          autoFocus
          minRows={3}
          chips={
            <>
              <RepoChips repo={draft.repo} also={draft.also} onPick={(repo) => change({ repo })} onAlso={(also) => change({ also })} disabled={readOnly || !!desk.sending} />
              <ModelChip model={model} models={models} onPick={choose} />
            </>
          }
        />
        <Problem small text={desk.problem} className="px-1" />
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
                <span className="max-w-[40%] truncate mono-meta text-muted-foreground">{chatRepos(c)}</span>
                <span className="mono-meta w-20 text-right text-muted-foreground">{(c.updated ?? c.made) ? ago(now - (c.updated ?? c.made)! * 1000) : ''}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ---- a chat

// ChatView is a chat with its composer: on its own page, or on that of a run which was planned from the goal in it with that
// number (panels/run-chat.tsx). seen: it is on screen, not behind another tab.
export function ChatView({ chatKey, run, seen = true }: { chatKey: string; run?: { key: string; goal?: number }; seen?: boolean }) {
  const { live, chat } = useDeskChat(useDesk(placeOf(chatKey)), chatKey)
  useLookedAt(seen ? `chat:${chatKey}` : null) // internal/chats Looked
  if (live.error === 'not found') return <Gone run={!!run} />
  if (!chat) return <Reading what="the chat" error={live.error} />
  return <Talk chat={chat} run={run} />
}

const placeOf = (chat: string) => `talk\n${chat}`

export function Gone({ run = false }: { run?: boolean }) {
  const store = useCommands()
  return (
    <Empty className="h-full">
      <EmptyIcon name="chat" />
      <EmptyTitle>{run ? 'The chat that this run comes from is gone' : 'This chat is gone'}</EmptyTitle>
      <EmptyDescription>It was removed, or forge&apos;s data folder moved.</EmptyDescription>
      {!run && (
        <EmptyContent>
          <Button variant="outline" onClick={() => store.openChat(null)}>
            New chat
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

function Talk({ chat, run }: { chat: Chat; run?: { key: string; goal?: number } }) {
  const store = useCommands()
  const status = useAppStatus()
  const { models, choose } = useChatModels()
  const place = placeOf(chat.key)
  const desk = useDesk(place)
  const busy = chat.state !== 'idle' || !!desk.sending || !!desk.doing
  const readOnly = status?.read_only ?? false
  const shown = desk.model ?? chat.model ?? ''
  const spoke = chat.messages.some((m) => m.role === 'user')
  const field = useKeysInField(run ? 'run-chat' : 'chat', !readOnly)
  const { asks } = useGoesOn(field, busy, chat.messages.at(-1)?.n ?? 0)
  const changedModel = shown === chat.model ? undefined : shown
  // What the user picks here counts from the next message on, as the model does. The talk stays in the repository that it began in.
  const also = others(chat, desk.also)
  const places = also && { repo: chat.repo ?? '', also }

  const send = () => void sendFrom(place, { text: desk.text, to: chat, model: shown, project: chat.repo ?? '', also })
  const draftGoal = () => void actIn(place, () => chatApi.goal(chat.key, changedModel, places), 'No goal was drafted', 'goal')
  const retry = () => void actIn(place, () => chatApi.retry(chat.key, changedModel, places), 'It could not be tried again', 'again')
  const stop = () => void actIn(place, () => chatApi.stop(chat.key), 'It could not be stopped', 'stop')

  return (
    <div ref={field} data-slot="chat" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 items-center gap-2 border-b border-rule px-3 py-1.5">
        <span className="min-w-0 truncate text-[13px] font-medium text-ink-strong">{chatTitle(chat)}</span>
        {chat.repo && (
          <span className={cn('mono-meta text-muted-foreground', chat.repos?.length ? 'min-w-0 truncate' : 'shrink-0')} title={[chat.repo, ...alsoIn(chat)].join('\n')}>
            {chatRepos(chat)}
          </span>
        )}
        <span className="flex-1" />
        <Button
          size="sm"
          variant="outline"
          disabled={!spoke || busy || readOnly}
          onClick={(event) => {
            asks(event.currentTarget)
            draftGoal()
          }}
          title="The model writes the goal for forge's planner from this talk"
        >
          <Icon name="sparkle" size={12} />
          Draft the goal
        </Button>
        {run ? (
          <Button size="sm" variant="ghost" onClick={() => store.openChat(chat.key)} title="The chat on its own page">
            <Icon name="arrow" size={12} />
            Open the chat
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => store.openChat(null)}>
            <Icon name="plus" size={12} />
            New chat
          </Button>
        )}
      </div>
      <Messages chat={chat} sending={desk.sending} doing={desk.doing} onRetry={readOnly ? undefined : retry} run={run} />
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-1.5 px-4 pt-1 pb-3">
        <Problem small text={desk.problem} className="px-1" />
        <ChatComposer
          place={place}
          project={chat.repo ?? ''}
          label="Your message"
          placeholder={readOnly ? 'The app is read-only: turn it off in Settings to chat.' : busy ? 'The model is answering…' : 'Reply…'}
          value={desk.text}
          onChange={(text) => changeDesk(place, { text })}
          onSend={send}
          onStop={stop}
          stops={!!chat.turn && !desk.doing}
          busy={busy}
          disabled={readOnly}
          chips={
            <>
              <RepoChips repo={chat.repo ?? ''} also={desk.also ?? alsoIn(chat)} onAlso={(picked) => changeDesk(place, { also: picked })} disabled={busy || readOnly} />
              <ModelChip
                model={shown}
                models={models}
                disabled={busy}
                onPick={(spec) => {
                  changeDesk(place, { model: specWithEffort(spec) })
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
