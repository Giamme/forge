// Where a chat goes on, and how it changes hands. One that Forge answers has a page of its own; one that an extension has
// stands beside that extension's page, in the chat's project: the same chat, in the same list. Whoever takes it over has read
// all of it, and what was being written for it goes along. Nothing is sent by that, and no run begins.
import { actIn, carryOver, changeDesk, deskAt, talkPlace, type ContextItem } from '@/lib/chat-desk'
import { agentOf, FORGE_ANSWERS, sameAgent, type Answerer } from '@/lib/chat-who'
import { chatApi, type Chat, type ChatSummary } from '@/lib/chats'
import { besideNow, bring, chatPlace, writeFor, type Beside as Talk } from '@/lib/extension-chats'
import { move } from '@/lib/move'
import { sameFolder, useProjects, type ProjectRow } from '@/lib/projects'
import { useCommands } from './context'
import { fromHere } from './from-here'
import { regionOf } from './pages'
import { focusPanel } from './panel-focus'
import { extensionPanelId, isExtensionPanel, registry, type ExtensionPanelDef } from './registry'
import type { WorkbenchStore } from './store'

export type OneChat = Pick<Chat | ChatSummary, 'key' | 'repo' | 'about'>
type Ways = Pick<WorkbenchStore, 'openChat' | 'openPanel' | 'pickProject' | 'address' | 'api' | 'appShown' | 'goApp'>

interface Beside {
  panel: ExtensionPanelDef
  project: ProjectRow
  place: string // its desk
}

// besideOf is where a chat stands that an extension has: in the chat's panel of that, in its project. Null where the
// extension is not on or the folder is no project here: then it has its own page alone.
export function besideOf({ about, repo }: OneChat, projects: readonly ProjectRow[] = []): Beside | null {
  if (!about?.extension || !about.chat || !repo) return null
  const panel = registry.get(extensionPanelId(about.extension, about.chat))
  const project = projects.find((one) => one.exists && sameFolder(one.root, repo))
  if (!isExtensionPanel(panel) || !panel.chat || !project) return null
  return { panel, project, place: chatPlace(panel.extension, panel.panel, project.root) }
}

const shows = (slot: string) => () => !!document.querySelector(`[data-slot=${slot}]`)

// toPage goes to the page of an extension, as it was left: a chat shows on whatever page is there, and this one belongs beside
// what it is about.
function toPage(store: Ways, extension: string) {
  if (registry.app(extension)) {
    if (store.appShown()?.extension !== extension) store.goApp(extension)
    return
  }
  const main = registry.panels().find((p) => isExtensionPanel(p) && p.extension === extension && regionOf(p.role) === 'main')
  if (main) store.openPanel(main.id)
}

// goTo opens a chat where it goes on. A talk and an extension's page come together and part in a drawn way.
function goTo(store: Ways, chat: OneChat, projects?: readonly ProjectRow[], drawn?: 'join' | 'part') {
  const beside = besideOf(chat, projects)
  const go = () => {
    if (!beside) return store.openChat(chat.key)
    bring(beside.panel.extension, beside.panel.panel, beside.place, chat.key)
    store.pickProject(beside.project.id)
    toPage(store, beside.panel.extension)
    store.openPanel(beside.panel.id)
    focusPanel(beside.panel.id)
  }
  if (drawn) void move(drawn, go, shows(beside ? 'extension-chat' : 'chat'))
  else go()
}

// shown waits for the panel of an extension that was turned on a moment ago.
async function shown(panel: string) {
  const until = Date.now() + 2000
  while (!registry.get(panel) && Date.now() < until) await new Promise((done) => setTimeout(done, 30))
}

// Words are what goes along with a chat that comes back, beside what was being written in it.
export interface Words {
  text: string
  items?: readonly ContextItem[]
}

// hand gives a chat to another, and goes to where it stands then. from is the desk it has now. With goal, words that a page
// wrote as the goal of a run stand in its composer there. It answers the chat, or null where that did not work: the desk says
// why. With ask, whoever has it now is asked that at once; what was being written stays in the composer.
export async function hand(store: Ways, chat: OneChat, to: Answerer, from: string, projects?: readonly ProjectRow[], goal?: Words, ask?: string): Promise<OneChat | null> {
  const way = fromHere(store)
  const has = sameAgent(to.at, agentOf(chat.about)) // it has it already, and the chat only goes there
  const answered = has ? null : await actIn(from, () => chatApi.hand(chat.key, chat.repo ?? '', to.at), `${to.name} could not take the chat`, 'hand')
  if (!has && !answered) return null
  if (to.at) await shown(extensionPanelId(to.extension!, to.at.chat))
  const handed = answered ?? chat
  const place = besideOf(handed, projects)?.place ?? talkPlace(handed.key)
  carryOver(from, place, handed.key, answered)
  // The desk beside the page is the extension's own: the next time it shows its latest chat again.
  if (from !== place && from !== talkPlace(handed.key)) changeDesk(from, { chat: undefined, answered: null })
  if (goal) changeDesk(place, { text: goal.text, goal: true, attached: [...deskAt(place).attached, ...(goal.items ?? [])] })
  if (ask && place !== talkPlace(handed.key)) changeDesk(place, { send: ask })
  else if (ask) writeFor(place, ask) // it has no page to stand beside here, and nobody who sends it there
  way.go(() => goTo(store, handed, projects, to.at ? 'join' : 'part'), `${to.name} has the chat now`)
  return handed
}

// chatBeside is the chat that stands beside an extension's page in a project and came from Forge, while one sees it there.
export function chatBeside(store: Ways, extension: string, repo: string): Talk | undefined {
  for (const panel of registry.panels()) {
    if (!isExtensionPanel(panel) || panel.extension !== extension || !panel.chat) continue
    const talk = besideNow(panel.id)
    if (talk && sameFolder(talk.repo, repo) && store.api?.getPanel(panel.id)?.api.isVisible) return talk
  }
}

// backWith gives it back to Forge, with what the page wrote as the goal of a run. It answers whether that worked.
export const backWith = async (store: Ways, talk: Talk, goal: string) => !!(await hand(store, talk, FORGE_ANSWERS, talk.place, undefined, { text: goal }))

// useChatWays are the ways of the chats for what shows them: a list, a talk, Home.
export function useChatWays() {
  const store = useCommands()
  const projects = useProjects()[0].value?.projects
  return {
    // open goes to a chat, wherever it stands.
    open: (chat: OneChat, drawn?: 'join' | 'part') => goTo(store, chat, projects, drawn),
    hand: (chat: OneChat, to: Answerer, from: string, ask?: string) => hand(store, chat, to, from, projects, undefined, ask),
    // back gives it back to Forge.
    back: (chat: OneChat, from: string) => hand(store, chat, FORGE_ANSWERS, from, projects),
    // deskOf is the desk of a chat where it stands.
    deskOf: (chat: OneChat) => besideOf(chat, projects)?.place ?? talkPlace(chat.key),
  }
}
