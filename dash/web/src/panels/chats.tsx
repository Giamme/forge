// Chats: the planning chats forge keeps, newest first. Open one to go on with it, or start a new one;
// removing one asks first (it takes the talk and its drafted goals with it).
import { useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Reading, Say } from '@/components/say'
import { Button } from '@/components/ui/button'
import { chatApi, chatTitle, useChats, type ChatSummary } from '@/lib/chats'
import { repoName } from '@/lib/forge'
import { useAppStatus } from '@/lib/live'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useChatPick, useCommands } from '@/workbench/context'
import { intoFront } from '@/workbench/go-into'

export default function ChatsPanel() {
  const chats = useChats()
  const store = useCommands()
  const [picked] = useChatPick()
  const list = chats.value
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 items-center gap-2 border-b border-rule px-3 py-1.5">
        <span className="mono-meta text-muted-foreground">{list ? `${list.length} chat${list.length === 1 ? '' : 's'}` : 'Chats'}</span>
        <span className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => store.openChat(null)}>
          <Icon name="plus" size={12} />
          New chat
        </Button>
      </div>
      {!list ? (
        <Reading what="the chats" error={chats.error} />
      ) : list.length === 0 ? (
        <Say>No chats yet. Start one from Start a run, or with New chat.</Say>
      ) : (
        <ul className="m-0 flex min-h-0 flex-1 list-none flex-col overflow-auto p-1.5">
          {list.map((chat) => (
            <Row key={chat.key} chat={chat} picked={chat.key === picked} />
          ))}
        </ul>
      )}
    </div>
  )
}

function Row({ chat, picked }: { chat: ChatSummary; picked: boolean }) {
  const store = useCommands()
  const status = useAppStatus()
  const [sure, setSure] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const now = useNow(60_000)
  const remove = async () => {
    try {
      await chatApi.remove(chat.key)
      if (picked) store.openChat(null)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      setSure(false)
    }
  }
  return (
    <li className={cn('group flex flex-col rounded-small', picked && 'tile-on')}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-current={picked || undefined}
          onClick={(event) => {
            store.openChat(chat.key)
            if (event.detail) intoFront(store) // as from the sidebar
          }}
          className="flex min-w-0 flex-1 flex-col items-start gap-0.5 rounded-small px-2 py-1.5 text-left hover:bg-key-hover"
        >
          <span className="flex w-full min-w-0 items-center gap-1.5">
            {chat.state !== 'idle' && <Lamp state="amber" label={chat.state === 'drafting' ? 'Drafting the goal' : 'Answering'} />}
            <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{chatTitle(chat)}</span>
          </span>
          <span className="mono-meta text-muted-foreground">
            {[chat.repo ? repoName(chat.repo) : null, `${chat.count} message${chat.count === 1 ? '' : 's'}`, chat.updated ? ago(now - chat.updated * 1000) : null]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </button>
        {sure ? (
          <span className="flex items-center gap-1 pr-1">
            <Button size="sm" variant="destructive" onClick={() => void remove()}>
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
            disabled={status?.read_only}
            onClick={() => setSure(true)}
            className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
          >
            <Icon name="close" size={12} />
          </Button>
        )}
      </div>
      <Problem small text={problem} className="px-2 pb-1" />
    </li>
  )
}
