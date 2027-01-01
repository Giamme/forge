// Go on talking (Home): the last chats, whoever answers in them.
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { whoIn, type Who } from '@/lib/chat-who'
import { chatRepos, chatTitle, useChat, useChats, type ChatSummary } from '@/lib/chats'
import { useInstalledExtensions } from '@/lib/extensions'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { counted } from '@/lib/words'
import { useCommands } from '@/workbench/context'
import { chatHref } from '@/workbench/pages'
import { AddressLink, More, ROW } from './home-parts'
import { Tipped, TipLine, TipPart } from './home-tips'
import { Widget } from './home-widgets'

const MOST = 6
const TIPPED = 4

export function ChatsWidget({ open }: { open: boolean }) {
  const chats = useChats().value
  const extensions = useInstalledExtensions()?.extensions
  const now = useNow(60_000)
  if (!chats?.length) return null
  const last = chats.slice(0, MOST).map((chat) => ({ chat, who: whoIn(chat, extensions) }))
  const [first] = last
  const glance = (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {first.chat.state === 'idle' ? <Icon name={first.who.icon} size={13} className="flex-none" /> : <Lamp state="amber" label="Answering" />}
      <span className="truncate">{chatTitle(first.chat)}</span>
    </span>
  )
  const says = (
    <TipPart title="The last chats">
      {last.slice(0, TIPPED).map(({ chat, who }) => (
        <TipLine key={chat.key} sign={<Icon name={who.icon} size={13} />} end={ageOf(chat, now)}>
          {chatTitle(chat)}
        </TipLine>
      ))}
    </TipPart>
  )
  return (
    <Widget id="chats" name="Go on talking" open={open} glance={glance} says={says} action={<More href="#/chats">All chats</More>}>
      <ul className="m-0 flex list-none flex-col p-1.5">
        {last.map(({ chat, who }) => (
          <Tipped key={chat.key} beside says={<ChatTip chat={chat} who={who} now={now} />} render={<li />}>
            <ChatLink chat={chat} who={who} now={now} />
          </Tipped>
        ))}
      </ul>
    </Widget>
  )
}

const ageOf = (chat: ChatSummary, now: number) => (chat.updated ? ago(now - chat.updated * 1000) : '')

function ChatLink({ chat, who, now }: { chat: ChatSummary; who: Who; now: number }) {
  const store = useCommands()
  return (
    <AddressLink href={chatHref(chat.key)} onOpen={() => store.openChat(chat.key)} className={cn(ROW, 'grid grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-x-2 px-2 py-1.5')}>
      <span className="flex justify-center text-ink-2">
        {chat.state === 'idle' ? <Icon name={who.icon} size={15} /> : <Lamp state="amber" label="Answering" />}
        <span className="sr-only">{who.name}: </span>
      </span>
      <span className="truncate text-[13.5px] font-medium text-ink-strong">{chatTitle(chat)}</span>
      <span className="mono-meta whitespace-nowrap text-muted-foreground">{ageOf(chat, now)}</span>
      <span className="col-start-2 truncate mono-meta text-muted-foreground">{chatRepos(chat)}</span>
    </AddressLink>
  )
}

// ChatTip is what was said last there, once the chat is read.
function ChatTip({ chat, who, now }: { chat: ChatSummary; who: Who; now: number }) {
  const messages = useChat(chat.key).value?.messages ?? []
  const asked = messages.findLast((message) => message.role === 'user')
  const answer = messages.findLast((message) => message.role === 'assistant')
  return (
    <TipPart title={chatTitle(chat)} where={[who.name, chatRepos(chat)].filter(Boolean).join(', in ')} foot={[counted(chat.count, 'message'), ageOf(chat, now)]}>
      {asked && (
        <TipLine sign={<Icon name="person" size={13} />}>
          {asked.text}
        </TipLine>
      )}
      {answer && <TipLine sign={<Icon name={who.icon} size={13} />}>{answer.kind === 'goal' ? 'Drafted the goal' : answer.text.replace(/[#*`_]/g, '')}</TipLine>}
    </TipPart>
  )
}
