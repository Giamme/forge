// A tab's name is what it shows: over dockview's own, and again on the new tab a moved panel gets.
import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useTabName } from './tab-name'

type Api = Parameters<typeof useTabName>[1]

function Shown({ words, api }: { words: string | null; api: Api }) {
  const inside = useTabName<HTMLSpanElement>(words, api)
  return <span ref={inside}>{words}</span>
}

function dockTab() {
  const tab = document.createElement('div')
  tab.className = 'dv-tab'
  tab.setAttribute('role', 'tab')
  tab.setAttribute('aria-label', 'bash')
  return document.body.appendChild(tab)
}

it('names a tab by what it shows, wherever its panel goes', async () => {
  const moves = new Set<() => void>()
  const api = {
    title: 'bash',
    onDidGroupChange: (listener: () => void) => {
      moves.add(listener)
      return { dispose: () => moves.delete(listener) }
    },
  } as unknown as Api
  const content = document.createElement('div')
  const first = dockTab()
  first.append(content)
  const ui = render(<Shown words={null} api={api} />, { container: content })
  expect(first).toHaveAccessibleName('bash')
  ui.rerender(<Shown words="bash ~/code" api={api} />)
  expect(first).toHaveAccessibleName('bash ~/code')
  // dockview takes the same content to a tab of its own making.
  for (const moved of moves) moved()
  const second = dockTab()
  second.append(content)
  await Promise.resolve()
  expect(second).toHaveAccessibleName('bash ~/code')
  ui.unmount()
  expect(moves.size).toBe(0)
})
