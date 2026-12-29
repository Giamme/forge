// What a chat of an extension is about: what a page of the extension says, and which page when several are open.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/components/ui/toast'
import { changeDesk, deskAt } from './chat-desk'
import { aboutAt, carried, chatPlace, pageClosed, pageUsed, setAbout, takeOff, writeFor } from './extension-chats'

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
