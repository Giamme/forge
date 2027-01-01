// An extension's chat (Contract 8): a panel of the app's own beside the extension's page, where the agent
// the extension brings answers and works in the extension with its tools. The page says what the chat is
// about now (what is selected in it): chips on the composer that go with the next message. It may also say which
// talk belongs to what it shows, and what its agent asks, with answers to press. Forge keeps the talk, as it keeps all
// others: one that began with Forge may come here (chat-ways.ts), and a key gives any back to it, to go on or to plan a run.
import { useEffect, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Mark } from '@/components/forge/mark'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { actIn, changeDesk, deskAt, sendFrom, talkPlace, useDesk, useDeskChat, wordsOf } from '@/lib/chat-desk'
import { alsoIn, chatApi, chatTitle, specWithEffort, useChatModels, type Chat, type ChatSummary } from '@/lib/chats'
import { broughtTo, carried, chatPlace, takeOff, talksBeside, useAbout, useExtensionChats, writeFor } from '@/lib/extension-chats'
import { useAppStatus } from '@/lib/live'
import { usePointing } from '@/lib/pointing'
import { usePickedRow } from '@/lib/projects'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { Messages } from '@/panels/chat-messages'
import { ChatComposer } from '@/panels/chat-composer'
import { useKeysInField } from '@/panels/keys-in-field'
import { ModelChip } from '@/panels/chat-parts'
import { Questions } from '@/panels/chat-questions'
import { useChatWays } from './chat-ways'
import { useCommands } from './context'
import type { ExtensionPanelDef, PanelChat } from './registry'
import { useLast } from './use-last'

type ChatDef = ExtensionPanelDef & { chat: PanelChat }

export function ExtensionChat({ def }: { def: ChatDef }) {
  const { agent } = def.chat
  const commands = useCommands()
  const ways = useChatWays()
  const picked = usePickedRow()
  const project = picked?.exists ? picked.root : ''
  const readOnly = useAppStatus()?.read_only ?? false
  const place = chatPlace(def.extension, def.panel, project)
  const desk = useDesk(place)
  const about = useAbout(def.extension, def.panel)
  const items = carried(about)
  const said = about.items.length > 0
  const last = useLast(def.id, project, { shown: said })
  const chats = useExtensionChats(def.extension, def.panel, project)
  const named = desk.chat === undefined ? (chats.value?.[0]?.key ?? null) : desk.chat
  const { live, chat: read } = useDeskChat(desk, named)
  // One that somebody removed since: the page that names it cannot know.
  const gone = !!named && !read && !!live.error && !!chats.value && !chats.value.some((c) => c.key === named)
  const left = !!read && !(read.about?.extension === def.extension && read.about.chat === def.panel) // another one answers it now
  const chat = left ? null : read
  const key = gone || left ? null : named
  const sending = (desk.sending?.to ?? null) === key ? desk.sending : null
  const asks = key ? (about.asks?.filter((ask) => ask.talk === key) ?? []) : []
  const { models, model: chosen, reading, choose } = useChatModels(def.extension)
  const model = desk.model ?? chat?.model ?? chosen
  const changedModel = model === chat?.model ? undefined : model
  const busy = !!desk.sending || !!desk.doing || (!!chat && chat.state !== 'idle')
  const able = !!project && !readOnly && !!model
  const known = !key || !!chat || !!live.error // whether the chat shown has been read

  // The chat shown is read every second while it is answered, the list of all chats less often: the list
  // is read again as soon as the two differ, so the extension's tile and pages hear it at once.
  const { again } = chats
  const listed = chats.value?.find((c) => c.key === key)?.state
  const differ = !!chat && !!listed && (chat.state === 'idle') !== (listed === 'idle')
  useEffect(() => {
    if (differ) again()
  }, [differ, again])

  const extension = { key: def.extensionKey ?? '', chat: def.panel }
  const { readsOf } = usePointing([project, ...(chat ? alsoIn(chat) : [])])
  // A chat that came here from Forge goes back to it when the page starts a run (ui.start_run).
  const came = !!key && (chat?.began === null || broughtTo(place) === key)
  const { id, extension: of, extensionKey, panel } = def
  useEffect(() => (came && key ? talksBeside(id, { key, repo: project, about: { extension: of, key: extensionKey, chat: panel }, place }) : undefined), [came, key, id, of, extensionKey, panel, project, place])

  const send = (text: string) => void sendFrom(place, { text, items, to: key ? chat : null, model, project, reads: readsOf(text), extension })
  const retry = () => void actIn(place, () => chatApi.retry(key!, changedModel, { extension, repo: project }), 'It could not be tried again', 'again')

  // Words the extension's page sends for the user go out at once, or wait in the box while the agent answers, where the user
  // has to see them. Just after the app was opened it does not know its models yet: then they go out once it does.
  const out = known && (model || !reading) ? desk.send : null
  useEffect(() => {
    if (out === null || deskAt(place).send !== out) return // it went out already
    changeDesk(place, { send: null, behind: false })
    if (!busy && able) {
      const { text } = deskAt(place)
      send(out)
      if (text.trim() && text !== out) changeDesk(place, { text }) // what the person is writing meanwhile stays
      return
    }
    writeFor(place, out)
    if (desk.behind) commands.openPanel(def.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for the words given
  }, [out])

  const field = useKeysInField(id, able)
  const open = (next: string | null) => changeDesk(place, { chat: next, model: null, problem: null, focus: desk.focus + 1 })
  const shown = key !== null || sending !== null
  const placeholder = !project
    ? picked
      ? `The folder of ${picked.name} is gone.`
      : 'Open a folder first.'
    : readOnly
      ? 'The app is read-only: turn it off in Settings to chat.'
      : busy
        ? `${agent} is answering…`
        : shown
          ? 'Reply…'
          : `Ask ${agent}…`
  return (
    <div ref={field} data-slot="extension-chat" className="flex h-full min-h-0 flex-col">
      {(shown || (chats.value?.length ?? 0) > 0) && (
        <Bar
          agent={agent}
          chat={chat}
          chats={chats.value ?? []}
          current={key}
          begun={key ? undefined : sending?.text}
          busy={busy}
          readOnly={readOnly}
          onOpen={open}
          onBack={() => void ways.back(chat!, place)}
          onRun={() =>
            void ways.back(chat!, place).then((back) => {
              if (back) return actIn(talkPlace(back.key), () => chatApi.goal(back.key), 'No goal was drafted', 'goal')
            })
          }
        />
      )}
      {shown ? (
        <Messages
          chat={chat ?? { key: '', repo: project, messages: [], turn: null }}
          sending={sending}
          doing={desk.doing}
          onRetry={able ? retry : undefined}
          end={asks.length > 0 && !busy && <Questions key={asks.map((ask) => ask.title).join('\n')} asks={asks} disabled={!able} onAnswer={send} />}
        />
      ) : (
        <Hello def={def} project={project} onStart={(text) => writeFor(place, text)} />
      )}
      <div className="flex w-full flex-col gap-1.5 px-2.5 pt-1 pb-2.5">
        <Problem small className="px-1" text={desk.problem ?? (live.error && key ? `forge could not read the chat: ${live.error}` : null)} />
        <div data-moves="aside" style={{ '--moves-as': 'composer' } as React.CSSProperties}>
          <ChatComposer
            place={place}
            project={project}
            also={chat ? alsoIn(chat) : undefined}
            items={items}
            room={last?.shown && !said}
            frame={def.frame}
            onItem={(item) => takeOff(def.extension, def.panel, item.id)}
            label={`Your message to ${agent}`}
            placeholder={placeholder}
            value={desk.text}
            onChange={(text) => changeDesk(place, { text })}
            onSend={() => send(desk.text)}
            onStop={() => void actIn(place, () => chatApi.stop(key!), 'It could not be stopped', 'stop')}
            stops={!!chat?.turn && !desk.doing}
            busy={busy}
            disabled={!able}
            chips={
              <ModelChip
                model={model}
                models={models}
                disabled={busy}
                onPick={(spec) => {
                  changeDesk(place, { model: specWithEffort(spec) })
                  choose(spec)
                }}
              />
            }
          />
        </div>
      </div>
    </div>
  )
}

// Hello is a chat with nothing said yet: who answers, and ways to start.
function Hello({ def, project, onStart }: { def: ChatDef; project: string; onStart: (text: string) => void }) {
  const { agent, hello, tools } = def.chat
  const starters = project ? def.chat.starters : []
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="m-auto flex w-full max-w-[420px] flex-col gap-3 px-4 py-6">
        <span className="grid size-10 place-items-center rounded-panel border border-rule-2 bg-module-2 text-ink-strong">
          <Icon name={def.icon} size={20} />
        </span>
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-[16px] leading-tight font-semibold text-ink-strong">{agent}</h2>
          {hello && <p className="m-0 text-body text-pretty text-ink-2">{hello}</p>}
        </div>
        {starters.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {starters.map((text) => (
              <li key={text}>
                <button
                  type="button"
                  onClick={() => onStart(text)}
                  className="group flex w-full items-center gap-2 rounded-panel border border-rule bg-transparent px-3 py-2 text-left text-[13px] leading-snug text-ink hover:border-rule-2 hover:bg-key-hover"
                >
                  <span className="min-w-0 flex-1">{text}</span>
                  <Icon name="arrow" size={12} className="flex-none text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {project && (
          <p className="m-0 text-[12px] text-pretty text-muted-foreground">
            {tools
              ? `It reads the project, and changes things only with the tools of ${def.extensionName ?? def.extension}. You see each change at once.`
              : 'It reads the project and changes nothing.'}
          </p>
        )}
      </div>
    </div>
  )
}

// Bar names the chat shown, and lists the earlier ones under its name. A new one has its name from the moment its first
// words go out (begun): forge names a chat by their first line.
function Bar({
  agent,
  chat,
  chats,
  current,
  begun,
  busy,
  readOnly,
  onOpen,
  onBack,
  onRun,
}: {
  agent: string
  chat: Chat | null
  chats: readonly ChatSummary[]
  current: string | null
  begun?: string
  busy: boolean
  readOnly: boolean
  onOpen: (key: string | null) => void
  onBack: () => void // Forge answers from now on
  onRun: () => void // and writes the goal of a run
}) {
  const [listed, setListed] = useState(false)
  const now = useNow(60_000)
  const title = current ? chatTitle(chat ?? chats.find((c) => c.key === current) ?? { title: null }) : begun ? begun.trim().split('\n', 1)[0] : 'New chat'
  const spoke = chat?.messages.some((m) => m.role === 'user') ?? false
  return (
    <div className="flex min-h-9 items-center gap-0.5 border-b border-rule py-1 pr-1.5 pl-1.5">
      <Popover open={listed} onOpenChange={setListed}>
        <PopoverTrigger className="flex min-w-0 items-center gap-1 rounded-small px-1.5 py-1 text-left hover:bg-key-hover data-popup-open:bg-key-hover" title="Earlier chats">
          <span className="min-w-0 truncate text-[13px] font-medium text-ink-strong">{title}</span>
          <Icon name="chev-d" size={11} className="flex-none text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-1.5">
          <PopoverTitle className="px-1.5 py-1">{`Chats with ${agent}`}</PopoverTitle>
          {chats.map((c) => (
            <Earlier
              key={c.key}
              chat={c}
              current={c.key === current}
              when={c.updated ? ago(now - c.updated * 1000) : ''}
              readOnly={readOnly}
              onOpen={() => {
                setListed(false)
                onOpen(c.key)
              }}
              onGone={() => c.key === current && onOpen(null)}
            />
          ))}
        </PopoverContent>
      </Popover>
      <span className="flex-1" />
      {current && (
        <Button size="sm" variant="ghost" disabled={busy || readOnly} onClick={onBack} title="Forge answers from here, and has read all of it">
          <Mark size={13} />
          Back to Forge
        </Button>
      )}
      <Tip label="New chat">
        <Button size="icon-sm" variant="ghost" aria-label="New chat" disabled={current === null} onClick={() => onOpen(null)}>
          <Icon name="kit:square-pen" size={14} />
        </Button>
      </Tip>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label="More" title="More" />}>
          <Icon name="more" size={14} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem disabled={!spoke || busy || readOnly} onClick={onRun}>
            <Icon name="target" size={14} />
            Plan a run from this talk
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function Earlier({ chat, current, when, readOnly, onOpen, onGone }: { chat: ChatSummary; current: boolean; when: string; readOnly: boolean; onOpen: () => void; onGone: () => void }) {
  const [sure, setSure] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const remove = () =>
    void chatApi.remove(chat.key).then(onGone, (error: unknown) => {
      setProblem(wordsOf(error))
      setSure(false)
    })
  return (
    <div className={cn('group flex flex-col rounded-small', current && 'tile-on')}>
      <div className="flex items-center">
        <button type="button" aria-current={current || undefined} onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-1.5 rounded-small px-1.5 py-1.5 text-left hover:bg-key-hover">
          {chat.state !== 'idle' && <Lamp state="amber" label="Answering" />}
          <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{chatTitle(chat)}</span>
          {!sure && <span className="mono-meta flex-none text-muted-foreground">{when}</span>}
        </button>
        {sure ? (
          <span className="flex items-center gap-1 pr-1">
            <Button size="sm" variant="destructive" onClick={remove}>
              Remove
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSure(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Remove ${chatTitle(chat)}`}
            disabled={readOnly}
            onClick={() => setSure(true)}
            className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          >
            <Icon name="close" size={12} />
          </Button>
        )}
      </div>
      <Problem small text={problem} className="px-1.5 pb-1" />
    </div>
  )
}
