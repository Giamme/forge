// Home: where one starts. The composer stands in the middle, with the ways to start under it; below them are the widgets, each a tile or an open card: what
// waits for you, what works, the last chats and results, the projects. What is sent clears the page: the widgets leave, the
// composer goes to the foot, and the chat that it begins has the whole room, at its own address. On the first day, with no
// run and no chat yet, it says what is ready and how it goes. The composer is there at once; the rest comes together.
import { useState } from 'react'
import { useDrawsBack } from '@/backdrop/away'
import { changeDesk, deskAt, NEW_RUN, useDesk } from '@/lib/chat-desk'
import { FORGE_ANSWERS } from '@/lib/chat-who'
import { useChats, type Sending } from '@/lib/chats'
import { useAppStatus } from '@/lib/live'
import { move } from '@/lib/move'
import { usePref } from '@/lib/prefs'
import { useProjects } from '@/lib/projects'
import { useSettled } from '@/lib/settled'
import { HOME_OPEN, isOpenList, registerHomeWidget } from '@/workbench/home-cards'
import { Messages } from './chat-messages'
import { HarnessesWidget, ProjectsWidget } from './home-cards'
import { ChatsWidget } from './home-chats'
import { FirstDay } from './home-first'
import { NeedsWidget } from './home-needs'
import { ResultsWidget } from './home-results'
import { HomeTips } from './home-tips'
import { Ways } from './home-ways'
import { Widgets } from './home-widgets'
import { WorkWidget } from './home-work'
import { useKeysInField } from './keys-in-field'
import { NextRunComposer } from './next-run'
import { useAtWork, useWorkRead } from './use-at-work'
import { useNeeds } from './use-needs'
import { useNextRun } from './use-next-run'

const NONE: readonly string[] = []

const chatIsThere = () => !!document.querySelector('[data-slot=chat], [data-slot=extension-chat]')

export default function HomePanel() {
  const next = useNextRun()
  const sending = useDesk(NEW_RUN).sending
  const [held, setHeld] = useState<Sending | null>(null) // its message is out, and the chat comes
  const field = useKeysInField('home', !useAppStatus()?.read_only)
  const leaving = held ?? sending
  useDrawsBack(!!leaving)

  const talk = () => {
    if (!next.draft.repo.trim()) return void next.talk()
    void move('start', () => {
      // An extension's agent answers beside the extension's page, where the talk draws aside.
      void next.talk((open) => void move(next.who.at ? 'join' : 'arrive', open, chatIsThere)).then((went) => went || void move('back', () => setHeld(null)))
      setHeld(deskAt(NEW_RUN).sending)
    })
  }
  return (
    // The pixel at the right is for WebKit: it cuts what scrolls at a whole dot of the screen, and at some widths of the
    // window that took the line at the right edge of each sheet with it.
    <div ref={field} data-slot="home" data-leaves={leaving ? '' : undefined} className="@container/home h-full min-h-0 overflow-auto pe-px data-leaves:overflow-hidden">
      <div className="flex min-h-full flex-col in-data-leaves:h-full">
        {leaving ? <Messages chat={{ key: '', repo: next.draft.repo, messages: [], turn: null }} sending={leaving} /> : <Hero />}
        <div className="mx-auto w-full max-w-[760px] flex-none px-4 in-data-leaves:pt-1 in-data-leaves:pb-3">
          <div data-moves="" style={{ '--moves-as': 'composer' } as React.CSSProperties}>
            <NextRunComposer
              next={next}
              label="Your message"
              placeholder={FORGE_ANSWERS.hint}
              onTalk={talk}
              leaving={!!leaving}
              minRows={leaving ? 1 : 2}
            />
          </div>
        </div>
        {!leaving && (
          <>
            {!next.draft.after && (
              <div className="mx-auto w-full max-w-[760px] flex-none px-4 pt-3">
                <Ways at={next.who.at} onPick={(to) => changeDesk(NEW_RUN, { who: to?.at ?? null, focus: next.desk.focus + 1 })} />
              </div>
            )}
            <Below />
          </>
        )}
      </div>
    </div>
  )
}

// Hero asks. It stands higher once widgets are open, so that they have room in the first sight of the page.
function Hero() {
  const [open] = usePref<readonly string[]>(HOME_OPEN, NONE, isOpenList)
  return (
    <h2
      data-moves=""
      style={{ '--moves-as': 'hero' } as React.CSSProperties}
      data-high={open.length > 0 || undefined}
      className="mx-4 mt-[clamp(34px,21vh,250px)] mb-[18px] text-center text-[28px] leading-[1.2] font-semibold tracking-[-0.02em] text-balance text-ink-strong data-high:mt-[clamp(26px,9vh,92px)]"
    >
      <span data-quiet="60 .3">What should we make?</span>
    </h2>
  )
}

// Below is what stands under the composer, once all of it is known.
function Below() {
  const needs = useNeeds()
  const { runs, plans, loading } = useAtWork()
  const chats = useChats()
  const [projects] = useProjects()
  const workRead = useWorkRead()
  const settled = useSettled(needs.ready && workRead && !loading && !projects.loading && !chats.loading)
  const none = !loading && !needs.runs?.length && !runs.length && !plans.length && !chats.value?.length
  if (!settled) return null
  if (none) return <FirstDay />
  return (
    <div className="mx-auto mt-auto w-full max-w-[1340px] pb-2">
      <HomeTips>
        <Widgets />
      </HomeTips>
    </div>
  )
}

registerHomeWidget({ id: 'needs', order: 10, Widget: NeedsWidget })
registerHomeWidget({ id: 'work', order: 20, Widget: WorkWidget })
registerHomeWidget({ id: 'chats', order: 30, Widget: ChatsWidget })
registerHomeWidget({ id: 'results', order: 40, Widget: ResultsWidget })
registerHomeWidget({ id: 'projects', order: 50, Widget: ProjectsWidget })
registerHomeWidget({ id: 'harnesses', order: 60, Widget: HarnessesWidget })
