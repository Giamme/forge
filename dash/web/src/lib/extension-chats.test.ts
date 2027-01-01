// What a chat of an extension is about: what a page of the extension says, and which page when several are open.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { changeDesk, deskAt } from './chat-desk'
import { aboutAt, answeringIn, bring, broughtTo, carried, chatPlace, pageClosed, pageUsed, setAbout, setAnswering, takeOff, writeFor } from './extension-chats'

const [PAGE, KETTLE, LAMP] = ['ext.model.studio', 'ext.model.studio:00000000000000aa', 'ext.model.studio:00000000000000bb']
const item = (id: string) => ({ id, title: id, text: `The model ${id}` })
const about = () => carried(aboutAt('model', 'maker')).map(({ title }) => title)

beforeEach(() => {
  for (const page of [PAGE, KETTLE, LAMP, '']) pageClosed(page)
})

describe('words that are written for the person', () => {
  it('say that they took the place of others only where the person had written those', () => {
    const told = vi.spyOn(toast, 'add').mockReturnValue('t')
    const place = chatPlace('model', 'maker', '/work/shop')
    for (const words of ['A lamp', 'A kettle', 'A teapot']) writeFor(place, words) // one suggestion after another
    expect(deskAt(place).text).toBe('A teapot')
    expect(told).not.toHaveBeenCalled()
    changeDesk(place, { text: 'A teapot with a lid' })
    writeFor(place, 'A lamp')
    expect(told).toHaveBeenCalledOnce()
    ;(told.mock.calls[0][0] as { actionProps: { onClick: () => void } }).actionProps.onClick()
    expect(deskAt(place).text).toBe('A teapot with a lid')
    writeFor(place, 'A kettle')
    expect(told).toHaveBeenCalledTimes(2)
  })
})

describe('what a chat is about', () => {
  it('is what the page in use last said, of the pages that said something', () => {
    setAbout('model', 'maker', [item('all')], PAGE)
    setAbout('model', 'maker', [item('kettle')], KETTLE)
    setAbout('model', 'maker', [item('lamp')], LAMP)
    pageUsed(KETTLE)
    expect(about()).toEqual(['kettle'])
    pageUsed(LAMP)
    expect(about()).toEqual(['lamp'])
    // Another extension's page is no page of this chat.
    pageUsed('ext.design.design')
    expect(about()).toEqual(['lamp'])
    // What one behind says in the meantime waits for it.
    setAbout('model', 'maker', [item('teapot')], KETTLE)
    expect(about()).toEqual(['lamp'])
    pageClosed(LAMP)
    expect(about()).toEqual(['teapot'])
  })

  it('leaves out what was taken off in that page, and only there', () => {
    setAbout('model', 'maker', [item('kettle'), item('lid')], KETTLE)
    setAbout('model', 'maker', [item('lamp'), item('lid')], LAMP)
    pageUsed(KETTLE)
    takeOff('model', 'maker', 'lid')
    expect(about()).toEqual(['kettle'])
    pageUsed(LAMP)
    expect(about()).toEqual(['lamp', 'lid'])
  })

  it('is what was pressed in one of the app’s panels, until a page says something', () => {
    setAbout('model', 'maker', [item('kettle')], KETTLE)
    pageUsed(KETTLE)
    setAbout('model', 'maker', [item('the run')])
    expect(about()).toEqual(['the run'])
    setAbout('model', 'maker', [item('kettle')], KETTLE)
    expect(about()).toEqual(['kettle'])
  })
})

describe('the talk that belongs to what a page shows', () => {
  const place = chatPlace('model', 'maker', '/work/shop')
  const shows = (page: string, talk?: string | null) => setAbout('model', 'maker', [], page, { talk, place })
  beforeEach(() => changeDesk(place, { chat: undefined }))

  it('is what the chat turns to when the page names another, and not again after the person left it', () => {
    shows(KETTLE, 'c1')
    expect(deskAt(place).chat).toBe('c1')
    changeDesk(place, { chat: 'c5', problem: 'The last one failed' }) // the person opened it
    shows(KETTLE, 'c1')
    expect(deskAt(place)).toMatchObject({ chat: 'c5', problem: 'The last one failed' })
    shows(KETTLE, null)
    expect(deskAt(place)).toMatchObject({ chat: null, problem: null })
    shows(KETTLE) // it leaves the choice to the person
    expect(deskAt(place).chat).toBeNull()
  })

  it('is that of the page in use, when several are open', () => {
    shows(KETTLE, 'c1')
    shows(LAMP, 'c2')
    pageUsed(KETTLE)
    expect(deskAt(place).chat).toBe('c1')
    shows(LAMP, 'c3') // behind: it waits for its turn
    expect(deskAt(place).chat).toBe('c1')
    pageUsed(LAMP)
    expect(deskAt(place).chat).toBe('c3')
    pageUsed('ext.design.design') // another extension's
    expect(deskAt(place).chat).toBe('c3')
  })

  it('gives way to one that was brought there, until the page names another than it does now', () => {
    shows(KETTLE, 'c1')
    bring('model', 'maker', place, 'mine')
    expect([deskAt(place).chat, broughtTo(place)]).toEqual(['mine', 'mine'])
    shows(KETTLE, 'c1') // it says the same once more
    pageUsed(LAMP)
    pageUsed(KETTLE)
    expect(deskAt(place).chat).toBe('mine')
    shows(KETTLE, 'c2') // another was picked in it
    expect(deskAt(place).chat).toBe('c2')
  })

  it('and where the page only opens then, what it names first does not take its place', () => {
    bring('model', 'maker', place, 'mine')
    shows(LAMP, null)
    expect(deskAt(place).chat).toBe('mine')
    shows(LAMP, 'c4')
    expect(deskAt(place).chat).toBe('c4')
  })
})

describe('the talks that are answered', () => {
  const chat = (key: string, over = {}) => ({ key, state: 'replying', repo: '/work/shop', about: { extension: 'model', key: 'built-in:model', chat: 'maker', title: 'Maker' }, ...over }) as never
  it('are those of one chat in one project', () => {
    setAnswering([chat('a'), chat('b', { state: 'idle' }), chat('c', { repo: '/work/blog' }), chat('d', { about: null }), chat('e')])
    expect(answeringIn('model', 'maker', '/work/shop')).toEqual(['a', 'e'])
    expect(answeringIn('model', 'other', '/work/shop')).toEqual([])
    setAnswering(undefined)
    expect(answeringIn('model', 'maker', '/work/shop')).toEqual([])
  })
})
