// A chat: a talk with a model that you pick, about what to make or about the code. Each answer is one read-only model call in
// the project (`forge run chat say`): the model can read the code and run read-only commands, and changes nothing. While it
// works, what it reads and runs shows under the talk. "Draft the goal" has it write the goal for forge's planner from what
// was said; the goal shows as a card, to change there and to plan (the confirm dialog shows `forge run plan` first). On its
// own page the chat has the whole room; beside something else it has its name over it. A key in the composer names who
// answers, and gives the chat to another: an extension takes it beside its own page (workbench/chat-ways.ts).
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Reading } from '@/components/say'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { actIn, changeDesk, goalWith, sendFrom, talkPlace, useDesk, useDeskChat } from '@/lib/chat-desk'
import { agentOf, answererOf, answerers, whoIn, type Answerer } from '@/lib/chat-who'
import { alsoIn, chatApi, chatRepos, chatTitle, others, specWithEffort, useChatModels, useChats, type Chat } from '@/lib/chats'
import { useInstalledExtensions } from '@/lib/extensions'
import { useAppStatus } from '@/lib/live'
import { useLookedAt } from '@/lib/looked-at'
import { useDraft } from '@/lib/plans'
import { usePointing } from '@/lib/pointing'
import { useDeclined } from '@/lib/suggested'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useChatWays } from '@/workbench/chat-ways'
import { useChatPick, useCommands } from '@/workbench/context'
import { ChatComposer } from './chat-composer'
import { Messages } from './chat-messages'
import { ModelChip } from './chat-parts'
import { useGoesOn, useKeysInField, useKeysInNext } from './keys-in-field'
import { NextRunComposer } from './next-run'
import { PlanKey } from './plan-key'
import { RepoChips } from './repo-chips'
import { useNextRun, usePlanIt } from './use-next-run'
import { WhoChip } from './who-chip'

export default function ChatPanel() {
  const [key] = useChatPick()
  useKeysInNext(key)
  return key ? <ChatView key={key} chatKey={key} /> : <NewChat />
}

// ---- a new chat

// NewChat is the empty chat in a workspace: a composer in the middle, and the latest chats below it. By itself a new chat
// begins on Home.
function NewChat() {
  const next = useNextRun()
  const ways = useChatWays()
  const chats = useChats()
  const now = useNow(60_000)
  const field = useKeysInField('chat', !useAppStatus()?.read_only)
  return (
    <div ref={field} className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-center gap-4 px-4 py-8">
        <h2 className="m-0 text-center text-[22px] leading-tight font-semibold text-ink-strong">What should we make?</h2>
        <NextRunComposer next={next} onTalk={() => void next.talk()} label="Your message" placeholder="Describe a change, or ask about the code" autoFocus />
        {(chats.value?.length ?? 0) > 0 && (
          <div className="flex flex-col gap-1">
            <span className="label-small px-1 text-muted-foreground">Recent chats</span>
            {chats.value!.slice(0, 5).map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => ways.open(c)}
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
  const { live, chat } = useDeskChat(useDesk(talkPlace(chatKey)), chatKey)
  useLookedAt(seen ? `chat:${chatKey}` : null) // internal/chats Looked
  if (live.error === 'not found') return <Gone run={!!run} />
  if (!chat) return <Reading what="the chat" error={live.error} />
  return <Talk chat={chat} run={run} />
}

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
  const ways = useChatWays()
  const status = useAppStatus()
  const extensions = useInstalledExtensions()?.extensions
  const at = agentOf(chat.about)
  const who = answererOf(at, answerers(extensions))
  const gone = chat.about && !who.at ? whoIn(chat, extensions) : undefined // it has the chat, and is not on
  const { models, choose } = useChatModels(who.extension)
  const place = talkPlace(chat.key)
  const desk = useDesk(place)
  const [draft] = useDraft()
  const planIt = usePlanIt()
  const busy = chat.state !== 'idle' || !!desk.sending || !!desk.doing
  const readOnly = status?.read_only ?? false
  const shown = desk.model ?? chat.model ?? ''
  const spoke = chat.messages.some((m) => m.role === 'user')
  const field = useKeysInField(run ? 'run-chat' : 'chat', !readOnly)
  const { asks } = useGoesOn(field, busy, chat.messages.at(-1)?.n ?? 0)
  const alone = !run && store.resolved?.page.id === 'chats/chat' // the page's head says its name
  const changedModel = shown === chat.model ? undefined : shown
  // What the user picks here counts from the next message on, as the model does. The talk stays in the repository that it began in.
  const also = others(chat, desk.also)
  const places = also && { repo: chat.repo ?? '', also }

  const further = desk.also ?? alsoIn(chat)
  const { readsOf } = usePointing([chat.repo ?? '', ...further])
  // Each message says anew who answers it, so that an extension's agent has the tools that are there now.
  const extension = who.at ?? undefined
  const { declined, decline, allow } = useDeclined(chat.key)
  const send = () => void sendFrom(place, { text: desk.text, to: chat, model: shown, project: chat.repo ?? '', also, reads: readsOf(desk.text), extension, declined })
  const draftGoal = () => void actIn(place, () => chatApi.goal(chat.key, changedModel, places), 'No goal was drafted', 'goal')
  const retry = () => void actIn(place, () => chatApi.retry(chat.key, changedModel, { ...places, repo: chat.repo ?? '', ...(extension ? { extension } : declined.length ? { declined } : {}) }), 'It could not be tried again', 'again')
  // A goal that an extension's page wrote is planned as it stands, with what is attached written below it.
  const plan = () =>
    planIt(
      { ...draft, goal: goalWith(desk.text, desk.attached), repo: chat.repo ?? '', also: [...further], after: null, chat: { key: chat.key } },
      { onPlanned: () => changeDesk(place, { text: '', goal: false, attached: [], pictures: [] }) },
    )
  // What Forge suggested is done by whom it suggested, once that one has the chat.
  const take = async (to: Answerer, ask: string) => {
    allow(to.extension!)
    await ways.hand(chat, to, place, ask)
  }
  const stop = () => void actIn(place, () => chatApi.stop(chat.key), 'It could not be stopped', 'stop')

  return (
    <div ref={field} data-slot="chat" data-alone={alone || undefined} className="flex h-full min-h-0 flex-col">
      {!alone && (
        <div className="flex min-h-9 items-center gap-2 border-b border-rule px-3 py-1.5">
          <span className="min-w-0 truncate text-[13px] font-medium text-ink-strong">{chatTitle(chat)}</span>
          {chat.repo && (
            <span className={cn('mono-meta text-muted-foreground', chat.repos?.length ? 'min-w-0 truncate' : 'shrink-0')} title={[chat.repo, ...alsoIn(chat)].join('\n')}>
              {chatRepos(chat)}
            </span>
          )}
          <span className="flex-1" />
          <Button size="sm" variant="ghost" onClick={() => store.openChat(chat.key)} title="The chat on its own page">
            <Icon name="arrow" size={12} />
            Open the chat
          </Button>
        </div>
      )}
      <Messages chat={chat} sending={desk.sending} doing={desk.doing} onRetry={readOnly ? undefined : retry} run={run} suggests={{ declined, disabled: busy || readOnly, onTake: (to, ask) => void take(to, ask), onLeave: decline }} />
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-1.5 px-4 pt-1 pb-3">
        <Problem small text={desk.problem} className="px-1" />
        {/* Home's composer comes to rest here (lib/move.ts). */}
        <div data-moves={alone ? '' : undefined} style={{ '--moves-as': 'composer' } as React.CSSProperties}>
          <ChatComposer
            place={place}
            project={chat.repo ?? ''}
            also={further}
            label="Your message"
            placeholder={
              readOnly
                ? 'The app is read-only: turn it off in Settings to chat.'
                : busy
                  ? `${who.agent ?? 'The model'} is answering…`
                  : gone
                    ? `${gone.name} is not on: pick who answers.`
                    : who.agent
                      ? `Reply to ${who.agent}…`
                      : 'Reply…'
            }
            value={desk.text}
            onChange={(text) => changeDesk(place, { text, ...(text.trim() ? {} : { goal: false }) })}
            onSend={send}
            onStop={stop}
            stops={!!chat.turn && !desk.doing}
            busy={busy}
            alone={!!gone}
            disabled={readOnly}
            minRows={1}
            chips={
              <>
                <RepoChips repo={chat.repo ?? ''} also={further} onAlso={(picked) => changeDesk(place, { also: picked })} disabled={busy || readOnly} />
                <WhoChip at={at} gone={gone} disabled={busy || readOnly} onPick={(to) => void ways.hand(chat, to, place)} />
              </>
            }
            extra={
              <>
                <ModelChip
                  model={shown}
                  models={models}
                  disabled={busy}
                  onPick={(spec) => {
                    changeDesk(place, { model: specWithEffort(spec) })
                    choose(spec)
                  }}
                />
                {desk.goal && desk.text.trim() ? (
                  <PlanKey onPlan={plan} disabled={busy || readOnly} also={further} look="default" title="Plan what is written here, as it is: nothing runs before you approve the plan" />
                ) : (
                  !who.at &&
                  !gone && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!spoke || busy || readOnly}
                      onClick={(event) => {
                        asks(event.currentTarget)
                        draftGoal()
                      }}
                      title="The model writes the goal for forge's planner from this talk"
                    >
                      Draft the goal
                    </Button>
                  )
                )}
              </>
            }
          />
        </div>
      </div>
    </div>
  )
}
