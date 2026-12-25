import { fireEvent } from '@testing-library/react'
import { beforeEach, expect, it, onTestFinished } from 'vitest'
import { appWindow } from '@/test/app-window'
import { heedMenuKey } from './menu-key'
import { heedPresses } from './pressed'

let asked: string[] = []

beforeEach(() => {
  asked = []
  document.body.innerHTML = '<div id="list" tabindex="0"><p id="row">A row</p></div><p id="below">Below it</p><input id="field">'
  const stops = [heedPresses(window), heedMenuKey(window)]
  const hear = (event: MouseEvent) => asked.push((event.target as Element).id)
  document.addEventListener('contextmenu', hear)
  onTestFinished(() => {
    for (const stop of stops) stop()
    document.removeEventListener('contextmenu', hear)
    document.body.replaceChildren()
  })
})

const at = (id: string) => document.getElementById(id)!

it('opens the menu of what has the keyboard in the app’s own window on Linux, where the web view says nothing of the key', () => {
  appWindow('linux')
  at('list').focus()
  fireEvent.keyDown(at('list'), { key: 'F10', shiftKey: true })
  fireEvent.keyDown(at('list'), { key: 'ContextMenu' })
  fireEvent.keyDown(at('list'), { key: 'ContextMenu', repeat: true }) // it is held
  fireEvent.keyDown(at('list'), { key: 'F10' })
  expect(asked).toEqual(['list', 'list'])
})

it('leaves the key to who takes it, as a terminal does', () => {
  appWindow('linux')
  const take = (event: Event) => event.preventDefault()
  at('list').addEventListener('keydown', take)
  fireEvent.keyDown(at('list'), { key: 'F10', shiftKey: true })
  expect(asked).toEqual([])
})

it('asks nobody a second time where the browser does', () => {
  at('list').focus()
  fireEvent.keyDown(at('list'), { key: 'ContextMenu' })
  appWindow('windows')
  fireEvent.keyDown(at('list'), { key: 'ContextMenu' })
  expect(asked).toEqual([])
})

it('tells it to what has the keyboard, where WebKit on a Mac tells what lies at its corner', () => {
  at('list').focus()
  fireEvent.keyDown(at('list'), { key: 'Control' })
  expect(fireEvent.contextMenu(at('row'), { button: 2 })).toBe(false)
  expect(fireEvent.contextMenu(at('below'), { button: 2 })).toBe(false)
  expect(asked).toEqual(['list', 'list'])
})

it('leaves a right press, and a field, where they are', () => {
  at('list').focus()
  fireEvent.pointerDown(at('row'))
  expect(fireEvent.contextMenu(at('row'), { button: 2 })).toBe(true)
  at('field').focus()
  fireEvent.keyDown(at('field'), { key: 'Control' })
  expect(fireEvent.contextMenu(at('field'), { button: 2 })).toBe(true)
  expect(asked).toEqual(['row', 'field'])
})
