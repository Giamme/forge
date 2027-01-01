// Chats: every chat forge keeps, whoever answers in it, the newest first. Open one to go on with it, beside the page of the
// extension that has it or on its own, or start a new one;
// removing one asks first (it takes the talk and its drafted goals with it).
import { useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Reading, Say } from '@/components/say'
import { SearchField } from '@/components/search-field'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { whoIn, type Who } from '@/lib/chat-who'
import { chatApi, chatRepos, chatTitle, useChats, type ChatSummary } from '@/lib/chats'
import { useInstalledExtensions } from '@/lib/extensions'
import { useKept } from '@/lib/kept'
import { useAppStatus } from '@/lib/live'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useChatWays } from '@/workbench/chat-ways'
import { useChatPick, useCommands } from '@/workbench/context'
import { intoFront } from '@/workbench/go-into'
import { chatHref } from '@/workbench/pages'
import { AddressLink } from './home-parts'

export default function ChatsPanel() {
  const chats = useChats()
  const store = useCommands()
  const extensions = useInstalledExtensions()?.extensions
  const [text, setText] = useKept('chats:words', '')
  const list = chats.value
  const words = text.trim().toLowerCase()
  const rows = (list ?? []).map((chat) => ({ chat, who: whoIn(chat, extensions) }))
  const shown = rows.filter(({ chat, who }) => !words || `${chatTitle(chat)} ${chatRepos(chat)} ${who.name}`.toLowerCase().includes(words))
  if (!list) return <Reading what="the chats" error={chats.error} />
  if (!list.length) {
    return (
      <Empty className="h-full">
        <EmptyIcon name="chat" />
        <EmptyTitle>No chats yet</EmptyTitle>
        <EmptyDescription>What you write on Home begins one. It stays here, to go on with whenever you like.</EmptyDescription>
        <EmptyContent>
          <Button variant="outline" onClick={() => store.openChat(null)}>
            <Icon name="plus" size={13} />
            New chat
          </Button>
        </EmptyContent>
      </Empty>
    )
  }
  return (
    <div data-slot="chats" className="@container/chats flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 flex-none flex-wrap items-center gap-2 border-b border-rule px-2.5 py-1.5">
        <SearchField label="Find a chat" placeholder="Find a chat" value={text} onValue={setText} />
        <span className="flex-1" />
        <span aria-live="polite" className="mono-meta text-muted-foreground">
          {shown.length < list.length ? `${shown.length} of ` : ''}
          {list.length} {list.length === 1 ? 'chat' : 'chats'}
        </span>
        <Button size="sm" variant="ghost" onClick={() => store.openChat(null)}>
          <Icon name="plus" size={14} />
          New chat
        </Button>
      </div>
      {shown.length === 0 ? (
        <Say>No chat has these words.</Say>
      ) : (
        <ul aria-label="Chats" data-scroll-key="chats" className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-auto p-1.5">
          {shown.map(({ chat, who }) => (
            <Row key={chat.key} chat={chat} who={who} />
          ))}
        </ul>
      )}
    </div>
  )
}

function Row({ chat, who }: { chat: ChatSummary; who: Who }) {
  const store = useCommands()
  const ways = useChatWays()
  const status = useAppStatus()
  const [shown] = useChatPick()
  const [sure, setSure] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const now = useNow(60_000)
  const picked = chat.key === shown
  const remove = async () => {
    try {
      await chatApi.remove(chat.key)
      store.chatOver(chat.key)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      setSure(false)
    }
  }
  const meta = 'mono-meta whitespace-nowrap text-muted-foreground'
  return (
    <li className={cn('group/chat flex flex-none flex-col rounded-small', picked && 'tile-on')}>
      <div className="flex items-center gap-1">
        <AddressLink
          href={chatHref(chat.key)}
          onOpen={() => {
            ways.open(chat)
            intoFront(store) // as from the sidebar
          }}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-small px-2.5 py-2 text-ink hover:bg-key-hover hover:no-underline"
        >
          <span title={who.name} className="flex flex-none text-ink-2">
            <Icon name={who.icon} size={15} />
            <span className="sr-only">{who.name}: </span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 @[620px]/chats:flex-row @[620px]/chats:items-center @[620px]/chats:gap-3">
            <span className="flex min-w-0 items-center gap-1.5 @[620px]/chats:flex-1">
              {chat.state !== 'idle' && <Lamp state="amber" label={chat.state === 'drafting' ? 'Drafting the goal' : 'Answering'} />}
              <span className="min-w-0 truncate text-[13.5px] font-medium text-ink-strong">{chatTitle(chat)}</span>
            </span>
            <span className={cn(meta, 'min-w-0 truncate @[620px]/chats:w-[180px] @[620px]/chats:text-right')}>{chatRepos(chat)}</span>
          </span>
          <span className={cn(meta, 'hidden w-[92px] flex-none text-right @[620px]/chats:block')}>
            {chat.count} {chat.count === 1 ? 'message' : 'messages'}
          </span>
          <span className={cn(meta, 'w-[76px] flex-none text-right')}>{chat.updated ? ago(now - chat.updated * 1000) : ''}</span>
        </AddressLink>
        {sure ? (
          <span className="flex items-center gap-1 pr-1">
            <Button size="sm" variant="destructive" autoFocus onClick={() => void remove()}>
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
            title="Remove this chat"
            disabled={status?.read_only}
            onClick={() => setSure(true)}
            className="opacity-0 group-focus-within/chat:opacity-100 group-hover/chat:opacity-100"
          >
            <Icon name="close" size={12} />
          </Button>
        )}
      </div>
      <Problem small text={problem} className="px-2.5 pb-1.5" />
    </li>
  )
}
