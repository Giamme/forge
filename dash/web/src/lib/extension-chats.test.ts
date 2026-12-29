// What a chat of an extension is about: what a page of the extension says, and which page when several are open.
import { beforeEach, describe, expect, it } from 'vitest'
import { aboutAt, carried, pageClosed, pageUsed, setAbout, takeOff } from './extension-chats'

const [PAGE, KETTLE, LAMP] = ['ext.model.studio', 'ext.model.studio:00000000000000aa', 'ext.model.studio:00000000000000bb']
const item = (id: string) => ({ id, title: id, text: `The model ${id}` })
const about = () => carried(aboutAt('model', 'maker')).map(({ title }) => title)

beforeEach(() => {
  for (const page of [PAGE, KETTLE, LAMP, '']) pageClosed(page)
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
