import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CommandLine, CommandWords } from '../command-line'

const TURNED = 'gh pr merge 12\u202e --repo Gi\u0430mme/forge\u200b --title "a\u2028b"'

it('writes a letter that nobody sees by its number, where a command is read before it runs', () => {
  render(
    <code data-testid="line">
      <CommandWords text={TURNED} />
    </code>,
  )
  const line = screen.getByTestId('line')
  expect(line).toHaveTextContent('gh pr merge 12U+202E --repo Gi\u0430mme/forgeU+200B --title "aU+2028b"')
  expect(screen.getByText('U+202E')).toHaveAttribute('title', expect.stringContaining('turns the letters around it'))
  expect(screen.getByText('\u0430')).toHaveAttribute('title', 'U+0430, of another alphabet: it only looks like a')
})

it('copies the command as it is', () => {
  const writeText = vi.fn(async () => {})
  Object.assign(navigator, { clipboard: { writeText } })
  render(<CommandLine command={TURNED} />)
  fireEvent.click(screen.getByRole('button', { name: /^Copy/ }))
  expect(writeText).toHaveBeenCalledWith(TURNED)
})
