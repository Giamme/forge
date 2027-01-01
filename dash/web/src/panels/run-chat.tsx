// The run's chat, a tab of the run page: what the person and an agent said that led to the run, with where it began
// marked in it. A planning chat is the app's own, and goes on here as on its page (panels/chat.tsx). The session of an agent
// in a terminal is shown as forge reads it where its harness keeps it, and goes on in a terminal: in the one of the app
// that it is open in, or in a new one. A run that no chat started says so, and so does one whose chat is gone.
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Lamp, type LampState } from '@/components/forge/lamp'
import { Reading, Say } from '@/components/say'
import { Icon, type IconName } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Tip } from '@/components/tooltip-button'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { modelBefore, type Chat } from '@/lib/chats'
import { useFollowEnd } from '@/lib/follow-end'
import { useRun, useTopic } from '@/lib/live'
import { useCameOnScreen, useOnScreen } from '@/lib/onscreen'
import { useOpensAt, useStaysPut } from '@/lib/opens-at'
import { harnessName, startsIn, terminalOf, useRunChat, type More, type RunChat, type RunChatLive, type RunSession, type Start } from '@/lib/run-chat'
import { UPDATES_ADDRESS } from '@/lib/settings'
import { folderOf } from '@/lib/terminal-names'
import { terminalLamp, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { counted } from '@/lib/words'
import { useCommands, usePickToDraw } from '@/workbench/context'
import { fromHere } from '@/workbench/from-here'
import { showWhereItIs, tileFor } from '@/workbench/terminal-for'
import { useNoTerminal } from '@/workbench/use-tile'
import { ChatView, Gone } from './chat'
import { Message, Talk } from './chat-messages'
import { TextLink } from './home-parts'
import { RunMarks } from './run-marks'

export default function RunChatPanel() {
  const [{ run }] = usePickToDraw()
  const live = useRun(run)
  if (!run || !live.value) return <Reading what="the run" error={live.error} />
  return <ChatOfRun key={run} run={run} />
}

// The page of a run builds all its tabs. A chat can be very long, and one that a run does not name is looked for among all of
// them: so it is only read once somebody opens the tab.
function ChatOfRun({ run }: { run: string }) {
  const around = useRef<HTMLDivElement>(null)
  const came = useCameOnScreen(around)
  return (
    <div ref={around} data-slot="run-chat" className="h-full min-h-0">
      {came && <Shown run={run} around={around} />}
    </div>
  )
}

function Shown({ run, around }: { run: string; around: RefObject<HTMLElement | null> }) {
  const seen = useOnScreen(around)
  const live = useRunChat(run, seen)
  const { chat, again } = live
  const held = useHeld(chat)
  // Once its terminal is closed, what forge read of it before is old.
  const had = useRef(false)
  useEffect(() => {
    if (had.current && !held) void again()
    had.current = !!held
  }, [held, again])
  if (!chat) {
    if (live.error !== 'not found') return <Reading what="the chat that started this run" error={live.error} />
    return (
      <NoChat title="This Forge cannot say which chat started a run">
        A newer one can. <TextLink href={UPDATES_ADDRESS}>Update Forge</TextLink>
      </NoChat>
    )
  }
  switch (chat.kind) {
    case 'chat':
      return chat.there ? <ChatView chatKey={chat.key} run={{ key: run, goal: chat.message }} seen={seen} /> : <Gone run />
    case 'session':
      return chat.state === 'read' ? <Session run={run} chat={chat} held={held} live={live} /> : <NotRead chat={chat} held={held} />
    case 'hand':
      return (
        <NoChat title="No chat started this run" icon="term" keys={held && <GoTo terminal={held} />}>
          Somebody did by hand: from a goal on Home, or with a command in a terminal.
        </NoChat>
      )
    case 'unknown':
      return (
        <NoChat title="No chat is known for this run">
          It is from before Forge wrote down what starts a run, and no planning chat and no session of Claude Code, OpenClaude, Codex or Pi that Forge looked
          in names it.
        </NoChat>
      )
  }
}

function NoChat({ title, icon = 'chat', keys, children }: { title: string; icon?: IconName; keys?: ReactNode; children: ReactNode }) {
  return (
    <Empty className="h-full">
      <EmptyIcon name={icon} />
      <EmptyTitle>{title}</EmptyTitle>
      <EmptyDescription>{children}</EmptyDescription>
      {keys && <EmptyContent>{keys}</EmptyContent>}
    </Empty>
  )
}

// useHeld is the terminal of the app in which the chat is open now.
function useHeld(chat: RunChat | undefined): TerminalInfo | undefined {
  const list = useTopic<TerminalList>('terminals')
  return chat && terminalOf(chat, list)
}

function GoTo({ terminal }: { terminal: TerminalInfo }) {
  const store = useCommands()
  return (
    <Button size="sm" variant="outline" onClick={() => showWhereItIs(store, terminal.id)}>
      <Icon name="term" size={12} />
      Go to its terminal
    </Button>
  )
}

// NotRead is an agent's session that cannot be shown: which one it was, why, and the way to it that there is.
function NotRead({ chat, held }: { chat: RunSession; held?: TerminalInfo }) {
  const store = useCommands()
  const off = useNoTerminal()
  const who = harnessName(chat.harness)
  const where = chat.dir ? folderOf(chat.dir) : null
  const it = `The chat was with ${who}${where ? ` in ${where}` : ''}.`
  if (chat.state === 'gone')
    return (
      <NoChat title="The chat that started this run is gone" keys={held && <GoTo terminal={held} />}>
        {it} {chat.harness === 'claude' ? 'Claude Code clears its chats after 30 days, unless its settings say otherwise.' : `${who} has no file of it any more.`}
      </NoChat>
    )
  return (
    <NoChat
      title={`A chat with ${who} started this run`}
      keys={
        held ? (
          <GoTo terminal={held} />
        ) : (
          <Tip label={off ? 'Read-only: no terminal opens' : `${who} in a new terminal${where ? `, in ${where}` : ''}`}>
            <Button size="sm" variant="outline" disabled={off} onClick={() => void tileFor(store, { harness: chat.harness, ...(chat.dir ? { dir: chat.dir } : {}) })}>
              <Icon name="term" size={12} />
              Open {who}
            </Button>
          </Tip>
        )
      }
    >
      {it} {chat.state === 'unread' ? `Forge cannot read the chats of ${who} yet.` : `${who} does not say which of its chats it was, and none that Forge looked in names this run.`}
    </NoChat>
  )
}

// ---- an agent's session

// lookOf is how a session stands now: as its terminal says it, or, for one in a terminal elsewhere, as its harness does.
function lookOf(chat: RunSession, held: TerminalInfo | undefined): { state: LampState; word: string } | null {
  if (held) return terminalLamp(held)
  if (chat.busy) return { state: 'amber', word: 'at work' }
  if (chat.open === 'waiting') return { state: 'hollow-red', word: 'asks you something' }
  return chat.open ? { state: 'off', word: 'open in another terminal' } : null
}

function Session({ run, chat, held, live }: { run: string; chat: RunSession; held?: TerminalInfo; live: RunChatLive }) {
  const { before, after } = live
  const { messages, starts } = chat
  const box = useRef<HTMLDivElement>(null)
  const name = `run-chat:${run}`
  const last = messages.at(-1)
  // The answer at work is the last message, as far as it goes, or comes after it.
  const works = !!chat.busy && !after
  const turn = useMemo(() => (works && last ? turnOf(last) : null), [works, last])
  const said = turn && turn.n === last?.n ? messages.slice(0, -1) : messages
  const marks = useMemo(() => {
    const marksOf = (starts: readonly Start[]) => starts.map(({ step, runs }) => ({ step, what: <RunMarks key="runs" runs={runs} here={run} /> }))
    return new Map([...startsIn({ starts })].map(([n, starts]) => [n, marksOf(starts)]))
  }, [starts, run])
  const began = starts.find((start) => start.run === run)?.message
  const there = messages.some((message) => message.n === began)

  const { log } = useFollowEnd(box, name, `${messages.length} ${last?.n} ${last?.steps?.length} ${last?.text.length} ${works}`, !after, !there)
  useOpensAt(box, name, there, `[data-n="${began}"]`, `[data-run-mark="${run}"]`)
  useStaysPut(box, messages[0]?.n)

  const who = harnessName(chat.harness)
  const look = lookOf(chat, held)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 items-center gap-2 border-b border-rule px-3 py-1.5">
        <span className="min-w-0 truncate text-[13px] font-medium text-ink-strong" title={chat.title ?? undefined}>
          {chat.title ?? `A chat with ${who}`}
        </span>
        <span className="mono-meta shrink-0 text-muted-foreground" title={chat.dir ?? undefined}>
          {[who, chat.dir && folderOf(chat.dir)].filter(Boolean).join(' · ')}
        </span>
        {look && (
          <span className="flex flex-none items-center gap-1.5 mono-meta text-muted-foreground">
            <Lamp state={look.state} decorative />
            {look.word}
          </span>
        )}
        <span className="flex-1" />
        {held ? <GoTo terminal={held} /> : <GoOn chat={chat} who={who} again={live.again} />}
      </div>
      {live.error && <Problem small text={`forge could not read the chat again: ${live.error}`} className="px-3 pt-2" />}
      {!messages.length ? (
        <Say>Nothing was said in it yet.</Say>
      ) : (
        <Talk box={box} name={run} {...log}>
          {before ? (
            <MoreKey what="earlier" more={before} box={box} />
          ) : (
            chat.cut && <p className="m-0 self-center text-[12.5px] text-muted-foreground">This chat is very long: only the end of it is shown.</p>
          )}
          {[
            ...said.map((message, i) => (
              <Message key={message.n} message={message} chat={name} repo={null} newModel={message.model !== modelBefore(messages, i)} marks={marks.get(message.n)} />
            )),
            turn && <Message key={turn.n} n={turn.n} turn={turn} word={turn.text?.trim() ? 'Writing' : 'Thinking'} chat={name} repo={null} marks={marks.get(turn.n)} />,
          ]}
          {after && <MoreKey what="later" more={after} box={box} />}
        </Talk>
      )}
    </div>
  )
}

// MoreKey reads what there is before or after the messages shown. The talk has the keyboard then: the key goes once they are
// all there.
function MoreKey({ what, more, box }: { what: string; more: More; box: RefObject<HTMLElement | null> }) {
  const read = () => {
    more.read()
    box.current?.focus({ preventScroll: true })
  }
  return (
    <Button size="sm" variant="ghost" aria-busy={more.reading || undefined} className="self-center" onClick={read}>
      {more.reading ? 'Reading…' : counted(more.count, `${what} message`)}
    </Button>
  )
}

// turnOf is the answer that an agent works on, as the talk draws one: the last message as far as it goes, or, after a
// person's, one that has nothing in it yet.
function turnOf(last: RunSession['messages'][number]): NonNullable<Chat['turn']> {
  const begun = last.role === 'assistant'
  return {
    n: begun ? last.n : last.n + 1,
    kind: 'reply',
    model: last.model ?? null,
    started: begun ? last.since : last.at,
    events: [],
    ...(begun ? { steps: last.steps, text: last.text } : {}),
  }
}

// openElsewhere is whether some terminal has the session, as far as its harness tells: else, whether it is at work.
const openElsewhere = (chat: RunSession) => (chat.open === null ? !!chat.busy : !!chat.open)

// GoOn opens the session in a terminal of the app, where its harness goes on with it. One that is open in a terminal
// elsewhere is asked about first: both would write to it. That is looked up anew, for one opens and closes a terminal faster
// than the page reads the chat again.
function GoOn({ chat, who, again }: { chat: RunSession; who: string; again: RunChatLive['again'] }) {
  const store = useCommands()
  const off = useNoTerminal()
  const [looking, setLooking] = useState(false)
  const [asking, setAsking] = useState(false)
  const { harness, session, home } = chat
  if (!session) return null
  const open = () => void tileFor(store, { harness, session, ...(home ? { home } : {}), ...(chat.there && chat.dir ? { dir: chat.dir } : {}) })
  const press = async () => {
    if (looking) return
    const way = fromHere(store)
    setLooking(true)
    const now = await again()
    setLooking(false)
    if (!way.here()) return
    if (openElsewhere(now?.kind === 'session' ? now : chat)) setAsking(true)
    else open()
  }
  return (
    <>
      <Tip label={off ? 'Read-only: no terminal opens' : `${who} goes on with this chat in a terminal of the app`}>
        <Button size="sm" variant="outline" disabled={off} aria-busy={looking || undefined} onClick={() => void press()}>
          <Icon name="term" size={12} />
          Open in a terminal
        </Button>
      </Tip>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogBody>
            <AlertDialogTitle>This chat is open in another terminal</AlertDialogTitle>
            <AlertDialogDescription>
              {who} has it open outside the app. Open in two terminals, both write to the same chat, and what is said in one can be missing from it later. Close it there first,
              or open it here too.
            </AlertDialogDescription>
          </AlertDialogBody>
          <AlertDialogFooter>
            <Button
              onClick={() => {
                setAsking(false)
                open()
              }}
            >
              Open it here too
            </Button>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
