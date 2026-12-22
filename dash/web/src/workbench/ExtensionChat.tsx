// An extension's chat (Contract 8): a panel of the app's own beside the extension's page, where the agent
// the extension brings answers and works in the extension with its tools. The page says what the chat is
// about now (what is selected in it): chips on the composer that go with the next message. Forge keeps the
// talk, as it keeps Start a run's.
import { useEffect, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { chatApi, chatTitle, specWithEffort, useChat, useChatModels, type Chat, type ChatSummary } from '@/lib/chats'
import {
  actIn,
  carried,
  changeDesk,
  chatPlace,
  deskAt,
  MAX_PICTURES,
  pictureFrom,
  sendFrom,
  takeOff,
  useAbout,
  useDesk,
  useExtensionChats,
  wordsOf,
  type ContextItem,
  type Desk,
  type Picture,
} from '@/lib/extension-chats'
import { usePickedRoot } from '@/lib/extensions'
import { iconOf } from '@/lib/extension-icons'
import { useAppStatus } from '@/lib/live'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { Messages, Problem } from '@/panels/chat-messages'
import { Composer, ModelChip } from '@/panels/chat-parts'
import type { ExtensionPanelDef, PanelChat } from './registry'

type ChatDef = ExtensionPanelDef & { chat: PanelChat }

export function ExtensionChat({ def }: { def: ChatDef }) {
  const { agent } = def.chat
  const project = usePickedRoot()
  const readOnly = useAppStatus()?.read_only ?? false
  const place = chatPlace(def.extension, def.panel, project)
  const desk = useDesk(place)
  const items = carried(useAbout(def.extension, def.panel))
  const chats = useExtensionChats(def.extension, def.panel, project)
  const key = desk.chat === undefined ? (chats.value?.[0]?.key ?? null) : desk.chat
  const live = useChat(key)
  const { models, model: chosen, choose } = useChatModels(def.extension)
  const newer = desk.answered?.key === key && desk.answered.messages.length > (live.value?.messages.length ?? -1)
  const chat = (newer ? desk.answered : live.value) ?? null
  const model = desk.model ?? chat?.model ?? chosen
  const changedModel = model === chat?.model ? undefined : model
  const busy = !!desk.sending || (!!chat && chat.state !== 'idle')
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

  const send = (text: string) =>
    void sendFrom(place, { text, items, to: key ? chat : null, model, project, extension: { key: def.extensionKey ?? '', chat: def.panel } })

  // Words the extension's page sends for the user go out at once, or wait in the box while the agent answers.
  const out = known ? desk.send : null
  useEffect(() => {
    if (out === null) return
    changeDesk(place, { send: null })
    if (busy || !able) changeDesk(place, { text: out, focus: deskAt(place).focus + 1 })
    else send(out)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for the words given
  }, [out])

  const attach = async (files: File[]) => {
    const room = Math.max(0, MAX_PICTURES - desk.pictures.length)
    changeDesk(place, { problem: files.length > room ? `A message takes ${MAX_PICTURES} pictures at most.` : null })
    try {
      const more = await Promise.all(files.slice(0, room).map((f) => pictureFrom(f, f.name)))
      changeDesk(place, { pictures: [...deskAt(place).pictures, ...more] })
    } catch (error) {
      changeDesk(place, { problem: wordsOf(error) })
    }
  }

  const start = (part: Partial<Desk>) => changeDesk(place, { ...part, focus: desk.focus + 1 })
  const open = (next: string | null) => start({ chat: next, model: null, problem: null })
  const shown = key !== null || desk.sending !== null
  const placeholder = !project
    ? 'Pick a project first.'
    : readOnly
      ? 'The app is read-only: turn it off in Settings to chat.'
      : busy
        ? `${agent} is answering…`
        : shown
          ? 'Reply…'
          : `Ask ${agent}…`
  return (
    <div data-slot="extension-chat" className="flex h-full min-h-0 flex-col">
      {(chats.value?.length ?? 0) > 0 && (
        <Bar agent={agent} chat={chat} chats={chats.value!} current={key} busy={busy} readOnly={readOnly} onOpen={open} onGoal={() => void actIn(place, () => chatApi.goal(key!, changedModel), 'No goal was drafted')} />
      )}
      {shown ? (
        <Messages chat={chat ?? { key: '', repo: project, messages: [], turn: null }} sending={desk.sending} />
      ) : (
        <Hello def={def} project={project} onStart={(text) => start({ text })} />
      )}
      <div className="flex w-full flex-col gap-1.5 px-2.5 pt-1 pb-2.5">
        <Problem text={desk.problem ?? (live.error && key ? `forge could not read the chat: ${live.error}.` : null)} />
        <Composer
          label={`Your message to ${agent}`}
          placeholder={placeholder}
          value={desk.text}
          onChange={(text) => changeDesk(place, { text })}
          onSend={() => send(desk.text)}
          onStop={() => void actIn(place, () => chatApi.stop(key!), 'It could not be stopped')}
          busy={busy}
          disabled={!able}
          focus={desk.focus}
          onPictures={(files) => void attach(files)}
          above={
            <Carried
              items={items}
              frame={def.frame}
              pictures={desk.pictures}
              onItem={(item) => takeOff(def.extension, def.panel, item.id)}
              onPicture={(picture) => changeDesk(place, { pictures: desk.pictures.filter((p) => p.id !== picture.id) })}
            />
          }
          chips={
            <ModelChip
              model={model}
              models={models.map(specWithEffort).includes(model) || !model ? models : [model, ...models]}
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
  )
}

// Hello is a chat with nothing said yet: who answers, and ways to start.
function Hello({ def, project, onStart }: { def: ChatDef; project: string; onStart: (text: string) => void }) {
  const { agent, hello, starters, tools } = def.chat
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="m-auto flex w-full max-w-[420px] flex-col gap-3 px-4 py-6">
        <span className="grid size-10 place-items-center rounded-panel border border-rule-2 bg-module-2 text-ink-strong">
          <Icon name={def.icon} size={20} />
        </span>
        <div className="flex flex-col gap-1">
          <h3 className="m-0 text-[16px] leading-tight font-semibold text-ink-strong">{agent}</h3>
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
        {project ? (
          <p className="m-0 text-[12px] text-pretty text-muted-foreground">
            {tools ? `It works with ${def.extensionName ?? def.extension}’s own tools, which show here at once, and only reads the project.` : 'It reads the project and changes nothing.'}
          </p>
        ) : (
          <p className="m-0 text-[12px] text-muted-foreground">
            It works in a project: <a href="#/projects">pick one</a> first.
          </p>
        )}
      </div>
    </div>
  )
}

// Bar names the chat shown, and lists the earlier ones under its name.
function Bar({
  agent,
  chat,
  chats,
  current,
  busy,
  readOnly,
  onOpen,
  onGoal,
}: {
  agent: string
  chat: Chat | null
  chats: readonly ChatSummary[]
  current: string | null
  busy: boolean
  readOnly: boolean
  onOpen: (key: string | null) => void
  onGoal: () => void
}) {
  const [listed, setListed] = useState(false)
  const now = useNow(60_000)
  const title = current ? chatTitle(chat ?? chats.find((c) => c.key === current) ?? { title: null }) : 'New chat'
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
          <DropdownMenuItem disabled={!spoke || busy || readOnly} onClick={onGoal}>
            <Icon name="target" size={14} />
            Draft a run from this talk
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
    <div className={cn('group flex flex-col rounded-small', current && 'bg-key-hover')}>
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
      {problem && (
        <p role="alert" className="m-0 px-1.5 pb-1 text-[12px] text-alert-ink">
          {problem}
        </p>
      )}
    </div>
  )
}

// Carried is what goes with the next message: what it is about, and the pictures attached.
function Carried({
  items,
  frame,
  pictures,
  onItem,
  onPicture,
}: {
  items: readonly ContextItem[]
  frame?: string
  pictures: readonly Picture[]
  onItem: (item: ContextItem) => void
  onPicture: (picture: Picture) => void
}) {
  const looks = items.filter((i) => i.image).length
  if (!items.length && !pictures.length) return null
  return (
    <ul aria-label="Goes with the message" className="m-0 flex list-none flex-wrap items-center gap-1 px-2 pt-2 pb-0">
      {items.map((item) => (
        <li key={item.id} title={item.text} className="inline-flex max-w-[190px] items-center gap-1 rounded-full border border-rule-2 bg-module-2 py-0.5 pr-0.5 pl-2 text-[12px] text-ink-2">
          <Icon name={iconOf(item.icon, frame) ?? 'target'} size={12} className="flex-none text-muted-foreground" />
          <span className="truncate">{item.title}</span>
          <button type="button" aria-label={`Leave out ${item.title}`} onClick={() => onItem(item)} className="grid size-4 flex-none place-items-center rounded-full text-muted-foreground hover:bg-key-hover hover:text-ink">
            <Icon name="close" size={9} />
          </button>
        </li>
      ))}
      {looks > 0 && <li className="mono-meta px-1 text-muted-foreground">{looks === 1 ? 'with its picture' : `with ${looks} pictures`}</li>}
      {pictures.map((picture) => (
        <li key={picture.id} className="group/picture relative size-11 flex-none">
          <img src={picture.url} alt={picture.name} title={picture.name} className="size-full rounded-small border border-rule-2 object-cover" />
          <button
            type="button"
            aria-label={`Leave out ${picture.name}`}
            onClick={() => onPicture(picture)}
            className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full border border-rule-2 bg-module-2 text-ink-2 hover:text-ink"
          >
            <Icon name="close" size={8} />
          </button>
        </li>
      ))}
    </ul>
  )
}
