import { afterEach, describe, expect, it } from 'vitest'
import { titlePage, titleUnread } from './window-title'

afterEach(() => {
  titlePage([])
  titleUnread(0)
})

describe("the window's title", () => {
  it('says what is shown, where it is, and the app', () => {
    titlePage(['Home'])
    expect(document.title).toBe('Home · Forge')
    titlePage(['Runs', 'Add CSV export'])
    expect(document.title).toBe('Add CSV export · Runs · Forge')
    titlePage(['Library', 'Models', 'Profiles'])
    expect(document.title).toBe('Profiles · Models · Forge')
    titlePage([])
    expect(document.title).toBe('Forge')
  })

  it('keeps the count of unread notices before the page, whichever changes', () => {
    titleUnread(3)
    expect(document.title).toBe('(3) Forge')
    titlePage(['Home'])
    expect(document.title).toBe('(3) Home · Forge')
    titleUnread(120)
    expect(document.title).toBe('(99+) Home · Forge')
    titleUnread(0)
    expect(document.title).toBe('Home · Forge')
  })
})
