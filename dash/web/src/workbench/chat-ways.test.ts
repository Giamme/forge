// Where a chat goes on, and how it changes hands: beside the page of the extension that has it, or on its own page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeDesk, clearDesk, deskAt, talkPlace } from '@/lib/chat-desk'
import { answerers, FORGE_ANSWERS } from '@/lib/chat-who'
import { chatPlace, talksBeside } from '@/lib/extension-chats'
import { syncPanels } from '@/lib/extensions'
import type { ProjectRow } from '@/lib/projects'
import { AGENTS, DESIGN } from '@/test/agents'
import { stubFetch } from '@/test/fakes'
import { parse } from './address'
import { backWith, besideOf, chatBeside, hand, type OneChat } from './chat-ways'
import { registry } from './registry'

const SHOP = { id: 'p1', name: 'Shop', root: '/src/shop', exists: true } as ProjectRow
const ABOUT = { extension: 'design', key: DESIGN.key, chat: 'designer', title: 'Design with AI' }
const PLACE = chatPlace('design', 'designer', '/src/shop')
const mine: OneChat = { key: 'c1', repo: '/src/shop', about: null }
const given: OneChat = { ...mine, about: ABOUT }
const [, design] = answerers([DESIGN])

// wherever is a workbench that says where it was sent to. shown: the app whose page is there.
function wherever({ shown, visible = true }: { shown?: string; visible?: boolean } = {}) {
  const went: string[] = []
  const to = (name: string) => (at?: string | null) => void went.push(`${name} ${at}`)
  const store = {
    openChat: to('chat'),
    openPanel: to('panel'),
    pickProject: to('project'),
    goApp: to('app'),
    appShown: () => (shown ? { extension: shown } : undefined),
    address: () => parse('#/home'),
    api: { getPanel: () => ({ api: { isVisible: visible } }) },
  }
  return { store: store as never, went }
}

beforeEach(() => syncPanels(AGENTS))

afterEach(() => {
  syncPanels([])
  registry.clear()
  for (const place of [PLACE, talkPlace('c1')]) clearDesk(place)
  vi.unstubAllGlobals()
})

describe('where a chat stands', () => {
  it('is its own page, or beside the extension that has it, in the chat’s project', () => {
    expect(besideOf(mine, [SHOP])).toBe(null)
    expect(besideOf(given, [SHOP])).toMatchObject({ panel: { id: 'ext.design.designer' }, project: SHOP, place: PLACE })
  })

  it('is its own page too where that extension is not on, or the folder is no project here', () => {
    expect(besideOf({ ...given, about: { ...ABOUT, extension: 'speak', chat: 'speaker' } }, [SHOP])).toBe(null)
    expect(besideOf(given, [])).toBe(null)
    expect(besideOf(given, [{ ...SHOP, exists: false }])).toBe(null)
  })
})

describe('a chat that changes hands', () => {
  const answers = (about: unknown) => {
    const sent: unknown[] = []
    stubFetch({
      'POST /app/chats/c1/hand': (body: unknown) => {
        sent.push(body)
        return about instanceof Response ? about : { ...mine, about, messages: [], turn: null }
      },
    })
    return sent
  }

  it('has who takes it asked something at once, and keeps what was being written', async () => {
    answers(ABOUT)
    changeDesk(talkPlace('c1'), { text: 'And then' })
    await hand(wherever().store, mine, design, talkPlace('c1'), [SHOP], undefined, 'Draw the cart.')
    expect(deskAt(PLACE)).toMatchObject({ chat: 'c1', text: 'And then', send: 'Draw the cart.' })
    // With no page to stand beside, it waits in the composer of the chat itself.
    answers(ABOUT)
    await hand(wherever().store, mine, design, talkPlace('c1'), [], undefined, 'Draw the cart.')
    expect(deskAt(talkPlace('c1'))).toMatchObject({ text: 'Draw the cart.', send: null })
  })

  it('goes to the page of who takes it, with what was being written', async () => {
    const sent = answers(ABOUT)
    const { store, went } = wherever()
    changeDesk(talkPlace('c1'), { text: 'Draw it for a phone' })
    expect(await hand(store, mine, design, talkPlace('c1'), [SHOP])).toMatchObject({ about: ABOUT })
    expect(sent).toEqual([{ repo: '/src/shop', extension: { key: DESIGN.key, chat: 'designer' } }])
    expect(went).toEqual(['project p1', 'panel ext.design.main', 'panel ext.design.designer'])
    expect(deskAt(PLACE)).toMatchObject({ chat: 'c1', text: 'Draw it for a phone' })
    expect(deskAt(talkPlace('c1')).text).toBe('')
  })

  it('comes back to its own page, and leaves the extension to its other chats', async () => {
    const sent = answers(null)
    const { store, went } = wherever()
    changeDesk(PLACE, { chat: 'c1', text: 'And now build it' })
    await hand(store, given, FORGE_ANSWERS, PLACE, [SHOP])
    expect(sent).toEqual([{ repo: '/src/shop' }])
    expect(went).toEqual(['chat c1'])
    expect(deskAt(talkPlace('c1')).text).toBe('And now build it')
    expect(deskAt(PLACE)).toMatchObject({ chat: undefined, text: '' })
  })

  it('brings the goal that a page wrote, and keeps it from looking like the person’s own message', async () => {
    answers(null)
    const { store } = wherever()
    expect(await backWith(store, { key: 'c1', repo: '/src/shop', about: ABOUT, place: PLACE }, 'Build the board')).toBe(true)
    expect(deskAt(talkPlace('c1'))).toMatchObject({ text: 'Build the board', goal: true })
  })

  it('stays where it is when the app refuses, and says why there', async () => {
    answers(new Response('{"error":"failed","detail":"it is answering"}', { status: 500 }))
    const { store, went } = wherever()
    expect(await hand(store, mine, design, talkPlace('c1'), [SHOP])).toBe(null)
    expect(went).toEqual([])
    expect(deskAt(talkPlace('c1')).problem).toMatch(/Design could not take the chat.*it is answering/)
  })

  it('only goes there where it is theirs already', async () => {
    const sent = answers(ABOUT)
    const { store, went } = wherever()
    await hand(store, given, design, talkPlace('c1'), [SHOP])
    expect(sent).toEqual([])
    expect(went.at(-1)).toBe('panel ext.design.designer')
  })
})

describe('the chat beside an extension’s page', () => {
  const beside = { key: 'c1', repo: '/src/shop', about: ABOUT, place: PLACE }

  it('is the one in sight, in that project', () => {
    const leaves = talksBeside('ext.design.designer', beside)
    expect(chatBeside(wherever().store, 'design', '/src/shop')).toEqual(beside)
    expect(chatBeside(wherever({ visible: false }).store, 'design', '/src/shop')).toBeUndefined()
    expect(chatBeside(wherever().store, 'design', '/src/other')).toBeUndefined()
    expect(chatBeside(wherever().store, 'ci', '/src/shop')).toBeUndefined()
    leaves()
    expect(chatBeside(wherever().store, 'design', '/src/shop')).toBeUndefined()
  })
})
