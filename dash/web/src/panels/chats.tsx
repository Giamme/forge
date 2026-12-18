// Chats: the planning chats forge keeps, newest first. Open one to go on with it, or start a new one;
// removing one asks first (it takes the talk and its drafted goals with it).
import { useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { chatApi, chatTitle, useChats, type ChatSummary } from '@/lib/chats'
import { repoName } from '@/lib/forge'
import { useAppStatus } from '@/lib/live'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useChatPick, useCommands } from '@/workbench/context'
import { Note } from './controls-parts'

export default function ChatsPanel() {
  const chats = useChats()
  const store = useCommands()
  const [picked] = useChatPick()
  const list = chats.value
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 items-center gap-2 border-b border-rule px-3 py-1.5">
        <span className="label-small text-muted-foreground">{list ? `${list.length} chat${list.length === 1 ? '' : 's'}` : 'Chats'}</span>
        <span className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => store.openChat(null)}>
          <Icon name="plus" size={12} />
          New chat
        </Button>
      </div>
      {!list ? (
        <Note busy={chats.loading}>{chats.error ? `forge could not list the chats: ${chats.error}.` : 'Reading the chats.'}</Note>
      ) : list.length === 0 ? (
        <Note>No chats yet. Start one from Start a run, or with New chat.</Note>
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
    <li className={cn('group flex flex-col rounded-small', picked && 'bg-key-hover')}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-current={picked || undefined}
          onClick={() => store.openChat(chat.key)}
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
      {problem && (
        <p role="alert" className="m-0 px-2 pb-1 text-[12px] text-alert-ink">
          {problem}
        </p>
      )}
    </li>
  )
}
